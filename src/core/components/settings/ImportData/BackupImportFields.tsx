// BackupImportFields — the token textarea and the error line, plus the PIN dialog that opens over the
// import screen when the backup is PIN-protected. Used by Settings → Import and the welcome screen.
import React from "react";
import type { useBackupImport } from "./useBackupImport";
import PinDialog from "../../pin/PinDialog";
import DeviceUnlockSetup from "../../passkey/DeviceUnlockSetup";
import PassPhraseEntry from "../../passphrase/PassPhraseEntry";
import { BROWSER_PHRASE_ERROR, formatPhraseDate } from "../../passphrase/passPhraseText";
import { BACKUP_ERROR_TEXT } from "../../../services/userDataValidation";

type ImportState = ReturnType<typeof useBackupImport>;

export default function BackupImportFields({ state, autoFocus }: { state: ImportState; autoFocus?: boolean }) {
    const { text, setText, errorText, tokenLooksValid, error } = state;
    return (
        <>
            <textarea
                className={"import-area" + ((text && !tokenLooksValid) || error ? " bad" : "")}
                placeholder="Paste your backup token here…"
                spellCheck={false} autoCorrect="off" autoCapitalize="off"
                aria-invalid={!!errorText}
                value={text}
                onChange={(e) => setText(e.target.value)}
                autoFocus={autoFocus}
            />
            {errorText && <p className="import-error" role="alert">{errorText}</p>}
            {state.askingPin && (
                <PinDialog
                    title="Enter backup PIN"
                    intro="This backup is protected with the PIN the wallet had when it was exported. After restoring, the same PIN unlocks it on this device."
                    onBack={state.cancelPin}
                    busy={state.busy}
                    status={state.busy ? 'Checking…' : state.pinError ? BACKUP_ERROR_TEXT[state.pinError] : "Enter the backup's PIN."}
                    statusError={!!state.pinError && !state.busy}
                    pin={state.pin}
                    setPin={state.setPin}
                    onAccept={state.submitPin}
                />
            )}
            {state.askingPhrase && !state.opened && (
                <PassPhraseEntry
                    title="Enter backup pass-phrase"
                    intro={`This backup opens with the pass-phrase the wallet had when it was exported${state.phraseSetAt ? ` (set ${formatPhraseDate(state.phraseSetAt)})` : ''}. If it was changed later, the old one still opens this backup.`}
                    onBack={state.cancelPhrase}
                    busy={state.busy}
                    shake={state.phraseShake}
                    status={state.busy ? 'Checking…'
                        : state.phraseError === 'browser' ? BROWSER_PHRASE_ERROR
                        : state.phraseError ? BACKUP_ERROR_TEXT[state.phraseError] : undefined}
                    statusError={!!state.phraseError && !state.busy}
                    submitLabel="Check backup"
                    kind={state.phraseKind}
                    onEdit={state.clearPhraseError}
                    onSubmit={state.submitPhrase}
                />
            )}
            {state.askingPhrase && state.opened && (
                <DeviceUnlockSetup
                    title={state.passkeysHere ? "Unlock on this device" : "PIN for this device"}
                    passkeysHere={state.passkeysHere}
                    passkeyIntro="The backup opened. Create a passkey to unlock this wallet on this device, or choose a PIN."
                    pinIntro="The backup opened. Choose the PIN that will unlock this wallet on this device."
                    hasPassPhrase
                    onBack={state.backToPhrase}
                    makePasskey={state.choosePasskey}
                    choosePin={state.choosePin}
                />
            )}
        </>
    );
}
