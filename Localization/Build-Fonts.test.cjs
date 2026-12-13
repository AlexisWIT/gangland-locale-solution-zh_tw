'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { inspect, planFont, redraw } = require('./Build-Fonts.cjs');
const { readEntries } = require('./Lfm.cjs');

const bitmap = 20 + 256 * 24;

const builtFonts = path.join(__dirname, 'Build', 'zh-TW', 'Data', 'fonts.lfm');
test('skirmish slot labels fit without byte truncation in the lobby', {
    skip: !fs.existsSync(builtFonts),
}, () => {
    // PrePlayMenu uses Impact 17. Row creation allows 65 px, updates only 60.
    const name = 'chinesebig5/impact/17.mmf';
    const font = readEntries(fs.readFileSync(builtFonts), key => key === name).get(name);
    const { ids, metric } = inspect(font);
    const rows = require('./Translation/Catalog/preplayui.json');
    for (const key of ['PLAYER', 'NO CPU', 'CPU-weak', 'CPU-local', 'CPU-normal', 'CPU-hard']) {
        const label = rows.find(row => row.source === key)?.zh;
        assert.ok(label, key);
        let width = 0;
        for (const ch of label) {
            const id = ids.get(ch.codePointAt(0));
            assert.notEqual(id, undefined, `Missing glyph in ${key}: ${ch}`);
            width += font.readFloatLE(metric(id) + 20);
        }
        assert.ok(width <= 60, `${key} "${label}" is ${width} px wide, maximum 60 px`);
    }
});

test('all six families use the requested faces even at matching sizes', () => {
    const expected = {
        arial: 'SourceHanSansTW-Regular.otf',
        verdana: 'SourceHanSansTW-Regular.otf',
        impact: 'SourceHanSansTW-Bold.otf',
        terminalbold: 'SourceHanSansTW-Bold.otf',
        palatinolinotype: 'SourceHanSerifTW-Regular.otf',
        timesnewroman: 'SourceHanSerifTW-Regular.otf',
    };
    const info = { height: 14, em: 12, extra: 0, ids: new Map([[0x9ed2, 1]]) };
    for (const [family, file] of Object.entries(expected)) {
        const { sheet, ids } = planFont(`chinesebig5/${family}/14.mmf`, info, [0x4e2d]);
        assert.equal(path.basename(sheet.font), file);
        assert.equal(ids.get(0x9ed2), 1); // 黒 retains its lookup key and uses the TW form 黑.
        assert.deepEqual(sheet.codes, [0x9ed1, 0x4e2d]);
    }
    assert.throws(() => planFont('chinesebig5/unknown/14.mmf', info, []), /No Source Han mapping/);
});

test('redraws mapped glyphs in both MMF metric blocks and adds new characters', () => {
    const end = bitmap + 16;
    const font = Buffer.alloc(end + 4 + 24 + 4 + 8);
    font.write('MMF1');
    font.writeUInt32LE(4, 4);
    font.writeUInt32LE(4, 8);
    font.writeFloatLE(2, 16);
    font.fill(192, bitmap, end);
    font.writeUInt32LE(1, end);
    font.writeFloatLE(2, end + 4 + 20);
    const lookup = end + 4 + 24;
    font.writeUInt32LE(2, lookup);
    font.writeUInt16LE(0x41, lookup + 4);
    font.writeUInt16LE(1, lookup + 6);
    font.writeUInt16LE(0x4e2d, lookup + 8);
    font.writeUInt16LE(256, lookup + 10);

    const plan = planFont('chinesebig5/arial/14.mmf', inspect(font), [0x41, 0x6848, 32]);
    assert.deepEqual(plan.sheet.codes, [0x41, 0x4e2d, 0x6848, 32]);
    plan.sheet.columns = 2;
    plan.sheet.stride = 2;
    const pixels = Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 11, 12, 0, 0]);
    const metrics = Buffer.from([2, 1, 2, 2, 2, 2, 1, 1]);
    const result = redraw(font, plan, pixels, metrics);
    const f = inspect(result);
    assert.deepEqual([...f.ids], [[0x41, 1], [0x4e2d, 256], [0x6848, 257], [32, 258]]);
    function glyph(cp) {
        const pos = f.metric(f.ids.get(cp));
        const [left, top, right, bottom] = [0, 4, 8, 12].map((at, i) =>
            result.readFloatLE(pos + at) * (i % 2 ? f.h : f.w));
        const ink = [];
        for (let y = top; y < bottom; y++) {
            const row = bitmap + y * f.w;
            ink.push(...result.subarray(row + left, row + right));
        }
        return [result.readFloatLE(pos + 20), ink];
    }
    assert.deepEqual(glyph(0x41), [1, [1, 2, 5, 6]]);
    assert.deepEqual(glyph(0x4e2d), [2, [3, 4, 7, 8]]);
    assert.deepEqual(glyph(0x6848), [2, [9, 10, 11, 12]]);
    assert.deepEqual(glyph(32), [1, [0, 0]]);
    assert.ok(!result.subarray(bitmap, f.end).includes(192));
    assert.throws(() => redraw(font, plan, Buffer.alloc(16), metrics), /Blank raster/);
    assert.throws(() => redraw(font, plan, pixels.subarray(1), metrics), /Incomplete raster sheet/);
});
