'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compileLocale } = require('./Build-Locale.cjs');
const { packLocale, readEntries } = require('./Lfm.cjs');
const { readReferences, supplementLocale } = require('./Runtime-Locale.cjs');
const fs = require('node:fs');
const path = require('node:path');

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
