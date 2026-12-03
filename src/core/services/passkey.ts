// services/passkey.ts — a passkey (Face ID, Touch ID, Windows Hello, a fingerprint, a phone or a
// security key) as one more way to open a wallet with a pass-phrase (see KeyVault).
//
// There is no server: the passkey isn't used to sign in anywhere. What opens the wallet is a secret the
// passkey gives for a value of ours (the WebAuthn PRF extension): 32 bytes that only that passkey, after
// Face ID or its PIN, gives for that value, the same each time and on every device it syncs to. The
// value (a random "salt", one per wallet: each passkey still gives its own secret for it) is kept beside
// the wallet; the secret never is. User verification is always required: a security key gives another
// secret without it.
//
// Not every browser or password manager gives the secret yet, so a passkey is never the only way in:
// the PIN and the pass-phrase stay. Whether a passkey gives it is known for sure only once one is made.
//
// The browser asks for the passkey only right after a click or tap (Safari is strict about it): the
// WebAuthn call is the first thing awaited in the functions below.

/** The passkey wasn't given: the prompt was cancelled or timed out, or there is no matching passkey
 *  here (the browser doesn't tell these apart). */
export class PasskeyCancelledError extends Error {
    constructor() {
        super('passkey cancelled');
        this.name = 'PasskeyCancelledError';
    }
}

/** This passkey, or the password manager keeping it, can't give the secret that opens the wallet. */
export class PasskeyPrfUnsupportedError extends Error {
    constructor() {
        super('passkey without PRF');
        this.name = 'PasskeyPrfUnsupportedError';
    }
}

/** The device or password manager already keeps a passkey for this wallet. */
export class PasskeyExistsError extends Error {
    constructor() {
        super('passkey already there');
        this.name = 'PasskeyExistsError';
    }
}

/** The passkey was made, but this browser gives its secret only when it is used, and wouldn't ask
 *  for it again without another click: `pending` is used once more from a click (see passkeySecret). */
export class PasskeyNeedsUseError extends Error {
    constructor(readonly pending: PasskeyCandidate) {
        super('use the new passkey once');
        this.name = 'PasskeyNeedsUseError';
    }
}

/** Passkeys can't be used in this browser (or on this page). */
export class PasskeyUnavailableError extends Error {
    constructor(cause?: unknown) {
        super('passkeys unavailable');
        this.name = 'PasskeyUnavailableError';
        if (cause !== undefined) (this as { cause?: unknown }).cause = cause;
    }
}

/** What a passkey gave: which one it was (base64url credential id) and its secret. */
export interface PasskeySecret {
    cred: string;
    prf: Uint8Array;
    /** the browser said the passkey is somewhere else than this device: a security key, or a phone
     *  through a QR code (a new one is named for that, not for this device; see passkeyLabel) */
    elsewhere?: boolean;
}

/** A passkey just made: its secret is for `salt`. */
export interface NewPasskey extends PasskeySecret {
    salt: Uint8Array;
}

/** A passkey that may open the wallet, and the salt its secret is asked for. */
export interface PasskeyCandidate {
    cred: string;
    salt: Uint8Array;
}

interface PublicKeyCredentialStatics {
    getClientCapabilities?: () => Promise<Record<string, boolean>>;
    signalUnknownCredential?: (options: { rpId: string; credentialId: string }) => Promise<void>;
    isUserVerifyingPlatformAuthenticatorAvailable?: () => Promise<boolean>;
}

/** What the functions below use from the browser (tests give their own). */
export interface PasskeyEnv {
    credentials: Pick<CredentialsContainer, 'create' | 'get'> | null;
    publicKeyCredential: PublicKeyCredentialStatics | null;
    secureContext: boolean;
    /** the passkey's site: this page's host */
    rpId: string;
    userAgent: string;
    /** touch points: iPadOS Safari says it is a Mac, but has them */
    touchPoints?: number;
    /** where the passkeys this device keeps itself are noted (localStorage); none: not noted */
    storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
}

let prompts = 0;
const onPrompt = new Set<() => void>();
/** The browser is asking for a passkey now: reloading the page would take its prompt away. */
export const passkeyPromptOpen = () => prompts > 0;
/** `listener` is called right before the browser asks for one, whatever comes of it. Returns what
 *  stops that. */
export function onPasskeyPrompt(listener: () => void): () => void {
    onPrompt.add(listener);
    return () => { onPrompt.delete(listener); };
}
/** `ask` runs at once (a browser may allow a passkey only right from a click). */
async function prompted<T>(ask: () => Promise<T>): Promise<T> {
    prompts++;
    onPrompt.forEach((listener) => listener());
    try { return await ask(); } finally { prompts--; }
}

function browserEnv(): PasskeyEnv {
    const w = typeof window !== 'undefined' ? window : undefined;
    const nav = typeof navigator !== 'undefined' ? navigator : undefined;
    const pkc = w && 'PublicKeyCredential' in w ? (w as unknown as { PublicKeyCredential: PublicKeyCredentialStatics }).PublicKeyCredential : null;
    return {
        credentials: nav?.credentials && typeof nav.credentials.create === 'function' ? nav.credentials : null,
        publicKeyCredential: pkc ?? null,
        secureContext: !!w?.isSecureContext,
        rpId: w?.location?.hostname ?? '',
        userAgent: nav?.userAgent ?? '',
        touchPoints: nav?.maxTouchPoints ?? 0,
        storage: localStorageOrNone(),
    };
}

function localStorageOrNone(): Storage | null {
    try {
        return typeof window !== 'undefined' ? window.localStorage : null;
    } catch {
        return null; // blocked site data
    }
}

let currentEnv: () => PasskeyEnv = browserEnv;

/** Tests only: the browser the passkey functions see (undefined: the real one). */
export function setPasskeyEnvForTests(env: PasskeyEnv | undefined) {
    currentEnv = env ? () => env : browserEnv;
}

/** how long the browser waits for the passkey */
const TIMEOUT_MS = 120_000;

const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));

export function toB64url(bytes: Uint8Array): string {
    let s = '';
    bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(text: string): Uint8Array {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const asBytes = (v: BufferSource): Uint8Array =>
    v instanceof Uint8Array ? v : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v);

/** Basic checks without asking anything (no await: keeps the click's permission for the prompt). */
function usableEnv(): PasskeyEnv & { credentials: Pick<CredentialsContainer, 'create' | 'get'> } {
    const env = currentEnv();
    // in-app browsers (MetaMask's) are web views, where the app decides about passkeys: they don't work
    if (!env.secureContext || !env.credentials || !env.publicKeyCredential || /MetaMask/i.test(env.userAgent)) {
        throw new PasskeyUnavailableError();
    }
    return env as PasskeyEnv & { credentials: Pick<CredentialsContainer, 'create' | 'get'> };
}

// The passkeys this device keeps itself (Face ID, Touch ID, a fingerprint, Windows Hello), by id: the
// browser says so each time one is made or used here ('platform'; a phone or a security key is
// 'cross-platform'). Only ids, which the stored wallet shows anyway.
const ON_DEVICE_KEY = 'passkeysOnDevice';

function passkeysOnDevice(env: PasskeyEnv): string[] {
    try {
        const ids: unknown = JSON.parse(env.storage?.getItem(ON_DEVICE_KEY) ?? '[]');
        return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

function keepPasskeysOnDevice(env: PasskeyEnv, ids: string[]) {
    try {
        if (ids.length) env.storage?.setItem(ON_DEVICE_KEY, JSON.stringify(ids));
        else env.storage?.removeItem(ON_DEVICE_KEY);
    } catch {
        // site data blocked or full: the passkey is then only asked for from the button
    }
}

/** Notes where the passkey `cred` just was, as the browser said (nothing when it didn't). */
function noteWhere(env: PasskeyEnv, cred: string, attachment: unknown) {
    if (attachment !== 'platform' && attachment !== 'cross-platform') return;
    const others = passkeysOnDevice(env).filter((id) => id !== cred);
    keepPasskeysOnDevice(env, attachment === 'platform' ? [...others, cred] : others);
}

/** Stop noting `creds` as kept by this device (the password manager isn't told anything): e.g. a
 *  prompt asked for by itself was cancelled, where the passkey may be gone from this device. Using it
 *  here again notes it again. */
export function notOnThisDevice(creds: string[]): void {
    const env = currentEnv();
    keepPasskeysOnDevice(env, passkeysOnDevice(env).filter((id) => !creds.includes(id)));
}

/** Which of `creds` this device keeps itself, as seen when each was made or last used here. A hint
 *  only: one deleted from the password manager since stays listed until a prompt asked for by itself
 *  is cancelled (see notOnThisDevice), or one is made or used elsewhere. */
export function passkeysKeptHere(creds: string[]): string[] {
    try {
        const here = passkeysOnDevice(currentEnv());
        return creds.filter((c) => here.includes(c));
    } catch {
        return [];
    }
}

/** Whether one of `creds` is a passkey this device keeps itself (Face ID, Touch ID, a fingerprint,
 *  Windows Hello), as seen when it was made or last used here: then it may be asked for as the app
 *  opens, without a click first. Not for one on a phone or a security key, where the browser would
 *  open a QR code or ask for the key at once. False when it can't be told. */
export async function passkeyOnThisDevice(creds: string[]): Promise<boolean> {
    try {
        const env = usableEnv();
        const here = passkeysOnDevice(env);
        if (!creds.some((c) => here.includes(c))) return false;
        const pkc = env.publicKeyCredential;
        const check = pkc?.isUserVerifyingPlatformAuthenticatorAvailable;
        return check ? (await check.call(pkc)) === true : false;
    } catch {
        return false;
    }
}

/** A first answer to passkeysSupported, at once (without asking the browser about the PRF extension):
 *  so the lock screen doesn't pick another way while that answer comes. */
export function passkeysMaybeSupported(): boolean {
    try {
        usableEnv();
        return true;
    } catch {
        return false;
    }
}

/** Whether passkeys can be offered here: WebAuthn is there and the browser doesn't say it lacks the
 *  PRF extension. True doesn't promise a passkey will give the secret (see createPasskey). */
export async function passkeysSupported(): Promise<boolean> {
    let env;
    try {
        env = usableEnv();
    } catch {
        return false;
    }
    try {
        const caps = await env.publicKeyCredential?.getClientCapabilities?.();
        if (caps && caps['extension:prf'] === false) return false;
    } catch {
        // can't be told: offered, and a passkey that can't give the secret is then said to be so
    }
    return true;
}

function failure(e: unknown, creating: boolean): Error {
    const name = (e as { name?: string })?.name;
    if (name === 'NotAllowedError' || name === 'AbortError') return new PasskeyCancelledError();
    if (creating && name === 'InvalidStateError') return new PasskeyExistsError();
    return new PasskeyUnavailableError(e);
}

function prfOf(cred: PublicKeyCredential): { enabled?: boolean; first: Uint8Array | null } {
    let ext: AuthenticationExtensionsPRFOutputs | undefined;
    try {
        ext = cred.getClientExtensionResults?.().prf;
    } catch {
        ext = undefined;
    }
    const first = ext?.results?.first;
    return { enabled: ext?.enabled, first: first ? new Uint8Array(asBytes(first)) : null };
}

/** A new salt for a wallet's passkeys. */
export const newPasskeySalt = () => random(32);

/** The name a passkey is listed under in the password manager: neutral (nothing of the wallet in it),
 *  with the day it was made, to tell several apart. */
const passkeyName = (now = Date.now()) =>
    `Cold Wallet · ${new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;

/**
 * Make a passkey for a wallet and get its secret for `salt` (the wallet's passkey salt: the one its
 * passkeys already use, or a new one, see newPasskeySalt). `exclude`: passkeys the wallet already
 * has, so the same device or password manager doesn't make a second one. Some browsers give the
 * secret only when a passkey is used: it is then asked for at once (a second prompt); where the
 * browser wants another click for that, PasskeyNeedsUseError says which passkey to use. A passkey
 * that can't give the secret is let go (the password manager is told it is unused, where it listens)
 * and PasskeyPrfUnsupportedError thrown. Throws the other passkey errors too.
 */
export async function createPasskey({ salt, exclude = [] }: { salt: Uint8Array; exclude?: string[] }): Promise<NewPasskey> {
    const env = usableEnv();
    let made: PublicKeyCredential | null;
    try {
        made = await prompted(() => env.credentials.create({
            publicKey: {
                rp: { name: 'Cold Wallet' }, // its id is this page's host
                // a new id each time: a password manager replaces a passkey made for the same id
                user: { id: random(16), name: passkeyName(), displayName: 'Cold Wallet' },
                challenge: random(32), // nothing to prove to a server: only the secret matters
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
                authenticatorSelection: { residentKey: 'preferred', userVerification: 'required' },
                excludeCredentials: exclude.map((id) => ({ type: 'public-key', id: fromB64url(id) as Uint8Array<ArrayBuffer> })),
                attestation: 'none',
                timeout: TIMEOUT_MS,
                extensions: { prf: { eval: { first: salt as Uint8Array<ArrayBuffer> } } },
            },
        })) as PublicKeyCredential | null;
    } catch (e) {
        throw failure(e, true);
    }
    if (!made) throw new PasskeyCancelledError();
    const cred = toB64url(new Uint8Array(made.rawId));
    noteWhere(env, cred, made.authenticatorAttachment);
    const elsewhere = made.authenticatorAttachment === 'cross-platform';
    const prf = prfOf(made);
    if (prf.first) return { cred, prf: prf.first, salt, elsewhere };
    if (prf.enabled !== true) {
        forgetPasskey(cred);
        throw new PasskeyPrfUnsupportedError();
    }
    try {
        return { ...(await secretOfPendingPasskey({ cred, salt })), elsewhere };
    } catch (e) {
        if (e instanceof PasskeyCancelledError) throw new PasskeyNeedsUseError({ cred, salt });
        forgetPasskey(cred);
        throw e;
    }
}

/** The secret of a passkey just made (see PasskeyNeedsUseError). Call it right from a click. */
export async function secretOfPendingPasskey(pending: PasskeyCandidate): Promise<NewPasskey> {
    const secret = await passkeySecret([pending]);
    if (secret.cred !== pending.cred) throw new PasskeyCancelledError();
    return { ...secret, salt: pending.salt };
}

/**
 * Ask for one of `candidates` and get its secret. Throws PasskeyCancelledError (cancelled, or none of
 * them here), PasskeyPrfUnsupportedError (it gave no secret), PasskeyUnavailableError.
 */
export async function passkeySecret(candidates: PasskeyCandidate[]): Promise<PasskeySecret> {
    const env = usableEnv();
    if (!candidates.length) throw new PasskeyUnavailableError();
    // A wallet's passkeys share one salt: asked for with `eval`, which every browser with PRF reads.
    // Salts that differ (passkeys added before they were shared) need `evalByCredential`.
    const first = candidates[0].salt;
    const oneSalt = candidates.every((c) => c.salt.length === first.length && c.salt.every((b, i) => b === first[i]));
    const prf: AuthenticationExtensionsPRFInputs = oneSalt
        ? { eval: { first: first as Uint8Array<ArrayBuffer> } }
        : { evalByCredential: Object.fromEntries(candidates.map((c) => [c.cred, { first: c.salt as Uint8Array<ArrayBuffer> }])) };
    let got: PublicKeyCredential | null;
    try {
        got = await prompted(() => env.credentials.get({
            publicKey: {
                challenge: random(32),
                allowCredentials: candidates.map((c) => ({ type: 'public-key', id: fromB64url(c.cred) as Uint8Array<ArrayBuffer> })),
                userVerification: 'required',
                timeout: TIMEOUT_MS,
                extensions: { prf },
            },
        })) as PublicKeyCredential | null;
    } catch (e) {
        throw failure(e, false);
    }
    if (!got) throw new PasskeyCancelledError();
    const secret = prfOf(got).first;
    if (!secret) throw new PasskeyPrfUnsupportedError();
    const cred = toB64url(new Uint8Array(got.rawId));
    noteWhere(env, cred, got.authenticatorAttachment); // only one that works here is asked for by itself
    // where it is, as when it was made: a new passkey whose secret comes only on use is named from this
    return { cred, prf: secret, elsewhere: got.authenticatorAttachment === 'cross-platform' };
}

/** Tell the password manager that a passkey is no longer used, where it listens (it may then remove
 *  it), and stop noting it as kept by this device. Never rejects. */
export function forgetPasskey(cred: string): void {
    try {
        const env = currentEnv();
        keepPasskeysOnDevice(env, passkeysOnDevice(env).filter((id) => id !== cred));
        const signal = env.publicKeyCredential?.signalUnknownCredential;
        if (!signal || !env.rpId) return;
        void signal.call(env.publicKeyCredential, { rpId: env.rpId, credentialId: cred }).catch(() => undefined);
    } catch {
        // not supported here
    }
}

/** The name a new passkey is listed under: this device's, or, for one made on a security key or a
 *  phone, a name that says so (two passkeys both called "Mac" couldn't be told apart). */
export function passkeyLabel(made: Pick<NewPasskey, 'elsewhere'>): string {
    return made.elsewhere ? 'Security key or phone' : deviceLabel();
}

/** The kind of device this is ("iPhone", "Mac", …): the name a passkey made here is listed under, and what
 *  the texts about passkeys go by (see passkeyText). */
export function deviceLabel(userAgent: string = currentEnv().userAgent, touchPoints: number = currentEnv().touchPoints ?? 0): string {
    if (/iPhone/.test(userAgent)) return 'iPhone';
    if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'iPad';
    if (/Android/.test(userAgent)) return 'Android';
    if (/Macintosh|Mac OS X/.test(userAgent)) return 'Mac';
    if (/Windows/.test(userAgent)) return 'Windows';
    if (/CrOS/.test(userAgent)) return 'Chromebook';
    if (/Linux/.test(userAgent)) return 'Linux';
    return 'Passkey';
}
