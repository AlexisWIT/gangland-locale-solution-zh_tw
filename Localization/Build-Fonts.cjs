'use strict';
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const { readEntries } = require('./Lfm.cjs');

const HEADER = 20, METRIC = 24, BITMAP = HEADER + 256 * METRIC;
const u32 = n => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const sum = bytes => createHash('sha256').update(bytes).digest('hex');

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
    const metric = id => id < 256 ? HEADER + id * METRIC : end + 4 + (id - 256) * METRIC;
    const middle = ids.get(0x4e2d);
    if (middle === undefined) throw Error('Missing native reference character');
    const em = font.readFloatLE(metric(middle) + 20);
    if (![height, em].every(n => Number.isInteger(n) && n > 0 && n < 128)) throw Error('Unsupported glyph dimensions');
    return { w, h, height, em, end, extra, lookup, count, ids, metric };
}

function place(w, h, used, tileW, tileH, count) {
    let best;
    for (let W = w; W <= 4096; W *= 2) for (let H = h; H <= 4096; H *= 2) {
        const regions = [[w + 1, 1, W, used], [1, used + 1, W, H]];
        const cells = [];
        for (const [left, top, right, bottom] of regions) {
            for (let y = top; y + tileH < bottom && cells.length < count; y += tileH + 2) {
                for (let x = left; x + tileW < right && cells.length < count; x += tileW + 2) cells.push([x, y]);
            }
        }
        if (cells.length === count && (!best || W*H < best.W*best.H ||
            (W*H === best.W*best.H && Math.max(W,H) < Math.max(best.W,best.H)))) best = { W, H, cells };
    }
    if (!best) throw Error(`Cannot fit ${count} additional ${tileW}x${tileH} glyphs in a 4096px atlas`);
    return best;
}

function extend(font, info, needed, group) {
    if (!needed.length) return font;
    const { w, h, height, extra, metric, lookup, end, count } = info;
    const real = needed.map(cp => group.indices.get(cp));
    const widths = real.map(i => group.metrics[2*i]);
    let used = 0;
    for (let i = 0; i < extra + 256; i++) used = Math.max(used, Math.ceil(h * font.readFloatLE(metric(i) + 12)));
    const originalMap = font.subarray(BITMAP, end);
    for (let i = originalMap.length - 1; i >= used*w; i--) {
        if (originalMap[i]) { used = Math.floor(i/w) + 1; break; }
    }
    const { W, H, cells } = place(w, h, used, Math.max(...widths), height, needed.length);
    const alpha = Buffer.alloc(W * H);
    for (let y = 0; y < h; y++) originalMap.copy(alpha, y*W, y*w, (y+1)*w);
    const base = Buffer.from(font.subarray(0, BITMAP));
    const ext = Buffer.from(font.subarray(end + 4, lookup));
    base.writeUInt32LE(W, 4); base.writeUInt32LE(H, 8);
    for (let i = 0; i < extra + 256; i++) {
        const bytes = i < 256 ? base : ext, offset = i < 256 ? metric(i) : (i-256) * METRIC;
        for (let j = 0; j < 4; j++) {
            const at = offset + 4*j, ratio = j % 2 ? h/H : w/W;
            bytes.writeFloatLE(bytes.readFloatLE(at) * ratio, at);
        }
    }
    const metrics = Buffer.alloc(needed.length * METRIC), pairs = Buffer.alloc(4 * needed.length);
    for (let j = 0; j < needed.length; j++) {
        const cp = needed[j], i = real[j], width = widths[j];
        const [x,y] = cells[j], srcX = (i % group.columns) * group.stride, srcY = Math.floor(i/group.columns) * height;
        const pitch = group.columns * group.stride;
        let visible = false;
        for (let dy = 0; dy < height; dy++) {
            const row = group.pixels.subarray((srcY+dy)*pitch+srcX, (srcY+dy)*pitch+srcX+width);
            if (row.some(v => v > 0)) visible = true;
            row.copy(alpha, (y+dy)*W+x);
        }
        if (!visible && !/\s/u.test(String.fromCharCode(cp))) throw Error(`Blank raster for U+${cp.toString(16)}`);
        const at = METRIC*j;
        for (const [k,v] of [x/W,y/H,(x+width)/W,(y+height)/H].entries()) metrics.writeFloatLE(v, at+4*k);
        metrics.writeUInt32LE(1, at+16); metrics.writeFloatLE(group.metrics[2*i+1], at+20);
        pairs.writeUInt16LE(cp, 4*j); pairs.writeUInt16LE(256+extra+j, 4*j+2);
    }
    return Buffer.concat([base,alpha,u32(extra+needed.length),ext,metrics,u32(count+needed.length),font.subarray(lookup+4),pairs]);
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
        const display = utf8.decode(Buffer.from(lines[i+2], 'latin1')).replaceAll('&#10;', '\n');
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
    const entries = readEntries(archive), plans = [], groups = new Map();
    for (const [name, font] of entries) {
        if (!name.startsWith('chinesebig5/')) continue;
        const info = inspect(font), needed = [...wanted].filter(cp => !info.ids.has(cp)).sort((a,b) => a-b);
        const id = `${info.em}x${info.height}`;
        if (!groups.has(id)) groups.set(id, { id, em: info.em, height: info.height, columns: 32, stride: Math.ceil(info.em*1.6)+2, set: new Set() });
        for (const cp of needed) groups.get(id).set.add(cp);
        plans.push({ name, info, needed, id });
    }
    if (plans.length !== 18) throw Error('Unexpected set of Chinese fonts');
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gangland-zh-glyphs-')), scratch = [];
    try {
        const batch = [];
        for (const g of groups.values()) if (g.set.size) {
            const codes = [...g.set].sort((a,b) => a-b);
            g.indices = new Map(codes.map((cp,i) => [cp,i]));
            batch.push({ id:g.id, em:g.em, height:g.height, columns:g.columns, stride:g.stride, codes });
            scratch.push(g.id+'.pixels', g.id+'.metrics');
        }
        if (batch.length) {
            const font = path.join(__dirname, 'FontSource', 'SourceHanSansTW-Regular.otf');
            if (sum(fs.readFileSync(font)) !== '5034bc32aa64bc93ce673fe05752724bb31fc6757c6bc1d23e925052c54fd2ac') throw Error('Unexpected rasterization source font');
            scratch.push('plan.json');
            fs.writeFileSync(path.join(work,'plan.json'), JSON.stringify({groups:batch}));
            const ps = spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-STA','-File',path.join(__dirname,'Rasterize-Glyphs.ps1'),'-Work',work,'-Font',font],{stdio:'inherit'});
            if (ps.error) throw ps.error;
            if (ps.status !== 0) throw Error(`Font rasterizer failed (${ps.status})`);
            for (const g of groups.values()) if (g.set.size) {
                g.metrics=fs.readFileSync(path.join(work,g.id+'.metrics')); g.pixels=fs.readFileSync(path.join(work,g.id+'.pixels'));
                if (g.metrics.length!==2*g.set.size || g.pixels.length!==g.columns*g.stride*g.height*Math.ceil(g.set.size/g.columns)) throw Error(`Incomplete raster sheet: ${g.id}`);
            }
        }
        for (const {name,info,needed,id} of plans) entries.set(name, extend(entries.get(name),info,needed,groups.get(id)));
        // Same members, order and stock plain index. Only member lengths can change.
        const head = Buffer.from(archive.subarray(0,archive.readUInt32BE(0)));
        let at = 7;
        for (const [name, bytes] of entries) {
            const end=head.indexOf(0,at);
            if (head.toString('latin1',at,end)!==name) throw Error('Font index order mismatch');
            head.writeUInt32BE(bytes.length,end+1); at=end+5;
        }
        if (at!==head.length) throw Error('Invalid final font index');
        const packed=Buffer.concat([head,...entries.values()]), check=readEntries(packed);
        for (const {name} of plans) {
            const f=inspect(check.get(name));
            for (const cp of wanted) if (!f.ids.has(cp)) throw Error(`U+${cp.toString(16)} missing from ${name}`);
        }
        fs.copyFileSync(path.join(__dirname, 'FontSource', 'LICENSE.txt'), path.join(out, '..', 'FONT-LICENSE.txt'));
        const temp=path.join(out,randomUUID()+'.tmp');
        fs.writeFileSync(temp,packed,{flag:'wx'});
        try {fs.renameSync(temp,target);} finally {if(fs.existsSync(temp)) fs.unlinkSync(temp);}
        console.log(`Built ${target}: ${wanted.size} distinct display characters verified in each of ${plans.length} fonts. Live fonts unchanged.`);
    } finally {
        for (const name of scratch) {const f=path.join(work,name); if(fs.existsSync(f)) fs.unlinkSync(f);}
        fs.rmdirSync(work);
    }
}

if (require.main === module) build();
module.exports = { inspect, extend };
