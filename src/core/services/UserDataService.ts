import UserData, {UserDataChange} from "../domain/UserData";
import UserDataHolder from "../domain/UserDataHolder";
import {useCallback, useEffect, useMemo, useRef, useState} from "react";
import cypherService from "./CypherService";
import UserDataStorageFactory from "../domain/UserDataStorageFactory";
import {normalizeAmount} from "../utils/amount";
import {
    isNewerFormat, isSealed, isWeakerThanCurrent, NewerFormatError, newPinKey, open, openWithKey, seal, WrongPinError,
    type PinKey,
} from "./PinVault";
import {
    createV3, createV3With, DeviceKeyMissingError, isV3, openV3, openV3WithKeys, openV3WithPasskey, openV3WithProof, passkeyCandidates, pinStatusHere, sealV3,
    v3Info, v3UnlockState, withNewPassPhrase, withNewPin, withoutPasskey, withPasskey, WrongPassPhraseError, WrongPasskeyError,
    type PassPhraseKind, type UnlockMethod, type UnlockProof, type V3Info, type VaultKeys,
} from "./KeyVault";
import {longBackupToken, shortBackupToken} from "./backupToken";
import {deviceKeyStore, type DeviceKeyStore} from "./DeviceKeyStore";
import {
    createPasskey, forgetPasskey, passkeyLabel, newPasskeySalt, notOnThisDevice, passkeyOnThisDevice, passkeysMaybeSupported, passkeysSupported, passkeySecret, secretOfPendingPasskey,
    type NewPasskey, type PasskeyCandidate,
} from "./passkey";

/** where the wallet is stored */
export const HOLDER_KEY = "userDataHolder";
/** how often an open wallet checks that what it is stored with is still there */
export const STILL_HERE_CHECK_MS = 10_000;
/** how many of this tab's latest saves are told from another tab's */
const OWN_KEPT = 5;

const newTabName = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const DEFAULT_PIN_CODE = "0123456789"
const unauthorizedId = "unauthorized";

/**
 * The PIN is never stored inside the data it protects. Older wallets kept a copy in
 * `settings.pinCode`; it is dropped on the next save.
 */
function withoutStoredPin(userData: UserData): UserData {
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
function withoutCacheKey(userData: UserData): UserData {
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
function plainData(holder: UserDataHolder): UserData {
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

interface Session {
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

const PIN_ONLY: UnlockOptions = {methods: ['pin'], deviceKeyMissing: false, hasPin: true, phraseSetAt: null, phraseKind: null};

/** Seal `data` the way the open wallet is stored (`stored`: the wallet as stored now). */
async function sealForSession(data: UserData, session: Session, stored: string): Promise<UserDataHolder> {
    if (session.vault) return new UserDataHolder(true, await sealV3(withoutStoredPin(data), session.vault, stored), false);
    if (session.pinKey) return sealUserDataHolder(data, session.pinKey);
    return new UserDataHolder(true, cypherService.encrypt(withoutStoredPin(data), session.legacyPin!), false);
}

/** Open stored data with what the open session holds (its keys, or the PIN of an older-format wallet). */
async function openForSession(encrypted: string, session: Session): Promise<UserData> {
    if (session.vault) return openV3WithKeys<UserData>(encrypted, session.vault);
    if (session.pinKey) return openWithKey<UserData>(encrypted, session.pinKey);
    if (isSealed(encrypted)) throw new WrongPinError();
    try {
        return cypherService.decrypt<UserData>(encrypted, session.legacyPin!);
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
function passkeysOf(holder: UserDataHolder): string[] {
    if (holder.demo || !isV3(holder.encryptedData)) return [];
    return v3Info(holder.encryptedData)?.passkeys.map((p) => p.cred) ?? [];
}

/** Why the wallet was locked while open: no activity, the user locked it, it was opened in another tab,
 *  it changed in another tab, an older copy of the app in another tab saved it, this browser's key for it
 *  disappeared, or the page was reloaded into the newer version that saved it. */
export type LockReason = 'idle' | 'manual' | 'opened' | 'elsewhere' | 'outdated' | 'device' | 'updated';

/** The passkey asked for as the app opens (see UserDataService's passkeyOnOpen). */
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

export default function UserDataService({storageFactory, demo = false, deviceKeys, lockedBefore = null, passkeyAskedBefore = false}: {
    storageFactory: UserDataStorageFactory,
    /** the demo page: every wallet written here is a demo one (a PIN or a pass-phrase set in the demo,
     *  a demo backup restored there), so it is never taken for a real one */
    demo?: boolean,
    /** where this browser's device keys are kept; the demo keeps its own in memory */
    deviceKeys?: DeviceKeyStore,
    /** why the wallet was locked before the page was reloaded by an update (see utils/update) */
    lockedBefore?: LockReason | null,
    /** the lock screen asked for the passkey by itself before an update reloaded the page */
    passkeyAskedBefore?: boolean,
}) {
    // read when used: tests swap the default store
    const keyStore = useCallback(() => deviceKeys ?? deviceKeyStore(), [deviceKeys]);

    const [userDataHolder, setStoredHolder]
        = storageFactory.createStorage(
        HOLDER_KEY, () => initUserDataHolder(new UserData(), true)
    );
    // The holder this tab last wrote or adopted. A different one in storage was written by another tab.
    const ownHolder = useRef(userDataHolder);
    // the last few of those as they are stored (a save lands in storage a moment after it is made)
    const ownSealed = useRef([userDataHolder.encryptedData]);
    const own = useCallback((holder: UserDataHolder) => {
        ownHolder.current = holder;
        ownSealed.current = [...ownSealed.current.slice(1 - OWN_KEPT), holder.encryptedData];
    }, []);
    const writeHolder = useCallback((written: UserDataHolder) => {
        const holder = demo && !written.demo ? new UserDataHolder(written.pinCodeEncrypted, written.encryptedData, true) : written;
        own(holder);
        setStoredHolder(holder);
    }, [setStoredHolder, demo, own]);

    // While a PIN-locked wallet is unlocked: its key and decrypted data, in memory only. The ref is
    // the latest value, also for callbacks created in an earlier render (e.g. a save that completes
    // after a network request): once locked, nothing but the PIN opens the wallet again.
    const [session, setSessionState] = useState<Session | null>(null);
    const sessionRef = useRef<Session | null>(null);
    const [lockReason, setLockReason] = useState<LockReason | null>(lockedBefore);
    // Bumped on every lock; work that started before it may not reopen the wallet.
    const epoch = useRef(0);

    // The wallet is open in one tab at a time, the one it was opened in last (unlocked, created, restored);
    // the others lock. Just showing the lock screen in a new tab locks nothing. Two open tabs would save
    // over each other's changes and balances, and ask every service twice.
    const openTab = storageFactory.openTab;
    const thisTab = useRef('');
    /** this tab took it, and that could be kept: another tab's name there means it is open in that one */
    const tookOpenTab = useRef(false);
    const openedElsewhere = useCallback(() => {
        if (!openTab || !tookOpenTab.current) return false;
        const tab = openTab.current();
        return tab !== null && tab !== thisTab.current;
    }, [openTab]);

    const openSession = useCallback((next: Session) => {
        // (opened now, not a change of the open one; a demo is nobody else's)
        if (!sessionRef.current && openTab && !ownHolder.current.demo) {
            thisTab.current ||= newTabName();
            tookOpenTab.current = openTab.take(thisTab.current);
        }
        sessionRef.current = next;
        setSessionState(next);
        setLockReason(null);
    }, [openTab]);
    const closeSession = useCallback((reason: LockReason | null) => {
        epoch.current++;
        sessionRef.current = null;
        setSessionState(null);
        setLockReason(reason);
    }, []);
    /** Opened in another tab since: this one locks (true). */
    const lockIfOpenedElsewhere = useCallback(() => {
        if (!sessionRef.current || !openedElsewhere()) return false;
        closeSession('opened');
        return true;
    }, [openedElsewhere, closeSession]);
    useEffect(() => openTab?.watch(() => { lockIfOpenedElsewhere(); }), [openTab, lockIfOpenedElsewhere]);

    // Saves are queued so they land in order; replacing the wallet (new, imported, demo, or changed
    // in another tab) bumps the generation so a save still in flight for the previous one is dropped.
    // So is one of a wallet opened in another tab meanwhile, once that tab has saved it: it would undo what
    // was changed there (a phone may put a tab to sleep in the middle of a save, for hours).
    // The returned promise says whether the write landed (false: dropped) and rejects if it failed.
    const writes = useRef<Promise<unknown>>(Promise.resolve());
    const generation = useRef(0);
    const enqueue = useCallback((write: (stillCurrent: () => boolean) => Promise<boolean>) => {
        const gen = generation.current;
        const savedElsewhere = () => {
            if (!openedElsewhere()) return false;
            const stored = storageFactory.storedSealed?.(HOLDER_KEY);
            return typeof stored === 'string' && !ownSealed.current.includes(stored);
        };
        const stillCurrent = () => gen === generation.current && !savedElsewhere();
        const run = writes.current.then(() => stillCurrent() ? write(stillCurrent) : false);
        writes.current = run.catch((e) => console.warn("could not save the wallet", e));
        return run;
    }, [openedElsewhere, storageFactory]);

    // The wallet was saved in another tab: take its data if it still opens with this tab's key,
    // otherwise (its PIN was changed there, or it was replaced) lock this tab. Data in the older
    // format, while this tab uses a PIN key, comes from an older copy of the app left open.
    useEffect(() => {
        if (userDataHolder === ownHolder.current) return;
        own(userDataHolder);
        generation.current++;
        const current = sessionRef.current;
        if (!current) return;
        const since = epoch.current;
        const adopt = async () => {
            if (!userDataHolder.pinCodeEncrypted) throw new WrongPinError();
            const data = sanitizeUserData(withoutStoredPin(await openForSession(userDataHolder.encryptedData, current)));
            if (!data?.id) throw new WrongPinError();
            return data;
        };
        const stored = userDataHolder.encryptedData;
        const fromOlderApp = userDataHolder.pinCodeEncrypted && !isNewerFormat(stored) && !isV3(stored)
            && (!!current.vault || !!current.pinKey) && !isSealed(stored);
        adopt().then(
            (data) => {
                if (epoch.current === since && ownHolder.current === userDataHolder) openSession({...current, data});
            },
            () => {
                if (epoch.current === since) closeSession(fromOlderApp ? 'outdated' : 'elsewhere');
            },
        );
    }, [userDataHolder, own, openSession, closeSession]);

    const userData: UserData = useMemo(() => {
        if (userDataHolder.pinCodeEncrypted) {
            return session?.data ?? new UserData(unauthorizedId);
        }
        return plainData(userDataHolder);
    }, [userDataHolder, session])

    const loggedIn = !!userData.id && userData.id !== unauthorizedId;
    const isDemoMode = userDataHolder.demo;
    // (a demo with a PIN set in it locks too: it shows how the PIN works)
    const shouldEnterPinCode = userDataHolder.pinCodeEncrypted && !session;

    // How the locked wallet can be opened here. First from what is stored (at once, so the lock screen
    // never shows a previous lock's answer), then, for a wallet with a pass-phrase, after looking for
    // the device key; worked out again on every lock and whenever the stored wallet changes.
    const storedUnlockOptions: UnlockOptions | null = useMemo(() => {
        if (!shouldEnterPinCode) return null;
        const stored = userDataHolder.encryptedData;
        if (!isV3(stored)) return PIN_ONLY;
        const info = v3Info(stored);
        const methods: UnlockMethod[] = [];
        if (info?.passkeys.length) methods.push('passkey');
        if (info?.pin) methods.push('pin');
        if (info?.hasPassPhrase) methods.push('passphrase');
        return {
            methods,
            deviceKeyMissing: false, hasPin: !!info?.pin, phraseSetAt: info?.phraseSetAt ?? null, phraseKind: info?.phraseKind ?? null,
        };
    }, [shouldEnterPinCode, userDataHolder]);
    const [checkedUnlockOptions, setCheckedUnlockOptions] = useState<{ holder: UserDataHolder, options: UnlockOptions } | null>(null);
    useEffect(() => {
        if (!shouldEnterPinCode) { setCheckedUnlockOptions(null); return; }
        const holder = userDataHolder;
        if (!isV3(holder.encryptedData)) return;
        let live = true;
        v3UnlockState(holder.encryptedData, keyStore()).then(
            (options) => { if (live) setCheckedUnlockOptions({holder, options: {...options, hasPin: !!v3Info(holder.encryptedData)?.pin}}); },
            () => undefined, // can't be told: what is stored stands; the PIN's check then says what went wrong
        );
        return () => { live = false; };
    }, [shouldEnterPinCode, userDataHolder, keyStore]);
    // Passkeys are offered only where this browser can use them, and never in the demo: it touches
    // nothing outside the page (no passkey asked for, made or looked up). The start screen (no wallet
    // yet, held like a demo one) offers them: a new wallet may be made with one.
    // A first answer at once, then the browser's own (it may say it lacks what passkeys need here).
    const inDemo = demo || (isDemoMode && (loggedIn || userDataHolder.pinCodeEncrypted));
    const [passkeysSupportedHere, setPasskeysSupportedHere] = useState(() => !inDemo && passkeysMaybeSupported());
    useEffect(() => {
        if (inDemo) return;
        let live = true;
        passkeysSupported().then((yes) => { if (live) setPasskeysSupportedHere(yes); }, () => undefined);
        return () => { live = false; };
    }, [inDemo]);
    const passkeysHere = passkeysSupportedHere && !inDemo;
    const anyUnlockOptions = shouldEnterPinCode && checkedUnlockOptions?.holder === userDataHolder
        ? checkedUnlockOptions.options : storedUnlockOptions;
    const unlockOptions = useMemo(
        () => (anyUnlockOptions && !passkeysHere && anyUnlockOptions.methods.includes('passkey')
            ? {...anyUnlockOptions, methods: anyUnlockOptions.methods.filter((m) => m !== 'passkey')}
            : anyUnlockOptions),
        [anyUnlockOptions, passkeysHere],
    );

    // While the wallet is open, what it is stored with must stay in place. Either can vanish behind the
    // app's back: the browser's data for the site cleared by its owner or by the browser, or on purpose
    // by someone who found the wallet open. Nothing is offered to put it right while open:
    //  - this browser's key for it is gone: the wallet locks at once; only the pass-phrase opens it;
    //  - the stored wallet is gone: it is forgotten here too, keys and data leave memory, and nothing
    //    is written back (removing it may be just what clearing the data was for).
    // Checked before every save, when the tab is shown or focused again, and every few seconds.
    // Only a wallet seen in storage (read from it, or found there after it was written) can have its
    // stored copy cleared: one whose write failed (storage full) was never there, so it stays open and
    // the user is told it isn't kept.
    const seenStored = useRef(storageFactory.isStored?.(HOLDER_KEY) ?? true);
    const [notStored, setNotStored] = useState(false);
    const storedStillThere = () => {
        const present = storageFactory.isStored?.(HOLDER_KEY);
        if (present === undefined) return true;
        if (present) { seenStored.current = true; setNotStored(false); return true; }
        if (!seenStored.current) { setNotStored(true); return true; }
        return false;
    };
    // The passkeys of a wallet that another one replaced open nothing any more: the password manager is
    // told (where it listens; it may then remove them), once the new wallet is stored. If storing it
    // failed (storage full), the old wallet is still the stored one, and its passkeys are kept.
    // One entry per replaced wallet: a replacement that wasn't stored may be followed by another one.
    const replacedPasskeys = useRef<{ sealed: string, creds: string[] }[]>([]);
    useEffect(() => {
        if (!replacedPasskeys.current.length) return;
        const stored = storageFactory.storedSealed ? storageFactory.storedSealed(HOLDER_KEY) : null;
        if (stored === undefined) return; // can't tell yet
        const gone = replacedPasskeys.current.filter((r) => r.sealed !== stored); // the one still stored stays
        replacedPasskeys.current = replacedPasskeys.current.filter((r) => r.sealed === stored);
        gone.forEach((r) => r.creds.forEach(forgetPasskey));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userDataHolder]);
    /** Another wallet takes the place of the stored one (new, imported, demo, forgotten). */
    const replacingWallet = () => {
        const old = ownHolder.current;
        const creds = passkeysOf(old);
        if (creds.length) replacedPasskeys.current = [...replacedPasskeys.current, {sealed: old.encryptedData, creds}];
        seenStored.current = false;
        setNotStored(false);
    };
    // Bumped each time an open or locked wallet is forgotten, so the screens around it reset too.
    const [forgottenCount, setForgottenCount] = useState(0);
    const forgetCleared = useCallback(() => {
        generation.current++; // saves still queued are dropped
        passkeysOf(ownHolder.current).forEach(forgetPasskey); // the stored copy is gone already
        closeSession(null);
        seenStored.current = false;
        setNotStored(false);
        writeHolder(initUserDataHolder(new UserData(), true)); // the start screen; such a holder is never stored
        void keyStore().keepOnly(null);
        setForgottenCount((n) => n + 1);
    }, [closeSession, writeHolder, keyStore]);
    /** The stored wallet was cleared while this was under way: it is forgotten (true), not written back. */
    const goneMeanwhile = () => {
        if (storedStillThere()) return false;
        forgetCleared();
        return true;
    };
    const checkStillHere = useCallback(async () => {
        const current = sessionRef.current;
        const holder = ownHolder.current;
        // the lock screen too: a locked wallet whose stored copy was cleared isn't offered for unlocking
        if (!current && !(holder.pinCodeEncrypted && !holder.demo)) return;
        if (!storedStillThere()) { forgetCleared(); return; }
        // (told at once where the tab is awake, see above)
        if (!current || lockIfOpenedElsewhere()) return;
        const stored = holder.encryptedData;
        if (!current.vault || !isV3(stored)) return;
        const status = await pinStatusHere(stored, keyStore());
        if (status === 'missing' && sessionRef.current?.vault === current.vault) closeSession('device');
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [forgetCleared, closeSession, lockIfOpenedElsewhere]);
    const watched = !!session || shouldEnterPinCode;
    useEffect(() => {
        if (!watched) return;
        void checkStillHere();
        const onShown = () => { if (document.visibilityState === 'visible') void checkStillHere(); };
        const onFocus = () => { void checkStillHere(); };
        document.addEventListener('visibilitychange', onShown);
        window.addEventListener('focus', onFocus);
        const timer = window.setInterval(() => { void checkStillHere(); }, STILL_HERE_CHECK_MS);
        return () => {
            document.removeEventListener('visibilitychange', onShown);
            window.removeEventListener('focus', onFocus);
            window.clearInterval(timer);
        };
    }, [watched, checkStillHere]);

    /** What the open (or locked) wallet opens with, when it is of the format with a data key (a
     *  passkey, a pass-phrase, or both); null for a wallet that has only a PIN. */
    const vaultInfo: V3Info | null = useMemo(
        () => (userDataHolder.pinCodeEncrypted ? v3Info(userDataHolder.encryptedData) : null),
        [userDataHolder],
    );

    /** Unlock with `pin`; false on a wrong PIN. Throws when this browser couldn't check it, or
     *  NewerFormatError (the stored wallet is left untouched). Data from older versions, or locked
     *  with weaker key parameters than today's, is re-saved on the way when this browser can derive
     *  a new key; otherwise it opens as it is and the next unlock tries again. */
    const unlock = async (pin: string): Promise<boolean> => {
        const holder = ownHolder.current;
        if (goneMeanwhile()) return false;
        if (isV3(holder.encryptedData)) return unlockV3(holder, pin);
        let opened;
        try {
            opened = await openUserDataHolder(holder, pin);
        } catch (e) {
            if (e instanceof WrongPinError) return false;
            throw e;
        }
        // replaced meanwhile (another tab): check the PIN against what is stored now
        if (ownHolder.current !== holder) return unlock(pin);
        const data = sanitizeUserData(withoutStoredPin(opened.data));
        if (!data?.id) return false;
        let pinKey = opened.pinKey;
        if (!pinKey || isWeakerThanCurrent(pinKey.kdf)) {
            let upgraded: { holder: UserDataHolder, pinKey: PinKey } | null = null;
            try {
                const fresh = await newPinKey(pin);
                upgraded = {holder: await sealUserDataHolder(data, fresh), pinKey: fresh};
            } catch {
                // e.g. not enough memory for the new key: keep the current key, or for data in the
                // older format keep that format (saved with the PIN); the next unlock tries again
            }
            if (ownHolder.current !== holder) return unlock(pin);
            if (goneMeanwhile()) return false;
            if (upgraded) {
                writeHolder(upgraded.holder);
                pinKey = upgraded.pinKey;
            }
        }
        if (goneMeanwhile()) return false;
        openSession(pinKey ? {pinKey, data} : {pinKey: null, legacyPin: pin, data});
        return true;
    };

    /** `unlock` for a wallet with a pass-phrase. Also throws DeviceKeyMissingError: the PIN can't
     *  open it in this browser any more, the pass-phrase is needed. */
    const unlockV3 = async (holder: UserDataHolder, pin: string): Promise<boolean> => {
        let opened;
        try {
            opened = await openV3<UserData>(holder.encryptedData, 'pin', pin, keyStore());
        } catch (e) {
            if (e instanceof WrongPinError) return false;
            throw e;
        }
        if (ownHolder.current !== holder) return unlock(pin);
        const data = sanitizeUserData(withoutStoredPin(opened.data));
        if (!data?.id) return false;
        if (goneMeanwhile()) return false;
        if (opened.upgraded) writeHolder(new UserDataHolder(true, opened.upgraded, false));
        openSession({pinKey: null, vault: opened.keys, data});
        return true;
    };

    /** Check `pin` against the stored wallet: null on a wrong PIN, otherwise what the next step (a new
     *  PIN, a pass-phrase) needs. Throws like `unlock`. Nothing else changes, except what an unlock
     *  with the PIN would put right too: the PIN bound to this browser's device key once the wallet has
     *  a pass-phrase (set with a passkey), or let go of it without one. */
    const verifyPin = async (pin: string): Promise<PinCheck | null> => {
        const holder = ownHolder.current;
        try {
            if (isV3(holder.encryptedData)) {
                const {proof, upgraded, rebound} = await openV3(holder.encryptedData, 'pin', pin, keyStore());
                if (rebound && upgraded) saveRebound(holder.encryptedData, upgraded);
                return {pinKey: null, proof};
            }
            const {pinKey} = await openUserDataHolder(holder, pin);
            return {pinKey, proof: null};
        } catch (e) {
            if (e instanceof WrongPinError) return null;
            // this browser's key for the wallet is gone (see checkStillHere): it locks at once
            if (e instanceof DeviceKeyMissingError && sessionRef.current) closeSession('device');
            throw e;
        }
    };

    /** Store `rebound` (see openV3) in place of `opened`, in the save queue, while the wallet stays open
     *  and nothing else was saved meanwhile (otherwise the next unlock or PIN check does it). The PIN
     *  key is the same, so a check made from `opened` still fits. */
    const saveRebound = (opened: string, rebound: string) => {
        const since = epoch.current;
        void enqueue(async (stillCurrent) => {
            if (epoch.current !== since || !sessionRef.current?.vault || !stillCurrent()) return false;
            if (ownHolder.current.encryptedData !== opened || !storedStillThere()) return false;
            writeHolder(new UserDataHolder(true, rebound, false));
            return true;
        });
    };

    /** Check a pass-phrase against the stored wallet: null when it is wrong. Throws when this browser
     *  couldn't check it. On the lock screen it comes before a new PIN (forgotten PIN, or a device key
     *  that is gone); while open, it stands in for the PIN that no longer works here (see setUserDataPin). */
    const checkPassPhrase = async (phrase: string): Promise<PassPhraseCheck | null> => {
        const holder = ownHolder.current;
        if (!isV3(holder.encryptedData)) return null;
        try {
            const {proof} = await openV3(holder.encryptedData, 'passphrase', phrase, keyStore());
            return {proof};
        } catch (e) {
            if (e instanceof WrongPassPhraseError) return null;
            throw e;
        }
    };

    /** After `checkPassPhrase` (or `checkPasskey`): lock the wallet with a new PIN for this device and
     *  open it. False when that no longer opens what is stored (changed in another tab meanwhile). */
    const unlockWithPassPhrase = async (check: PassPhraseCheck, pin: string): Promise<boolean> => {
        const pinKey = await newPinKey(pin);
        for (;;) {
            const holder = ownHolder.current;
            if (!isV3(holder.encryptedData)) return false;
            let made;
            try {
                made = await withNewPin(holder.encryptedData, check.proof, pinKey, keyStore());
            } catch (e) {
                if (e instanceof WrongPassPhraseError || e instanceof WrongPasskeyError) return false;
                throw e;
            }
            const data = sanitizeUserData(withoutStoredPin(await openV3WithKeys<UserData>(made.sealed, made.keys)));
            if (ownHolder.current !== holder) continue; // saved in another tab meanwhile: again, with that
            if (!data?.id) return false;
            if (goneMeanwhile()) return false;
            writeHolder(new UserDataHolder(true, made.sealed, false));
            openSession({pinKey: null, vault: made.keys, data});
            void keyStore().keepOnly(made.keys.id);
            return true;
        }
    };

    // the lock screen asked for the passkey by itself already (once per page load: one reloaded by an update
    // goes on from the page before)
    const passkeyAskedOnOpen = useRef(passkeyAskedBefore);
    /** As the app opens, the lock screen may ask for the passkey without a click: once per page load (a
     *  lock screen shown again doesn't), where one of the wallet's passkeys is kept by this device
     *  itself (Face ID, Touch ID, Windows Hello), not on a phone or a security key. */
    const passkeyOnOpen: PasskeyOnOpen = {
        worthAsking: async () => {
            const held = ownHolder.current;
            if (passkeyAskedOnOpen.current || demo || held.demo || !isV3(held.encryptedData)) return false;
            return passkeyOnThisDevice(passkeyCandidates(held.encryptedData).map((c) => c.cred));
        },
        claim: () => {
            if (passkeyAskedOnOpen.current) return false;
            passkeyAskedOnOpen.current = true;
            return true;
        },
        asked: () => passkeyAskedOnOpen.current,
        cancelled: () => {
            const held = ownHolder.current;
            if (isV3(held.encryptedData)) notOnThisDevice(passkeyCandidates(held.encryptedData).map((c) => c.cred));
        },
    };

    /** Ask for one of the wallet's passkeys and check it against the stored wallet, changing nothing:
     *  null when that passkey doesn't open it. Call it right from a click or tap (the browser asks for a
     *  passkey only then). Throws the passkey errors (see passkey.ts) and when this browser couldn't
     *  check it. On the lock screen, see unlockWithPasskey; while open, it stands in for the PIN.
     *  `except`: passkeys not to ask for (e.g. one about to be removed). */
    const checkPasskey = async (except: string[] = []): Promise<PasskeyCheck | null> => {
        const asked = ownHolder.current;
        if (demo || asked.demo || !isV3(asked.encryptedData)) return null;
        const secret = await passkeySecret(passkeyCandidates(asked.encryptedData).filter((c) => !except.includes(c.cred)));
        const stored = ownHolder.current.encryptedData; // it may have been saved in another tab meanwhile
        if (!isV3(stored)) return null;
        let proof: UnlockProof;
        try {
            ({proof} = await openV3WithPasskey<UserData>(stored, secret, keyStore()));
        } catch (e) {
            if (e instanceof WrongPasskeyError) return null;
            throw e;
        }
        const status = await pinStatusHere(stored, keyStore()).catch(() => 'unavailable' as const);
        return {proof, newPinNeeded: !!v3Info(stored)?.pin && status === 'missing'};
    };

    /** After `checkPassPhrase` on the lock screen: a new passkey opens the wallet on this device, in
     *  place of the PIN (forgotten, or one this browser can no longer use): the PIN goes, as it would
     *  for a new PIN. Call it right from a click. False when the pass-phrase no longer opens
     *  what is stored (changed in another tab meanwhile). Rejects with the passkey errors; after
     *  PasskeyNeedsUseError, called again with its `pending` passkey, from another click. */
    const unlockWithNewPasskey = async (check: PassPhraseCheck, pending?: PasskeyCandidate): Promise<boolean> => {
        const asked = ownHolder.current;
        if (demo || asked.demo || !isV3(asked.encryptedData)) return false;
        const made = await makePasskey(asked.encryptedData, pending);
        let done = false;
        try {
            for (;;) {
                const holder = ownHolder.current;
                if (!isV3(holder.encryptedData)) return false;
                let sealed: string, opened;
                try {
                    sealed = await withPasskey(holder.encryptedData, check.proof, made, passkeyLabel(made), keyStore(), true);
                    opened = await openV3WithProof<UserData>(sealed, check.proof, keyStore());
                } catch (e) {
                    if (e instanceof WrongPassPhraseError || e instanceof WrongPasskeyError) return false;
                    throw e;
                }
                if (ownHolder.current !== holder) continue; // saved in another tab meanwhile: again, with that
                const data = sanitizeUserData(withoutStoredPin(opened.data));
                if (!data?.id) return false;
                if (goneMeanwhile()) return false;
                writeHolder(new UserDataHolder(true, sealed, false));
                openSession({pinKey: null, vault: opened.keys, data});
                void keyStore().keepOnly(opened.keys.id);
                done = true;
                return true;
            }
        } finally {
            if (!done) forgetPasskey(made.cred);
        }
    };

    /** After `checkPasskey` (the PIN still works here): open the wallet. False when the passkey no
     *  longer opens what is stored (removed in another tab meanwhile). */
    const unlockWithPasskey = async (check: PasskeyCheck): Promise<boolean> => {
        const holder = ownHolder.current;
        if (goneMeanwhile() || !isV3(holder.encryptedData)) return false;
        let opened;
        try {
            opened = await openV3WithProof<UserData>(holder.encryptedData, check.proof, keyStore());
        } catch (e) {
            if (e instanceof WrongPasskeyError) return false;
            throw e;
        }
        if (ownHolder.current !== holder) return unlockWithPasskey(check);
        const data = sanitizeUserData(withoutStoredPin(opened.data));
        if (!data?.id) return false;
        if (goneMeanwhile()) return false;
        openSession({pinKey: null, vault: opened.keys, data});
        return true;
    };

    /** While open: a passkey in place of the PIN (see verifyPin). Null when it doesn't open the wallet.
     *  Call it right from a click. Throws like checkPasskey. `except`: passkeys not to ask for (one
     *  about to be removed: whichever answers is one that stays). */
    const verifyPasskey = async (except?: string[]): Promise<PinCheck | null> => {
        const check = await checkPasskey(except);
        return check ? {pinKey: null, proof: check.proof} : null;
    };

    /** While open: the pass-phrase in place of the PIN (a forgotten PIN, see verifyPin). Null when it
     *  is wrong. Throws when this browser couldn't check it. */
    const verifyPassPhrase = async (phrase: string): Promise<PinCheck | null> => {
        const check = await checkPassPhrase(phrase);
        return check ? {pinKey: null, proof: check.proof} : null;
    };

    /** A new passkey for the wallet stored as `sealed` (its passkeys share one salt, see passkeySecret),
     *  or the one made a moment ago whose secret comes only on use (`pending`). Must start right from
     *  a click: nothing may be awaited before it. */
    const makePasskey = (sealed: string | null, pending?: PasskeyCandidate): Promise<NewPasskey> => {
        if (pending) return secretOfPendingPasskey(pending);
        const info = sealed && isV3(sealed) ? v3Info(sealed) : null;
        return createPasskey({
            salt: (sealed && isV3(sealed) ? passkeyCandidates(sealed)[0]?.salt : undefined) ?? newPasskeySalt(),
            exclude: info?.passkeys.map((p) => p.cred) ?? [],
        });
    };

    /**
     * Add a passkey to the open wallet. Call it right from a click (the browser makes a passkey only
     * then). `check`: its current PIN or another way in, checked a moment ago (see verifyPin). A wallet
     * that had only a PIN is stored in the format with a data key from now on (its PIN and the passkey
     * open it; no pass-phrase yet). Rejects with the passkey errors, or when it could not be saved (it
     * locked meanwhile, another tab replaced it): the new passkey is then let go. After
     * PasskeyNeedsUseError, called again with its `pending` passkey, from another click.
     */
    const addPasskey = async (check: PinCheck, pending?: PasskeyCandidate): Promise<void> => {
        if (!loggedIn) throw new Error('the wallet is locked');
        if (demo || ownHolder.current.demo) throw new Error('no passkeys in the demo');
        const stored = ownHolder.current.encryptedData;
        const v3 = isV3(stored);
        if (v3 ? !check.proof : !check.pinKey && !sessionRef.current?.legacyPin) throw new Error('the current PIN is needed');
        const since = epoch.current;
        const made = await makePasskey(stored, pending);
        let saved = false, forgotten = false;
        try {
            saved = await enqueue(async (stillCurrent) => {
                const current = sessionRef.current;
                if (epoch.current !== since || !current) return false;
                if (!storedStillThere()) { forgotten = true; forgetCleared(); return false; }
                const now = ownHolder.current.encryptedData;
                if (isV3(now) !== v3) return false; // changed in another tab meanwhile
                if (v3) {
                    if (!current.vault || !check.proof) return false;
                    const sealed = await withPasskey(now, check.proof, made, passkeyLabel(made), keyStore());
                    if (!stillCurrent() || epoch.current !== since) return false;
                    writeHolder(new UserDataHolder(true, sealed, false));
                    return true;
                }
                // the key the PIN was checked with wraps the new data key, so the PIN keeps working
                const pinKey = check.pinKey ?? (current.legacyPin ? await newPinKey(current.legacyPin) : null);
                if (current.vault || !pinKey) return false;
                const {sealed, keys} = await createV3With(withoutStoredPin(current.data), {pinKey, passkey: {made, label: passkeyLabel(made)}}, keyStore());
                if (!stillCurrent() || epoch.current !== since) return false;
                writeHolder(new UserDataHolder(true, sealed, false));
                openSession({pinKey: null, vault: keys, data: sessionRef.current?.data ?? current.data});
                void keyStore().keepOnly(keys.id);
                return true;
            });
        } catch (e) {
            // the check no longer opens what is stored (its PIN changed in another tab meanwhile)
            if (e instanceof WrongPinError || e instanceof WrongPassPhraseError || e instanceof WrongPasskeyError) throw new PasskeyNotSavedError();
            throw e;
        } finally {
            if (!saved) forgetPasskey(made.cred);
        }
        if (!saved) throw new PasskeyNotSavedError(forgotten ? 'forgotten' : 'changed');
    };

    /** Remove a passkey from the open wallet (the PIN and the pass-phrase stay). Rejects when it could
     *  not be saved, or with LastWayInError when it is the only way in left (no PIN, no other passkey). */
    const removePasskey = async (cred: string): Promise<void> => {
        if (!loggedIn) throw new Error('the wallet is locked');
        const since = epoch.current;
        const saved = await enqueue(async (stillCurrent) => {
            if (epoch.current !== since || !sessionRef.current?.vault) return false;
            if (!storedStillThere()) { forgetCleared(); return false; }
            const sealed = withoutPasskey(ownHolder.current.encryptedData, cred);
            if (!stillCurrent()) return false;
            writeHolder(new UserDataHolder(true, sealed, false));
            return true;
        });
        if (!saved) throw new Error('the passkey was not removed');
        forgetPasskey(cred);
    };

    const lock = (reason: LockReason = 'manual') => closeSession(reason);

    /** The wallet's data now, also between a change and the render that shows it. */
    const userDataNow = (): UserData => {
        const holder = ownHolder.current;
        if (holder.pinCodeEncrypted) return sessionRef.current?.data ?? new UserData(unauthorizedId);
        return plainData(holder);
    };

    /** Change the open wallet (at once; it is saved a moment later). The change is made to its data as it is
     *  now, whenever this is called: what was changed since this render stays. Called for a wallet that isn't
     *  the open one any more (a request that took long), it changes nothing. */
    const changeUserData = (change: UserDataChange) => {
        if (!loggedIn) return;
        const holder = ownHolder.current;
        if (holder.pinCodeEncrypted) {
            const current = sessionRef.current;
            if (!current) return; // locked, even if this callback was made while it was open
            if (current.data.id !== userData.id) return;
            if (lockIfOpenedElsewhere()) return; // changed from data that may be old by now
            const next = change(current.data);
            if (next === current.data) return;
            openSession({...current, data: next});
            enqueue(async (stillCurrent) => {
                if (!storedStillThere()) { forgetCleared(); return false; } // never written back
                // sealed with the session as it is now: a step queued before this one (a new PIN, the
                // format with a data key) may have given it other keys, and the old ones would put the
                // wallet back as it was. Locked meanwhile: the session it was made in, only over what
                // that session still opens.
                const session = sessionRef.current ?? current;
                const stored = ownHolder.current.encryptedData;
                if (session !== sessionRef.current) {
                    try {
                        await openForSession(stored, session);
                    } catch {
                        return false;
                    }
                }
                const sealed = await sealForSession(next, session, stored);
                if (!stillCurrent()) return false;
                writeHolder(sealed);
                return true;
            }).catch(() => { /* logged by the queue */ });
        } else {
            const now = plainData(holder);
            if (now.id !== userData.id) return;
            const next = change(now);
            if (next !== now) writeHolder(initUserDataHolder(next, holder.demo));
        }
    };

    /** Lock the wallet with a new PIN (setting the first one, or changing it). Rejects when the PIN
     *  could not be saved: it locked meanwhile, another tab replaced the wallet, or saving failed.
     *  A wallet with a pass-phrase needs `check` (its current PIN, see verifyPin); only the PIN's own
     *  part changes, so its backups stay as they are. */
    const setUserDataPin = async (pin: string, check?: PinCheck | null): Promise<void> => {
        if (!loggedIn) return;
        const since = epoch.current;
        if (isV3(ownHolder.current.encryptedData)) {
            const proof = check?.proof;
            if (!proof) throw new Error('the current PIN is needed');
            const pinKey = await newPinKey(pin);
            const saved = await enqueue(async (stillCurrent) => {
                if (epoch.current !== since || !sessionRef.current?.vault) return false;
                if (!storedStillThere()) { forgetCleared(); return false; }
                const {sealed} = await withNewPin(ownHolder.current.encryptedData, proof, pinKey, keyStore());
                if (!stillCurrent() || epoch.current !== since) return false;
                writeHolder(new UserDataHolder(true, sealed, false));
                return true;
            });
            if (!saved) throw new Error('the new PIN was not saved');
            return;
        }
        const dataNow = userData;
        const pinKey = await newPinKey(pin);
        const saved = await enqueue(async (stillCurrent) => {
            if (epoch.current !== since) return false; // locked meanwhile: it stays locked, PIN unchanged
            if (!storedStillThere()) { forgetCleared(); return false; }
            // the latest data, including changes saved while the key was being derived
            const data = sessionRef.current?.data ?? dataNow;
            const holder = await sealUserDataHolder(data, pinKey);
            if (!stillCurrent() || epoch.current !== since) return false;
            writeHolder(holder);
            openSession({pinKey, data});
            return true;
        });
        if (!saved) throw new Error('the new PIN was not saved');
    };

    /**
     * Give the open wallet a pass-phrase, or a new one. `check` is its current PIN (see verifyPin).
     * A wallet that had only a PIN is stored in the format with a pass-phrase from now on. Rejects when
     * it could not be saved: it locked meanwhile, another tab replaced it, or saving failed.
     */
    const setPassPhrase = async (phrase: string, check: PinCheck, kind?: PassPhraseKind): Promise<void> => {
        if (!loggedIn) throw new Error('the wallet is locked');
        const since = epoch.current;
        if (isV3(ownHolder.current.encryptedData)) {
            const proof = check.proof;
            if (!proof) throw new Error('the current PIN is needed');
            const saved = await enqueue(async (stillCurrent) => {
                if (epoch.current !== since || !sessionRef.current?.vault) return false;
                if (!storedStillThere()) { forgetCleared(); return false; }
                const sealed = await withNewPassPhrase(ownHolder.current.encryptedData, proof, phrase, keyStore(), kind);
                if (!stillCurrent() || epoch.current !== since) return false;
                writeHolder(new UserDataHolder(true, sealed, false));
                return true;
            });
            if (!saved) throw new Error('the pass-phrase was not saved');
            return;
        }
        // the key the PIN was checked with wraps the new data key, so the PIN isn't derived again
        const legacyPin = sessionRef.current?.legacyPin;
        const pinKey = check.pinKey ?? (legacyPin ? await newPinKey(legacyPin) : null);
        if (!pinKey) throw new Error('the current PIN is needed');
        const saved = await enqueue(async (stillCurrent) => {
            const current = sessionRef.current;
            if (epoch.current !== since || !current || current.vault) return false;
            if (!storedStillThere()) { forgetCleared(); return false; }
            const {sealed, keys} = await createV3(withoutStoredPin(current.data), phrase, pinKey, keyStore(), kind);
            if (!stillCurrent() || epoch.current !== since) return false;
            writeHolder(new UserDataHolder(true, sealed, false));
            openSession({pinKey: null, vault: keys, data: sessionRef.current?.data ?? current.data});
            void keyStore().keepOnly(keys.id);
            return true;
        });
        if (!saved) throw new Error('the pass-phrase was not saved');
    };

    /** Replace whatever is stored with a new wallet that opens with a new passkey (no PIN, no
     *  pass-phrase yet). Call it right from a click. Rejects with the passkey errors (nothing is
     *  replaced); after PasskeyNeedsUseError, called again with its `pending` passkey, from another click. */
    const createWalletWithPasskey = async (data: UserData, pending?: PasskeyCandidate): Promise<void> => {
        if (demo) throw new Error('no passkeys in the demo');
        const made = await makePasskey(null, pending);
        let done = false;
        try {
            const {sealed, keys} = await createV3With(withoutStoredPin(data), {passkey: {made, label: passkeyLabel(made)}}, keyStore());
            generation.current++;
            replacingWallet();
            writeHolder(new UserDataHolder(true, sealed, false));
            openSession({pinKey: null, vault: keys, data});
            void keyStore().keepOnly(keys.id);
            done = true;
        } finally {
            if (!done) forgetPasskey(made.cred);
        }
    };

    /** Replace whatever is stored with a new wallet locked with `pin`. */
    const createWallet = async (data: UserData, pin: string): Promise<void> => {
        const pinKey = await newPinKey(pin);
        const holder = await sealUserDataHolder(data, pinKey);
        generation.current++;
        replacingWallet();
        writeHolder(holder);
        openSession({pinKey, data});
        void keyStore().keepOnly(null);
    };

    /** Replace whatever is stored with a validated backup. A backup in an older PIN format, or
     *  locked with weaker key parameters, is re-saved with the PIN it was opened with. */
    const importWallet = async (imported: ImportedWallet, pin?: string): Promise<void> => {
        const since = epoch.current;
        const data = withoutCacheKey(sanitizeUserData(withoutStoredPin(imported.data)));
        if (!imported.holder.pinCodeEncrypted) {
            generation.current++;
            replacingWallet();
            writeHolder(new UserDataHolder(false, imported.holder.encryptedData, false));
            closeSession(null);
            void keyStore().keepOnly(null);
            return;
        }
        if (imported.pinProof) {
            // a backup without a pass-phrase, opened with its PIN: kept as it is (that PIN opens it here)
            const sealed = imported.holder.encryptedData;
            const {keys} = await openV3WithProof<UserData>(sealed, imported.pinProof, keyStore());
            generation.current++;
            replacingWallet();
            writeHolder(new UserDataHolder(true, sealed, false));
            if (epoch.current === since) openSession({pinKey: null, vault: keys, data});
            void keyStore().keepOnly(keys.id);
            return;
        }
        if (imported.phraseProof) {
            // opened with its pass-phrase: locked with the PIN chosen for this device
            if (!pin) throw new Error('PIN required');
            const made = await withNewPin(imported.holder.encryptedData, imported.phraseProof, await newPinKey(pin), keyStore());
            generation.current++;
            replacingWallet();
            writeHolder(new UserDataHolder(true, made.sealed, false));
            if (epoch.current === since) openSession({pinKey: null, vault: made.keys, data});
            void keyStore().keepOnly(made.keys.id);
            return;
        }
        let {pinKey, holder} = imported;
        if (!pinKey || isWeakerThanCurrent(pinKey.kdf)) {
            if (!pin) {
                if (!pinKey) throw new Error('PIN required');
            } else {
                try {
                    const fresh = await newPinKey(pin);
                    holder = await sealUserDataHolder(data, fresh);
                    pinKey = fresh;
                } catch {
                    // as in unlock: an older-format backup is kept in its format, saved with its PIN
                }
            }
        }
        generation.current++;
        replacingWallet();
        writeHolder(holder);
        void keyStore().keepOnly(null);
        // locked while this ran: the restored wallet stays locked too
        if (epoch.current === since) openSession(pinKey ? {pinKey, data} : {pinKey: null, legacyPin: pin, data});
    };

    /** Replace whatever is stored with a backup opened with its pass-phrase: a new passkey opens it on
     *  this device, in place of a PIN. (A backup opened with its PIN is restored as it is, see
     *  importWallet: that PIN opens it here, and a passkey can be added later.) Call it right from a
     *  click. Rejects with the passkey errors (nothing is replaced); after PasskeyNeedsUseError, called
     *  again with its `pending` passkey. */
    const importWalletWithPasskey = async (imported: ImportedWallet, pending?: PasskeyCandidate): Promise<void> => {
        if (demo) throw new Error('no passkeys in the demo');
        const proof = imported.phraseProof;
        if (!proof) throw new Error('a backup opened with its pass-phrase is needed');
        const since = epoch.current;
        const made = await makePasskey(null, pending);
        let done = false;
        try {
            const data = withoutCacheKey(sanitizeUserData(withoutStoredPin(imported.data)));
            const sealed = await withPasskey(imported.holder.encryptedData, proof, made, passkeyLabel(made), keyStore());
            const {keys} = await openV3WithProof<UserData>(sealed, proof, keyStore());
            generation.current++;
            replacingWallet();
            writeHolder(new UserDataHolder(true, sealed, false));
            if (epoch.current === since) openSession({pinKey: null, vault: keys, data});
            void keyStore().keepOnly(keys.id);
            done = true;
        } finally {
            if (!done) forgetPasskey(made.cred);
        }
    };

    /** A backup token of the wallet as it is stored now. Not for a wallet with passkeys only, which a
     *  token has no way in for (see backupLockOf). */
    const makeBackup = useCallback(async (): Promise<string> => {
        const current = sessionRef.current;
        try {
            return await shortBackupToken(userDataHolder, {vault: current?.vault, pinKey: current?.pinKey, noPin: DEFAULT_PIN_CODE});
        } catch (e) {
            console.warn("could not make a short backup token", e);
            return longBackupToken(userDataHolder);
        }
    }, [userDataHolder]);

    /** The wallet this page holds is the stored one: reloading the page loses nothing of it. */
    const storedAsHere = () => storageFactory.storedSealed?.(HOLDER_KEY) === ownHolder.current.encryptedData;

    /** Switch to a demo wallet (kept in memory only). */
    const startDemo = (holder: UserDataHolder) => {
        generation.current++;
        replacingWallet();
        writeHolder(holder);
        closeSession(null);
    };

    return {
        userData, userDataNow, changeUserData, setUserDataPin,
        userDataHolder,
        shouldEnterPinCode,
        isDemoMode,
        loggedIn,
        lockReason,
        unlock, verifyPin, lock,
        unlockOptions, checkPassPhrase, unlockWithPassPhrase, unlockWithNewPasskey,
        vaultInfo, setPassPhrase, verifyPassPhrase,
        passkeysHere, passkeyOnOpen, checkPasskey, unlockWithPasskey, verifyPasskey, addPasskey, removePasskey,
        walletNotStored: notStored, forgottenCount,
        createWallet, createWalletWithPasskey, importWallet, importWalletWithPasskey, startDemo, makeBackup, storedAsHere,
    }
}
