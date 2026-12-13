// Run with Node.js. This exports a new workspace; it does not install a translation.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readEntries, decodeEnglish } = require('./Lfm.cjs');
const { readReferences, supplementLocale } = require('./Runtime-Locale.cjs');
const { captions } = require('./UI-Captions.cjs');

const data = path.join(__dirname, '..', 'Data');
if (process.argv.length > 3) throw Error('Usage: node Export-TranslationSources.cjs [new-output-directory]');
const output = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, 'Translation');
const files = new Map();

function collect(archive, entries) {
    for (const [name, content] of entries) {
        if (!name.split('/').every(part => /^[a-z0-9_-]+(?:\.[a-z0-9_-]+)*$/i.test(part)
            && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))) {
            throw Error(`Unexpected path in ${archive}: ${name}`);
        }
        files.set(path.join('Reference', archive, name), content);
    }
}

if (fs.existsSync(output)) throw Error(`Refusing to overwrite an existing translation workspace: ${output}`);
const localeFiles = readEntries(fs.readFileSync(path.join(data, 'locale.lfm')),
    name => ['default.lcl', 'settings.ini'].includes(name));
// A previous installation still carries the original English catalogue.
// Export its matching selection so a fresh worksheet set can be built again.
const settings = localeFiles.get('settings.ini')?.toString('latin1');
if (/^\[Startup\]\r?\nLocale=zh_tw\s*$/.test(settings)) {
    localeFiles.set('settings.ini', Buffer.from(settings.replace('Locale=zh_tw', 'Locale=default'), 'latin1'));
}
collect('locale', localeFiles);
const references = readReferences(data);
collect('text', references.text);
collect('maps', references.maps);

const locale = files.get(path.join('Reference', 'locale', 'default.lcl'));
if (!locale) throw Error('Missing default locale catalogue');
const lines = decodeEnglish(supplementLocale(locale, references).toString('latin1')).split(/\r?\n/);
if (lines.at(-1) === '') lines.pop();
if (lines.length % 4 !== 0) throw Error('Unexpected locale record length');

const groups = new Map();
for (let i = 0; i < lines.length; i += 4) {
    const [category, source, originalOverride, separator] = lines.slice(i, i + 4);
    if (!/^[a-z]+$/.test(category) || !source || separator !== '') {
        throw Error(`Unexpected locale record at line ${i + 1}`);
    }
    if (category === 'filename') continue; // Asset paths are not prose.
    if (!groups.has(category)) groups.set(category, []);
    const record = { source, zh: '' };
    if (originalOverride) record.originalOverride = originalOverride;
    groups.get(category).push(record);
}
groups.set('captions', captions.map(source => ({ source, zh: '' })));
for (const [category, records] of groups) {
    files.set(path.join('Catalog', `${category}.json`), JSON.stringify(records, null, 2) + '\n');
}

fs.mkdirSync(output);
for (const [relative, content] of files) {
    const target = path.join(output, relative);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content, { flag: 'wx' });
}
console.log(`Exported ${groups.size} UTF-8 worksheets and ${files.size - groups.size} reference files to ${output}`);
