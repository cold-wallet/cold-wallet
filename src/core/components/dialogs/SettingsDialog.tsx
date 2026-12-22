// components/dialogs/SettingsDialog.tsx — settings modal (new look, real mechanics).
// Keeps where it is (see settingsNav), and routes by it:
//   integrationWindowNameSelected → AddressesSettings ('addresses'), MetaMaskConfig ('metamask') or IntegrationForm (an integration with keys)
//   importOrExportSettingRequested → Export / Import (a backup token)
//   pinCodeSettingsRequested → ChangePin (own compact dialog; there is no "remove": a PIN is required)
//   passPhraseSettingsRequested → PassPhraseSettings (own compact dialogs; set or change, never remove)
//   else → default view (Integrations · Data · Security)
import React, { useEffect, useRef, useState } from "react";
import type { SettingsAppProps, SettingsNav, SettingsProps, SettingsStart } from "./settingsNav";
import type { PinSaved } from "../Props";
import usePassPhraseJustSet from "../passphrase/usePassPhraseJustSet";
import { givenHere, isConfigured, keptMetaMaskAddresses } from "./integrationActions";
import { PARTNERS, integrationLook } from "./partners";
import IntegrationForm from "./IntegrationForm";
import { keysSaved } from "../../integrations/integrationKeys";
import { incompleteText, onState, refusalText } from "../../integrations/connecting";
import { useRefreshStatus } from "../../refresh/useRefreshTracker";
import { uniqueAddresses } from "../../integrations/metamask/scanQueue";
import { trackedAddresses } from "../../integrations/metamask/walletAddresses";
import ChangePin from "../pin/ChangePin";
import PassPhraseSettings from "../passphrase/PassPhraseSettings";
import PasskeySettings from "../passkey/PasskeySettings";
import { PasskeyIcon } from "../passkey/PasskeyIcon";
import { passkeyHint } from "../passkey/passkeyText";
import { PinIcon } from "../pin/PinIcon";
import { PhraseIcon } from "../passphrase/PhraseIcon";
import { confirmWays } from "../passkey/walletWays";
import { formatPhraseDate } from "../passphrase/passPhraseText";
import { SourceMark } from "../dashboard/AssetIcon";
import { sourceIconUrl } from "../../ui/assetIcons";
import RealWalletNeeded from "./RealWalletNeeded";
import AddressesSettings, { AddressesIcon } from "./AddressesSettings";
import AskRealWallet from "./AskRealWallet";
import useBackCloses from "../../utils/useBackCloses";
import { ASKING_METAMASK, flipMetaMask, integrationEnabled, METAMASK_REFUSED } from "./integrationSwitch";
import ExchangePicker from "./ExchangePicker";
import MetaMaskConfig from "./MetaMaskConfig";
import { ExportView, ImportView } from "./BackupViews";

const GearIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" clipRule="evenodd" style={{ width: 15, height: 15 }}><path d="M19.43 12.98c.04-.32.07-.65.07-.98s-.03-.66-.07-.98l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14.13 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65c-.04.32-.07.66-.07.98s.03.66.07.98l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.14.24.42.32.61.22l2.49-1c.52.39 1.08.73 1.69.98l.38 2.65c.04.24.25.42.49.42h4c.24 0 .45-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.19.1.47.02.61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" /></svg>
);
export default function SettingsDialog({ props: app, start = null, onClose }: { props: SettingsAppProps; start?: SettingsStart; onClose: () => void }) {
  const [integrationWindowNameSelected, setIntegrationWindowNameSelected] = useState<string | null>(null);
  const [importOrExportSettingRequested, setImportOrExportSettingRequested] = useState<string | null>(start);
  const [pinCodeSettingsRequested, setPinCodeSettingsRequested] = useState(false);
  const [pinChanged, setPinChanged] = useState<PinSaved>(false);
  const [passPhraseSettingsRequested, setPassPhraseSettingsRequested] = useState(false);
  const [passPhraseJustSet, setPassPhraseJustSet] = usePassPhraseJustSet(importOrExportSettingRequested === 'export');
  const [passkeySettingsRequested, setPasskeySettingsRequested] = useState(false);
  const nav: SettingsNav = {
    integrationWindowNameSelected, setIntegrationWindowNameSelected,
    importOrExportSettingRequested, setImportOrExportSettingRequested,
    pinCodeSettingsRequested, setPinCodeSettingsRequested,
    pinChanged, setPinChanged,
    passPhraseSettingsRequested, setPassPhraseSettingsRequested,
    passPhraseJustSet, setPassPhraseJustSet,
    passkeySettingsRequested, setPasskeySettingsRequested,
    closeSettings: onClose,
  };
  const props: SettingsProps = { ...app, ...nav };
  const close = onClose;
  // (Back and Escape close it, or the integration open in it; Tab stays in it)
  const dialog = useRef<HTMLDivElement>(null);
  useBackCloses(close, false, dialog);
  const [realWanted, setRealWanted] = useState<string | null>(null);
  // the PIN note is scrolled into view once per save: not again on coming Back from an integration,
  // Export or Import (the main view mounts anew each time); changing the PIN again does it again
  const pinNoteScrolled = useRef(false);
  useEffect(() => { if (props.pinCodeSettingsRequested) pinNoteScrolled.current = false; }, [props.pinCodeSettingsRequested]);

  // The button that opened a view, or left it, goes with the view it was on: the keyboard goes on from Back,
  // or from the row of the view left, not from the page under the window.
  const view = props.integrationWindowNameSelected || props.importOrExportSettingRequested || '';
  const viewWas = useRef(view);
  useEffect(() => {
    const left = viewWas.current;
    viewWas.current = view;
    // (where the keyboard is nowhere in particular: the page, or the window's box, as after Escape in a field)
    const at = document.activeElement;
    if (left === view || (at && at !== document.body && at !== dialog.current)) return;
    const to = view ? dialog.current?.querySelector<HTMLElement>('.backbtn')
      : [...dialog.current?.querySelectorAll<HTMLElement>('[data-view]') ?? []].find((b) => b.dataset.view === left)
        // (an exchange with no keys saved has no row: where it was, or would be, added)
        ?? dialog.current?.querySelector<HTMLElement>('.xpick__btn');
    to?.focus();
  }, [view]);

  useSeenRefusals(props, props.pinCodeSettingsRequested || props.passPhraseSettingsRequested || props.passkeySettingsRequested
    ? 'other' : view);

  let body: React.ReactNode;
  if (props.integrationWindowNameSelected === 'addresses') {
    body = <AddressesSettings props={props} />;
  } else if (props.integrationWindowNameSelected === 'metamask') {
    body = <MetaMaskConfig props={props} />;
  } else if (props.integrationWindowNameSelected) {
    // keyed by the integration: another one starts with its keys hidden and asks for the PIN again
    body = <IntegrationForm key={props.integrationWindowNameSelected} props={props} name={props.integrationWindowNameSelected} />;
  } else if (props.importOrExportSettingRequested === 'export') {
    body = <ExportView props={props} />;
  } else if (props.importOrExportSettingRequested === 'import') {
    body = <ImportView props={props} />;
  } else {
    body = <DefaultView props={props} pinNoteScrolled={pinNoteScrolled} />;
  }

  // Change PIN replaces the Settings window with the compact PIN dialog every PIN screen uses;
  // its Back returns here.
  if (props.pinCodeSettingsRequested) return <ChangePin props={props} />;
  if (props.passPhraseSettingsRequested) return <PassPhraseSettings props={props} />;
  if (props.passkeySettingsRequested && !props.isDemoMode) return <PasskeySettings props={props} />;


  return (
    <AskRealWallet.Provider value={setRealWanted}>
    <div className="scrim" onClick={close}>
      <div className="dialog dialog--lg" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="settings-title"
           onClick={(e) => e.stopPropagation()}>
        <div className="dlg__head">
          <h3 id="settings-title">
            <span className="brand__mark" style={{ width: 28, height: 28, borderRadius: 8 }}><GearIcon /></span>
            Settings
          </h3>
          <button className="iconbtn" title="Close" onClick={close}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {body}
      </div>
    </div>
    {realWanted && <RealWalletNeeded what={realWanted} onStay={() => setRealWanted(null)} />}
    </AskRealWallet.Provider>
  );
}

/** Why an integration didn't go on is said until Settings, where it was seen, is closed: in the list (no `view`) or
 *  in its own settings. One that came with another view open, or with Settings closed, is said the next time. */
function useSeenRefusals(props: SettingsProps, view: string): void {
  const refused = (key: string) => (key === 'metamask' ? props.metaMaskSwitch.refused : !!props.integrationSwitches.refused(key));
  const forget = (key: string) => (key === 'metamask' ? props.metaMaskSwitch : props.integrationSwitches).forgetRefusal(key);
  const seen = useRef(new Set<string>());
  const forgetNow = useRef(forget);
  useEffect(() => {
    forgetNow.current = forget;
    [...PARTNERS.map((p) => p.key), ...Object.keys(props.userData.settings.integrations || {})].forEach((key) => {
      if (!refused(key)) seen.current.delete(key); // (asked again since: what comes of it is news)
      else if (!view || view === key) seen.current.add(key);
    });
  });
  // (looked at a moment later: StrictMode takes it off and puts it back at once)
  const shown = useRef(false);
  useEffect(() => {
    shown.current = true;
    // (the same set all along)
    const seenKeys = seen.current;
    return () => {
      shown.current = false;
      queueMicrotask(() => { if (!shown.current) seenKeys.forEach((key) => forgetNow.current(key)); });
    };
  }, []);
}


function statusNote(props: SettingsProps, key: string, on: boolean): string {
  if (!on) {
    return key === 'metamask' || !isConfigured(props, key) ? 'Not connected'
      : key === 'monobank' ? 'Token saved · off' : 'Keys saved · off';
  }
  switch (key) {
    case 'binance':
    case 'okx': return 'API key · read-only';
    case 'monobank': return 'Token';
    case 'metamask': {
      // (MetaMask's: those it gives here, not the wallet's other addresses; none while it is locked, or
      // the site isn't allowed any)
      const addrs = props.demoPage ? keptMetaMaskAddresses(props) : uniqueAddresses(givenHere(props));
      const name = addrs.length > 1 ? `${addrs.length} addresses`
        : addrs.length ? addrs[0].slice(0, 6) + '…' + addrs[0].slice(-4) : 'No account shared now';
      const scan = props.demoPage ? props.refresh.metaMaskScan : props.refresh.scanOf?.('metamask') ?? null;
      return scan && scan.total ? `${name} · searching tokens ${Math.floor(scan.done * 100 / scan.total)}%` : name;
    }
    default: return 'API key';
  }
}


function DefaultView({ props, pinNoteScrolled }: { props: SettingsProps; pinNoteScrolled: React.MutableRefObject<boolean> }) {
  const metaMask = props.metaMaskSwitch;
  const switches = props.integrationSwitches;
  const status = useRefreshStatus(props.refresh.store);
  // "PIN set" / "PIN changed" is at the bottom, under Security: Settings opens at the top, so on a
  // phone it is scrolled into view (once, see pinNoteScrolled), or the user wouldn't see that the PIN
  // was saved
  const pinNote = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!props.pinChanged || pinNoteScrolled.current) return;
    pinNote.current?.scrollIntoView?.({ block: 'center' });
    pinNoteScrolled.current = true;
  }, [props.pinChanged, pinNoteScrolled]);

  const ccxtKeys = Object.keys(props.userData.settings.integrations || {})
    .filter((k) => !PARTNERS.some((p) => p.key === k));

  const rows = [...PARTNERS, ...ccxtKeys.map(integrationLook)];

  // the wallet is locked with something (a PIN, a passkey); and with what
  const locked = props.userDataHolder.pinCodeEncrypted;
  const hasPin = confirmWays(props).pin;
  const passkeyCount = props.vaultInfo?.passkeys.length ?? 0;
  const hasPhrase = !!props.vaultInfo?.hasPassPhrase;
  const phraseDate = formatPhraseDate(props.vaultInfo?.phraseSetAt);
  // passkeys alone (no PIN, no pass-phrase): no backup can be made, and nothing else gets the user
  // back in if the passkey is lost (with a PIN, Export says what its backup is worth)
  const passkeysOnly = !props.demoPage && !!props.vaultInfo && !hasPhrase && !hasPin;

  return (
    <div className="dlg__body">
      <div className="sect">
        <div className="sect__label">Integrations</div>
        <div className="intg-grid">
          {rows.map((r) => {
            const on = integrationEnabled(props, r.key);
            const isMM = r.key === 'metamask';
            const refusal = isMM ? null : switches.refused(r.key);
            const what = r.key === 'monobank' ? 'token' : 'keys';
            // (on, its balances may have stopped coming since. One of its accounts not given or read is said in its own
            // form only: the list stays short)
            const trouble = !on || isMM || props.demoPage ? null
              : keysSaved(props.userData.settings, r.key) ? onState(status, r.key, r.name, what, false)
                : { failed: true, note: incompleteText(what) };
            const err = isMM ? metaMask.refused && METAMASK_REFUSED
              : refusal ? refusalText(refusal, r.name, what) : trouble?.failed && trouble.note;
            const asking = isMM ? metaMask.asking : switches.connecting(r.key);
            // a switch where one tap is enough (see isConfigured), or while it's on
            const showSwitch = isConfigured(props, r.key) || on || props.demoPage;
            return (
              <div className={"intg cfg" + (on ? " on" : "")} key={r.key} onClick={() => props.setIntegrationWindowNameSelected(r.key)}>
                <SourceMark className="intg__chip" icon={sourceIconUrl(r.key)} mark={r.mark} tint={r.tint} />
                <div className="intg__main">
                  {/* (a button for the keyboard: pressed, it opens what a click on the row does) */}
                  <button type="button" className="intg__name" data-view={r.key}>{r.name}</button>
                  <div className={"intg__status" + (on && !err ? " live" : "")}>
                    {err
                      ? <span style={{ color: 'var(--danger)' }}>{err}</span>
                      : asking
                        ? (isMM ? ASKING_METAMASK : 'Connecting…')
                        : <>{on && <span className="ldot" />}{statusNote(props, r.key, on)}</>}
                  </div>
                </div>
                {showSwitch && (
                  <button className={"switch" + (on || asking ? " on" : "")} title={asking ? 'Cancel' : on ? 'Disconnect' : 'Connect'}
                    onClick={(e) => {
                      e.stopPropagation();
                      // pressed while it is asked, that is called off
                      if (isMM) flipMetaMask(props); else switches.turn(r.key, !(asking || on));
                    }} />
                )}
                <span className="intg__chev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg></span>
              </div>
            );
          })}
        </div>
        {/* (more exchanges are added right under them; addresses, which are no exchange, come after) */}
        <div className="addintg">
          <ExchangePicker props={props} taken={rows.map((r) => r.key)} />
        </div>
        <div className="intg-grid intg-grid--after">
          <AddressesRow props={props} />
        </div>
      </div>

      <div className="sect">
        <div className="sect__label">Backup</div>
        <div className="duo">
          <button className="optbtn" data-view="export" onClick={() => props.setImportOrExportSettingRequested('export')}>
            {/* arrows from the wallet's side: a token goes out (up) on export, comes in (down) on import */}
            <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 15V3M8 7l4-4 4 4M4 21h16" /></svg></span>
            <span>Export<small>Copy a backup token</small></span>
          </button>
          <button className="optbtn" data-view="import" onClick={() => props.setImportOrExportSettingRequested('import')}>
            <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12M8 11l4 4 4-4M4 21h16" /></svg></span>
            <span>Import<small>Paste a backup token</small></span>
          </button>
        </div>
      </div>

      <div className="sect">
        <div className="sect__label">Security</div>
        {passkeysOnly && (
          <p className="pin-changed" role="note">
            {passkeyCount <= 1
              ? 'Only your passkey unlocks this wallet: if it is lost, so is the wallet. A pass-phrase is a way back in, and makes backups possible.'
              : 'No backup of this wallet can be made yet, and only your passkeys unlock it. A pass-phrase is a way back in, and makes backups possible.'}{' '}
            <button className="pin-changed__link" onClick={() => props.setPassPhraseSettingsRequested(true)}>Set a pass-phrase</button>
          </p>
        )}
        {props.pinChanged === 'set' && (
          <p className="pin-changed" role="status" ref={pinNote}>
            {passkeyCount
              ? `PIN set. The lock screen asks for your passkey first; the PIN works too.${hasPhrase ? '' : ' Backups can be made now: they open with this PIN.'}`
              : 'PIN set. The wallet now locks with it.'}
            {passkeyCount > 0 && !hasPhrase && <>{' '}<button className="pin-changed__link" onClick={() => props.setImportOrExportSettingRequested('export')}>Export a backup</button></>}
          </p>
        )}
        {props.pinChanged === 'changed' && (
          <p className="pin-changed" role="status" ref={pinNote}>
            {hasPhrase
              ? `PIN changed. Backups exported before the pass-phrase was set${phraseDate ? ` (${phraseDate})` : ''}, if you have any, still open only with the PIN the wallet had then. Newer ones open with the pass-phrase.`
              : 'PIN changed. Backup tokens exported earlier, if you have any, still open only with the PIN the wallet had when they were made.'}
            {/* with a pass-phrase, new backups open with it as before: no new one is needed */}
            {!hasPhrase && <>{' '}<button className="pin-changed__link" onClick={() => props.setImportOrExportSettingRequested('export')}>Export a new backup</button></>}
          </p>
        )}
        <button className="optbtn" style={{ marginBottom: 10 }} onClick={() => props.setPinCodeSettingsRequested(true)}>
          <span className="optbtn__chip"><PinIcon /></span>
          <span>{hasPin ? 'Change PIN' : 'Set a PIN'}<small>{hasPin ? 'Pick a new 4–8 digit code' : 'Lock the app with a 4–8 digit code'}</small></span>
        </button>
        <div className="duo">
          {/* not in the demo: it touches nothing outside the page */}
          <button className="optbtn" disabled={!locked || props.isDemoMode} onClick={() => props.setPasskeySettingsRequested(true)}>
            <span className="optbtn__chip"><PasskeyIcon /></span>
            <span>Passkey{passkeyHint()}<small>{props.isDemoMode ? 'Not in the demo'
              : passkeyCount ? `${passkeyCount} passkey${passkeyCount > 1 ? 's' : ''}`
              : 'Unlock with this device'}</small></span>
          </button>
          <button className="optbtn" disabled={!locked} onClick={() => props.setPassPhraseSettingsRequested(true)}>
            <span className="optbtn__chip"><PhraseIcon /></span>
            <span>Pass-phrase<small>{hasPhrase
              ? `Set ${formatPhraseDate(props.vaultInfo?.phraseSetAt)}`
              : 'Protects backups; a way back in'}</small></span>
          </button>
        </div>
      </div>
    </div>
  );
}

/** The wallet's addresses among the integrations: how many, and how far the search of their tokens is. */
function AddressesRow({ props }: { props: SettingsProps }) {
  const count = trackedAddresses(props.userData.settings).length;
  const scan = props.refresh?.metaMaskScan;
  return (
    <div className={'intg cfg intg--wide' + (count ? ' on' : '')} onClick={() => props.setIntegrationWindowNameSelected('addresses')}>
      <span className="intg__chip intg__chip--addr"><AddressesIcon /></span>
      <div className="intg__main">
        <button type="button" className="intg__name" data-view="addresses">Addresses</button>
        <div className={'intg__status' + (count ? ' live' : '')}>
          {count > 0 && <span className="ldot" />}
          {count ? `${count} address${count === 1 ? '' : 'es'}${scan && scan.total ? ` · searching tokens ${Math.floor(scan.done * 100 / scan.total)}%` : ''}`
            : 'Follow any wallet by its address'}
        </div>
      </div>
      <span className="intg__chev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg></span>
    </div>
  );
}
