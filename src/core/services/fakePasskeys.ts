// services/fakePasskeys.ts — tests only: a browser with passkeys, without a real authenticator. Each
// passkey has its own random secret; its PRF result for a salt is SHA-256(secret || salt), so the same
// passkey gives the same result for the same salt, as a real one does.
import { fromB64url, setPasskeyEnvForTests, toB64url, type PasskeyEnv } from './passkey';

type FakeMode = 'ok' | 'cancel' | 'no-prf' | 'prf-on-use-only' | 'broken';

export interface FakePasskeys {
    env: PasskeyEnv;
    /** the passkeys made, by base64url id */
    passkeys: Map<string, Uint8Array>;
    /** what the next prompt does: give the passkey (default), or fail like the browser would */
    next: FakeMode;
    /** what the prompts after that do, in turn (before `next` is used again) */
    queue: FakeMode[];
    /** the passkey picked when asked (default: the first allowed one there is) */
    pick?: string;
    /** passkeys the password manager was told are unused */
    forgotten: string[];
    /** where the browser says the passkey it made or gave is: this device (default), a phone or a
     *  security key, or nothing */
    attachment: 'platform' | 'cross-platform' | null;
    /** this browser's site data (what the passkey functions note there) */
    storage: Map<string, string>;
    /** the last request's options */
    lastCreate?: CredentialCreationOptions;
    lastGet?: CredentialRequestOptions;
    /** stop being the browser the passkey functions see */
    uninstall(): void;
}

const bytes = (v: BufferSource): Uint8Array =>
    v instanceof Uint8Array ? v : ArrayBuffer.isView(v) ? new Uint8Array(v.buffer, v.byteOffset, v.byteLength) : new Uint8Array(v);

async function prf(secret: Uint8Array, salt: BufferSource): Promise<ArrayBuffer> {
    const s = bytes(salt);
    const joined = new Uint8Array(secret.length + s.length);
    joined.set(secret);
    joined.set(s, secret.length);
    return crypto.subtle.digest('SHA-256', joined);
}

const domError = (name: string) => Object.assign(new Error(name), { name });

export function installFakePasskeys(options: Partial<Pick<PasskeyEnv, 'userAgent' | 'secureContext'>> & { prfCapability?: boolean } = {}): FakePasskeys {
    const fake: FakePasskeys = {
        passkeys: new Map(),
        next: 'ok',
        queue: [],
        forgotten: [],
        attachment: 'platform',
        storage: new Map(),
        env: undefined as unknown as PasskeyEnv,
        uninstall: () => setPasskeyEnvForTests(undefined),
    };
    const credential = (id: Uint8Array, results: AuthenticationExtensionsPRFOutputs | undefined) => ({
        rawId: id.buffer.slice(id.byteOffset, id.byteOffset + id.byteLength),
        authenticatorAttachment: fake.attachment,
        getClientExtensionResults: () => (results ? { prf: results } : {}),
    });
    const takeNext = () => {
        const n = fake.next;
        fake.next = fake.queue.shift() ?? 'ok';
        return n;
    };
    fake.env = {
        secureContext: options.secureContext ?? true,
        rpId: 'localhost',
        storage: {
            getItem: (k: string) => fake.storage.get(k) ?? null,
            setItem: (k: string, v: string) => { fake.storage.set(k, v); },
            removeItem: (k: string) => { fake.storage.delete(k); },
        },
        userAgent: options.userAgent ?? 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15',
        publicKeyCredential: {
            getClientCapabilities: async (): Promise<Record<string, boolean>> => (options.prfCapability === undefined ? {} : { 'extension:prf': options.prfCapability }),
            signalUnknownCredential: async ({ credentialId }) => { fake.forgotten.push(credentialId); },
        },
        credentials: {
            async create(o?: CredentialCreationOptions) {
                fake.lastCreate = o;
                const pk = o?.publicKey;
                if (!pk) throw new TypeError('no publicKey options');
                const mode = takeNext();
                if (mode === 'cancel') throw domError('NotAllowedError');
                if (mode === 'broken') throw domError('NotReadableError'); // e.g. Chrome on Android
                if ((pk.excludeCredentials ?? []).some((c) => fake.passkeys.has(toB64url(bytes(c.id))))) throw domError('InvalidStateError');
                const id = crypto.getRandomValues(new Uint8Array(16));
                const secret = crypto.getRandomValues(new Uint8Array(32));
                fake.passkeys.set(toB64url(id), secret);
                if (mode === 'no-prf') return credential(id, { enabled: false }) as unknown as Credential;
                if (mode === 'prf-on-use-only') return credential(id, { enabled: true }) as unknown as Credential;
                const first = pk.extensions?.prf?.eval?.first;
                return credential(id, { enabled: true, results: first ? { first: await prf(secret, first) } : undefined }) as unknown as Credential;
            },
            async get(o?: CredentialRequestOptions) {
                fake.lastGet = o;
                const pk = o?.publicKey;
                if (!pk) throw new TypeError('no publicKey options');
                const mode = takeNext();
                if (mode === 'cancel') throw domError('NotAllowedError');
                if (mode === 'broken') throw domError('NotReadableError');
                const allowed = (pk.allowCredentials ?? []).map((c) => toB64url(bytes(c.id)));
                const id = fake.pick && allowed.includes(fake.pick) ? fake.pick : allowed.find((a) => fake.passkeys.has(a));
                const secret = id ? fake.passkeys.get(id) : undefined;
                if (!id || !secret) throw domError('NotAllowedError');
                const raw = fromB64url(id);
                if (mode === 'no-prf') return credential(raw, undefined) as unknown as Credential;
                const p = pk.extensions?.prf;
                const salt = p?.evalByCredential?.[id]?.first ?? p?.eval?.first;
                return credential(raw, salt ? { results: { first: await prf(secret, salt) } } : undefined) as unknown as Credential;
            },
        },
    };
    setPasskeyEnvForTests(fake.env);
    return fake;
}
