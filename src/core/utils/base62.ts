// utils/base62.ts — bytes as letters and digits only, so that a double click selects all of the text
// (the "+" and "/" of base64 end a word). 43 characters for 32 bytes, as base64 takes.
const ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const VALUES = new Map([...ALPHABET].map((c, i) => [c, i]));
const BLOCK = 32;
/** the characters n bytes take: each number of bytes (up to BLOCK) takes another number of them */
const charsFor = (n: number) => Math.ceil((n * 8) / Math.log2(62));
const BLOCK_CHARS = charsFor(BLOCK);

/** The number with these digits in base `from` (the highest first), as `size` digits in base `to`. */
function convert(digits: ArrayLike<number>, from: number, to: number, size: number): number[] {
    const out = new Array<number>(size).fill(0);
    for (let i = 0; i < digits.length; i++) {
        let carry = digits[i];
        for (let j = size - 1; j >= 0; j--) {
            carry += out[j] * from;
            out[j] = carry % to;
            carry = Math.floor(carry / to);
        }
        if (carry) throw new Error('base62: too large');
    }
    return out;
}

export function toBase62(bytes: Uint8Array): string {
    let text = '';
    for (let at = 0; at < bytes.length; at += BLOCK) {
        const block = bytes.subarray(at, at + BLOCK);
        text += convert(block, 256, 62, charsFor(block.length)).map((d) => ALPHABET[d]).join('');
    }
    return text;
}

/** Throws when `text` isn't what toBase62 makes. */
export function fromBase62(text: string): Uint8Array<ArrayBuffer> {
    const out: number[] = [];
    for (let at = 0; at < text.length; at += BLOCK_CHARS) {
        const digits = [...text.slice(at, at + BLOCK_CHARS)].map((c) => {
            const value = VALUES.get(c);
            if (value === undefined) throw new Error('base62: unexpected character');
            return value;
        });
        const size = Math.floor((digits.length * Math.log2(62)) / 8);
        if (charsFor(size) !== digits.length) throw new Error('base62: unexpected length');
        out.push(...convert(digits, 62, 256, size));
    }
    return new Uint8Array(out);
}
