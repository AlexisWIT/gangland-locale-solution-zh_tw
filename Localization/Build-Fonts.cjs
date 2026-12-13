'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { readEntries } = require('./Lfm.cjs');

const HEADER = 20, METRIC = 24, BITMAP = HEADER + 256 * METRIC;
const sources = {
    sans: {
        path: 'Source Han Sans/SourceHanSansTW-Regular.otf',
        hash: '5034bc32aa64bc93ce673fe05752724bb31fc6757c6bc1d23e925052c54fd2ac',
    },
    bold: {
        path: 'Source Han Sans/SourceHanSansTW-Bold.otf',
        hash: 'a586990078d8fe4e97202e38fa3c2e0a61ce54009affdd9e2cfe59351ad3f5c7',
    },
    serif: {
        path: 'Source Han Serif/SourceHanSerifTW-Regular.otf',
        hash: '45f730307894dbe594366ed022efee4f9c4dcc0f41dc5db87c9ef8b8c0588bde',
    },
};
const families = {
    arial: sources.sans, verdana: sources.sans,
    impact: sources.bold, terminalbold: sources.bold,
    palatinolinotype: sources.serif, timesnewroman: sources.serif,
};

// The stock Big5 tables include five variants absent from the TW OpenType subsets.
// Keep the original lookup keys and draw their Taiwanese equivalents.
const variants = new Map([['隠', '隱'], ['爲', '為'], ['絶', '絕'], ['塡', '填'], ['黒', '黑']]);

function metricOffset(end, id) {
    return id < 256 ? HEADER + id * METRIC : end + 4 + (id - 256) * METRIC;
}

function inspect(font) {
    if (font.toString('ascii', 0, 4) !== 'MMF1') throw Error('Not an MMF1 font');
    const w = font.readUInt32LE(4), h = font.readUInt32LE(8), height = font.readFloatLE(16);
    const end = BITMAP + w * h, extra = font.readUInt32LE(end), lookup = end + 4 + extra * METRIC;
    const count = font.readUInt32LE(lookup);
    if (lookup + 4 + count * 4 !== font.length) throw Error('Unexpected MMF1 lookup table');
    const ids = new Map();
    for (let i = lookup + 4; i < font.length; i += 4) {
        const id = font.readUInt16LE(i + 2);
        if (id >= extra + 256) throw Error('Invalid original glyph index');
        ids.set(font.readUInt16LE(i), id);
    }
    if (ids.size !== count || new Set(ids.values()).size !== count) throw Error('Duplicate MMF1 mapping');
    const metric = id => metricOffset(end, id);
    const middle = ids.get(0x4e2d);
    if (middle === undefined) throw Error('Missing native reference character');
    const em = font.readFloatLE(metric(middle) + 20);
    if (![height, em].every(n => Number.isInteger(n) && n > 0 && n < 128)) throw Error('Unsupported glyph dimensions');
    return { w, h, height, em, end, extra, lookup, count, ids, metric };
}

function planFont(name, info, wanted) {
    const [, family, file] = name.split('/');
    const source = families[family];
    if (!source) throw Error(`No Source Han mapping for ${name}`);
    const ids = new Map(info.ids);
    let slots = 256 + info.extra;
    for (const cp of wanted) {
        if (!ids.has(cp)) ids.set(cp, slots++);
    }
    if (slots > 65536) throw Error(`Too many glyphs in ${name}`);
    const { em, height } = info;
    const sheet = {
        id: family + '-' + path.basename(file, '.mmf'),
        font: path.join(__dirname, 'FontSource', source.path),
        em, height, columns: 32, stride: Math.ceil(em * 1.6) + 2,
        codes: Array.from(ids.keys(), cp => variants.get(String.fromCharCode(cp))?.charCodeAt(0) ?? cp),
    };
    return { name, ids, slots, sheet };
}

// Pack equal-height glyphs into a power-of-two texture with a transparent
// border on every side of each cell for bilinear sampling.
function layout(metrics, height) {
    const count = metrics.length / 2;
    let cellWidth = 0;
    for (let i = 0; i < metrics.length; i += 2) cellWidth = Math.max(cellWidth, metrics[i] + 2);
    const cellHeight = height + 2;
    let best;
    for (let w = 1; w <= 4096; w *= 2) {
        const columns = Math.floor(w / cellWidth);
        if (!columns) continue;
        const rows = Math.ceil(count / columns);
        const h = 2 ** Math.ceil(Math.log2(rows * cellHeight));
        if (h > 4096) continue;
        if (!best || w * h < best.w * best.h ||
            (w * h === best.w * best.h && Math.max(w, h) < Math.max(best.w, best.h))) {
            best = { w, h, columns, cellWidth, cellHeight };
        }
    }
    if (!best) throw Error(`Cannot fit ${count} glyphs in a 4096px atlas`);
    return best;
}

function redraw(font, { name, ids, slots, sheet }, pixels, metrics) {
    const { height, stride, columns } = sheet;
    const pitch = stride * columns;
    if (metrics.length !== 2 * ids.size || pixels.length !== pitch * height * Math.ceil(ids.size / columns)) {
        throw Error(`Incomplete raster sheet: ${name}`);
    }
    const atlas = layout(metrics, height);
    const { w, h } = atlas;
    const end = BITMAP + w * h;
    const extra = slots - 256;
    const lookup = end + 4 + extra * METRIC;
    const result = Buffer.alloc(lookup + 4 + ids.size * 4);
    // Keep the game-specific header and line height. Both metric blocks and
    // the entire alpha texture are generated afresh, including the first 256 IDs.
    font.copy(result, 0, 0, HEADER);
    result.writeUInt32LE(w, 4);
    result.writeUInt32LE(h, 8);
    result.writeUInt32LE(extra, end);
    result.writeUInt32LE(ids.size, lookup);
    let i = 0;
    for (const [cp, id] of ids) {
        const width = metrics[2 * i], advance = metrics[2 * i + 1];
        if (!width || width > stride || !advance) throw Error(`Invalid glyph metrics in ${name}`);
        const x = 1 + (i % atlas.columns) * atlas.cellWidth;
        const y = 1 + Math.floor(i / atlas.columns) * atlas.cellHeight;
        const source = Math.floor(i / columns) * height * pitch + (i % columns) * stride;
        let visible = false;
        for (let dy = 0; dy < height; dy++) {
            const start = source + dy * pitch;
            const row = pixels.subarray(start, start + width);
            if (!visible && row.some(v => v > 0)) visible = true;
            row.copy(result, BITMAP + (y + dy) * w + x);
        }
        if (!visible && !/\s/u.test(String.fromCharCode(cp))) {
            throw Error(`Blank raster for U+${cp.toString(16)} in ${name}`);
        }
        const at = metricOffset(end, id);
        result.writeFloatLE(x / w, at);
        result.writeFloatLE(y / h, at + 4);
        result.writeFloatLE((x + width) / w, at + 8);
        result.writeFloatLE((y + height) / h, at + 12);
        result.writeUInt32LE(1, at + 16);
        result.writeFloatLE(advance, at + 20);
        result.writeUInt16LE(cp, lookup + 4 + 4 * i);
        result.writeUInt16LE(id, lookup + 6 + 4 * i);
        i++;
    }
    return result;
}

function build() {
    if (process.argv.length !== 2) throw Error('Usage: node Build-Fonts.cjs (build only; never installs)');
    const out = path.join(__dirname, 'Build', 'zh-TW', 'Data');
    const locales = readEntries(fs.readFileSync(path.join(out,'locale.lfm')));
    const lcl = locales.get('zh_tw.lcl'), stock = locales.get('default.lcl');
    if (!lcl || !stock) throw Error('First build the zh_tw locale with Build-Locale.cjs');
    const lines = lcl.toString('latin1').split(/\r?\n/), original = stock.toString('latin1').split(/\r?\n/);
    const wanted = new Set(), utf8 = new TextDecoder('utf-8', { fatal: true });
    if (lines.length < original.length || lines.pop() !== '' || lines.length % 4) throw Error('Invalid built locale');
    for (let i = 0; i < lines.length; i += 4) {
        if (i < original.length - 1 && (lines[i] !== original[i] || lines[i+1] !== original[i+1])) {
            throw Error(`Stock locale key mismatch at line ${i+1}`);
        }
        if (lines[i] === 'filename' || !lines[i+2] || lines[i+2] === original[i+2]) continue;
        const display = utf8.decode(Buffer.from(lines[i+2], 'latin1'))
            .replace(/&#(\d+);/g, (_, cp) => String.fromCodePoint(Number(cp)));
        for (const ch of display) {
            const cp = ch.codePointAt(0);
            if (cp > 0xffff) throw Error(`Non-BMP character at locale line ${i+3}`);
            if (cp > 32) wanted.add(cp);
        }
    }
    if (!wanted.size) throw Error('No translated display characters in built locale');
    const root = path.join(__dirname, '..', 'Data', 'fonts.lfm');
    const archive = fs.readFileSync(root);
    const target = path.join(out, 'fonts.lfm');
    if (archive[4] !== 0) throw Error('Expected the stock, plain-index font archive');
    const entries = readEntries(archive);
    const plans = [];
    // Include all printable ASCII for runtime text such as player names and console input.
    const codes = new Set([...wanted].sort((a, b) => a - b));
    for (let cp = 32; cp <= 126; cp++) codes.add(cp);
    for (const [name, font] of entries) {
        if (name.startsWith('chinesebig5/')) plans.push(planFont(name, inspect(font), codes));
    }
    if (plans.length !== 18) throw Error('Unexpected set of Chinese fonts');
    const sourceDir = path.join(__dirname, 'FontSource');
    for (const source of Object.values(sources)) {
        const bytes = fs.readFileSync(path.join(sourceDir, source.path));
        if (createHash('sha256').update(bytes).digest('hex') !== source.hash) {
            throw Error(`Unexpected rasterization source font: ${source.path}`);
        }
    }
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gangland-zh-glyphs-'));
    try {
        const batch = plans.map(plan => plan.sheet);
        fs.writeFileSync(path.join(work, 'plan.json'), JSON.stringify({ groups: batch }));
        const ps = spawnSync('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-STA', '-File', path.join(__dirname, 'Rasterize-Glyphs.ps1'), '-Work', work,
        ], { stdio: 'inherit' });
        if (ps.error) throw ps.error;
        if (ps.status !== 0) throw Error(`Font rasterizer failed (${ps.status})`);
        for (const plan of plans) {
            const base = path.join(work, plan.sheet.id);
            const pixels = fs.readFileSync(base + '.pixels');
            const metrics = fs.readFileSync(base + '.metrics');
            entries.set(plan.name, redraw(entries.get(plan.name), plan, pixels, metrics));
        }
    } finally {
        for (const file of fs.readdirSync(work)) fs.unlinkSync(path.join(work, file));
        fs.rmdirSync(work);
    }

    // Same members, order and stock plain index. Only member lengths can change.
    const head = Buffer.from(archive.subarray(0, archive.readUInt32BE(0)));
    let at = 7;
    for (const [name, bytes] of entries) {
        const end = head.indexOf(0, at);
        if (head.toString('latin1', at, end) !== name) throw Error('Font index order mismatch');
        head.writeUInt32BE(bytes.length, end + 1);
        at = end + 5;
    }
    if (at !== head.length) throw Error('Invalid final font index');
    const packed = Buffer.concat([head, ...entries.values()]);
    const check = readEntries(packed);
    for (const { name, ids } of plans) {
        const actual = inspect(check.get(name));
        for (const [cp, id] of ids) {
            if (actual.ids.get(cp) !== id) throw Error(`U+${cp.toString(16)} mapping mismatch in ${name}`);
        }
    }
    const licenses = ['Source Han Sans', 'Source Han Serif'].map(family =>
        family + '\n\n' + fs.readFileSync(path.join(sourceDir, family, 'LICENSE.txt'), 'utf8'));
    fs.writeFileSync(path.join(out, '..', 'FONT-LICENSE.txt'), licenses.join('\n\n'));
    const temp = path.join(out, randomUUID() + '.tmp');
    fs.writeFileSync(temp, packed, { flag: 'wx' });
    try { fs.renameSync(temp, target); } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
    console.log(`Built ${target}: redrew ${plans.length} fonts with Source Han and verified ${wanted.size} locale characters in each.`);
}

if (require.main === module) build();
module.exports = { inspect, planFont, redraw };
