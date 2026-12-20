// integrations/ccxt/signingKey.ts — the Ed25519 key an exchange's API is signed with where it gives no secret (Revolut X):
// the user makes the pair, gives the exchange its public half, and keeps the private one here, where the API secret of
// another exchange is kept. It is made here as well, on this device, as openssl or the exchange's own tools make it.
import {ed25519} from "@noble/curves/ed25519";

/** Exchanges whose `privateKey` (in ccxt's words) is such a key, and not a wallet's. */
const SIGNED_WITH_OWN_KEY = new Set(['revolutx']);
export const signsWithOwnKey = (exchange: string): boolean => SIGNED_WITH_OWN_KEY.has(exchange);

const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (b) => parseInt(b, 16));
/** What stands before the 32 bytes of a private key (PKCS #8, as openssl writes it), and of a public one (SPKI). */
const PRIVATE_BEFORE = bytes('302e020100300506032b657004220420');
const PUBLIC_BEFORE = bytes('302a300506032b6570032100');
/** …and the same, from the version on, in one that carries the public key too (PKCS #8 v2). */
const V2_VERSION = bytes('020101300506032b657004220420');

const startsWith = (all: Uint8Array, part: Uint8Array, at = 0) =>
    all.length >= at + part.length && part.every((b, i) => all[at + i] === b);

function decode(text: string): Uint8Array | null {
    const body = text.replace(/-----(BEGIN|END) [^-]+-----/g, '')
        // (a key pasted from where its line breaks were written out as \n)
        .replace(/\\[rn]/g, '').replace(/\s+/g, '');
    if (!body || !/^[A-Za-z0-9+/]+=*$/.test(body)) return null;
    try {
        return Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
    } catch {
        return null;
    }
}

/** What is given as a private key: its 32 bytes; 'public' where it is the public half; null where it is neither. */
export function readSigningKey(text: string): Uint8Array | 'public' | null {
    if (/BEGIN PUBLIC KEY/.test(text)) return 'public';
    // (one of OpenSSH's own form, or encrypted with a password, isn't read: openssl gives neither)
    if (/BEGIN (?!PRIVATE KEY)[A-Z ]*PRIVATE KEY/.test(text)) return null;
    const der = decode(text);
    if (!der) return null;
    if (der.length === 48 && startsWith(der, PRIVATE_BEFORE)) return der.slice(16);
    // (30 len, then the same as v1 from the version on, then the public key: what is after the 32 bytes isn't needed)
    if (der.length > 48 && der[0] === 0x30 && startsWith(der, V2_VERSION, 2)) return der.slice(16, 48);
    if (der.length === 44 && startsWith(der, PUBLIC_BEFORE)) return 'public';
    return null;
}

const pem = (label: string, der: Uint8Array) =>
    `-----BEGIN ${label}-----\n${btoa(String.fromCharCode(...der))}\n-----END ${label}-----\n`;
const privatePem = (key: Uint8Array) => pem('PRIVATE KEY', new Uint8Array([...PRIVATE_BEFORE, ...key]));

/** The private key as ccxt reads it (it takes the last 32 bytes of the shortest form); as it is where it isn't one, for
 *  ccxt to say it can't sign with it. */
export function signingKeyForCcxt(text: string): string {
    const key = readSigningKey(text);
    return key instanceof Uint8Array ? privatePem(key) : text;
}

/** The public half of a private key, as the exchange takes it (with its BEGIN and END lines); null: it isn't one. */
export function publicKeyOf(text: string): string | null {
    const key = readSigningKey(text);
    return key instanceof Uint8Array ? pem('PUBLIC KEY', new Uint8Array([...PUBLIC_BEFORE, ...ed25519.getPublicKey(key)])) : null;
}

/** A new private key, made on this device (its bytes are the browser's random ones). */
export const newSigningKey = (): string => privatePem(ed25519.utils.randomPrivateKey());
