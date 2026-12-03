// services/backupToken.ts — the text of a backup token.
//
// Short (made now): "cwb1_" + the bytes below in letters and digits (see base62): one word, so a double
// click selects all of it, wherever it is kept.
//   1 byte   what it opens with (see LOCK), + DEMO for a demo's backup
//   then, unless it is the demo's without a PIN:
//     4+1+1    Argon2id's memory, passes and lanes
//     16       its salt
//   then, for a wallet with a data key (cw3, see KeyVault):
//     16       the wallet's id
//     12+48    the data key, wrapped by what the token opens with
//     6+1      for a pass-phrase: when it was set (ms; 0: not known), how it was made
//   then
//     12+…     the wallet's data, packed (see backupData) and encrypted
//     4        a checksum of all the above: a token cut or changed on its way is told at once
//
// Long (made before, and where a short one can't be): the stored wallet as JSON in base64. Both are
// read, always (see parseBackupToken).
import UserDataHolder from '../domain/UserDataHolder';
import { isV3, openV3WithKeys, packedV3, portableV3, type VaultKeys } from './KeyVault';
import { fromB64, isSealed, openWithKey, packedV2, toB64, type PinKey } from './PinVault';
import { fullData, packData, unpackData } from './backupData';
import cypherService from './CypherService';
import { fromBase62, toBase62 } from '../utils/base62';

const PREFIX = 'cwb1_';
const VERSIONED = /cwb(\d+)_/;
const LOCK = { none: 0, pin: 1, dataKeyPin: 2, dataKeyPassPhrase: 3 } as const;
const DEMO = 0x80;
const KINDS = [undefined, 'generated', 'own'];
const ID = 16, SALT = 16, IV = 12, WRAPPED = 48, TAG = 16, CHECKSUM = 4;

/** What opens the stored wallet now: the keys of the open wallet, or (a wallet without a PIN, the
 *  demo) the one `stored` is kept with. */
export interface BackupKeys {
    vault?: VaultKeys;
    pinKey?: PinKey | null;
    noPin: string;
}

interface Secret { alg: string; m: number; t: number; p: number }

class Writer {
    private parts: Uint8Array[] = [];
    number(n: number, size: number) {
        const out = new Uint8Array(size);
        for (let i = size - 1; i >= 0; i--) { out[i] = n % 256; n = Math.floor(n / 256); }
        this.parts.push(out);
    }
    bytes(b: Uint8Array, size?: number) {
        if (size !== undefined && b.length !== size) throw new Error('backup: unexpected length');
        this.parts.push(b);
    }
    done(): Uint8Array<ArrayBuffer> {
        const out = new Uint8Array(this.parts.reduce((n, p) => n + p.length, 0));
        this.parts.reduce((at, p) => { out.set(p, at); return at + p.length; }, 0);
        return out;
    }
}

class Reader {
    private at = 0;
    constructor(private all: Uint8Array) {}
    bytes(size: number): Uint8Array {
        if (size < 0 || this.at + size > this.all.length) throw new Error('backup: incomplete');
        this.at += size;
        return this.all.subarray(this.at - size, this.at);
    }
    number(size: number): number {
        return this.bytes(size).reduce((n, b) => n * 256 + b, 0);
    }
    rest(): Uint8Array { return this.bytes(this.all.length - this.at); }
}

const checksum = async (bytes: Uint8Array<ArrayBuffer>) =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)).subarray(0, CHECKSUM);

const utf8 = new TextEncoder();
/** The JSON inside "cw2." / "cw3." data (both are base64 of it). */
const envelopeOf = (sealed: string) => JSON.parse(new TextDecoder().decode(fromB64(sealed.slice(4))));
const sealedOf = (prefix: string, envelope: unknown) => prefix + toB64(utf8.encode(JSON.stringify(envelope)));

/** The key for the demo, which has no secret of its own (see BackupKeys). */
async function openKey(noPin: string): Promise<CryptoKey> {
    const raw = await crypto.subtle.digest('SHA-256', utf8.encode(`cwb1|${noPin}`));
    return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

async function encode(holder: UserDataHolder, noPin: string): Promise<string> {
    const out = new Writer();
    const demo = holder.demo ? DEMO : 0;
    const secret = (kdf: Secret, salt: string) => {
        if (kdf.alg !== 'argon2id') throw new Error('backup: unexpected key derivation');
        out.number(kdf.m, 4);
        out.number(kdf.t, 1);
        out.number(kdf.p, 1);
        out.bytes(fromB64(salt), SALT);
    };
    const encrypted = (iv: string, ct: string) => { out.bytes(fromB64(iv), IV); out.bytes(fromB64(ct)); };
    if (!holder.pinCodeEncrypted) {
        out.number(LOCK.none + demo, 1);
        const iv = crypto.getRandomValues(new Uint8Array(IV));
        const plain = packData(cypherService.decrypt<unknown>(holder.encryptedData, noPin)) as Uint8Array<ArrayBuffer>;
        out.bytes(iv);
        out.bytes(new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await openKey(noPin), plain)));
    } else if (isV3(holder.encryptedData)) {
        const env = envelopeOf(holder.encryptedData);
        if (env.wraps.length !== 1) throw new Error('backup: one way in expected');
        const [wrap] = env.wraps;
        const phrase = wrap.type === 'passphrase';
        if (!phrase && wrap.type !== 'pin') throw new Error('backup: unexpected way in');
        out.number((phrase ? LOCK.dataKeyPassPhrase : LOCK.dataKeyPin) + demo, 1);
        secret(wrap.kdf, wrap.salt);
        out.bytes(fromB64(env.id), ID);
        out.bytes(fromB64(wrap.iv), IV);
        out.bytes(fromB64(wrap.ct), WRAPPED);
        if (phrase) {
            out.number(wrap.at ?? 0, 6);
            out.number(KINDS.indexOf(wrap.kind), 1);
        }
        encrypted(env.data.iv, env.data.ct);
    } else {
        const env = envelopeOf(holder.encryptedData);
        out.number(LOCK.pin + demo, 1);
        secret(env.kdf, env.salt);
        encrypted(env.iv, env.ct);
    }
    const body = out.done();
    const token = new Writer();
    token.bytes(body);
    token.bytes(await checksum(body));
    return PREFIX + toBase62(token.done());
}

async function decode(bytes: Uint8Array<ArrayBuffer>, noPin: string): Promise<UserDataHolder> {
    const body = bytes.slice(0, Math.max(0, bytes.length - CHECKSUM));
    const sum = await checksum(body);
    if (bytes.length <= CHECKSUM || sum.some((b, i) => b !== bytes[body.length + i])) throw new Error('backup: damaged');
    const r = new Reader(body);
    const first = r.number(1);
    const demo = (first & DEMO) !== 0;
    const lock = first & ~DEMO;
    if (lock > LOCK.dataKeyPassPhrase) throw new Error('backup: unexpected way in');
    const b64 = (size: number) => toB64(r.bytes(size));
    const encrypted = () => {
        const iv = b64(IV), ct = r.rest();
        if (ct.length < TAG) throw new Error('backup: incomplete');
        return { iv, ct: toB64(ct), packed: true };
    };
    if (lock === LOCK.none) {
        const { iv, ct } = encrypted();
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(iv) }, await openKey(noPin), fromB64(ct));
        return new UserDataHolder(false, cypherService.encrypt(unpackData(new Uint8Array(plain)), noPin), demo);
    }
    const kdf = { alg: 'argon2id', m: r.number(4), t: r.number(1), p: r.number(1) };
    const salt = b64(SALT);
    if (lock === LOCK.pin) return new UserDataHolder(true, sealedOf('cw2.', { kdf, salt, ...encrypted() }), demo);
    const id = b64(ID);
    const wrap: Record<string, unknown> = {
        type: lock === LOCK.dataKeyPassPhrase ? 'passphrase' : 'pin', kdf, salt, iv: b64(IV), ct: b64(WRAPPED),
    };
    if (lock === LOCK.dataKeyPassPhrase) {
        const at = r.number(6), kind = KINDS[r.number(1)];
        if (at) wrap.at = at;
        if (kind) wrap.kind = kind;
    }
    return new UserDataHolder(true, sealedOf('cw3.', { v: 3, id, data: encrypted(), wraps: [wrap] }), demo);
}

/** Equal as JSON, whatever the order of the fields. */
function same(a: unknown, b: unknown): boolean {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
    const left = Object.entries(a).filter(([, v]) => v !== undefined);
    const right = new Map(Object.entries(b).filter(([, v]) => v !== undefined));
    return left.length === right.size && left.every(([k, v]) => right.has(k) && same(v, right.get(k)));
}

/** The data of a holder, opened with the keys of the open wallet (no PIN is asked for). */
function dataOf(holder: UserDataHolder, keys: BackupKeys): Promise<unknown> | unknown {
    if (!holder.pinCodeEncrypted) return cypherService.decrypt<unknown>(holder.encryptedData, keys.noPin);
    if (isV3(holder.encryptedData) && keys.vault) return openV3WithKeys<unknown>(holder.encryptedData, keys.vault);
    if (isSealed(holder.encryptedData) && keys.pinKey) return openWithKey<unknown>(holder.encryptedData, keys.pinKey);
    throw new Error('backup: no key for this wallet');
}

/**
 * A short backup token of the stored wallet, with what opens it anywhere (its pass-phrase, or else its
 * PIN). It is read back before it is handed over: the same way in, and the same data. Rejects when
 * it can't be made (see longBackupToken).
 */
export async function shortBackupToken(stored: UserDataHolder, keys: BackupKeys): Promise<string> {
    let packed = stored;
    if (stored.pinCodeEncrypted) {
        const encrypted = isV3(stored.encryptedData) && keys.vault ? await packedV3(stored.encryptedData, keys.vault)
            : isSealed(stored.encryptedData) && keys.pinKey ? await packedV2(stored.encryptedData, keys.pinKey)
                : null;
        if (!encrypted) throw new Error('backup: no key for this wallet');
        packed = new UserDataHolder(true, encrypted, stored.demo);
    }
    const token = await encode(packed, keys.noPin);
    const back = await readShortToken(token, keys.noPin);
    const ok = back instanceof UserDataHolder && back.demo === !!stored.demo
        && (!stored.pinCodeEncrypted || same(envelopeOf(back.encryptedData), envelopeOf(packed.encryptedData)))
        && same(await dataOf(back, keys), fullData(await dataOf(stored, keys)));
    if (!ok) throw new Error('backup: the token does not read back');
    return token;
}

/** The token as earlier versions made it: for a wallet a short one can't be made of (one in an older
 *  format that this browser couldn't move to the current one). */
export function longBackupToken(stored: UserDataHolder): string {
    const data = { ...stored };
    // only what opens it anywhere: nothing that works only in this browser
    if (isV3(data.encryptedData)) data.encryptedData = portableV3(data.encryptedData);
    return Buffer.from(encodeURIComponent(JSON.stringify(data)), 'ascii').toString('base64');
}

/** A token kept in lines of 70 characters, with text after it, is looked for this far. */
const MAX_PIECES = 300;

/**
 * The wallet in a short token, its data still encrypted and packed: opening it gives the data, which is
 * then sealed again as usual before it is stored. What came along with the token is left out: line
 * breaks, quotes, the marks of a quoted message, characters that can't be seen, and the text before and
 * after it (a signature, the time of a message). Its checksum tells where it ends, and whether it is
 * whole. Null: not a short token. `noPin`: see BackupKeys.
 */
export async function readShortToken(text: string, noPin: string): Promise<UserDataHolder | 'damaged' | 'newer-version' | null> {
    const pieces = text.split(/[^0-9A-Za-z_]+/);
    const kept = pieces.join('');
    const version = VERSIONED.exec(kept);
    if (!version) return null;
    if (Number(version[1]) > 1) return 'newer-version';
    const start = version.index + version[0].length;
    const ends = [kept.length]; // usually nothing follows it
    // two tokens: not for us to choose which one
    if (!VERSIONED.test(kept.slice(start))) {
        let end = 0;
        for (const piece of pieces) {
            end += piece.length;
            if (end > start && end < kept.length && ends.length <= MAX_PIECES) ends.push(end);
        }
    }
    for (const end of ends) {
        try {
            return await decode(fromBase62(kept.slice(start, end).replace(/_/g, '')), noPin);
        } catch {
            // it doesn't end here
        }
    }
    return 'damaged';
}
