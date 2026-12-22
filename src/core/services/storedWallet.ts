// services/storedWallet.ts — the wallet as it is stored: sealed and opened (with a PIN, the keys of an open session),
// made safe to keep, and what unlocking it is told and answers (see useUserDataService).
import UserData from "../domain/UserData";
import UserDataHolder from "../domain/UserDataHolder";
import cypherService from "./CypherService";
import {normalizeAmount} from "../utils/amount";
import {isNewerFormat, isSealed, NewerFormatError, open, openWithKey, seal, WrongPinError, type PinKey} from "./PinVault";
import {
    isV3, openV3WithKeys, sealV3, v3Info, type PassPhraseKind, type UnlockMethod, type UnlockProof, type VaultKeys,
} from "./KeyVault";

/** where the wallet is stored */
export const HOLDER_KEY = "userDataHolder";

export const DEFAULT_PIN_CODE = "0123456789"
export const unauthorizedId = "unauthorized";

/**
 * The PIN is never stored inside the data it protects. Older wallets kept a copy in
 * `settings.pinCode`; it is dropped on the next save.
 */
export function withoutStoredPin(userData: UserData): UserData {
    const settings = userData?.settings as (UserData["settings"] & { pinCode?: unknown }) | undefined;
    if (!settings || !("pinCode" in settings)) return userData;
    const rest = { ...settings };
    delete rest.pinCode;
    return { ...userData, settings: rest };
}

/**
 * A restored wallet gets its own cache key on this device (see walletCache): the backup's belongs to
 * the device it was made on.
 */
export function withoutCacheKey(userData: UserData): UserData {
    if (!userData || !("cacheKey" in userData)) return userData;
    const rest = { ...userData };
    delete rest.cacheKey;
    return rest;
}

/**
 * Bring decrypted user data up to today's rules without dropping anything: amounts are put in
 * canonical form (trailing zeros / exponents removed); values that can't be parsed are kept as-is
 * so nothing a user stored silently disappears. A missing assets list becomes empty.
 */
export function sanitizeUserData(data: UserData): UserData {
    if (!data || typeof data !== 'object') return data;
    if (!Array.isArray(data.assets)) return { ...data, assets: [] } as UserData;
    let changed = false;
    const assets = data.assets.map((a) => {
        if (!a || (typeof a.amount !== 'string' && typeof a.amount !== 'number')) return a;
        const canonical = normalizeAmount(a.amount);
        if (canonical === null || canonical === a.amount) return a;
        changed = true;
        return { ...a, amount: canonical };
    });
    return changed ? ({ ...data, assets } as UserData) : data;
}

/** The data of a wallet without a PIN (the demo's, the start screen's). */
export function plainData(holder: UserDataHolder): UserData {
    try {
        // Stored data may predate today's rules: canonicalise amounts, never drop entries.
        return sanitizeUserData(cypherService.decrypt<UserData>(holder.encryptedData, DEFAULT_PIN_CODE));
    } catch (e: unknown) {
        return new UserData(unauthorizedId);
    }
}

/** A holder for data without a PIN (the demo; a wallet before its PIN is set). */
export function initUserDataHolder(userData: UserData, demo = false): UserDataHolder {
    return new UserDataHolder(false, cypherService.encrypt(withoutStoredPin(userData), DEFAULT_PIN_CODE), demo)
}

/** A holder for data locked with a PIN-derived key. */
export async function sealUserDataHolder(userData: UserData, pinKey: PinKey): Promise<UserDataHolder> {
    return new UserDataHolder(true, await seal(withoutStoredPin(userData), pinKey), false)
}

/**
 * Open a PIN-locked holder. Data saved by older versions is read too; the caller re-saves it in
 * the current format. Throws WrongPinError on a wrong PIN or damaged data, NewerFormatError for data
 * saved by a newer version of the app; any other error means this browser couldn't do the work.
 */
export async function openUserDataHolder(holder: UserDataHolder, pin: string):
    Promise<{ data: UserData, pinKey: PinKey | null }> {
    if (isNewerFormat(holder.encryptedData)) throw new NewerFormatError();
    if (isSealed(holder.encryptedData)) {
        const {data, pinKey} = await open<UserData>(holder.encryptedData, pin);
        return {data, pinKey};
    }
    try {
        return {data: cypherService.decrypt<UserData>(holder.encryptedData, pin), pinKey: null};
    } catch {
        throw new WrongPinError();
    }
}

/** A backup that passed validation, ready to replace the stored wallet. */
export interface ImportedWallet {
    holder: UserDataHolder;
    data: UserData;
    /** set when the backup was opened with a PIN in the current format */
    pinKey: PinKey | null;
    /** set when the backup has a pass-phrase and was opened with it: a PIN for this device is then
     *  chosen before it is restored */
    phraseProof?: UnlockProof;
    /** set when the backup has no pass-phrase and was opened with its PIN (format with a data key):
     *  restored with that PIN, maybe with a passkey too */
    pinProof?: UnlockProof;
}

export interface Session {
    /** null: a wallet in the older format that this browser couldn't move to a PIN key (see unlock),
     *  or a wallet with a pass-phrase (see `vault`) */
    pinKey: PinKey | null;
    /** the PIN of such a wallet, needed to keep saving it in its own format; unset otherwise */
    legacyPin?: string;
    /** the keys of a wallet with a pass-phrase */
    vault?: VaultKeys;
    data: UserData;
}

/** The result of a right PIN (see verifyPin): lets the next step change the PIN or the pass-phrase
 *  without deriving the key again. */
export interface PinCheck {
    /** the key the PIN was checked with (a wallet without a pass-phrase in the current format) */
    pinKey: PinKey | null;
    /** a wallet with a pass-phrase */
    proof: UnlockProof | null;
}

/** The result of a right pass-phrase on the lock screen (see checkPassPhrase), or of a passkey (see
 *  checkPasskey): what a new PIN for this device is set with (see unlockWithPassPhrase). */
export interface PassPhraseCheck {
    proof: UnlockProof;
}

/** The result of a passkey that opens the stored wallet (see checkPasskey). */
export interface PasskeyCheck extends PassPhraseCheck {
    /** the wallet's PIN can't open it in this browser any more (its device key is gone): a PIN for this
     *  device is chosen first (see unlockWithPassPhrase); otherwise the passkey opens it at once (see
     *  unlockWithPasskey) */
    newPinNeeded: boolean;
}

/** How the locked wallet can be opened in this browser (for the lock screen). */
export interface UnlockOptions {
    /** the usual way first */
    methods: UnlockMethod[];
    /** the PIN can't open it here any more (site data was cleared): a passkey or the pass-phrase is needed */
    deviceKeyMissing: boolean;
    /** the wallet has a PIN (it may not work here, see deviceKeyMissing) */
    hasPin?: boolean;
    phraseSetAt: number | null;
    /** how the pass-phrase was made (generated words are asked for word by word), when known */
    phraseKind: PassPhraseKind | null;
}

export const PIN_ONLY: UnlockOptions = {methods: ['pin'], deviceKeyMissing: false, hasPin: true, phraseSetAt: null, phraseKind: null};

/** The PIN an older-format wallet was opened with: what its session seals with, having no keys. */
function legacyPinOf(session: Session): string {
    if (session.legacyPin === undefined) throw new Error('the open wallet holds nothing to seal it with');
    return session.legacyPin;
}

/** Seal `data` the way the open wallet is stored (`stored`: the wallet as stored now). */
export async function sealForSession(data: UserData, session: Session, stored: string): Promise<UserDataHolder> {
    if (session.vault) return new UserDataHolder(true, await sealV3(withoutStoredPin(data), session.vault, stored), false);
    if (session.pinKey) return sealUserDataHolder(data, session.pinKey);
    return new UserDataHolder(true, cypherService.encrypt(withoutStoredPin(data), legacyPinOf(session)), false);
}

/** Open stored data with what the open session holds (its keys, or the PIN of an older-format wallet). */
export async function openForSession(encrypted: string, session: Session): Promise<UserData> {
    if (session.vault) return openV3WithKeys<UserData>(encrypted, session.vault);
    if (session.pinKey) return openWithKey<UserData>(encrypted, session.pinKey);
    if (isSealed(encrypted)) throw new WrongPinError();
    try {
        return cypherService.decrypt<UserData>(encrypted, legacyPinOf(session));
    } catch {
        throw new WrongPinError();
    }
}

/** A passkey was made, but couldn't be added, and was let go: the wallet locked, or changed in
 *  another tab, meanwhile ('changed'), or its stored copy was cleared and it was forgotten here too
 *  ('forgotten'). */
export class PasskeyNotSavedError extends Error {
    constructor(readonly reason: 'changed' | 'forgotten' = 'changed') {
        super('the passkey was not saved');
        this.name = 'PasskeyNotSavedError';
    }
}

/** The passkeys of a stored wallet (none for a demo one). */
export function passkeysOf(holder: UserDataHolder): string[] {
    if (holder.demo || !isV3(holder.encryptedData)) return [];
    return v3Info(holder.encryptedData)?.passkeys.map((p) => p.cred) ?? [];
}

/** Why the wallet was locked while open: no activity, the user locked it, it was opened in another tab,
 *  it changed in another tab, an older copy of the app in another tab saved it, this browser's key for it
 *  disappeared, or the page was reloaded into the newer version that saved it. */
export type LockReason = 'idle' | 'manual' | 'opened' | 'elsewhere' | 'outdated' | 'device' | 'updated';

/** The passkey asked for as the app opens (see useUserDataService's passkeyOnOpen). */
export interface PasskeyOnOpen {
    /** resolves true where it is worth asking for: this device keeps one of the wallet's passkeys
     *  itself, and it wasn't asked for yet */
    worthAsking: () => Promise<boolean>;
    /** right before asking: false when it was asked for already (then it isn't) */
    claim: () => boolean;
    /** it was asked for already on this page (or before an update reloaded it) */
    asked: () => boolean;
    /** the prompt was cancelled (or the passkey is gone from this device, where the browser offers a
     *  phone or a key instead): not asked for by itself again until it is used here from the button */
    cancelled: () => void;
}
