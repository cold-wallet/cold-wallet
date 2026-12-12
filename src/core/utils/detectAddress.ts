// utils/detectAddress.ts — what a pasted text is: an address that can be tracked (an EVM one: Ethereum, Base,
// Arbitrum…), one of a network this version doesn't read yet (so that it can be said which), or what it looks
// like instead. Nothing leaves the page: it is told by its form alone.
//
// What must never be pasted here, a private key or a recovery phrase, is told too, to be warned about.
import { isAddress } from 'viem';

export type DetectedAddress =
  | { kind: 'empty' }
  /** in lower case */
  | { kind: 'evm'; address: string }
  | { kind: 'other'; network: string }
  /** `checksum`: the letters' case says a character is wrong; `evm`: begun as an EVM address, not as long */
  | { kind: 'wrong'; why: 'checksum' | 'evm' | 'name' | 'key' | 'phrase' | 'unknown' };

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** How many bytes a base58 text is; -1: it isn't one. */
function base58Bytes(text: string): number {
  const bytes: number[] = [];
  for (const c of text) {
    let carry = B58.indexOf(c);
    if (carry < 0) return -1;
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 255;
      carry >>= 8;
    }
    for (; carry; carry >>= 8) bytes.push(carry & 255);
  }
  return bytes.length + (/^1*/.exec(text) as RegExpExecArray)[0].length;
}

/** The network of an address that isn't an EVM one, by its form. */
function otherNetwork(text: string): string | null {
  if (/^(bc1|tb1)[02-9ac-hj-np-z]{11,87}$/i.test(text)) return 'Bitcoin';
  if (/^[xyz]pub[1-9A-HJ-NP-Za-km-z]{100,112}$/.test(text)) return 'Bitcoin';
  if (/^ltc1[02-9ac-hj-np-z]{11,87}$/i.test(text)) return 'Litecoin';
  if (/^[EUk0]Q[\w+/-]{46}$/.test(text) || /^(-1|0):[0-9a-f]{64}$/i.test(text)) return 'TON';
  const bytes = text.length >= 25 && text.length <= 44 ? base58Bytes(text) : -1;
  // (a version byte, 20 of the hash, 4 of the checksum)
  if (bytes === 25) {
    if (/^T/.test(text)) return 'Tron';
    if (/^[13]/.test(text)) return 'Bitcoin';
    if (/^[LM]/.test(text)) return 'Litecoin';
    if (/^D/.test(text)) return 'Dogecoin';
  }
  return bytes === 32 ? 'Solana' : null;
}

export function detectAddress(pasted: string): DetectedAddress {
  // (what comes along with a copied text unseen: zero-width marks, the direction of writing)
  const said = pasted.replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim();
  if (!said) return { kind: 'empty' };
  if (/^[a-z]+(\s+[a-z]+){11,23}$/i.test(said)) return { kind: 'wrong', why: 'phrase' };
  // (broken over lines where it was copied; a QR code's link, "ethereum:0x…@1"; a network before it, "base:0x…")
  const text = said.replace(/\s+/g, '').replace(/^[a-z0-9-]+:(?=0x)/i, '').replace(/^(0x[0-9a-f]{40})[@?/].*$/i, '$1');
  if (/^(0x)?[0-9a-f]{64}$/i.test(text)) return { kind: 'wrong', why: 'key' };
  if (/^0x[0-9a-f]{40}$/i.test(text)) {
    const digits = text.slice(2);
    // (in one case, it says nothing of a wrong character)
    const oneCase = digits === digits.toLowerCase() || digits === digits.toUpperCase();
    return oneCase || isAddress('0x' + digits) ? { kind: 'evm', address: '0x' + digits.toLowerCase() } : { kind: 'wrong', why: 'checksum' };
  }
  if (/^0x/i.test(text)) return { kind: 'wrong', why: 'evm' };
  const network = otherNetwork(text);
  if (network) return { kind: 'other', network };
  if (/^[^\s.]+(\.[^\s.]+)*\.(eth|xyz|crypto)$/i.test(text)) return { kind: 'wrong', why: 'name' };
  return { kind: 'wrong', why: 'unknown' };
}

/** What to say of a text that isn't an address to track; null where there is nothing to. */
export function addressProblem(found: DetectedAddress): string | null {
  if (found.kind === 'other') {
    return `${/^[AEIOU]/.test(found.network) ? 'An' : 'A'} ${found.network} address. ${found.network} isn’t supported yet: only EVM addresses (Ethereum, Base, Arbitrum…) for now.`;
  }
  if (found.kind !== 'wrong') return null;
  switch (found.why) {
    case 'key': return 'This isn’t an address: it looks like a private key or a transaction’s hash. Never paste a private key here or on any site.';
    case 'phrase': return 'This looks like a secret recovery phrase. Never type it here or on any site: an address is enough.';
    case 'checksum': return 'A character in this address is wrong. Copy it again.';
    case 'evm': return 'Not a whole address: an EVM one is 0x and 40 characters.';
    case 'name': return 'Names aren’t supported yet: paste the address itself, 0x and 40 characters.';
    default: return 'Not an address: an EVM one is 0x and 40 characters.';
  }
}

/** A text worth a warning as soon as it is there, not only once it is submitted. */
export const isSecret = (found: DetectedAddress): boolean => found.kind === 'wrong' && (found.why === 'key' || found.why === 'phrase');
