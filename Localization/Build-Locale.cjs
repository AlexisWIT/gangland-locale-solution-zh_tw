'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { readEntries, packLocale, decodeEnglish } = require('./Lfm.cjs');
const { readReferences, supplementLocale } = require('./Runtime-Locale.cjs');
const { renderCaptions } = require('./UI-Captions.cjs');

function tokens(text) {
    const format = text.match(/%%|%[sdiufxX]/g) || [];
    const numbered = (text.match(/%[1-9]\d*/g) || []).sort();
    const keys = (text.match(/\[F\d+\]|\\n/g) || []).sort();
    return JSON.stringify([format, numbered, keys]);
}

function compileLocale(original, catalogs, filenames = new Map()) {
    // Keep source keys and English fallbacks in their original byte encoding.
    const raw = original.toString('latin1');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(eol);
    if (lines.pop() !== '' || lines.length % 4) throw Error('Invalid original locale record layout');
    const pending = new Map();
    const pendingFiles = new Map(filenames);
    for (const [category, rows] of catalogs) {
        const group = new Map();
        if (!Array.isArray(rows)) throw Error(`Invalid worksheet: ${category}`);
        for (const row of rows) {
            if (!row || typeof row.source !== 'string' || typeof row.zh !== 'string' || group.has(row.source)) {
                throw Error(`Invalid or duplicate row in ${category}: ${row?.source}`);
            }
            group.set(row.source, row.zh);
        }
        pending.set(category, group);
    }

    const counts = new Map();
    for (let i = 0; i < lines.length; i += 4) {
        const [category, sourceBytes, , blank] = lines.slice(i, i + 4);
        if (!/^[a-z]+$/.test(category) || !sourceBytes || blank !== '') throw Error(`Invalid record at line ${i + 1}`);
        const source = decodeEnglish(sourceBytes);
        if (category === 'filename') {
            if (pendingFiles.has(source)) {
                lines[i + 2] = pendingFiles.get(source);
                pendingFiles.delete(source);
            }
        } else {
            const group = pending.get(category);
            if (!group?.has(source)) throw Error(`Missing worksheet key: ${category}: ${source}`);
            const zh = group.get(source);
            group.delete(source);
            if (zh) {
                if (!zh.trim() || /[\u0000-\u001f\u007f]/u.test(zh) || /[\ud800-\udfff]/u.test(zh)
                    || Array.from(zh).some(ch => ch.codePointAt(0) > 0xffff)) {
                    throw Error(`Translation must be one line of BMP text: ${category}: ${source}`);
                }
                if (tokens(zh) !== tokens(source)) throw Error(`Placeholder or shortcut mismatch: ${category}: ${source}`);
                let display = zh;
                if (category === 'hint' && source.includes(':')) {
                    // The pause menu splits the translated string at its first ASCII colon.
                    const parts = /^([^:：]+)[:：] *(.*)$/u.exec(zh);
                    if (!parts || !parts[1].trim() || !parts[2].trim()) throw Error(`Missing hint heading or body: ${source}`);
                    display = parts[1].trimEnd() + ': ' + parts[2];
                }
                // The Lua formatter scans digits as signed bytes. A UTF-8 lead byte
                // (e.g. EF in %1！) can be consumed as part of the argument number.
                // End it with ASCII and let the existing font reader decode the glyph.
                display = display.replace(/(%[1-9]\d*)([^\x00-\x7f])/gu,
                    (_, arg, ch) => arg + '&#' + ch.charCodeAt(0) + ';');
                // Keep LCL records on one physical line; the font reader renders &#10; as a line feed.
                lines[i + 2] = Buffer.from(display.replaceAll('\\n', '&#10;'), 'utf8').toString('latin1');
                counts.set(category, (counts.get(category) || 0) + 1);
            }
        }
    }
    if (pendingFiles.size) throw Error('Unknown filename key: ' + pendingFiles.keys().next().value);
    for (const [category, group] of pending) {
        if (group.size) throw Error(`Unknown worksheet key in ${category}: ${group.keys().next().value}`);
    }
    return { content: Buffer.from(lines.join(eol) + eol, 'latin1'), counts };
}

function build() {
    if (process.argv.length !== 2) throw Error('Usage: node Build-Locale.cjs (build only; never installs)');
    const work = path.join(__dirname, 'Translation');
    const ref = path.join(work, 'Reference', 'locale');
    const original = fs.readFileSync(path.join(ref, 'default.lcl'));
    const settings = fs.readFileSync(path.join(ref, 'settings.ini'), 'latin1');
    if (settings.trim() !== '[Startup]\r\nLocale=default' && settings.trim() !== '[Startup]\nLocale=default') {
        throw Error('Unexpected reference locale selection; not building');
    }
    const dir = path.join(work, 'Catalog');
    const catalogs = new Map();
    const utf8 = new TextDecoder('utf-8', { fatal: true });
    for (const name of fs.readdirSync(dir).filter(name => name.endsWith('.json'))) {
        catalogs.set(path.basename(name, '.json'), JSON.parse(utf8.decode(fs.readFileSync(path.join(dir, name)))));
    }
    const references = readReferences(path.join(__dirname, '..', 'Data'));
    const { filenames, images } = renderCaptions(catalogs.get('captions'));
    catalogs.delete('captions');
    const { content, counts } = compileLocale(supplementLocale(original, references), catalogs, filenames);
    const members = new Map([
        ['default.lcl', original],
        ['settings.ini', Buffer.from(settings.replace('Locale=default', 'Locale=zh_tw'), 'latin1')],
        ['zh_tw.lcl', content],
        ...images,
    ]);
    const archive = packLocale(members);
    const check = readEntries(archive);
    let previous = '';
    for (const name of check.keys()) {
        if (name <= previous) throw Error(`Unsorted locale archive index at ${name}`);
        previous = name;
    }
    for (const [name, bytes] of members) {
        if (!check.get(name)?.equals(bytes)) throw Error(`Archive verification failed: ${name}`);
    }
    const out = path.join(__dirname, 'Build', 'zh-TW', 'Data');
    fs.mkdirSync(out, { recursive: true });
    const dest = path.join(out, 'locale.lfm');
    const temp = path.join(out, `${randomUUID()}.tmp`);
    fs.writeFileSync(temp, archive, { flag: 'wx' });
    try { fs.renameSync(temp, dest); } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    console.log([...counts].map(([cat, n]) => `${cat}: ${n}`).join(', '));
    console.log(`Packed ${images.size} translated UI textures.`);
    console.log(`Built ${dest}. No live game files changed.`);
}

if (require.main === module) build();
module.exports = { compileLocale };
