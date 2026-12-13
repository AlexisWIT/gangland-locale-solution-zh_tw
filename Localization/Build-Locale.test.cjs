'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compileLocale } = require('./Build-Locale.cjs');
const { decodeEnglish, packLocale, readEntries } = require('./Lfm.cjs');
const { readReferences, supplementLocale } = require('./Runtime-Locale.cjs');
const { captions, renderCaptions } = require('./UI-Captions.cjs');
const fs = require('node:fs');
const path = require('node:path');

test('locale index supports binary lookup of settings, catalogues and mixed-in UI textures', () => {
    // The builder adds the three text files first. The client searches the
    // index by filename, whereas readEntries walks the entire archive.
    const names = [
        'default.lcl', 'settings.ini', 'zh_tw.lcl', 'loading_tw.png', 'intro_tw.png',
        'win_tw.png', 'lose_tw.png', 'family_tw.png', 'extort_tw.png', 'takeover_tw.png',
        'adtakeover_tw.png', 'retakeover_tw.png', 'alreadyextorted_tw.png', 'notpossibleextort_tw.png',
    ];
    const members = new Map(names.map(name => [name, Buffer.from('contents of ' + name)]));
    const index = [...readEntries(packLocale(members))];
    function find(name) {
        let lo = 0, hi = index.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (index[mid][0] === name) return index[mid][1];
            if (index[mid][0] < name) lo = mid + 1;
            else hi = mid;
        }
    }
    for (const [name, bytes] of members) assert.deepEqual(find(name), bytes, name);
});

test('preserves legacy lookup bytes, existing overrides and asset paths alongside UTF-8', () => {
    const raw = Buffer.from('menu\r\nIt\x92s %s\r\n\r\n\r\nmenu\r\nAlt\r\nOther\r\n\r\nmenu\r\nBack\r\n\r\n\r\nfilename\r\nicon.png\r\n\r\n\r\n', 'latin1');
    const zh = '玩家：%s';
    const rows = [{ source: 'Alt', zh: '' }, { source: 'Back', zh: '' }, { source: 'It\u2019s %s', zh }];
    const { content, counts } = compileLocale(raw, new Map([['menu', rows]]));
    const expectation = Buffer.concat([
        Buffer.from('menu\r\nIt\x92s %s\r\n', 'latin1'), Buffer.from(zh, 'utf8'),
        Buffer.from('\r\n\r\nmenu\r\nAlt\r\nOther\r\n\r\nmenu\r\nBack\r\n\r\n\r\nfilename\r\nicon.png\r\n\r\n\r\n'),
    ]);
    assert.deepEqual(content, expectation);
    assert.equal(counts.get('menu'), 1);
    const members = new Map([['default.lcl', raw], ['zh_tw.lcl', content]]);
    assert.deepEqual(readEntries(packLocale(members)), members);
});

test('rejects broken formatting, shifted lookup keys and multiline records', () => {
    const raw = Buffer.from('ui\n[F1] %s: %1 ($%d)\n\n\n');
    const source = '[F1] %s: %1 ($%d)';
    const compile = row => compileLocale(raw, new Map([['ui', [row]]]));
    for (const zh of ['%s %1 $%d', '[F1] %d %1 $%s', '[F1] %s $%d']) {
        assert.throws(() => compile({ source, zh }), /Placeholder or shortcut/);
    }
    assert.throws(() => compile({ source: 'wrong', zh: '' }), /Missing worksheet key/);
    assert.throws(() => compile({ source, zh: '\n' + source }), /one line/);
});

test('encodes splash and dialogue breaks without altering lookup keys or placeholders', () => {
    const source = 'Offer:\\n\\n%1\\nPrice: %2';
    const zh = '交易：\\n\\n%1\\n價格：%2';
    const records = ['splashscreen', 'internationaldialog'];
    const raw = Buffer.from(records.map(g => `${g}\n${source}\n\n\n`).join(''), 'ascii');
    const catalogs = new Map(records.map(g => [g, [{source, zh}]]));
    const { content } = compileLocale(raw, catalogs);
    for (const [i,g] of records.entries()) {
        assert.deepEqual(content.toString('utf8').split('\n').slice(i*4,i*4+4),
            [g, source, '交易：&#10;&#10;%1&#10;價格：%2', '']);
    }
    catalogs.get('internationaldialog')[0].zh = zh.replace('\\n', '');
    assert.throws(() => compileLocale(raw, catalogs), /Placeholder or shortcut/);
});

test('keeps UTF-8 bytes out of the numbered argument scanner without adding spaces', () => {
    const source = "YOU'VE GOT $%1!";
    const zh = '你獲得了 $%1！';
    const original = Buffer.from('onscreenmessage\n' + source + '\n\n\n');
    const { content } = compileLocale(original, new Map([['onscreenmessage', [{ source, zh }]]]));
    const message = content.toString('utf8').split('\n')[2];
    assert.equal(message, '你獲得了 $%1&#65281;');
    assert.equal(message.replace('%1', '15522').replace(/&#(\d+);/g, (_, cp) => String.fromCodePoint(+cp)),
        '你獲得了 $15522！');
});

test('blank captions retain the original textures and invalid captions are rejected', () => {
    const rows = captions.map(source => ({ source, zh: '' }));
    assert.deepEqual(renderCaptions(rows), { filenames: new Map(), images: new Map() });
    rows[0].zh = 'a\nb';
    assert.throws(() => renderCaptions(rows), /Invalid UI caption/);
    rows[0] = rows[1];
    assert.throws(() => renderCaptions(rows), /Invalid UI caption/);
});

test('compiles exact INI keys once and preserves the pause menu heading delimiter', () => {
    const stock = Buffer.from('hint\r\nAmmo:  Reload!\r\n\r\n\r\n');
    const hints = Buffer.from('[Hints]\r\n1 = Ammo: Reload!\r\n2 = Ammo:  Reload!\r\n[Other]\r\n3 = Ignore');
    const references = {
        text: new Map([
            ['hints/beginnerhints.ini', hints],
            ['speech/32.ini', Buffer.from('[Mob]\nText1 = It\x92s me...\nText2 = ', 'latin1')],
            ['speech/descriptor.ini', Buffer.from('Text1 = STRING')],
        ]),
        maps: new Map([
            ['challenge/bomber/hints.ini', hints],
            ['challenge/bomber/bomber.ini', Buffer.from('[Startup]\nSplashHeadline = New!\nSplashImage = path')],
        ]),
    };
    const base = supplementLocale(stock, references);
    const rows = [{ source: 'Ammo:  Reload!', zh: '彈藥：裝彈！' }, { source: 'Ammo: Reload!', zh: '彈藥: 裝彈！' }];
    const catalogs = new Map([
        ['hint', rows], ['ingametalk', [{ source: 'It’s me...', zh: '是我……' }]],
        ['splashscreen', [{ source: 'New!', zh: '任務：出發！' }]],
    ]);
    const { content } = compileLocale(base, catalogs);
    assert.deepEqual(content, Buffer.concat([
        Buffer.from('hint\r\nAmmo:  Reload!\r\n彈藥: 裝彈！\r\n\r\nhint\r\nAmmo: Reload!\r\n彈藥: 裝彈！\r\n\r\n'),
        Buffer.from('ingametalk\r\nIt\x92s me...\r\n', 'latin1'),
        Buffer.from('是我……\r\n\r\nsplashscreen\r\nNew!\r\n任務：出發！\r\n\r\n'),
    ]));
    rows[0].zh = '裝彈！';
    assert.throws(() => compileLocale(base, catalogs), /Missing hint heading or body/);
});

const gameData = path.join(__dirname, '..', 'Data');
test('the client menus and exact Lua message variants survive extraction and compilation', {
    skip: ['text', 'maps', 'lua'].some(name => !fs.existsSync(path.join(gameData, name + '.lfm'))),
}, () => {
    const refs = readReferences(gameData);
    const stock = fs.readFileSync(path.join(__dirname, 'Translation', 'Reference', 'locale', 'default.lcl'));
    const raw = supplementLocale(stock, refs);
    assert.deepEqual(supplementLocale(raw, refs), raw);
    assert.ok(refs.script.some(([cat, key]) => cat === 'splashscreen' && key.includes('\\n\\n')));
    assert.ok(refs.script.every(([, key]) => !/[\r\n]/.test(key)));
    const lines = raw.toString('latin1').split(/\r?\n/);
    const keys = new Map();
    for (let i = 0; i < lines.length - 1; i += 4) {
        const [category, source] = lines.slice(i, i + 2);
        if (category === 'filename') continue;
        if (!keys.has(category)) keys.set(category, []);
        keys.get(category).push({ source: decodeEnglish(source), zh: '' });
    }
    const pairs = [
        ['preplayui', 'CAMPAIGN'], ['preplayui', 'SKIRMISH'], ['preplayui', 'Normal Computer'],
        ['preplayui', 'GAME EXPERIENCE MAY CHANGE DURING ONLINE PLAY'],
        ['splashscreen', 'So far so good...'], ['bossname', 'Xzavier Fernand\xe9z'],
        ['npcbossdialog', 'Kill those dirty cops now!'], ['npcbossdialog', 'Restaurant'],
        ['onscreenmessage', 'YOU COULD NOT RECIEVE A %1! MISSION CANCELLED!'],
        ['onscreenmessage', '%s was killed by %s!'], ['internationaldialog', 'The Triads'],
        ['missionshortdescription', 'Go extort the nearby %1'], ['mapdescription', 'Multiplayer'],
        ['charactertype', 'Goon'], ['weapontype', 'Med kit'],
    ];
    for (const [category, source] of [...refs.script, ...pairs]) {
        assert.ok(keys.get(category)?.some(row => row.source === decodeEnglish(source)), category + ' / ' + source);
    }
    const { content } = compileLocale(raw, keys);
    assert.deepEqual(content, raw);
});

test('localized captions cover the 11 stock filename slots with matching PNG formats', {
    skip: process.platform !== 'win32' || !fs.existsSync(path.join(gameData, 'user_interface.lfm')),
}, () => {
    const { filenames, images } = renderCaptions(captions.map(source => ({ source, zh: '測試' })));
    const stock = fs.readFileSync(path.join(__dirname, 'Translation', 'Reference', 'locale', 'default.lcl'));
    const original = readEntries(fs.readFileSync(path.join(gameData, 'user_interface.lfm')),
        name => [...filenames.keys()].some(s => s.toLowerCase() === 'data/user_interface/' + name));
    const slots = stock.toString('latin1').split(/\r?\n/).filter((_, i, lines) => i % 4 === 1 && lines[i-1] === 'filename');
    assert.equal(slots.length, 11);
    assert.deepEqual(new Set(filenames.keys()), new Set(slots));
    const lcl = Buffer.from(slots.map(s => 'filename\n' + s + '\n\n\n').join(''));
    const { content } = compileLocale(lcl, new Map(), filenames);
    const archive = readEntries(packLocale(new Map([['zh_tw.lcl', content], ...images])));
    const lines = archive.get('zh_tw.lcl').toString('ascii').split('\n');
    for (let i = 0; i < slots.length; i++) {
        const source = original.get(slots[i].slice('data/user_interface/'.length).toLowerCase());
        const target = lines[4 * i + 2];
        assert.ok(target.startsWith('data/locale/'));
        const png = archive.get(target.slice('data/locale/'.length));
        assert.deepEqual(png.subarray(16, 26), source.subarray(16, 26), slots[i]);
    }
});

test('campaign dialog uses the engine categories and the original autosave title bytes', {
    skip: ['text', 'maps', 'lua'].some(name => !fs.existsSync(path.join(gameData, name + '.lfm'))),
}, () => {
    const { campaign } = readReferences(gameData);
    const catalog = category => require('./Translation/Catalog/' + category + '.json');
    const titles = campaign.filter(([category]) => category === 'savepoint').map(([, key]) => key);
    assert.deepEqual(new Set(titles), new Set(catalog('savepoint').map(row => row.source)));
    for (const pair of [
        ['ingameui', 'Choose starting point:'], ['preplayui', 'BACK'], ['preplayui', 'START'],
        ['savepoint', 'Start from the beginning'], ['savepoint', 'Got the Bistro'],
        ['savepoint', 'First enemy kill!'], ['savepoint', 'Xzavier Fernand\xe9z must die!'],
    ]) {
        assert.ok(campaign.some(([category, key]) => category === pair[0] && key === pair[1]), pair.join(' / '));
    }
    assert.equal(new Set(titles).size, 58);
});
