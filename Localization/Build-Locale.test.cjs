'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { compileLocale } = require('./Build-Locale.cjs');
const { packLocale, readEntries } = require('./Lfm.cjs');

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
