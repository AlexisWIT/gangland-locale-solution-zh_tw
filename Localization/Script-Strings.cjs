'use strict';

// Windows Lua 5.0 chunk layout and instructions: lua.org/source/5.0/{lundump.c,lopcodes.h}.html
// Walk each prototype separately: its instructions refer to its own constant table.
function scriptStrings(bytes, name) {
    const titles = [];
    const localized = [];
    const header = Buffer.from('1b4c756150010404040608090908b6099368e7f57d41', 'hex');
    if (!bytes.subarray(0, header.length).equals(header)) throw Error(`Unexpected Lua header: ${name}`);
    let at = header.length;
    function take(size) {
        const start = at;
        at += size;
        if (at > bytes.length) throw Error(`Truncated Lua chunk: ${name}`);
        return start;
    }
    const integer = () => bytes.readUInt32LE(take(4));
    function string() {
        const size = integer();
        if (!size) return '';
        const start = take(size);
        if (bytes[at - 1] !== 0) throw Error(`Unterminated Lua string: ${name}`);
        return bytes.toString('latin1', start, at - 1);
    }

    function readFunction() {
        string(); // source filename
        take(8); // definition line and four one-byte function attributes
        take(4 * integer()); // line numbers
        for (let n = integer(); n > 0; n--) { string(); take(8); } // local names and lifetimes
        for (let n = integer(); n > 0; n--) string(); // upvalue names
        const constants = [];
        for (let n = integer(); n > 0; n--) {
            const type = bytes[take(1)];
            if (type === 4) constants.push(string());
            else if (type === 3) constants.push(bytes.readDoubleLE(take(8)));
            else if (type === 0) constants.push(null);
            else throw Error(`Unknown Lua constant type ${type}: ${name}`);
        }
        for (let n = integer(); n > 0; n--) readFunction();

        const count = integer();
        const code = take(4 * count);
        const word = pc => bytes.readUInt32LE(code + 4 * pc);
        function literal(pc, register) {
            if (pc >= count) return;
            const load = word(pc);
            if ((load & 63) === 1 && (load >>> 24) === register) return constants[(load >>> 6) & 0x3ffff];
        }
        for (let pc = 0; pc < count; pc++) {
            const get = word(pc);
            // GETTABLE with a constant field name. Lua 5.0 RK constants start at 250.
            if ((get & 63) !== 6) continue;
            const field = constants[((get >>> 6) & 511) - 250];
            const base = get >>> 24;
            if (field === 'localize') {
                // fw.localize(text, category, ...). One mission passes familyid first.
                const first = pc + 1 < count ? word(pc + 1) : 0;
                const arg = (first & 63) === 5 && (first >>> 24) === base + 1
                    && constants[(first >>> 6) & 0x3ffff] === 'familyid' ? 2 : 1;
                const text = literal(pc + arg, base + arg);
                const category = literal(pc + arg + 1, base + arg + 1);
                if (typeof text === 'string' && typeof category === 'string') {
                    // Lua stores real line feeds. LCL source fields escape them on disk.
                    localized.push([category, text.replace(/\r?\n/g, '\\n')]);
                }
                continue;
            }
            if (field !== 'autosave') continue;
            // autosave(slot, title, image). Read the LOADK for argument two,
            // including when several checkpoints share the same image constant.
            if (pc + 4 >= count) throw Error(`Incomplete autosave call: ${name}`);
            const call = word(pc + 4);
            const title = literal(pc + 2, base + 2);
            if (typeof title !== 'string'
                || (call & 63) !== 25 || (call >>> 24) !== base || ((call >>> 15) & 511) !== 4) {
                throw Error(`Unexpected autosave arguments: ${name}`);
            }
            titles.push(title);
        }
    }
    readFunction();
    if (at !== bytes.length) throw Error(`Unexpected trailing Lua data: ${name}`);
    return { titles, localized };
}

module.exports = { scriptStrings };
