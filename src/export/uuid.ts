import { hex, utf8Encode } from '../crypto/bytes.js';

// RFC 9562 UUIDv5 uses SHA-1. This digest is used only for reproducible IDs.
function sha1(input: Uint8Array): Uint8Array {
    const bytes = new Uint8Array(Math.ceil((input.length + 9) / 64) * 64);
    bytes.set(input);
    bytes[input.length] = 0x80;
    const view = new DataView(bytes.buffer);
    view.setBigUint64(bytes.length - 8, BigInt(input.length) * 8n);
    const state = new Uint32Array([0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0]);
    const words = new Uint32Array(80);
    const rotate = (n: number, shift: number) => (n << shift) | (n >>> (32 - shift));
    for (let offset = 0; offset < bytes.length; offset += 64) {
        for (let i = 0; i < 16; i++) words[i] = view.getUint32(offset + i * 4);
        for (let i = 16; i < 80; i++) words[i] = rotate(words[i-3]! ^ words[i-8]! ^ words[i-14]! ^ words[i-16]!, 1);
        let a = state[0]!, b = state[1]!, c = state[2]!, d = state[3]!, e = state[4]!;
        for (let i = 0; i < 80; i++) {
            const f = i < 20 ? (b & c) | (~b & d) : i < 40 ? b ^ c ^ d : i < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
            const k = i < 20 ? 0x5a827999 : i < 40 ? 0x6ed9eba1 : i < 60 ? 0x8f1bbcdc : 0xca62c1d6;
            const next = (rotate(a, 5) + f + e + k + words[i]!) >>> 0;
            e = d; d = c; c = rotate(b, 30); b = a; a = next;
        }
        for (const [i, n] of [a, b, c, d, e].entries()) state[i] = state[i]! + n;
    }
    const digest = new Uint8Array(20), output = new DataView(digest.buffer);
    state.forEach((word, i) => output.setUint32(i * 4, word));
    return digest;
}

// STIX deterministic ID namespace, in network byte order.
const namespace = Uint8Array.of(0x00, 0xab, 0xed, 0xb4, 0xaa, 0x42, 0x46, 0x6c, 0x9c, 0x01, 0xfe, 0x3b, 0x1d, 0x65, 0x4f, 0x42);
export function stixId(type: string, key: string): string {
    // Select a reproducible name with the contract's 8xxx variant nibble.
    for (let sequence = 0; ; sequence++) {
        const name = utf8Encode(JSON.stringify([type, key, sequence]));
        const input = new Uint8Array(namespace.length + name.length);
        input.set(namespace); input.set(name, namespace.length);
        const hash = sha1(input);
        hash[6] = (hash[6]! & 15) | 0x50;
        hash[8] = (hash[8]! & 63) | 0x80;
        if (hash[8] >= 0x90) continue;
        const id = hex(hash.subarray(0, 16));
        return type + '--' + [id.slice(0, 8), id.slice(8, 12), id.slice(12, 16), id.slice(16, 20), id.slice(20)].join('-');
    }
}
