// services/useUnlockOptions.ts — how the locked wallet can be opened on this device: by what is stored at once, then
// by what this browser has (its device key, passkeys) (see useUserDataService).
import {useEffect, useMemo, useState} from "react";
import UserDataHolder from "../domain/UserDataHolder";
import {isV3, v3Info, v3UnlockState, type UnlockMethod} from "./KeyVault";
import {type DeviceKeyStore} from "./DeviceKeyStore";
import {passkeysMaybeSupported, passkeysSupported} from "./passkey";
import {PIN_ONLY, type UnlockOptions} from "./storedWallet";

export default function useUnlockOptions({shouldEnterPinCode, userDataHolder, keyStore, demo, isDemoMode, loggedIn}: {
    /** the stored wallet is locked */
    shouldEnterPinCode: boolean,
    userDataHolder: UserDataHolder,
    /** this browser's device keys */
    keyStore: () => DeviceKeyStore,
    /** the demo page */
    demo: boolean,
    /** the stored wallet is a demo one */
    isDemoMode: boolean,
    /** a wallet is open */
    loggedIn: boolean,
}) {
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

    return {unlockOptions, passkeysHere};
}
