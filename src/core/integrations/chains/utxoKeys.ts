// integrations/chains/utxoKeys.ts — Bitcoin and Litecoin: an address, or a wallet's public key (an xpub, ypub, zpub,
// Ltub, Mtub, or a descriptor with one: "wpkh([…]xpub…/<0;1>/*)"), and the addresses made from that key. Nothing
// leaves the page here: it is told by its form, and the addresses are worked out from the key itself.
//
// A key of an account gives two lines of addresses, those given out to be paid (0/0, 0/1, …) and those its own
// change goes to (1/0, 1/1, …), and in more than one kind (see ScriptKind). Its prefix says which kind, except for
// a plain xpub (Ledger Live gives one for every kind of account): then each is tried. Of xpub, ypub and zpub the
// network isn't told either (Litecoin's wallets give them too): it is told by where the key has a history.
import {HDKey} from "@scure/bip32";
import {bech32, bech32m, createBase58check} from "@scure/base";
import {sha256} from "@noble/hashes/sha2";
import {ripemd160} from "@noble/hashes/legacy";
import {schnorr, secp256k1} from "@noble/curves/secp256k1";

export type UtxoNetwork = 'bitcoin' | 'litecoin';
/** The kinds of address a key's are made as: Legacy (1…, L…), SegWit (3…, M…), Native SegWit (bc1q…, ltc1q…),
 *  Taproot (bc1p…; Bitcoin's alone here). */
export type ScriptKind = 'p2pkh' | 'p2sh-p2wpkh' | 'p2wpkh' | 'p2tr';
export const SCRIPT_KINDS: readonly ScriptKind[] = ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh', 'p2tr'];

const base58check = createBase58check(sha256);
const hash160 = (bytes: Uint8Array) => ripemd160(sha256(bytes));

const FORMS: { readonly [network in UtxoNetwork]: { p2pkh: number; p2sh: number; hrp: string } } = {
    bitcoin: {p2pkh: 0x00, p2sh: 0x05, hrp: 'bc'},
    litecoin: {p2pkh: 0x30, p2sh: 0x32, hrp: 'ltc'},
};

/** A public key's prefix (its version): the networks it may be of, and the kinds of address of each. */
const ALL_BUT_TAPROOT: ScriptKind[] = ['p2pkh', 'p2sh-p2wpkh', 'p2wpkh'];
const PUBLIC: { readonly [version: number]: { [network in UtxoNetwork]?: ScriptKind[] } } = {
    0x0488b21e: {bitcoin: [...SCRIPT_KINDS], litecoin: ALL_BUT_TAPROOT}, // xpub
    0x049d7cb2: {bitcoin: ['p2sh-p2wpkh'], litecoin: ['p2sh-p2wpkh']}, // ypub
    0x04b24746: {bitcoin: ['p2wpkh'], litecoin: ['p2wpkh']}, // zpub
    0x019da462: {litecoin: ALL_BUT_TAPROOT}, // Ltub (Ledger Live gives one for every kind of Litecoin account)
    0x01b26ef6: {litecoin: ['p2sh-p2wpkh']}, // Mtub
};
/** tpub, upub, vpub, ttub: of a test network */
const TEST_PUBLIC = new Set([0x043587cf, 0x044a5262, 0x045f1cf6, 0x0436f6e1]);

/** A key: the text it is kept as, the one point and chain code under it (`id`: the same key however it is
 *  written, an xpub or a zpub of it), and the kinds of address it has on each network it may be of. */
export interface UtxoKey {
    kept: string;
    id: string;
    kinds: { [network in UtxoNetwork]?: ScriptKind[] };
    hd: HDKey;
}

export type UtxoParsed =
    | { type: 'address'; network: UtxoNetwork; address: string }
    | { type: 'key'; key: UtxoKey }
    | 'checksum' | 'testnet' | null;

const B58 = /^[1-9A-HJ-NP-Za-km-z]+$/;
const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

/** What a base58 text with a checksum is: its bytes; 'checksum' (they don't add up); null: none. */
function base58Bytes(text: string): Uint8Array | 'checksum' | null {
    if (!B58.test(text)) return null;
    try {
        return base58check.decode(text);
    } catch (e) {
        return /checksum/i.test(String((e as Error)?.message)) ? 'checksum' : null;
    }
}

/** A segwit address: its network, or 'checksum', 'testnet', null. In one case only (a mix isn't one). */
function segwitAddress(text: string): { network: UtxoNetwork; address: string } | 'checksum' | 'testnet' | null {
    if (text !== text.toLowerCase() && text !== text.toUpperCase()) return null;
    const lower = text.toLowerCase();
    const prefix = /^(bc|ltc|tb|bcrt|tltc|rltc)1/.exec(lower)?.[1];
    if (!prefix) return null;
    if (!/^[a-z0-9]+1[02-9ac-hj-np-z]{6,}$/.test(lower)) return null;
    let decoded;
    try {
        // (version 0 with bech32, 1 and on with bech32m: BIP 350)
        decoded = lower[prefix.length + 1] === 'q' ? bech32.decode(lower as `${string}1${string}`, 90)
            : bech32m.decode(lower as `${string}1${string}`, 90);
    } catch {
        return 'checksum';
    }
    if (prefix !== 'bc' && prefix !== 'ltc') return 'testnet';
    const [version, ...words] = decoded.words;
    let program: Uint8Array;
    try {
        program = bech32.fromWords(words);
    } catch {
        return null;
    }
    if (version > 16 || program.length < 2 || program.length > 40) return null;
    if (version === 0 && program.length !== 20 && program.length !== 32) return null;
    return {network: prefix === 'bc' ? 'bitcoin' : 'litecoin', address: lower};
}

/** A key's text, its descriptor taken off: the key, and the one kind its descriptor says (none: by its prefix). */
function descriptorOf(text: string): { key: string; kind?: ScriptKind; wrap?: string } | null {
    const bare = text.replace(/#[a-z0-9]{8}$/, '');
    const wrapped = /^(sh\(wpkh|pkh|wpkh|tr)\((.*)\)$/.exec(bare);
    if (!wrapped) return /[()[\]/#]/.test(text) ? null : {key: text};
    const [, wrap, rest] = wrapped;
    const inner = wrap === 'sh(wpkh' ? /^(.*)\)$/.exec(rest)?.[1] : rest;
    if (inner === undefined) return null;
    // (where it is from, "[fingerprint/84'/0'/0']", and its two lines, "/<0;1>/*", or one of them)
    const parts = /^(?:\[[0-9a-fA-F]{8}(?:\/\d+['hH]?)*\])?([1-9A-HJ-NP-Za-km-z]+)(\/<0;1>\/\*|\/[01]\/\*)?$/.exec(inner);
    if (!parts) return null;
    const kind: ScriptKind = wrap === 'pkh' ? 'p2pkh' : wrap === 'sh(wpkh' ? 'p2sh-p2wpkh' : wrap === 'wpkh' ? 'p2wpkh' : 'p2tr';
    return {key: parts[1], kind, wrap};
}

/** A wallet's public key, from its text (with a descriptor or not). */
function parseKey(text: string): { type: 'key'; key: UtxoKey } | 'checksum' | 'testnet' | null {
    const said = descriptorOf(text);
    if (!said || !/^[a-zA-Z]{4}[1-9A-HJ-NP-Za-km-z]{100,112}$/.test(said.key)) return null;
    const bytes = base58Bytes(said.key);
    if (bytes === 'checksum') return 'checksum';
    if (!bytes || bytes.length !== 78) return null;
    const version = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    if (TEST_PUBLIC.has(version)) return 'testnet';
    const of = PUBLIC[version];
    if (!of) return null;
    let hd: HDKey;
    try {
        hd = HDKey.fromExtendedKey(said.key, {public: version, private: 0});
    } catch {
        return null;
    }
    if (!hd.publicKey || !hd.chainCode) return null;
    const kinds: UtxoKey['kinds'] = {};
    (Object.keys(of) as UtxoNetwork[]).forEach((network) => {
        const allowed = of[network] as ScriptKind[];
        const these = said.kind ? (said.kind === 'p2tr' && network !== 'bitcoin' ? [] : [said.kind]) : allowed;
        if (these.length) kinds[network] = these;
    });
    if (!Object.keys(kinds).length) return null;
    const kept = said.wrap ? `${said.wrap}(${said.key})${said.wrap === 'sh(wpkh' ? ')' : ''}` : said.key;
    return {type: 'key', key: {kept, id: toHex(hd.chainCode) + toHex(hd.publicKey), kinds, hd}};
}

// (what each address or key was told to be: a key's is worked out from its point, and the list asks of the same
// ones often. Only those: any other text, whatever was pasted, isn't kept)
const told = new Map<string, UtxoParsed>();

/** What a text is as a Bitcoin or Litecoin address or key. A Litecoin address of the old "3…" form can't be
 *  told from a Bitcoin one: it is taken as Bitcoin's. */
export function parseUtxo(text: string): UtxoParsed {
    const was = told.get(text);
    if (was) return was;
    const parsed = parseText(text);
    if (parsed && typeof parsed === 'object') {
        if (told.size >= 500) told.clear();
        told.set(text, parsed);
    }
    return parsed;
}

/** Whether what a text was told to be is kept (for tests). */
export const isTold = (text: string): boolean => told.has(text);

function parseText(text: string): UtxoParsed {
    const segwit = segwitAddress(text);
    if (segwit) return typeof segwit === 'object' ? {type: 'address', ...segwit} : segwit;
    if (text.length > 60) return parseKey(text);
    if (text.length < 25 || text.length > 36) return null;
    const bytes = base58Bytes(text);
    if (bytes === 'checksum') return /^[13LM]/.test(text) ? 'checksum' : null;
    if (!bytes || bytes.length !== 21) return null;
    const version = bytes[0];
    if (version === FORMS.bitcoin.p2pkh || version === FORMS.bitcoin.p2sh) return {type: 'address', network: 'bitcoin', address: text};
    if (version === FORMS.litecoin.p2pkh || version === FORMS.litecoin.p2sh) return {type: 'address', network: 'litecoin', address: text};
    // (m…, n…, 2…, Q…: of a test network)
    if (version === 0x6f || version === 0xc4 || version === 0x3a) return 'testnet';
    return null;
}

/** The key a text is (none: it is no key). */
export function utxoKeyOf(text: string): UtxoKey | null {
    const parsed = parseUtxo(text);
    return parsed && typeof parsed === 'object' && parsed.type === 'key' ? parsed.key : null;
}

/** The address of one public key, as `kind` on `network`. */
export function addressOf(publicKey: Uint8Array, network: UtxoNetwork, kind: ScriptKind): string {
    const form = FORMS[network];
    if (kind === 'p2pkh') return base58check.encode(Uint8Array.from([form.p2pkh, ...hash160(publicKey)]));
    if (kind === 'p2sh-p2wpkh') {
        const redeem = Uint8Array.from([0x00, 0x14, ...hash160(publicKey)]);
        return base58check.encode(Uint8Array.from([form.p2sh, ...hash160(redeem)]));
    }
    if (kind === 'p2wpkh') return bech32.encode(form.hrp, [0, ...bech32.toWords(hash160(publicKey))]);
    // Taproot with no script (BIP 86): the key tweaked by its own hash
    const xOnly = publicKey.slice(1);
    const tweak = schnorr.utils.taggedHash('TapTweak', xOnly);
    const point = schnorr.utils.lift_x(BigInt('0x' + toHex(xOnly)))
        .add(secp256k1.ProjectivePoint.BASE.multiply(BigInt('0x' + toHex(tweak))));
    return bech32m.encode(form.hrp, [1, ...bech32m.toWords(point.toRawBytes(true).slice(1))]);
}

// (each key's two lines, worked out once)
const lines = new WeakMap<HDKey, HDKey[]>();

/** The address at `index` of a key's line (0: those given out to be paid, 1: its change). */
export function keyAddress(key: UtxoKey, network: UtxoNetwork, kind: ScriptKind, line: 0 | 1, index: number): string {
    const both = lines.get(key.hd) ?? [key.hd.deriveChild(0), key.hd.deriveChild(1)];
    lines.set(key.hd, both);
    return addressOf(both[line].deriveChild(index).publicKey as Uint8Array, network, kind);
}
