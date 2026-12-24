// utils/detectAddress.ts — what a pasted text is: an address that can be tracked (an EVM one: Ethereum, Base,
// Arbitrum…; Tron; TON; Bitcoin, Litecoin, or a key of a Bitcoin or Litecoin wallet: see utxoKeys; Solana), one of a network
// this version doesn't read yet (so that it can be said which), or what it looks like instead. Nothing leaves the
// page: it is told by its form alone.
//
// A private key or a recovery phrase isn't told from any other text: not all of them can be, and one that
// isn't warned about would seem safe. It is no address, as anything else that is none (see addressProblem).
import { isAddress } from 'viem';
import { isSolanaAddress, parseTonAddress, tonFriendly, tronAddressCheck } from '../integrations/chains/chainAddresses';
import { parseUtxo } from '../integrations/chains/utxoKeys';

export type DetectedAddress =
  | { kind: 'empty' }
  /** in lower case */
  | { kind: 'evm'; address: string }
  /** as it is written: its letters' case is part of it */
  | { kind: 'tron' | 'solana'; address: string }
  /** as wallets show it now, however it was written (see tonFriendly) */
  | { kind: 'ton'; address: string }
  /** an address, or a wallet's key (`key`), as it is kept (see utxoKeys); `either`: a key that may be Litecoin's
   *  too (its history tells: see readUtxo) */
  | { kind: 'bitcoin' | 'litecoin'; address: string; key: boolean; either: boolean }
  | { kind: 'other'; network: string }
  /** `checksum`: a character is wrong (the letters' case says so, or the check digits); `evm`: begun as an EVM
   *  address, not as long; `payment`: a link to pay (its address is whoever asks for the money, or the token's
   *  contract); `testnet`: of a test network */
  | { kind: 'wrong'; why: 'checksum' | 'evm' | 'name' | 'payment' | 'testnet' | 'unknown' };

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

/** The network of an address that isn't one read here, by its form (Tron, TON, Solana… are read: see
 *  detectAddress). */
function otherNetwork(text: string): string | null {
  const bytes = text.length >= 25 && text.length <= 44 ? base58Bytes(text) : -1;
  // (a version byte, 20 of the hash, 4 of the checksum)
  return bytes === 25 && /^D/.test(text) ? 'Dogecoin' : null;
}

export function detectAddress(pasted: string): DetectedAddress {
  // (what comes along with a copied text unseen: zero-width marks, the direction of writing)
  const said = pasted.replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '').trim();
  if (!said) return { kind: 'empty' };
  // (broken over lines where it was copied; with its network, "base:0x…", "ethereum:0x…@1", "ethereum:pay-0x…")
  const text = said.replace(/\s+/g, '').replace(/^[a-z0-9-]+:(?:pay-)?(?=0x)/i, '').replace(/^(0x[0-9a-f]{40})@(?:0x[0-9a-f]+|\d+)/i, '$1')
    // (a Bitcoin, Litecoin, Solana, Tron or TON one to be paid to, "bitcoin:bc1…?amount=…", "ton://transfer/UQ…", as a
    // wallet's QR has it: the address is whoever is paid, as here)
    .replace(/^(?:bitcoin|litecoin|solana|tron):([^?]+)(?:\?.*)?$/i, '$1').replace(/^ton:\/\/transfer\/([^?/]+)(?:\?.*)?$/i, '$1');
  if (/^0x[0-9a-f]{40}[/?]/i.test(text)) return { kind: 'wrong', why: 'payment' };
  if (/^0x[0-9a-f]{40}$/i.test(text)) {
    const digits = text.slice(2);
    // (in one case, it says nothing of a wrong character)
    const oneCase = digits === digits.toLowerCase() || digits === digits.toUpperCase();
    return oneCase || isAddress('0x' + digits) ? { kind: 'evm', address: '0x' + digits.toLowerCase() } : { kind: 'wrong', why: 'checksum' };
  }
  if (/^0x/i.test(text) && text.length < 42) return { kind: 'wrong', why: 'evm' };
  const tron = tronAddressCheck(text);
  if (tron === 'ok') return { kind: 'tron', address: text };
  if (tron === 'checksum') return { kind: 'wrong', why: 'checksum' };
  const ton = parseTonAddress(text);
  if (ton && typeof ton === 'object') return { kind: 'ton', address: tonFriendly(ton) };
  if (ton) return { kind: 'wrong', why: ton };
  const utxo = parseUtxo(text);
  // (a Solana one, which has no check digits of its own, may begin as a Bitcoin one does)
  if (utxo === 'checksum' && isSolanaAddress(text)) return { kind: 'solana', address: text };
  if (utxo === 'checksum' || utxo === 'testnet') return { kind: 'wrong', why: utxo };
  if (utxo?.type === 'address') return { kind: utxo.network, address: utxo.address, key: false, either: false };
  if (utxo?.type === 'key') {
    const { kinds, kept } = utxo.key;
    return { kind: kinds.bitcoin ? 'bitcoin' : 'litecoin', address: kept, key: true, either: !!kinds.bitcoin && !!kinds.litecoin };
  }
  if (isSolanaAddress(text)) return { kind: 'solana', address: text };
  const network = otherNetwork(text);
  if (network) return { kind: 'other', network };
  if (/^[^\s.]+(\.[^\s.]+)*\.(eth|xyz|crypto)$/i.test(text)) return { kind: 'wrong', why: 'name' };
  return { kind: 'wrong', why: 'unknown' };
}

/** What to say of a text that isn't an address to track; null where there is nothing to. */
export function addressProblem(found: DetectedAddress): string | null {
  if (found.kind === 'other') {
    return `${/^[AEIOU]/.test(found.network) ? 'An' : 'A'} ${found.network} address. ${found.network} isn’t supported yet: EVM (Ethereum, Base, Arbitrum…), Tron, TON, Bitcoin, Litecoin and Solana addresses for now.`;
  }
  if (found.kind !== 'wrong') return null;
  switch (found.why) {
    case 'payment': return 'This is a payment link. Paste the address itself: 0x and 40 characters.';
    case 'checksum': return 'A character in this address is wrong. Copy it again.';
    case 'evm': return 'Not a whole address: an EVM one is 0x and 40 characters.';
    case 'name': return 'Names aren’t supported yet: paste the address itself, 0x and 40 characters.';
    case 'testnet': return 'Of a test network: only the main networks are read.';
    default: return 'Not an address: paste an EVM (0x…), Tron (T…), TON (UQ… or EQ…), Bitcoin, Litecoin or Solana one, or a wallet’s xpub. No private keys or phrases are needed.';
  }
}
