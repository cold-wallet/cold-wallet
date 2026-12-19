// integrations/chains/chainAddresses.ts — Tron, TON, Bitcoin, Litecoin and Solana addresses: what is one, and the
// one way each is kept. A Tron or Solana address is kept as it is written (its letters' case is part of it). A TON one is written in
// several ways (EQ…, UQ…, "0:…", in base64 or base64url): all are the same account, and it is kept as wallets show
// it now (UQ…, base64url). A Bitcoin or Litecoin one, or a key of a wallet's, see utxoKeys.
import {sha256} from "viem";
import {parseUtxo, UtxoNetwork, utxoKeyOf} from "./utxoKeys";

/** The networks besides the EVM ones whose addresses are read. */
export type ChainNetwork = 'tron' | 'ton' | UtxoNetwork | 'solana';
export const isUtxoNetwork = (network: string): network is UtxoNetwork => network === 'bitcoin' || network === 'litecoin';

/** Each as a chain id, in the holdings' `chainId` as an EVM one's: Tron's own (its EVM-compatible id), the one
 *  TON Connect gives TON's main network; Bitcoin's and Litecoin's, which have none, by their nodes' ports (no
 *  network's mark is drawn on their coins: the coin is the network); Solana's, which has none either, by its coin
 *  type (SLIP-44: 501). */
export const CHAIN_IDS: { readonly [network in ChainNetwork]: number } =
    {tron: 728126428, ton: -239, bitcoin: -8332, litecoin: -9332, solana: -501};
/** Each one's name, as its holdings' names have it. */
export const CHAIN_NAMES: { readonly [network in ChainNetwork]: string } =
    {tron: 'Tron', ton: 'TON', bitcoin: 'Bitcoin', litecoin: 'Litecoin', solana: 'Solana'};

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/** The bytes of a base58 text; null: it isn't one. */
export function base58Decode(text: string): Uint8Array | null {
    const bytes: number[] = [];
    for (const c of text) {
        let carry = B58.indexOf(c);
        if (carry < 0) return null;
        for (let i = 0; i < bytes.length; i++) {
            carry += bytes[i] * 58;
            bytes[i] = carry & 255;
            carry >>= 8;
        }
        for (; carry; carry >>= 8) bytes.push(carry & 255);
    }
    const zeros = (/^1*/.exec(text) as RegExpExecArray)[0].length;
    return Uint8Array.from([...new Array(zeros).fill(0), ...bytes.reverse()]);
}

/** A Tron address's form: 'ok', one whose check digits don't add up ('checksum': a character is wrong), or none. */
export function tronAddressCheck(text: string): 'ok' | 'checksum' | null {
    if (!/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) return null;
    const bytes = base58Decode(text);
    // (a version byte, 0x41, 20 of the hash, 4 of the checksum)
    if (!bytes || bytes.length !== 25 || bytes[0] !== 0x41) return null;
    const body = bytes.slice(0, 21);
    const check = sha256(sha256(body, 'bytes'), 'bytes');
    return check.slice(0, 4).every((b, i) => b === bytes[21 + i]) ? 'ok' : 'checksum';
}

/** A Solana address: 32 bytes (a public key, or an account a program owns), in base58. No check digits: a wrong
 *  character makes another address. */
export const isSolanaAddress = (text: string): boolean =>
    /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(text) && base58Decode(text)?.length === 32;

/** CRC-16/XMODEM, as TON's addresses end with. */
function crc16(bytes: Uint8Array): number {
    let crc = 0;
    for (const byte of bytes) {
        crc ^= byte << 8;
        for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
    return crc;
}

const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** A TON account: its workchain and the hash that names it in it. */
export interface TonAccount {
    workchain: number;
    /** 64 hex digits, in lower case */
    hash: string;
}

/** What a text is as a TON address: an account; 'checksum' (a character is wrong); 'testnet' (one of the test
 *  network's); or null: none. */
export function parseTonAddress(text: string): TonAccount | 'checksum' | 'testnet' | null {
    const raw = /^(-1|0):([0-9a-f]{64})$/i.exec(text);
    if (raw) return {workchain: Number(raw[1]), hash: raw[2].toLowerCase()};
    if (!/^[A-Za-z0-9_+/-]{48}$/.test(text)) return null;
    let bytes: Uint8Array;
    try {
        bytes = Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    } catch {
        return null;
    }
    // (a tag: bounceable or not, of the test network or not; the workchain; 32 of the hash; 2 of the checksum)
    if (bytes.length !== 36) return null;
    const tag = bytes[0] & 0x7f;
    if (tag !== 0x11 && tag !== 0x51) return null;
    const workchain = bytes[1] === 0xff ? -1 : bytes[1];
    if (workchain !== 0 && workchain !== -1) return null;
    if (crc16(bytes.slice(0, 34)) !== ((bytes[34] << 8) | bytes[35])) return 'checksum';
    if (bytes[0] & 0x80) return 'testnet';
    return {workchain, hash: toHex(bytes.slice(2, 34))};
}

/** The account as wallets show it now: not bounceable (UQ…), in base64url. */
export function tonFriendly({workchain, hash}: TonAccount): string {
    const bytes = new Uint8Array(36);
    bytes[0] = 0x51;
    bytes[1] = workchain === -1 ? 0xff : workchain;
    for (let i = 0; i < 32; i++) bytes[2 + i] = parseInt(hash.slice(i * 2, i * 2 + 2), 16);
    const crc = crc16(bytes.slice(0, 34));
    bytes[34] = crc >> 8;
    bytes[35] = crc & 0xff;
    return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_');
}

/** The account as TON's APIs give it back: "0:…" */
export const tonRaw = ({workchain, hash}: TonAccount) => `${workchain}:${hash}`;

/** The same TON account in its raw form, however it was written; null: no TON address. */
export function tonRawOf(text: string): string | null {
    const account = parseTonAddress(text);
    return account && typeof account === 'object' ? tonRaw(account) : null;
}

/** The networks a Bitcoin or Litecoin address or key may be of: one, or both for a key that may be either's
 *  (Bitcoin's first: see readUtxo). Empty: none. */
export function utxoNetworksOf(address: string): UtxoNetwork[] {
    const parsed = parseUtxo(address);
    if (!parsed || typeof parsed !== 'object') return [];
    if (parsed.type === 'address') return [parsed.network];
    return (['bitcoin', 'litecoin'] as const).filter((n) => parsed.key.kinds[n]);
}

/** The network an address that is kept is of, by its form: an EVM one, Tron, TON, Bitcoin, Litecoin (a key that
 *  may be either's: Bitcoin), Solana; null: none of them. */
export function networkOfAddress(address: string): 'evm' | ChainNetwork | null {
    if (/^0x[0-9a-fA-F]{40}$/.test(address)) return 'evm';
    if (tronAddressCheck(address) === 'ok') return 'tron';
    const ton = parseTonAddress(address);
    if (ton && typeof ton === 'object') return 'ton';
    const utxo = utxoNetworksOf(address)[0];
    if (utxo) return utxo;
    return isSolanaAddress(address) ? 'solana' : null;
}

/** An address kept as of `network` is one of it (a key that may be either's is of both). */
export const isOfNetwork = (address: string, network: string): boolean =>
    isUtxoNetwork(network) ? utxoNetworksOf(address).includes(network) : networkOfAddress(address) === network;

/** The address as it is kept: EVM in lower case, Tron and Solana as they are, TON as wallets show it (see
 *  tonFriendly), Bitcoin's and Litecoin's as utxoKeys keeps them; null: none to keep. */
export function keptAddress(address: string): string | null {
    const network = networkOfAddress(address);
    if (network === 'evm') return address.toLowerCase();
    if (network === 'tron' || network === 'solana') return address;
    if (network === 'ton') return tonFriendly(parseTonAddress(address) as TonAccount);
    const parsed = parseUtxo(address);
    if (parsed && typeof parsed === 'object') return parsed.type === 'address' ? parsed.address : parsed.key.kept;
    return null;
}

/** The same address or key however it is written: a key by what is under it (an xpub and a zpub of it are one). */
export function sameAddressKey(address: string): string {
    const parsed = /^0x/i.test(address) ? null : parseUtxo(address);
    if (parsed && typeof parsed === 'object' && parsed.type === 'key') return 'key:' + parsed.key.id;
    return (keptAddress(address) ?? address).toLowerCase();
}

/** A wallet's key written so that more of its addresses are read than as `than`, the same key: each kind of
 *  address `than` has on each network, and more (an xpub for its zpub, a key without its descriptor). */
export function widerKey(text: string, than: string): boolean {
    const wide = utxoKeyOf(text);
    const narrow = utxoKeyOf(than);
    if (!wide || !narrow || wide.id !== narrow.id) return false;
    const nets = ['bitcoin', 'litecoin'] as const;
    const covers = nets.every((n) => (narrow.kinds[n] ?? []).every((k) => (wide.kinds[n] ?? []).includes(k)));
    return covers && nets.some((n) => (wide.kinds[n] ?? []).some((k) => !(narrow.kinds[n] ?? []).includes(k)));
}
