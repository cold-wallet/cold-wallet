// BackupImportDialog — paste a backup token (and its PIN, if it has one) to import a wallet, in a
// dialog of its own. Used by the start screen's "Import wallet", also when it is shown over a locked
// wallet after "Forgot PIN?". Nothing is replaced until the token decrypts and validates.
import React, { type ReactNode, useRef } from "react";
import { useBackupImport, type BackupImportProps } from "./useBackupImport";
import BackupImportFields from "./BackupImportFields";
import useBackCloses from "../../../utils/useBackCloses";

interface BackupImportDialogProps {
    props: BackupImportProps;
    title: string;
    intro: ReactNode;
    submitLabel: string;
    onCancel: () => void;
    onImported: () => void;
}

export default function BackupImportDialog({ props, title, intro, submitLabel, onCancel, onImported }: BackupImportDialogProps) {
    const state = useBackupImport(props, onImported);
    const { text, setText } = state;
    // (Back and Escape close it; Tab stays in it)
    const box = useRef<HTMLDivElement>(null);
    useBackCloses(onCancel, false, box);

    async function paste() {
        try {
            const t = await navigator.clipboard.readText();
            if (t) setText(t);
        } catch { /* clipboard unavailable */ }
    }

    return (
        <div className="scrim" onClick={onCancel}>
            <div className="dialog" style={{ width: 520 }} ref={box} tabIndex={-1} role="dialog" aria-modal="true"
                 aria-labelledby="import-title" onClick={(e) => e.stopPropagation()}>
                <h3 id="import-title">{title}</h3>
                <p className="data-desc">{intro}</p>
                <BackupImportFields state={state} autoFocus />
                <div className="data-actbar">
                    <button className="ghostbtn" onClick={paste}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /></svg>
                        Paste
                    </button>
                    <span className="meta num">{text.trim().length.toLocaleString()} characters</span>
                </div>
                <div className="dialog__actions">
                    <button className="btn" onClick={onCancel}>Cancel</button>
                    <button className="btn btn--p" disabled={!state.canSubmit} onClick={state.submit}>{submitLabel}</button>
                </div>
            </div>
        </div>
    );
}
