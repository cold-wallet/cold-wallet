// useBackupImport — shared state + flow for both import screens (Settings → Import and the welcome
// screen's "Import wallet"): paste a token, press Import; a PIN-protected backup then asks for its
// PIN in the same keypad dialog as every other PIN screen. The stored data is replaced only after the
// token decrypted and validated (see parseBackupToken); Back on the PIN dialog returns to the token
// with nothing changed. A backup with a pass-phrase asks for it instead, then for how the restored
// wallet will unlock on this device (a new passkey, or a PIN); it is restored once the passkey is made
// or the PIN confirmed. A backup of a wallet without a pass-phrase opens with its PIN, which keeps
// opening it here; where passkeys can be made, one is offered too before it is restored.
import { useState } from "react";
import Props from "../../Props";
import { dataImporter } from "./index";
import { BACKUP_ERROR_TEXT, parseBackupToken, type BackupError, type BackupResult } from "../../../services/userDataValidation";
import type { ImportedWallet } from "../../../services/UserDataService";
import type { PassPhraseKind } from "../../../services/KeyVault";
import type { PasskeyCandidate } from "../../../services/passkey";
import { PIN_MIN } from "../../pin/PinPad";

export function useBackupImport(props: Props, onImported: () => void) {
    const [text, setTextState] = useState('');
    const [error, setError] = useState<BackupError | null>(null);
    // the PIN dialog: open once the token turned out to be PIN-protected
    const [askingPin, setAskingPin] = useState(false);
    const [pin, setPinState] = useState<string | null>(null);
    // why the last PIN didn't open the backup ('browser': this browser couldn't check it)
    const [pinError, setPinError] = useState<'wrong-pin' | 'browser' | null>(null);
    // a token or PIN is being checked
    const [busy, setBusy] = useState(false);
    // a backup with a pass-phrase: its dialog, why the last try failed, when the pass-phrase was set,
    // and the backup once it opened (then the PIN for this device is chosen)
    const [askingPhrase, setAskingPhrase] = useState(false);
    const [phraseError, setPhraseError] = useState<'wrong-phrase' | 'browser' | 'newer-version' | null>(null);
    const [phraseSetAt, setPhraseSetAt] = useState<number | null>(null);
    const [phraseKind, setPhraseKind] = useState<PassPhraseKind | null>(null);
    const [phraseShake, setPhraseShake] = useState(0);
    const [opened, setOpened] = useState<ImportedWallet | null>(null);
    // a backup without a pass-phrase, opened with its PIN: a passkey is offered before it is restored
    const [pinOpened, setPinOpened] = useState<ImportedWallet | null>(null);
    const passkeysHere = props.passkeysHere && !props.demoPage;

    function setText(value: string) {
        setTextState(value);
        props.setImportDataBuffer(value);
        setError(null);
    }
    function setPin(value: string | null) {
        setPinState(value);
        if (value) setPinError(null);
    }

    const tokenLooksValid = text.trim().length > 8;
    const canSubmit = tokenLooksValid && !busy;

    // The restored wallet opens unlocked (a backup with a PIN was just opened with it); one without
    // a PIN lands on the "Set a PIN" screen. Its exchange balances are fetched by ColdWallet,
    // once its settings are in place.
    function finish() {
        onImported();
    }

    async function submit() {
        if (!canSubmit) return;
        setBusy(true);
        const result = await dataImporter.readImportedData(text, props.importWallet, undefined, props.demoPage).finally(() => setBusy(false));
        if (result.ok) return finish();
        if (result.error === 'pin-required') {
            setError(null);
            setPinState(null);
            setPinError(null);
            setAskingPin(true);
        } else if (result.error === 'phrase-required') {
            setError(null);
            setPhraseError(null);
            setPhraseSetAt(result.phraseSetAt ?? null);
            setPhraseKind(result.phraseKind ?? null);
            setAskingPhrase(true);
        } else {
            setError(result.error);
        }
    }

    async function submitPin() {
        if (busy || !pin || pin.length < PIN_MIN) return;
        setBusy(true);
        let result: BackupResult;
        try {
            result = await parseBackupToken(text, pin, undefined, props.demoPage);
            if (result.ok && !(result.wallet.pinProof && passkeysHere)) await props.importWallet(result.wallet, pin);
        } catch (e) {
            // e.g. the browser couldn't derive a key to re-save an older backup: nothing replaced
            console.warn("backup import failed:", e);
            result = { ok: false, error: 'browser' };
        } finally {
            setBusy(false);
        }
        // the digits go either way: a wrong PIN is typed again; an opened backup carries what restoring it needs
        setPinState(null);
        if (result.ok) {
            setAskingPin(false);
            if (result.wallet.pinProof && passkeysHere) { setPinOpened(result.wallet); return; }
            return finish();
        }
        setPinError(result.error === 'browser' ? 'browser' : 'wrong-pin');
    }

    /** A backup opened with its PIN: restore it with a new passkey too (right from the click). Rejects
     *  with the passkey errors (nothing was replaced). */
    async function addPasskeyToPinBackup(pending?: PasskeyCandidate) {
        if (!pinOpened) return;
        await (pending ? props.importWalletWithPasskey(pinOpened, pending) : props.importWalletWithPasskey(pinOpened));
        setPinOpened(null);
        finish();
    }

    /** A backup opened with its PIN: restore it as it is (that PIN opens it here). Rejects when the
     *  browser couldn't (nothing was replaced). */
    async function keepBackupPin() {
        if (!pinOpened) return;
        await props.importWallet(pinOpened);
        setPinOpened(null);
        finish();
    }

    function cancelPin() {
        setAskingPin(false);
        setPinState(null);
        setPinError(null);
    }

    async function submitPhrase(phrase: string) {
        if (busy) return;
        setBusy(true);
        setPhraseError(null);
        const result = await parseBackupToken(text, undefined, phrase, props.demoPage).finally(() => setBusy(false));
        if (result.ok) {
            setOpened(result.wallet);
            return;
        }
        if (result.error === 'wrong-phrase') setPhraseShake((n) => n + 1);
        if (result.error === 'wrong-phrase' || result.error === 'browser' || result.error === 'newer-version') setPhraseError(result.error);
        else { setAskingPhrase(false); setError(result.error); }
    }

    /** The PIN for this device, confirmed: restore the backup with it. Rejects when the browser couldn't
     *  (PinSetup says so; nothing was replaced). */
    async function choosePin(newPin: string) {
        if (!opened) return;
        await props.importWallet(opened, newPin);
        setAskingPhrase(false);
        setOpened(null);
        finish();
    }

    /** A new passkey for this device (right from the click): restore the backup with it. Rejects with the
     *  passkey errors (the passkey screen says why; nothing was replaced). */
    async function choosePasskey(pending?: PasskeyCandidate) {
        if (!opened) return;
        await props.importWalletWithPasskey(opened, pending);
        setAskingPhrase(false);
        setOpened(null);
        finish();
    }

    function cancelPhrase() {
        setAskingPhrase(false);
        setOpened(null);
        setPhraseError(null);
    }

    const errorText = error ? BACKUP_ERROR_TEXT[error] : null;

    return {
        text, setText, error, errorText, tokenLooksValid, canSubmit, submit,
        askingPin, pin, setPin, pinError, submitPin, cancelPin, busy,
        askingPhrase, phraseError, phraseSetAt, phraseKind, phraseShake, opened, submitPhrase, choosePin, choosePasskey, cancelPhrase,
        pinOpened, addPasskeyToPinBackup, keepBackupPin, cancelPinOpened: () => setPinOpened(null),
        // passkeys can be made here (never in the demo)
        passkeysHere,
        clearPhraseError: () => setPhraseError(null),
        backToPhrase: () => setOpened(null),
    };
}
