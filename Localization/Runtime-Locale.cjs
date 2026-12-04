'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { readEntries } = require('./Lfm.cjs');
const { savepointTitles } = require('./Campaign-Savepoints.cjs');

function readReferences(data) {
    const read = (archive, include) => readEntries(fs.readFileSync(path.join(data, archive + '.lfm')), include);
    const text = read('text', name => /^(speech|hints|popups)\/.*\.ini$/i.test(name));
    const maps = read('maps', name => /\.ini$/i.test(name) || /^conquest\/.*\.luac$/i.test(name));
    const lua = read('lua', name => /^npcboss\/.*\.luac$/i.test(name));
    // Literal labels used by the GOG 1.4 SavegameDialog, in their lookup categories.
    const campaign = [
        ['ingameui', 'Choose starting point:'],
        ['preplayui', 'BACK'], ['preplayui', 'START'],
        ['savepoint', 'Start from the beginning'],
    ];
    const autosave = Buffer.from('autosave\0');
    function collectTitles(name, bytes) {
        if (!bytes.includes(autosave)) return;
        for (const title of savepointTitles(bytes, name)) campaign.push(['savepoint', title]);
    }
    for (const [name, bytes] of maps) {
        if (name.endsWith('.luac')) {
            collectTitles(name, bytes);
            maps.delete(name);
        } else if (!/\/hints\.ini$/i.test(name) && !/^Splash(?:Text|Headline)\s*=/im.test(bytes.toString('latin1'))) {
            maps.delete(name);
        }
    }
    for (const [name, bytes] of lua) collectTitles(name, bytes);
    return { text, maps, campaign };
}

// INI values are English lookup keys. Carry their original bytes into the LCL.
function supplementLocale(original, { text, maps, campaign = [] }) {
    const raw = original.toString('latin1');
    const eol = raw.includes('\r\n') ? '\r\n' : '\n';
    const lines = raw.split(eol);
    if (lines.pop() !== '' || lines.length % 4) throw Error('Invalid original locale record layout');
    const seen = new Set();
    const extra = [];
    for (let i = 0; i < lines.length; i += 4) seen.add(lines[i] + '\0' + lines[i + 1]);

    function add(category, value) {
        const key = category + '\0' + value;
        if (!value || seen.has(key)) return;
        seen.add(key);
        extra.push(category, value, '', '');
    }
    function collect(bytes, category, field, requiredSection) {
        let section;
        for (const line of bytes.toString('latin1').split(/\r?\n/)) {
            const header = /^\s*\[([^\]]+)\]/.exec(line);
            if (header) section = header[1].toLowerCase();
            if (requiredSection && section !== requiredSection) continue;
            const match = field.exec(line);
            if (!match) continue;
            const value = match[1].replace(/^[ \t]+|[ \t]+$/g, '');
            add(category, value);
        }
    }

    for (const [name, bytes] of text) {
        if (/^hints\//i.test(name)) collect(bytes, 'hint', /^\s*\d+\s*=(.*)$/, 'hints');
        if (/^speech\/\d+\.ini$/i.test(name)) collect(bytes, 'ingametalk', /^\s*Text\d+\s*=(.*)$/i);
    }
    for (const [name, bytes] of maps) {
        if (/\/hints\.ini$/i.test(name)) collect(bytes, 'hint', /^\s*\d+\s*=(.*)$/, 'hints');
        else collect(bytes, 'splashscreen', /^\s*Splash(?:Text|Headline)\s*=(.*)$/i, 'startup');
    }
    for (const [category, value] of campaign) add(category, value);
    return extra.length ? Buffer.concat([original, Buffer.from(extra.join(eol) + eol, 'latin1')]) : original;
}

module.exports = { readReferences, supplementLocale };
