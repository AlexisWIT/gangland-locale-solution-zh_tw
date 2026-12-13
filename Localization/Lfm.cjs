'use strict';

// LFM format reference: github.com/developkiko/gangland-docs/blob/main/tools/lfm-decrypt.mjs
function mask(bytes, key) {
    let state = Math.imul(key, 4097) - 0x6f0b34d9;
    const multiplier = Math.imul(key, 65537) + 0x4d3b1949;
    const increment = key ^ (key << 8) ^ 0xe08ada15;
    const aligned = bytes.length - bytes.length % 4;
    for (let i = 0; i < aligned; i += 4) {
        for (let j = 0; j < 4; j++) bytes[i + j] ^= state >>> (4 + 6 * j);
        state = (Math.imul(state, multiplier) + increment) | 0;
    }
    for (let i = aligned; i < bytes.length; i++) bytes[i] ^= state;
}

function readEntries(bytes, include = () => true) {
    const end = bytes.readUInt32BE(0);
    const flags = bytes[4];
    if (end < 7 || end > bytes.length || (flags & ~7)) throw Error('Unrecognized LFM header');
    const index = Buffer.from(bytes.subarray(5, 5 + end));
    if (flags & 4) mask(index, end + 0xe6c2cf);
    let cursor = 2;
    let offset = end;
    const entries = new Map();
    for (let i = 0; i < index.readUInt16BE(0); i++) {
        const zero = index.indexOf(0, cursor);
        const next = zero + 5 + Number(Boolean(flags & 2));
        if (zero <= cursor || next > end - 5) throw Error(`Invalid LFM index entry ${i}`);
        const name = index.toString('latin1', cursor, zero);
        const size = index.readUInt32BE(zero + 1);
        const entryFlags = flags & 2 ? index[zero + 5] : 0;
        if (offset + size > bytes.length) throw Error(`Invalid size for ${name}`);
        if (include(name)) {
            if (entries.has(name)) throw Error(`Duplicate LFM entry: ${name}`);
            const content = Buffer.from(bytes.subarray(offset, offset + size));
            if (entryFlags & 1) mask(content, offset + 7 * size);
            entries.set(name, content);
        }
        cursor = next;
        offset += size;
    }
    if (cursor !== end - 5 || offset !== bytes.length) throw Error('LFM length mismatch');
    return entries;
}

function packLocale(entries) {
    // The client looks up files in byte-sorted order. These names are ASCII.
    // Write payloads in the same order because their offsets are implicit.
    const names = [...entries.keys()].sort();
    const end = 7 + names.reduce((sum, name) => sum + name.length + 6, 0);
    // The mask is computed over 'end' bytes, although only end - 5 belong to the index.
    const index = Buffer.alloc(end);
    index.writeUInt16BE(entries.size);
    let cursor = 2;
    let offset = end;
    const payloads = [];
    for (const name of names) {
        if (!/^[a-z0-9_]+\.(ini|lcl|png)$/.test(name)) throw Error(`Invalid locale member: ${name}`);
        const content = entries.get(name);
        cursor += index.write(name, cursor, 'ascii') + 1;
        index.writeUInt32BE(content.length, cursor);
        index[cursor + 4] = 1;
        cursor += 5;
        const payload = Buffer.from(content);
        mask(payload, offset + 7 * payload.length);
        payloads.push(payload);
        offset += payload.length;
    }
    mask(index, end + 0xe6c2cf);
    const header = Buffer.alloc(5);
    header.writeUInt32BE(end);
    header[4] = 6;
    return Buffer.concat([header, index.subarray(0, end - 5), ...payloads]);
}

// Some Windows Node builds alias the WHATWG Windows-1252 decoder to Latin-1.
function decodeEnglish(rawLatin1) {
    const c1 = '\u20ac\x81\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\x8d\u017d\x8f'
        + '\x90\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\x9d\u017e\u0178';
    return rawLatin1.replace(/[\x80-\x9f]/g, c => c1[c.charCodeAt(0) - 128]);
}

module.exports = { readEntries, packLocale, decodeEnglish };
