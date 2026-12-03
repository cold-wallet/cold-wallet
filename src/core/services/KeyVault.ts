// services/KeyVault.ts — a wallet with a passkey, a pass-phrase, or both (with or without a PIN).
//
// A random data key encrypts the wallet. The data key itself is stored only wrapped (encrypted) by
// other keys, each a way to open the wallet:
//   passphrase — a key derived from the pass-phrase (Argon2id). Goes into backup tokens.
//   pin-device — a key derived from the PIN, inside a second layer made with this browser's device
//                key (see DeviceKeyStore). Kept in this browser only. Only in a wallet with a
//                pass-phrase: it is what opens the wallet if that key is lost (site data cleared).
//   pin        — the same without the device layer: in a wallet without a pass-phrase (as safe as a
//                wallet that has only a PIN, and nothing to lose with the key), and in browsers that
//                can't keep a device key. A wallet without a pass-phrase puts it in its backup tokens
//                (protected by the PIN alone, as a wallet that has only a PIN does).
//   passkey    — a key derived from the secret a passkey gives (see passkey.ts). Kept in this browser
//                only; a wallet may have several (a phone, a security key).
// A wallet always keeps a way in that works in this browser: a PIN or a passkey (see LastWayInError).
// Changing the PIN or the pass-phrase replaces one wrap; the data is not encrypted again. Wraps of a
// type this version doesn't know (added by a later version) are kept as they are and never used.
//
// The data key is the base of an HKDF: the wallet is encrypted with a key derived from it for that
// purpose, so other stored data can get keys of its own later. Every ciphertext is bound to the
// wallet's id and to its role (additional authenticated data), so parts can't be swapped around.
//
// Format: "cw3." + base64(JSON { v: 3, id, data: { iv, ct }, wraps: [{ type, ... }] }).
import {
    checkKdf, deriveKey, fromB64, isNewerKdf, isWeakerThanCurrent, newPinKey, toB64, WrongPinError,
    type KdfParams, type PinKey,
} from './PinVault';
import { packData, unpackData } from './backupData';
import { deviceKeyStore, type DeviceKeyStore } from './DeviceKeyStore';
import { normalizePassPhrase } from './passPhrase';
import type { NewPasskey, PasskeyCandidate, PasskeySecret } from './passkey';

export const V3_PREFIX = 'cw3.';
export const isV3 = (sealed: unknown): sealed is string => typeof sealed === 'string' && sealed.startsWith(V3_PREFIX);

/** The pass-phrase can't open this: a wrong one, or altered / malformed data. */
export class WrongPassPhraseError extends Error {
    constructor() {
        super('wrong pass-phrase or damaged data');
        this.name = 'WrongPassPhraseError';
    }
}

/** This browser no longer has the device key that opens the wallet with the PIN (site data was
 *  cleared): the pass-phrase is needed. */
export class DeviceKeyMissingError extends Error {
    constructor() {
        super('device key missing');
        this.name = 'DeviceKeyMissingError';
    }
}

/** This passkey doesn't open the wallet (another wallet's, or one removed from it), or the data is
 *  damaged. */
export class WrongPasskeyError extends Error {
    constructor() {
        super('wrong passkey or damaged data');
        this.name = 'WrongPasskeyError';
    }
}

/** Taking this way in away would leave the wallet without one that works in this browser (a PIN or a
 *  passkey): nothing was changed. */
export class LastWayInError extends Error {
    constructor() {
        super('the last way in can not be removed');
        this.name = 'LastWayInError';
    }
}

/** What the user gives to open the wallet. */
export type UnlockMethod = 'pin' | 'passphrase' | 'passkey';

/** The ways to open a wallet, the usual one first. */
export const UNLOCK_ORDER: readonly UnlockMethod[] = ['passkey', 'pin', 'passphrase'];

/** How a pass-phrase was made: generated words (entered word by word), or one's own (entered as a
 *  line). Kept beside the pass-phrase wrap only as a hint for the screen that asks for it: either
 *  form of entry gives the same pass-phrase. */
export type PassPhraseKind = 'generated' | 'own';

interface Wrap {
    type: string;
    [field: string]: unknown;
}

interface SecretWrap extends Wrap {
    kdf: KdfParams;
    salt: string;
    iv: string;
    ct: string;
}

interface Envelope {
    v: 3;
    id: string;
    data: EncryptedData;
    wraps: Wrap[];
}

/** The wallet, encrypted. `packed`: as a backup token holds it (see backupData); never stored so. */
interface EncryptedData { iv: string; ct: string; packed?: true }

/** The keys of an open wallet, in memory while it is unlocked. */
export interface VaultKeys {
    id: string;
    /** the data key, as the base for keys derived per purpose */
    master: CryptoKey;
    /** encrypts the wallet itself */
    data: CryptoKey;
}

/** The key that opens one wrap, made from what the user gave. `ref` names that wrap: its salt, or a
 *  passkey's credential id. `kdf`: how a typed secret was derived (none for a passkey). */
interface WrapKey {
    key: CryptoKey;
    ref: string;
    kdf?: KdfParams;
}

/** A secret already checked against one of the wallet's wraps: the key made from it, so the step
 *  that follows (a new PIN, a new pass-phrase, a passkey) needs no second derivation or prompt. */
export interface UnlockProof {
    id: string;
    method: UnlockMethod;
    secretKey: WrapKey;
}

class Malformed extends Error {}
class WrongSecret extends Error {}

const enc = new TextEncoder();
const dec = new TextDecoder();
const aad = (id: string, ...role: string[]) => enc.encode(['cw3', id, ...role].join('|'));

async function gcmEncrypt(key: CryptoKey, plain: Uint8Array, ad: Uint8Array): Promise<{ iv: string; ct: string }> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: ad as Uint8Array<ArrayBuffer> }, key, plain as Uint8Array<ArrayBuffer>));
    return { iv: toB64(iv), ct: toB64(ct) };
}

/** Throws WrongSecret when the key, the data or its role don't match. */
async function gcmDecrypt(key: CryptoKey, iv: string, ct: string, ad: Uint8Array): Promise<Uint8Array> {
    try {
        return new Uint8Array(await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: fromB64(iv), additionalData: ad as Uint8Array<ArrayBuffer> }, key, fromB64(ct)));
    } catch {
        throw new WrongSecret();
    }
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

function parse(sealed: string): Envelope {
    try {
        if (!isV3(sealed)) throw new Malformed();
        const env = JSON.parse(dec.decode(fromB64(sealed.slice(V3_PREFIX.length)))) as Envelope;
        const ok = isObject(env) && env.v === 3
            && typeof env.id === 'string' && fromB64(env.id).length >= 16
            && isObject(env.data) && typeof env.data.iv === 'string' && typeof env.data.ct === 'string'
            && Array.isArray(env.wraps) && env.wraps.every((w) => isObject(w) && typeof w.type === 'string');
        if (!ok) throw new Malformed();
        return env;
    } catch {
        throw new Malformed();
    }
}

const serialize = (env: Envelope) => V3_PREFIX + toB64(enc.encode(JSON.stringify(env)));

function asSecretWrap(w: Wrap): SecretWrap {
    if (typeof w.salt !== 'string' || typeof w.iv !== 'string' || typeof w.ct !== 'string') throw new WrongSecret();
    return w as SecretWrap;
}

/** The key for a wrap from what the user typed (Argon2id with the wrap's own salt and parameters). */
async function deriveFor(wrap: SecretWrap, secret: string): Promise<WrapKey> {
    const kdf = checkKdf(wrap.kdf); // WrongPinError when malformed, NewerFormatError when beyond this version
    const salt = fromB64(wrap.salt);
    if (salt.length < 8) throw new WrongSecret();
    return { key: await deriveKey(secret, salt, kdf), kdf, ref: wrap.salt };
}

/** The key a passkey's secret makes for wallet `id` (HKDF: the secret is already random). */
async function passkeyKey(prf: Uint8Array, id: string): Promise<CryptoKey> {
    if (prf.length < 32) throw new WrongSecret();
    const base = await crypto.subtle.importKey('raw', prf as Uint8Array<ArrayBuffer>, 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: fromB64(id), info: enc.encode('cold-wallet/passkey') },
        base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** The key for a passkey wrap from what a passkey gave: only for the wrap of that passkey. */
const passkeyKeyFor = (id: string, secret: PasskeySecret) => async (wrap: SecretWrap): Promise<WrapKey> => {
    if (wrap.cred !== secret.cred) throw new WrongSecret();
    return { key: await passkeyKey(secret.prf, id), ref: secret.cred };
};

/** What names a wrap for a proof (see WrapKey). */
const refOf = (w: Wrap) => (w.type === 'passkey' ? w.cred : w.salt);

/** How each type of wrap is opened. A later version adds types here. */
interface WrapHandler {
    method: UnlockMethod;
    /** goes into a backup token (otherwise kept in this browser only) */
    portable: boolean;
    /** can be used in this browser now */
    available(env: Envelope, wrap: Wrap, store: DeviceKeyStore): Promise<boolean>;
    /** the data key's bytes. `secretKey` derives (or returns) the key for this wrap; it is called
     *  only once whatever else the wrap needs is known to be there. */
    unwrap(env: Envelope, wrap: Wrap, secretKey: (w: SecretWrap) => Promise<WrapKey>, store: DeviceKeyStore):
        Promise<{ raw: Uint8Array; key: WrapKey }>;
}

async function unwrapSimple(env: Envelope, wrap: Wrap, secretKey: (w: SecretWrap) => Promise<WrapKey>) {
    const w = asSecretWrap(wrap);
    const key = await secretKey(w);
    return { raw: await gcmDecrypt(key.key, w.iv, w.ct, aad(env.id, w.type)), key };
}

const HANDLERS: Record<string, WrapHandler> = {
    passphrase: {
        method: 'passphrase',
        portable: true,
        available: async () => true,
        unwrap: (env, wrap, secretKey) => unwrapSimple(env, wrap, secretKey),
    },
    pin: {
        method: 'pin',
        portable: false,
        available: async () => true,
        unwrap: (env, wrap, secretKey) => unwrapSimple(env, wrap, secretKey),
    },
    'pin-device': {
        method: 'pin',
        portable: false,
        async available(env, wrap, store) {
            // can't tell right now: offer the PIN, whose check then says what went wrong
            return (await deviceLayerStatus(env, wrap, store)) !== 'missing';
        },
        async unwrap(env, wrap, secretKey, store) {
            const w = asSecretWrap(wrap);
            if (typeof w.iv2 !== 'string') throw new WrongSecret();
            // the device layer first: without it there is no point deriving the PIN key
            const device = await store.get(env.id);
            if (!device) throw new DeviceKeyMissingError();
            let inner: Uint8Array;
            try {
                inner = await gcmDecrypt(device, w.iv2, w.ct, aad(env.id, w.type, 'device'));
            } catch {
                throw new DeviceKeyMissingError(); // a key kept for another wallet with the same id
            }
            const key = await secretKey(w);
            return { raw: await gcmDecrypt(key.key, w.iv, toB64(inner), aad(env.id, w.type, 'pin')), key };
        },
    },
    passkey: {
        method: 'passkey',
        portable: false,
        // whether passkeys work in this browser is for the caller to tell (see passkeysSupported)
        available: async (env, wrap) => typeof wrap.cred === 'string',
        unwrap: (env, wrap, secretKey) => unwrapSimple(env, wrap, secretKey),
    },
};

const methodOf = (w: Wrap) => HANDLERS[w.type]?.method;

/** A way in kept in this browser (a PIN or a passkey), not only the pass-phrase. */
const isLocalWay = (w: Wrap) => methodOf(w) === 'pin' || methodOf(w) === 'passkey';

/** `env` with its wraps filtered; throws LastWayInError when no local way in would be left. */
function keepingAWayIn(env: Envelope, keep: (w: Wrap) => boolean): Envelope {
    const wraps = env.wraps.filter(keep);
    if (!wraps.some(isLocalWay)) throw new LastWayInError();
    return { ...env, wraps };
}

/** Whether this browser's device key opens the device layer of a 'pin-device' wrap (no key
 *  derivation): 'missing' when there is no key or another one, 'unavailable' when the key store
 *  can't be read right now. */
async function deviceLayerStatus(env: Envelope, wrap: Wrap, store: DeviceKeyStore): Promise<'ok' | 'missing' | 'unavailable'> {
    let device: CryptoKey | null;
    try {
        device = await store.get(env.id);
    } catch {
        return 'unavailable';
    }
    if (!device || typeof wrap.iv2 !== 'string' || typeof wrap.ct !== 'string') return 'missing';
    try {
        await gcmDecrypt(device, wrap.iv2, wrap.ct, aad(env.id, wrap.type, 'device'));
        return 'ok';
    } catch {
        return 'missing';
    }
}

/**
 * Whether the PIN can open `sealed` in this browser: 'ok', 'missing' (its device key is gone: only the
 * pass-phrase can, and then a PIN is chosen for this device again), 'unavailable' (the key store
 * can't be read right now), or 'no-device-key' (the PIN wrap needs none).
 */
export async function pinStatusHere(sealed: string, store: DeviceKeyStore = deviceKeyStore()):
    Promise<'ok' | 'missing' | 'unavailable' | 'no-device-key'> {
    let env: Envelope;
    try {
        env = parse(sealed);
    } catch {
        return 'no-device-key';
    }
    const wrap = env.wraps.find((w) => w.type === 'pin-device');
    return wrap ? deviceLayerStatus(env, wrap, store) : 'no-device-key';
}

function wrongFor(method: UnlockMethod): Error {
    return method === 'pin' ? new WrongPinError() : method === 'passkey' ? new WrongPasskeyError() : new WrongPassPhraseError();
}

const isWrong = (e: unknown) => e instanceof WrongPinError || e instanceof WrongPassPhraseError || e instanceof WrongPasskeyError;

/** Errors that mean "this secret (or this data) doesn't match", as the error for the method. */
function asWrong(e: unknown, method: UnlockMethod): unknown {
    return e instanceof WrongSecret || e instanceof Malformed || isWrong(e) ? wrongFor(method) : e;
}

/** The ways opened with something typed. */
type TypedMethod = Exclude<UnlockMethod, 'passkey'>;

const secretFor = (method: TypedMethod, secret: string) => (method === 'passphrase' ? normalizePassPhrase(secret) : secret);

/** A key derived from the data key for one purpose ('data': the wallet itself). */
export async function purposeKey(master: CryptoKey, id: string, purpose: string): Promise<CryptoKey> {
    return crypto.subtle.deriveKey(
        { name: 'HKDF', hash: 'SHA-256', salt: fromB64(id), info: enc.encode(`cold-wallet/${purpose}`) },
        master, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function keysFor(id: string, raw: Uint8Array): Promise<VaultKeys> {
    if (raw.length !== 32) throw new WrongSecret();
    const master = await crypto.subtle.importKey('raw', raw as Uint8Array<ArrayBuffer>, 'HKDF', false, ['deriveKey']);
    return { id, master, data: await purposeKey(master, id, 'data') };
}

async function decryptData<T>(env: Envelope, keys: VaultKeys): Promise<T> {
    const { iv, ct, packed } = env.data;
    const plain = await gcmDecrypt(keys.data, iv, ct, aad(env.id, packed ? 'backup' : 'data'));
    try {
        return (packed ? unpackData(plain) : JSON.parse(dec.decode(plain))) as T;
    } catch {
        throw new WrongSecret();
    }
}

async function encryptData(data: unknown, keys: VaultKeys): Promise<Envelope['data']> {
    return gcmEncrypt(keys.data, enc.encode(JSON.stringify(data)), aad(keys.id, 'data'));
}

async function passPhraseWrap(id: string, raw: Uint8Array, phrase: string, at: number, kind?: PassPhraseKind): Promise<Wrap> {
    const key = await newPinKey(normalizePassPhrase(phrase));
    const wrap: Wrap = { type: 'passphrase', kdf: key.kdf, salt: key.salt, ...(await gcmEncrypt(key.key, raw, aad(id, 'passphrase'))), at };
    if (kind) wrap.kind = kind;
    return wrap;
}

const kindOf = (w: Wrap): PassPhraseKind | null => (w.kind === 'generated' || w.kind === 'own' ? w.kind : null);

/** The device key to wrap with: the one already kept for this wallet, or a new one when there is
 *  none (null: this browser can't keep one). The kept key is never replaced here, so a wrap that is
 *  made and then not saved (another tab saved first, the wallet locked meanwhile) can't leave the
 *  stored wallet with a wrap whose key is gone. When the key store can't be read, a wallet that
 *  has a device key (`hadDeviceKey`) fails like any browser error, nothing changed; one without
 *  goes on without. */
async function deviceKeyFor(id: string, store: DeviceKeyStore, hadDeviceKey: boolean): Promise<CryptoKey | null> {
    try {
        const kept = await store.get(id);
        if (kept) return kept;
    } catch (e) {
        if (hadDeviceKey) throw e;
    }
    return store.create(id);
}

/** The wallet has a pass-phrase: only then is its PIN bound to this browser's device key (see pinWrap). */
const hasPassPhraseWrap = (env: Envelope) => env.wraps.some((w) => w.type === 'passphrase');

/** The PIN wrap: inside this browser's device key when `device` (the wallet has a pass-phrase, which
 *  opens it if that key is lost) and the browser can keep one; otherwise the PIN alone. */
async function pinWrap(id: string, raw: Uint8Array, pinKey: PinKey, store: DeviceKeyStore,
                       { device: bind, hadDeviceKey = false }: { device: boolean; hadDeviceKey?: boolean }): Promise<Wrap> {
    const device = bind ? await deviceKeyFor(id, store, hadDeviceKey) : null;
    if (!device) {
        return { type: 'pin', kdf: pinKey.kdf, salt: pinKey.salt, ...(await gcmEncrypt(pinKey.key, raw, aad(id, 'pin'))) };
    }
    const inner = await gcmEncrypt(pinKey.key, raw, aad(id, 'pin-device', 'pin'));
    const outer = await gcmEncrypt(device, fromB64(inner.ct), aad(id, 'pin-device', 'device'));
    return { type: 'pin-device', kdf: pinKey.kdf, salt: pinKey.salt, iv: inner.iv, iv2: outer.iv, ct: outer.ct };
}

/** Replace the wraps of `method` with `wrap`, keeping every other one (unknown types included). */
function withWrap(env: Envelope, method: UnlockMethod, wrap: Wrap): Envelope {
    const others = env.wraps.filter((w) => methodOf(w) !== method);
    return { ...env, wraps: method === 'passphrase' ? [wrap, ...others] : [...others, wrap] };
}

/** Open the wraps of `method` in turn (normally there is one) until one opens. */
async function openWraps(env: Envelope, method: UnlockMethod, secretKey: (w: SecretWrap) => Promise<WrapKey>,
                         store: DeviceKeyStore, match: (w: Wrap) => boolean = () => true) {
    const wraps = env.wraps.filter((w) => methodOf(w) === method && match(w));
    let failure: unknown = wrongFor(method);
    for (const wrap of wraps) {
        try {
            const { raw, key } = await HANDLERS[wrap.type].unwrap(env, wrap, secretKey, store);
            return { raw, key, wrap };
        } catch (e) {
            failure = asWrong(e, method);
            if (!isWrong(failure)) throw failure;
        }
    }
    throw failure;
}

/** The data key's bytes from a proof (no key derivation). Throws the method's "wrong" error when the
 *  wrap it was made for is gone (changed meanwhile). */
async function rawFromProof(env: Envelope, proof: UnlockProof, store: DeviceKeyStore): Promise<Uint8Array> {
    if (proof.id !== env.id) throw wrongFor(proof.method);
    const { raw } = await openWraps(env, proof.method, async () => proof.secretKey, store, (w) => refOf(w) === proof.secretKey.ref);
    return raw;
}

/**
 * Open `sealed` with a secret the user typed. Throws WrongPinError / WrongPassPhraseError on a wrong
 * secret or damaged data, DeviceKeyMissingError when the PIN can't be used in this browser any more,
 * NewerFormatError for parameters beyond this version; any other error means this browser couldn't
 * do the work. A wrap made with weaker parameters than today's is made again: `upgraded` is then
 * the data to store (null otherwise, or when this browser couldn't make it). `rebound`: all that
 * changed is the PIN's device layer (same PIN key, so `proof` still fits what is upgraded).
 */
export async function openV3<T>(sealed: string, method: TypedMethod, secret: string, store: DeviceKeyStore = deviceKeyStore()):
    Promise<{ data: T; keys: VaultKeys; proof: UnlockProof; upgraded: string | null; rebound: boolean }> {
    let env: Envelope;
    try {
        env = parse(sealed);
    } catch {
        throw wrongFor(method);
    }
    const typed = secretFor(method, secret);
    const { raw, key, wrap } = await openWraps(env, method, (w) => deriveFor(w, typed), store);
    try {
        const keys = await keysFor(env.id, raw);
        let data: T;
        try {
            data = await decryptData<T>(env, keys);
        } catch (e) {
            throw asWrong(e, method);
        }
        let upgraded: string | null = null, rebound = false;
        const device = hasPassPhraseWrap(env);
        if (key.kdf && isWeakerThanCurrent(key.kdf)) {
            try {
                const fresh = method === 'pin'
                    ? await pinWrap(env.id, raw, await newPinKey(typed), store, { device, hadDeviceKey: wrap.type === 'pin-device' })
                    : await passPhraseWrap(env.id, raw, typed, typeof wrap.at === 'number' ? wrap.at : Date.now(), kindOf(wrap) ?? undefined);
                upgraded = serialize(withWrap(env, method, fresh));
            } catch {
                // e.g. not enough memory for the stronger key: keep the current one, try again next time
            }
        } else if (method === 'pin' && key.kdf && (wrap.type === 'pin-device') !== device) {
            // a pass-phrase came after the PIN (set with a passkey): the PIN is bound to the device key
            // now, where this browser can keep one; the other way round, the PIN alone. Same PIN key.
            try {
                const fresh = await pinWrap(env.id, raw, { key: key.key, kdf: key.kdf, salt: key.ref }, store, { device });
                if (fresh.type !== wrap.type) { upgraded = serialize(withWrap(env, 'pin', fresh)); rebound = true; }
            } catch {
                // the key store can't be used right now: as it is, try again next time
            }
        }
        return { data, keys, proof: { id: env.id, method, secretKey: key }, upgraded, rebound };
    } finally {
        raw.fill(0);
    }
}

/** Open `sealed` with a proof (a secret checked a moment ago). Throws like `openV3`. */
export async function openV3WithProof<T>(sealed: string, proof: UnlockProof, store: DeviceKeyStore = deviceKeyStore()):
    Promise<{ data: T; keys: VaultKeys }> {
    let env: Envelope;
    try {
        env = parse(sealed);
    } catch {
        throw wrongFor(proof.method);
    }
    const raw = await rawFromProof(env, proof, store);
    try {
        const keys = await keysFor(env.id, raw);
        try {
            return { data: await decryptData<T>(env, keys), keys };
        } catch (e) {
            throw asWrong(e, proof.method);
        }
    } finally {
        raw.fill(0);
    }
}

/** Open `sealed` with what a passkey gave (see passkeySecret). Throws WrongPasskeyError when that
 *  passkey doesn't open it; otherwise like `openV3`. */
export async function openV3WithPasskey<T>(sealed: string, secret: PasskeySecret, store: DeviceKeyStore = deviceKeyStore()):
    Promise<{ data: T; keys: VaultKeys; proof: UnlockProof }> {
    let env: Envelope;
    try {
        env = parse(sealed);
    } catch {
        throw new WrongPasskeyError();
    }
    const { raw, key } = await openWraps(env, 'passkey', passkeyKeyFor(env.id, secret), store);
    try {
        const keys = await keysFor(env.id, raw);
        try {
            return { data: await decryptData<T>(env, keys), keys, proof: { id: env.id, method: 'passkey', secretKey: key } };
        } catch (e) {
            throw asWrong(e, 'passkey');
        }
    } finally {
        raw.fill(0);
    }
}

/** The passkeys that may open `sealed`, for asking one of them (see passkeySecret). */
export function passkeyCandidates(sealed: string): PasskeyCandidate[] {
    try {
        return parse(sealed).wraps
            .filter((w) => w.type === 'passkey' && typeof w.cred === 'string' && typeof w.salt === 'string')
            .map((w) => ({ cred: w.cred as string, salt: fromB64(w.salt as string) }));
    } catch {
        return [];
    }
}

/** The wrap of a passkey (just made, see createPasskey); `label` names it in the list. */
async function passkeyWrap(id: string, raw: Uint8Array, passkey: NewPasskey, label: string): Promise<Wrap> {
    const key = await passkeyKey(passkey.prf, id);
    return {
        type: 'passkey', cred: passkey.cred, salt: toB64(passkey.salt),
        ...(await gcmEncrypt(key, raw, aad(id, 'passkey'))), at: Date.now(), label,
    };
}

/** `label`, numbered where another passkey of the wallet has it already ("Mac 2"): two passkeys of the
 *  same name couldn't be told apart in the list, nor in what removing one says. */
function distinctLabel(label: string, wraps: Wrap[]): string {
    const taken = new Set(wraps.filter((w) => w.type === 'passkey').map((w) => (typeof w.label === 'string' && w.label ? w.label : 'Passkey')));
    if (!taken.has(label)) return label;
    let n = 2;
    while (taken.has(`${label} ${n}`)) n++;
    return `${label} ${n}`;
}

/** Add a passkey (just made, see createPasskey) to `sealed`, opened with `proof`. `label` names it in
 *  the list. A wrap kept for the same passkey is replaced. `dropPin`: the PIN wraps go (the PIN can't
 *  open the wallet in this browser any more, and the passkey takes its place). */
export async function withPasskey(sealed: string, proof: UnlockProof, passkey: NewPasskey, label: string,
                                  store: DeviceKeyStore = deviceKeyStore(), dropPin = false): Promise<string> {
    const env = parse(sealed);
    const raw = await rawFromProof(env, proof, store);
    try {
        const others = env.wraps.filter((w) => !(w.type === 'passkey' && w.cred === passkey.cred) && !(dropPin && methodOf(w) === 'pin'));
        const wrap = await passkeyWrap(env.id, raw, passkey, distinctLabel(label, others));
        return serialize({ ...env, wraps: [...others, wrap] });
    } finally {
        raw.fill(0);
    }
}

/** `sealed` without the passkey `cred` (no secret needed: it only takes a way in away). Throws
 *  LastWayInError when it is the only way in left in this browser (no PIN, no other passkey). */
export function withoutPasskey(sealed: string, cred: string): string {
    return serialize(keepingAWayIn(parse(sealed), (w) => !(w.type === 'passkey' && w.cred === cred)));
}

/** Open `sealed` with the keys of the open wallet (it was saved in another tab). Throws
 *  WrongPinError when it is another wallet or can't be opened with them. */
export async function openV3WithKeys<T>(sealed: string, keys: VaultKeys): Promise<T> {
    try {
        const env = parse(sealed);
        if (env.id !== keys.id) throw new WrongSecret();
        return await decryptData<T>(env, keys);
    } catch {
        throw new WrongPinError();
    }
}

/** `data` encrypted with the open wallet's keys, with the wraps of `stored` (the wallet as stored
 *  now, so a wrap changed in another tab isn't undone). Throws when `stored` is another wallet. */
export async function sealV3(data: unknown, keys: VaultKeys, stored: string): Promise<string> {
    const env = parse(stored);
    if (env.id !== keys.id) throw new Error('the stored wallet was replaced');
    return serialize({ ...env, data: await encryptData(data, keys) });
}

/** The ways a new wallet of this format opens with: a PIN, a passkey or both, and a pass-phrase or not. */
export interface NewWalletWays {
    /** the key the PIN was just checked (or chosen) with */
    pinKey?: PinKey;
    /** a passkey just made, and the name it gets in the list */
    passkey?: { made: NewPasskey; label: string };
    phrase?: { text: string; kind?: PassPhraseKind };
}

/** A new wallet of this format: a new data key, wrapped by each of `ways`. Throws LastWayInError
 *  without a PIN or a passkey (a pass-phrase alone isn't a way in for every day). */
export async function createV3With(data: unknown, ways: NewWalletWays, store: DeviceKeyStore = deviceKeyStore()):
    Promise<{ sealed: string; keys: VaultKeys }> {
    if (!ways.pinKey && !ways.passkey) throw new LastWayInError();
    const id = toB64(crypto.getRandomValues(new Uint8Array(16)));
    const raw = crypto.getRandomValues(new Uint8Array(32));
    try {
        const keys = await keysFor(id, raw);
        const wraps: Wrap[] = [];
        if (ways.phrase) wraps.push(await passPhraseWrap(id, raw, ways.phrase.text, Date.now(), ways.phrase.kind));
        if (ways.pinKey) wraps.push(await pinWrap(id, raw, ways.pinKey, store, { device: !!ways.phrase }));
        if (ways.passkey) wraps.push(await passkeyWrap(id, raw, ways.passkey.made, ways.passkey.label));
        return { sealed: serialize({ v: 3, id, data: await encryptData(data, keys), wraps }), keys };
    } finally {
        raw.fill(0);
    }
}

/**
 * A wallet with a pass-phrase, made from data that so far had only a PIN: a new data key, wrapped by
 * the pass-phrase and by the PIN (`pinKey`, the key the PIN was just checked with).
 */
export async function createV3(data: unknown, phrase: string, pinKey: PinKey, store: DeviceKeyStore = deviceKeyStore(),
                               kind?: PassPhraseKind): Promise<{ sealed: string; keys: VaultKeys }> {
    return createV3With(data, { pinKey, phrase: { text: phrase, kind } }, store);
}

/** Lock `sealed` with a new PIN (`pin`, or a key already derived from it), opened with `proof`.
 *  Also used for a backup token, which has no PIN wrap yet. */
export async function withNewPin(sealed: string, proof: UnlockProof, pin: string | PinKey, store: DeviceKeyStore = deviceKeyStore()):
    Promise<{ sealed: string; keys: VaultKeys }> {
    const env = parse(sealed);
    const raw = await rawFromProof(env, proof, store);
    try {
        const pinKey = typeof pin === 'string' ? await newPinKey(pin) : pin;
        const keys = await keysFor(env.id, raw);
        // a PIN change keeps the device key, and fails rather than lose it while the key store can't be
        // read (also when a passkey stands in for the PIN); opened with the pass-phrase (the PIN no
        // longer works here), it goes on without one then. A passkey opens a wallet whose device key is
        // gone too: the store then answers that it has none, and a new key is made.
        const keepDeviceKey = proof.method !== 'passphrase' && env.wraps.some((w) => w.type === 'pin-device');
        const wrap = await pinWrap(env.id, raw, pinKey, store, { device: hasPassPhraseWrap(env), hadDeviceKey: keepDeviceKey });
        return { sealed: serialize(withWrap(env, 'pin', wrap)), keys };
    } finally {
        raw.fill(0);
    }
}

/** Replace the pass-phrase of `sealed`, opened with `proof`. Backups made before keep the old one. A
 *  first pass-phrase confirmed with the PIN binds the PIN to this browser's device key at once (with
 *  another way in, that waits for the next unlock with the PIN, see openV3). */
export async function withNewPassPhrase(sealed: string, proof: UnlockProof, phrase: string, store: DeviceKeyStore = deviceKeyStore(),
                                        kind?: PassPhraseKind): Promise<string> {
    const env = parse(sealed);
    const raw = await rawFromProof(env, proof, store);
    try {
        let next = withWrap(env, 'passphrase', await passPhraseWrap(env.id, raw, phrase, Date.now(), kind));
        const { key, kdf, ref } = proof.secretKey;
        if (proof.method === 'pin' && kdf && env.wraps.some((w) => w.type === 'pin' && w.salt === ref)) {
            try {
                const bound = await pinWrap(env.id, raw, { key, kdf, salt: ref }, store, { device: true });
                if (bound.type === 'pin-device') next = withWrap(next, 'pin', bound);
            } catch {
                // the key store can't be used right now: the next unlock with the PIN tries again
            }
        }
        return serialize(next);
    } finally {
        raw.fill(0);
    }
}

/** What goes into a backup token: the wraps that work anywhere (not the ones tied to this browser).
 *  A wallet without a pass-phrase puts in its PIN (the wrap without the device layer, see pinWrap). */
export function portableV3(sealed: string): string {
    const env = parse(sealed);
    const keep = hasPassPhraseWrap(env) ? (w: Wrap) => HANDLERS[w.type]?.portable === true : (w: Wrap) => w.type === 'pin';
    return serialize({ ...env, wraps: env.wraps.filter(keep) });
}

/** `sealed` as a short backup token holds it: portableV3 with its data packed. */
export async function packedV3(sealed: string, keys: VaultKeys): Promise<string> {
    const env = parse(portableV3(sealed));
    if (env.id !== keys.id) throw new Error('another wallet');
    const plain = packData(await decryptData<unknown>(env, keys));
    const data: EncryptedData = { ...(await gcmEncrypt(keys.data, plain, aad(env.id, 'backup'))), packed: true };
    return serialize({ ...env, data });
}

/** What a backup token of `sealed` opens with: its pass-phrase, its PIN (a wallet without a
 *  pass-phrase), or nothing yet (a passkey only): null. */
export function backupLockOf(sealed: string): 'passphrase' | 'pin' | null {
    let env: Envelope;
    try {
        env = parse(sealed);
    } catch {
        return null;
    }
    if (hasPassPhraseWrap(env)) return 'passphrase';
    return env.wraps.some((w) => w.type === 'pin') ? 'pin' : null;
}

/** A newer version made the keys for `method`: none of them can be used here, whatever is typed. */
export function isV3FromNewer(sealed: string, method: TypedMethod): boolean {
    try {
        const wraps = parse(sealed).wraps.filter((w) => methodOf(w) === method);
        return wraps.length > 0 && wraps.every((w) => isNewerKdf(w.kdf));
    } catch {
        return false;
    }
}

/** A passkey kept in a wallet: which one, the name it was given, when it was added (ms). */
export interface PasskeyInfo {
    cred: string;
    label: string;
    at: number | null;
}

export interface V3Info {
    id: string;
    /** it has a pass-phrase (which also makes backups possible) */
    hasPassPhrase: boolean;
    /** when the pass-phrase in it was set (ms), null without one */
    phraseSetAt: number | null;
    /** how that pass-phrase was made, when known */
    phraseKind: PassPhraseKind | null;
    /** how the PIN opens it here: with the device key, without one, or not at all (a backup token) */
    pin: 'pin-device' | 'pin' | null;
    /** the passkeys that open it here, in the order added */
    passkeys: PasskeyInfo[];
}

/** Facts about `sealed` that need no secret. Null when it isn't readable data of this format. */
export function v3Info(sealed: string): V3Info | null {
    let env: Envelope;
    try {
        env = parse(sealed);
    } catch {
        return null;
    }
    const phrases = env.wraps.filter((w) => w.type === 'passphrase' && typeof w.at === 'number')
        .sort((a, b) => (b.at as number) - (a.at as number));
    const pin = env.wraps.find((w) => w.type === 'pin-device') ? 'pin-device' : env.wraps.find((w) => w.type === 'pin') ? 'pin' : null;
    return {
        id: env.id,
        hasPassPhrase: env.wraps.some((w) => w.type === 'passphrase'),
        phraseSetAt: phrases.length ? phrases[0].at as number : null,
        phraseKind: phrases.length ? kindOf(phrases[0]) : null,
        pin,
        passkeys: env.wraps.filter((w) => w.type === 'passkey' && typeof w.cred === 'string').map((w) => ({
            cred: w.cred as string,
            label: typeof w.label === 'string' && w.label ? w.label : 'Passkey',
            at: typeof w.at === 'number' ? w.at : null,
        })),
    };
}

export interface V3UnlockState {
    /** the ways that can open it in this browser now, the usual one first */
    methods: UnlockMethod[];
    /** it has a PIN wrap for this browser, but the device key it needs is gone */
    deviceKeyMissing: boolean;
    phraseSetAt: number | null;
    phraseKind: PassPhraseKind | null;
}

/** How `sealed` can be opened in this browser now. */
export async function v3UnlockState(sealed: string, store: DeviceKeyStore = deviceKeyStore()): Promise<V3UnlockState> {
    const env = parse(sealed);
    const methods = new Set<UnlockMethod>();
    let deviceKeyMissing = false;
    for (const wrap of env.wraps) {
        const handler = HANDLERS[wrap.type];
        if (!handler) continue;
        if (await handler.available(env, wrap, store)) methods.add(handler.method);
        else if (wrap.type === 'pin-device') deviceKeyMissing = true;
    }
    if (methods.has('pin')) deviceKeyMissing = false;
    const info = v3Info(sealed);
    return { methods: UNLOCK_ORDER.filter((m) => methods.has(m)), deviceKeyMissing, phraseSetAt: info?.phraseSetAt ?? null, phraseKind: info?.phraseKind ?? null };
}
