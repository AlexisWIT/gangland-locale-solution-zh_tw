'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { inspect, extend } = require('./Build-Fonts.cjs');

test('adding a glyph preserves native pixel rectangles and advances across a texture resize', () => {
    const bitmap = 20 + 256*24, end = bitmap + 16;
    const b = Buffer.alloc(end + 12);
    b.write('MMF1'); b.writeUInt32LE(4,4); b.writeUInt32LE(4,8); b.writeFloatLE(2,16);
    const at = 20 + 24;
    b.writeFloatLE(0.5, at+4); b.writeFloatLE(0.5, at+8); b.writeFloatLE(1, at+12);
    b.writeUInt32LE(1, at+16); b.writeFloatLE(2, at+20);
    b[bitmap+8] = 192; b[bitmap+12] = 255;
    b.writeUInt32LE(1,end+4); b.writeUInt16LE(0x4e2d,end+8); b.writeUInt16LE(1,end+10);
    const cp = 0x6848;
    const sheet = { indices:new Map([[cp,0]]), columns:1, stride:2,
        metrics:Buffer.from([2,2]), pixels:Buffer.from([0,31,255,0]) };
    const result = extend(b,inspect(b),[cp],sheet);
    const f = inspect(result);
    assert.ok(f.w*f.h > 16);
    function glyph(c) {
        const pos = f.metric(f.ids.get(c));
        const [x,y,right,bottom] = [0,4,8,12].map((at,i) => result.readFloatLE(pos+at)*(i%2 ? f.h:f.w));
        const ink = [];
        for (let row=y; row<bottom; row++) ink.push(...result.subarray(bitmap+row*f.w+x,bitmap+row*f.w+right));
        return [x,y,right-x,bottom-y,result.readFloatLE(pos+20),ink];
    }
    assert.deepEqual(glyph(0x4e2d),[0,2,2,2,2,[192,0,255,0]]);
    assert.deepEqual(glyph(cp).slice(2),[2,2,2,[0,31,255,0]]);
    assert.throws(() => extend(b,inspect(b),[cp],{...sheet,pixels:Buffer.alloc(4)}), /Blank raster/);
});
