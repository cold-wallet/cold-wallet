// components/dialogs/SettingsDialog.tsx — settings modal (new look, real mechanics).
// Keeps where it is (see settingsNav), and routes by it:
//   integrationWindowNameSelected → AddressesSettings ('addresses'), MetaMaskConfig ('metamask') or IntegrationForm (an integration with keys)
//   importOrExportSettingRequested → Export / Import (a backup token)
//   pinCodeSettingsRequested → ChangePin (own compact dialog; there is no "remove": a PIN is required)
//   passPhraseSettingsRequested → PassPhraseSettings (own compact dialogs; set or change, never remove)
//   else → default view (Integrations · Data · Security)
import React, { useContext, useEffect, useRef, useState } from "react";
import Props from "../Props";
import type { SettingsNav, SettingsProps, SettingsStart } from "./settingsNav";
import type { PinSaved } from "../Props";
import usePassPhraseJustSet from "../passphrase/usePassPhraseJustSet";
import { useBackupImport } from "../settings/ImportData/useBackupImport";
import BackupImportFields from "../settings/ImportData/BackupImportFields";
import ccxtConnector from "../../integrations/ccxt/ccxtConnector";
import { ccxtName } from "../../integrations/ccxt/ccxtNames";
import { givenHere, isConfigured, keptMetaMaskAddresses, metaMaskGives } from "./integrationActions";
import { PARTNERS, integrationLook } from "./partners";
import { exchangeMatches, exchangeTitle } from "../../integrations/ccxt/exchangeNames";

/** Whether its id or its name starts with what was typed. */
const startsWith = (exchange: string, typed: string) =>
  [exchange, exchangeTitle(exchange)].some((s) => s.toLowerCase().startsWith(typed));
import IntegrationForm from "./IntegrationForm";
import DemoNote from "./DemoNote";
import { isSwitchedOn, keysSaved } from "../../integrations/integrationKeys";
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
import Back from "./SettingsBack";
import AddressCopy from "./AddressCopy";
import useBackCloses from "../../utils/useBackCloses";

const GearIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" clipRule="evenodd" style={{ width: 15, height: 15 }}><path d="M19.43 12.98c.04-.32.07-.65.07-.98s-.03-.66-.07-.98l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14.13 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65c-.04.32-.07.66-.07.98s.03.66.07.98l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.14.24.42.32.61.22l2.49-1c.52.39 1.08.73 1.69.98l.38 2.65c.04.24.25.42.49.42h4c.24 0 .45-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.19.1.47.02.61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" /></svg>
);
export default function SettingsDialog({ props: app, start = null, onClose }: { props: Props; start?: SettingsStart; onClose: () => void }) {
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
    return () => {
      shown.current = false;
      queueMicrotask(() => { if (!shown.current) seen.current.forEach((key) => forgetNow.current(key)); });
    };
  }, []);
}

/** Whether an integration is on, as its switch shows it. */
function integrationEnabled(props: SettingsProps, key: string): boolean {
  // MetaMask: on only where it is on this device: the wallet (and its backups) keeps it on for those that have
  // it; elsewhere its addresses are the wallet's own (see walletAddresses)
  if (key === 'metamask') return props.metaMaskSettingsEnabled && (props.metaMaskHasProvider || !!props.demoPage);
  return isSwitchedOn(props.userData.settings, key);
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

/** MetaMask's switch pressed, in the list or its own settings: it shows on while MetaMask is asked too, so that
 *  it can be called off (see useMetaMaskSwitch). */
function flipMetaMask(props: SettingsProps): void {
  props.metaMaskSwitch.turn(!(props.metaMaskSwitch.asking || integrationEnabled(props, 'metamask')));
}
/** (it may wait for as long as it isn't opened) */
const ASKING_METAMASK = 'Connecting… Allow it in MetaMask.';
const METAMASK_REFUSED = 'Not allowed in MetaMask. Open it and try again.';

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

/** "+ Add exchange integration…": opens a search over the exchanges ccxt supports. */
function ExchangePicker({ props, taken }: { props: SettingsProps; taken: string[] }) {
  const askReal = useContext(AskRealWallet);
  // The ccxt library is tens of MB; loading it just to list exchange names would block the app.
  // The list loads only when the picker is opened.
  const [open, setOpen] = useState(false);
  const [exchanges, setExchanges] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const requested = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  function show() {
    if (props.demoPage) { askReal('another exchange'); return; }
    setOpen(true);
    setQ('');
    setActive(0);
    if (requested.current) return;
    requested.current = true;
    setFailed(false); // a new try after a failed one
    ccxtConnector.getExchangesAsync()
      .then((all) => setExchanges(all))
      .catch(() => { setFailed(true); requested.current = false; });
  }
  const hide = () => setOpen(false);
  // Back closes the list, as Escape does, not the Settings window it is in
  useBackCloses(open && hide);

  const query = q.trim().toLowerCase();
  const matches = (exchanges || [])
    .filter((e) => !taken.some((name) => ccxtName(name) === e) && (!query || exchangeMatches(e, query)))
    // names starting with what was typed come first
    .sort((a, b) => Number(!startsWith(a, query)) - Number(!startsWith(b, query)));

  function choose(exchange: string) {
    hide();
    props.setIntegrationWindowNameSelected(exchange);
  }

  useEffect(() => { setActive(0); }, [query, exchanges]);
  // keep the highlighted exchange in view while moving with the arrow keys
  useEffect(() => {
    const el = list.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.max(0, Math.min(i + 1, matches.length - 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (matches[active]) choose(matches[active]); }
    else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
  }

  if (!open) {
    return (
      <button type="button" className="xpick__btn" onClick={show}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></svg>
        Add exchange integration…
      </button>
    );
  }
  return (
    <div className="xpick" ref={box}
         onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) hide(); }}>
      <div className="asset-search xpick__search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
        <input autoFocus placeholder="Search exchanges…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
               role="combobox" aria-expanded="true" aria-controls="xpick-list" aria-label="Search exchanges"
               aria-activedescendant={matches[active] ? `xpick-${matches[active]}` : undefined} />
      </div>
      <ul className="xpick__list" id="xpick-list" role="listbox" ref={list}>
        {failed ? <li className="xpick__note">Couldn&apos;t load the list of exchanges. Close and try again.</li>
          : exchanges === null ? <li className="xpick__note">Loading exchanges…</li>
          : matches.length === 0 ? <li className="xpick__note">No exchanges match “{q}”.</li>
          : matches.map((e, i) => (
            <li key={e} id={`xpick-${e}`} role="option" aria-selected={i === active}
                className={'xpick__opt' + (i === active ? ' is-active' : '')}
                // picked on press, not on click: the search field keeps its focus, so on a phone the list
                // can't close (on blur) before the tap lands
                onMouseDown={(ev) => { ev.preventDefault(); if (ev.button === 0) choose(e); }}
                // a mouseover, not a mouseenter: React leaves that out where the pointer comes from something it
                // hasn't seen it leave (see pointAt), as a list that has just appeared under it
                onMouseOver={() => setActive(i)}>
              {exchangeTitle(e)}
            </li>
          ))}
      </ul>
    </div>
  );
}

/** MetaMask's settings. It has no keys: its switch and all else are saved at once. */
function MetaMaskConfig({ props }: { props: SettingsProps }) {
  const metaMask = props.metaMaskSwitch;
  const demo = props.demoPage;
  const askReal = useContext(AskRealWallet);
  const enabled = integrationEnabled(props, 'metamask');
  const { asking } = metaMask;
  const { name: title, mark, tint } = integrationLook('metamask');
  // MetaMask's own addresses here (the demo's, a sample); the wallet's others are in Addresses
  const mmAddrs = demo ? keptMetaMaskAddresses(props) : metaMaskGives(props);
  const kept = keptMetaMaskAddresses(props).length;

  return (
    <div className="dlg__body">
      <div className="cfg-head">
        <Back onClick={() => props.setIntegrationWindowNameSelected(null)} />
        <div className="cfg-title">
          <SourceMark className="intg__chip" icon={sourceIconUrl('metamask')} mark={mark} tint={tint} />
          <b>{title}</b>
        </div>
      </div>

      <div className="enable-row">
        {/* (it goes on only where MetaMask is on this device: elsewhere its switch can't be turned, and the
            panel says why) */}
        <button className={"switch" + (enabled || asking ? " on" : "")}
                disabled={!props.metaMaskHasProvider && !demo}
                title={!props.metaMaskHasProvider && !demo ? 'MetaMask isn’t on this device' : asking ? 'Cancel' : undefined}
                onClick={() => flipMetaMask(props)} />
        <div className="enable-row__txt">
          <b>Enable {title} integration</b>
          <small>{asking ? ASKING_METAMASK : `Sync balances automatically from ${title}`}</small>
        </div>
      </div>

      {/* (what it says of the wallet's addresses, which are read with it off too, and the way to them stay
          usable; only what is MetaMask's own is dimmed then) */}
      <div className="cfg-fields">
        {!props.metaMaskHasProvider && !demo && !kept && (
          <div className="notice">
            <div className="notice__ico">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
            </div>
            <div>
              <b>MetaMask not detected</b>
              <p>Install the MetaMask browser extension to connect your wallet automatically.</p>
              <a className="installbtn" href="https://metamask.io" target="_blank" rel="noreferrer">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 3v12M8 11l4 4 4-4M4 21h16" /></svg>
                Install MetaMask
              </a>
            </div>
          </div>
        )}
        {mmAddrs.length > 0 && (
          <div className="wallet-card">
            <div className="wallet-card__main">
              <div className="wallet-card__label">{mmAddrs.length > 1 ? 'Addresses' : 'Address'}</div>
              {mmAddrs.map((a) => (
                <div className="wallet-card__addr" key={a}><AddressCopy address={a} /></div>
              ))}
            </div>
          </div>
        )}
        {kept > 0 && !props.metaMaskHasProvider && !demo && (
          <div className="cfg-note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
            <span>MetaMask isn’t on this device. The wallet’s addresses are still read from public nodes; new MetaMask accounts are added where it is.{' '}
              <a className="cfg-note__link" href="https://metamask.io" target="_blank" rel="noreferrer">Install MetaMask</a></span>
          </div>
        )}
        {kept > 0 && !demo && (
          <button className="cfg-link" onClick={() => props.setIntegrationWindowNameSelected('addresses')}>
            Addresses, names and token search
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
          </button>
        )}
        {asking && <progress style={{ width: '100%' }} />}
        {metaMask.refused && <div className="import-err" style={{ marginTop: 10 }}>{METAMASK_REFUSED}</div>}
        <div className={"cfg-fields" + (enabled ? "" : " off")}>
          <div className="cfg-note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
            Read-only access. We never request transaction permissions or your seed phrase.
          </div>
        </div>
      </div>

      {demo && <DemoNote onConnect={() => askReal('your MetaMask')}>The demo shows a sample wallet and its tokens.</DemoNote>}
    </div>
  );
}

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

function ExportView({ props }: { props: SettingsProps }) {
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

function ImportView({ props }: { props: SettingsProps }) {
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
