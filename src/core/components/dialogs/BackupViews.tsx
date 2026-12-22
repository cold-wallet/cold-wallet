// components/dialogs/BackupViews.tsx — Export and Import in Settings: the wallet as a backup token, and a backup
// token restored (see SettingsDialog).
import React, { useEffect, useRef, useState } from "react";
import type { SettingsProps } from "./settingsNav";
import { useBackupImport } from "../settings/ImportData/useBackupImport";
import BackupImportFields from "../settings/ImportData/BackupImportFields";
import { formatPhraseDate } from "../passphrase/passPhraseText";
import Back from "./SettingsBack";
/** Safari on iPhone / iPad outside a Home Screen app: it may delete a site's storage after days
 *  without a visit, the wallet included. */
function safariMayClearData(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const ios = /iP(hone|ad|od)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  // other browsers and in-app browsers on iOS keep their own rules
  if (/CriOS|FxiOS|EdgiOS|OPiOS|MetaMask/i.test(ua)) return false;
  const homeScreen = (navigator as { standalone?: boolean }).standalone === true
    || (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches);
  return ios && !homeScreen;
}

export function ExportView({ props }: { props: SettingsProps }) {
  // a backup opens with the pass-phrase, or the PIN: a wallet with passkeys only can't make one yet
  // (the PIN goes into the token only without the device layer, see portableV3)
  if (props.vaultInfo && !props.demoPage && !props.vaultInfo.hasPassPhrase && props.vaultInfo.pin !== 'pin') {
    // a PIN saved by an earlier version, still tied to this browser: it goes into a backup once it is
    // typed again (unlocking with it, or confirming with it, see verifyPin)
    const pinTied = props.vaultInfo.pin === 'pin-device';
    return (
      <div className="dlg__body">
        <div className="cfg-head">
          <Back onClick={() => props.setImportOrExportSettingRequested(null)} />
          <div className="cfg-title"><b>Export backup</b></div>
        </div>
        <p className="data-desc">{pinTied
          ? 'A backup token opens with a pass-phrase or a PIN. This wallet’s PIN can go into one once you unlock with it again: lock the wallet, unlock it with the PIN, then export. A pass-phrase protects the backup far better, and unlocks the wallet if the passkey is lost.'
          : 'A backup token opens with a pass-phrase or a PIN, and this wallet has neither yet. A pass-phrase protects the backup far better, and unlocks the wallet if the passkey is lost.'}</p>
        <div className="cfg-foot cfg-foot--wrap">
          {/* Export stays underneath: once the pass-phrase or the PIN is saved, the token is shown */}
          {!pinTied && <button className="btn" onClick={() => props.setPinCodeSettingsRequested(true)}>Set a PIN</button>}
          <button className="btn btn--p" onClick={() => props.setPassPhraseSettingsRequested(true)}>Set a pass-phrase</button>
        </div>
      </div>
    );
  }
  return <ExportToken props={props} />;
}

function ExportToken({ props }: { props: SettingsProps }) {
  // made anew (a moment later) when the wallet is saved meanwhile; the previous one stays until then
  const [token, setToken] = useState<string | null>(null);
  const { makeBackup } = props;
  useEffect(() => {
    let current = true;
    void makeBackup().then((made) => { if (current) setToken(made); });
    return () => { current = false; };
  }, [makeBackup]);
  // The clipboard API is missing or refused in some places (in-app browsers such as MetaMask's,
  // pages not served over https), so the token is then selected and copied the old way. 'failed':
  // that didn't work either; the token is left selected, where the browser allows it, to copy by hand.
  const [copied, setCopied] = useState<'yes' | 'failed' | null>(null);
  const [tokenSelected, setTokenSelected] = useState(false);
  const tokenBox = useRef<HTMLElement>(null);
  const resetCopied = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => () => clearTimeout(resetCopied.current), []);
  function copyBySelection(): boolean {
    const selection = window.getSelection();
    if (!tokenBox.current || !selection) return false;
    selection.selectAllChildren(tokenBox.current);
    // the browser may not select it (a CSS rule it doesn't read): copying would copy nothing
    if (selection.toString() !== token) return false;
    let done = false;
    try { done = document.execCommand('copy'); } catch { /* not supported */ }
    if (done) selection.removeAllRanges();
    return done;
  }
  async function copy() {
    if (token === null) return;
    clearTimeout(resetCopied.current);
    let done: boolean;
    try {
      await navigator.clipboard.writeText(token);
      done = true;
    } catch {
      done = copyBySelection();
    }
    setCopied(done ? 'yes' : 'failed');
    setTokenSelected(!done && window.getSelection()?.toString() === token);
    if (done) resetCopied.current = setTimeout(() => setCopied(null), 1600);
  }
  return (
    <div className="dlg__body">
      <div className="cfg-head">
        <Back onClick={() => props.setImportOrExportSettingRequested(null)} />
        <div className="cfg-title"><b>Export backup</b></div>
      </div>
      {props.passPhraseJustSet && <p className="pin-changed" role="status">Pass-phrase set. This backup opens with it.</p>}
      {props.demoPage ? (
        <p className="data-desc">This token is a backup of the demo wallet. It can be restored only in the demo: try Import with it to see how restoring works.</p>
      ) : props.vaultInfo?.hasPassPhrase ? (
        <p className="data-desc">This token is an encrypted backup of all your holdings and integration settings. Restoring it asks for your pass-phrase (set {formatPhraseDate(props.vaultInfo.phraseSetAt)}); {props.vaultInfo.passkeys?.length
          ? (props.vaultInfo.pin ? 'your PIN and passkeys aren’t part of it' : 'your passkeys aren’t part of it')
          : 'your PIN isn’t part of it'}: after restoring you choose a passkey or a PIN for that device. Keep the token and the pass-phrase in different places, and share neither.</p>
      ) : (<>
        <p className="data-desc">This token is an encrypted backup of all your holdings and integration settings. Restoring it asks for the PIN this wallet has now{props.vaultInfo?.passkeys.length ? '; your passkeys aren’t part of it' : ''}. Keep the token and the PIN in different places, and share neither.</p>
        {props.userDataHolder.pinCodeEncrypted && !props.demoPage && (
          <p className="pin-changed export-phrase" role="note">
            This backup is protected only by your PIN: if the token gets out, a PIN can be guessed. A pass-phrase protects it far better.{' '}
            <button className="pin-changed__link" onClick={() => props.setPassPhraseSettingsRequested(true)}>Set a pass-phrase</button>
          </p>
        )}
      </>)}
      {safariMayClearData() && !props.demoPage && (
        <p className="data-desc">Safari may clear this site’s data after a week without a visit, unless Cold Wallet is on your Home Screen. Keep a backup up to date.</p>
      )}
      <div className="token-box" aria-busy={token === null}><code ref={tokenBox}>{token ?? '\u00A0'}</code></div>
      {copied === 'failed' && (
        <div className="import-err" role="alert">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v5M12 16h.01" /></svg>
          {tokenSelected
            ? "This browser didn't allow copying. The token is selected above, so you can copy it yourself."
            : "This browser didn't allow copying. Select the token above and copy it yourself."}
        </div>
      )}
      {/* Copy token and Done stay in sight on a short screen: the text and the token scroll under them */}
      <div className="export-foot">
        <div className="data-actbar">
          <button className={"ghostbtn" + (copied === 'yes' ? " copied" : "")} onClick={copy} disabled={token === null}>
            {copied === 'yes'
              ? <><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M5 12l5 5L20 6" /></svg>Copied</>
              : <><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>Copy token</>}
          </button>
          <span className="meta num">{token !== null && `${token.length.toLocaleString()} characters`}</span>
        </div>
        <div className="cfg-foot">
          <button className="btn btn--p" onClick={() => props.setImportOrExportSettingRequested(null)} style={{ flex: 'none', padding: '0 28px' }}>Done</button>
        </div>
      </div>
    </div>
  );
}

export function ImportView({ props }: { props: SettingsProps }) {
  // Nothing is replaced unless the token decrypts (with its PIN, if it has one) into a valid backup;
  // on failure the dialog stays open with the reason.
  const state = useBackupImport(props, () => props.closeSettings());
  return (
    <div className="dlg__body">
      <div className="cfg-head">
        <Back onClick={() => props.setImportOrExportSettingRequested(null)} />
        <div className="cfg-title"><b>Import backup</b></div>
      </div>
      <p className="data-desc">{props.demoPage
        ? 'Paste a token exported from the demo to see how restoring works. It replaces the demo’s holdings. A backup of a real wallet is restored outside the demo.'
        : 'Paste a backup token exported from Cold Wallet to restore your portfolio. This replaces your current holdings.'}</p>
      <BackupImportFields state={state} />
      <div className="cfg-foot">
        <button className="btn" onClick={() => props.setImportOrExportSettingRequested(null)}>Cancel</button>
        <button className="btn btn--p" disabled={!state.canSubmit} onClick={state.submit}>Restore</button>
      </div>
    </div>
  );
}
