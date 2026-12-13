'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { readEntries } = require('./Lfm.cjs');

// The game's filename category lets a locale supply its own captions. Use
// the original texture sizes and the same destination rectangles in the UI.
function card(source, lines, disabled = false) {
    const art = lines[0] === 'EXTORT' ? 'gun_and_bloodstained_money' : 'money_in_envelope';
    return {
        source: 'dialogs/Dialog_NPC_' + source + '.png', name: source.toLowerCase() + '_tw.png',
        kind: 'card', width: 256, height: 256, lines, disabled, art: art + '.png',
    };
}
const partner = ['TAKE OVER', 'MAKES YOU PARTNER', 'GIVES YOU 50 %'];
const assets = [
    { source: 'startup/gl-logo-loading.png', name: 'loading_tw.png', kind: 'loading', width: 512, height: 512,
        lines: ['LOADING'] },
    { source: 'startup/loaderpic.png', name: 'intro_tw.png', kind: 'intro', width: 512, height: 128,
        lines: ['FOUR BROTHERS HAVE COME TO AMERICA', 'THREE ARE HAVING THE TIME OF THEIR LIVES IN THE NEW WORLD',
            'THE FOURTH IS HERE TO KILL THEM'] },
    { source: 'winlose/winlarge.png', name: 'win_tw.png', kind: 'result', width: 512, height: 128,
        lines: ['YOU WIN!'] },
    { source: 'winlose/loselarge.png', name: 'lose_tw.png', kind: 'result', width: 512, height: 128,
        lines: ['YOU LOSE!'] },
    { source: 'winlose/familygone.png', name: 'family_tw.png', kind: 'family', width: 512, height: 64,
        lines: ['YOUR FAMILY IS GONE!'] },
    card('Extort', ['EXTORT', 'GIVES YOU 25 %']),
    card('TakeOver', partner),
    card('ADTakeOver', [...partner, 'LETS YOU BUY WEAPONS']),
    card('RETakeOver', ['TAKE OVER', 'LETS YOU FORTIFY THE BUILDING AND COVER THE STREET']),
    card('AlreadyExtorted', ['EXTORT', 'ALREADY EXTORTED!'], true),
    card('NotPossibleExtort', ['EXTORT', 'NOT POSSIBLE!'], true),
];
const captions = [...new Set(assets.flatMap(asset => asset.lines))];

function renderCaptions(rows) {
    if (!Array.isArray(rows) || rows.length !== captions.length) throw Error('Invalid captions worksheet');
    const text = new Map();
    for (const { source, zh } of rows) {
        if (!captions.includes(source) || text.has(source) || typeof zh !== 'string'
            || (zh && !zh.trim()) || /[\u0000-\u001f\u007f\ud800-\udfff]/.test(zh)) {
            throw Error('Invalid UI caption: ' + source);
        }
        text.set(source, zh);
    }
    const filenames = new Map(), images = new Map();
    const selected = assets.filter(asset => asset.lines.every(s => text.get(s)))
        .map(asset => ({ ...asset, lines: asset.lines.map(s => text.get(s)) }));
    if (!selected.length) return { filenames, images };
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gangland-zh-captions-'));
    try {
        // Use two of the game's save-dialog illustrations for the business buttons.
        const art = new Set(selected.map(asset => asset.art).filter(Boolean));
        if (art.size) {
            const ui = fs.readFileSync(path.join(__dirname, '..', 'Data', 'user_interface.lfm'));
            const prefix = 'savegamedialog/savegameimages/';
            const icons = readEntries(ui, name => name.startsWith(prefix) && art.has(name.slice(prefix.length)));
            for (const name of art) {
                if (!icons.has(prefix + name)) throw Error('Missing button illustration: ' + prefix + name);
                fs.writeFileSync(path.join(work, name), icons.get(prefix + name));
            }
        }
        fs.writeFileSync(path.join(work, 'captions.json'), JSON.stringify(selected));
        const ps = spawnSync('powershell.exe', [
            '-NoProfile', '-NonInteractive', '-STA', '-File', path.join(__dirname, 'Rasterize-Captions.ps1'), '-Work', work,
        ], { stdio: 'inherit' });
        if (ps.error) throw ps.error;
        if (ps.status !== 0) throw Error('Caption rasterizer failed: ' + ps.status);
        for (const { source, name, width, height, kind } of selected) {
            const png = fs.readFileSync(path.join(work, name));
            if (png.toString('hex', 0, 8) !== '89504e470d0a1a0a' || png.readUInt32BE(16) !== width
                || png.readUInt32BE(20) !== height || png[24] !== 8 || png[25] !== (kind === 'loading' ? 2 : 6)) {
                throw Error('Invalid caption texture: ' + name);
            }
            filenames.set('data/user_interface/' + source, 'data/locale/' + name);
            images.set(name, png);
        }
    } finally {
        for (const file of fs.readdirSync(work)) fs.unlinkSync(path.join(work, file));
        fs.rmdirSync(work);
    }
    return { filenames, images };
}

module.exports = { captions, renderCaptions };
