// components/dialogs/SettingsDialog.tsx — settings modal (new look, real mechanics).
// Routes the same Props sub-state the legacy SettingsWindow used:
//   integrationWindowNameSelected → IntegrationConfig (real *Settings field bindings + validation)
//   importOrExportSettingRequested → Export / Import (a backup token)
//   pinCodeSettingsRequested → ChangePin (own compact dialog; there is no "remove": a PIN is required)
//   passPhraseSettingsRequested → PassPhraseSettings (own compact dialogs; set or change, never remove)
//   else → default view (Integrations · Data · Security)
import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import Props from "../Props";
import { onSaveSetting } from "../settings/IntegrationSettings";
import { useBackupImport } from "../settings/ImportData/useBackupImport";
import BackupImportFields from "../settings/ImportData/BackupImportFields";
import ccxtConnector from "../../integrations/ccxt/ccxtConnector";
import { isConfigured, keptMetaMaskAddresses, persistEnabled, setTempEnabled, validateSavedCredentials } from "./integrationActions";
import { sameAddress, uniqueAddresses } from "../../integrations/metamask/scanQueue";
import ChangePin from "../pin/ChangePin";
import PassPhraseSettings from "../passphrase/PassPhraseSettings";
import PasskeySettings from "../passkey/PasskeySettings";
import { PasskeyIcon } from "../passkey/PasskeyIcon";
import { passkeyHint } from "../passkey/passkeyText";
import { PinIcon } from "../pin/PinIcon";
import { PhraseIcon } from "../passphrase/PhraseIcon";
import ConfirmWallet from "../passkey/ConfirmWallet";
import { confirmWays } from "../passkey/walletWays";
import { formatPhraseDate } from "../passphrase/passPhraseText";
import { SourceMark } from "../dashboard/AssetIcon";
import { sourceIconUrl } from "../../ui/assetIcons";
import RealWalletNeeded from "./RealWalletNeeded";
import ConfirmAddressRemove from "./ConfirmAddressRemove";
import AddressCopy from "./AddressCopy";
import useBackCloses from "../../utils/useBackCloses";

/** In the demo: say that connecting `what` (an exchange, MetaMask, one's own keys) needs a wallet of
 *  one's own (see RealWalletNeeded). */
const AskRealWallet = createContext<(what: string) => void>(() => undefined);

const GearIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" clipRule="evenodd" style={{ width: 15, height: 15 }}><path d="M19.43 12.98c.04-.32.07-.65.07-.98s-.03-.66-.07-.98l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14.13 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65c-.04.32-.07.66-.07.98s.03.66.07.98l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.14.24.42.32.61.22l2.49-1c.52.39 1.08.73 1.69.98l.38 2.65c.04.24.25.42.49.42h4c.24 0 .45-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.19.1.47.02.61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" /></svg>
);
/** (Back, a phone's gesture or the browser's, goes where it does) */
function Back({ onClick }: { onClick: () => void }) {
  useBackCloses(onClick);
  return (
    <button className="backbtn" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M15 6l-6 6 6 6" /></svg>
      Back
    </button>
  );
}

const PARTNERS = [
  { key: 'binance', name: 'Binance', mark: 'B', tint: '#e0a82e' },
  { key: 'okx', name: 'OKX', mark: 'X', tint: '#c9ccd1' },
  { key: 'monobank', name: 'Monobank', mark: 'm', tint: '#b6bcc6' },
  { key: 'metamask', name: 'MetaMask', mark: 'M', tint: '#e2761b' },
];

/** where each partner explains how to get the key or token its fields ask for */
const KEY_HELP: Record<string, { href: string; text: string }> = {
  monobank: { href: 'https://api.monobank.ua/', text: 'How to get a monobank token' },
  binance: { href: 'https://www.binance.com/en/support/faq/how-to-create-api-keys-on-binance-360002502072', text: 'How to create Binance API keys' },
  okx: { href: 'https://www.okx.com/help/api-faq', text: 'How to create OKX API keys' },
};

export default function SettingsDialog({ props }: { props: Props }) {
  const close = () => props.stateReset();
  useBackCloses(close);
  const [realWanted, setRealWanted] = useState<string | null>(null);
  // the PIN note is scrolled into view once per save: not again on coming Back from an integration,
  // Export or Import (the main view mounts anew each time); changing the PIN again does it again
  const pinNoteScrolled = useRef(false);
  useEffect(() => { if (props.pinCodeSettingsRequested) pinNoteScrolled.current = false; }, [props.pinCodeSettingsRequested]);

  let body: React.ReactNode;
  if (props.integrationWindowNameSelected) {
    // keyed by the integration: another one starts with its keys hidden and asks for the PIN again
    body = <IntegrationConfig key={props.integrationWindowNameSelected} props={props} name={props.integrationWindowNameSelected} />;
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
      <div className="dialog dialog--lg" onClick={(e) => e.stopPropagation()}>
        <div className="dlg__head">
          <h3>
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

// The switch reflects the TEMPORARY (pending) state, not what's persisted, so an
// unsaved toggle shows immediately and is reverted on Cancel/Back/close.
function integrationEnabled(props: Props, key: string): boolean {
  switch (key) {
    case 'binance': return props.binanceSettingsEnabled;
    case 'okx': return props.okxSettingsEnabled;
    case 'monobank': return props.monobankSettingsEnabled;
    // on only where MetaMask is on this device: the wallet (and its backups) keeps it on for those that
    // have it; elsewhere its addresses are the wallet's own (see walletAddresses)
    case 'metamask': return props.metaMaskSettingsEnabled && (props.metaMaskHasProvider || !!props.demoPage);
    default: return props.enabledCcxtIntegrations.has(key);
  }
}

/** The accounts MetaMask gives here, as the dashboard counts them (until it answers on this visit, those it
 *  gave last time). */
const givenHere = (props: Props): string[] => props.metaMaskGiven ?? props.metaMaskWallet?.accounts ?? [];

/** The wallet's addresses MetaMask counts here: those it gives on this device, while it is on. */
function metaMaskGives(props: Props): string[] {
  if (!props.metaMaskSettingsEnabled) return [];
  const given = givenHere(props);
  return keptMetaMaskAddresses(props).filter((a) => given.some((m) => sameAddress(m, a)));
}

function statusNote(props: Props, key: string, on: boolean): string {
  if (!on) return 'Not connected';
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

// Enable/disable is a PENDING change — it sets only the temporary state, never
// userData. It is committed solely by a validated Save (onSaveSetting); Cancel /
// Back / closing settings reverts it (revertIntegrationTemp / stateReset). Not MetaMask's: it has no keys
// to check, and is saved at once (switchMetaMask).
function toggleIntegration(props: Props, key: string, on: boolean): void {
  const next = !on;
  switch (key) {
    case 'binance': props.setBinanceSettingsEnabled(next); break;
    case 'okx': props.setOkxSettingsEnabled(next); break;
    case 'monobank': props.setMonobankSettingsEnabled(next); break;
    case 'metamask': return; // saved at once, see switchMetaMask
    default: {
      const set = new Set(props.enabledCcxtIntegrations);
      next ? set.add(key) : set.delete(key);
      props.setEnabledCcxtIntegrations(set);
    }
  }
}

/** MetaMask switched on or off, from the list or its own settings: saved at once, as all else there is
 *  (the addresses, small balances, a search of all tokens). It has no keys to check before a Save: on, it
 *  is only where there is something to read (see metaMaskReadable). Saved over the wallet as it is then:
 *  MetaMask's window may have stayed open a while, and what changed meanwhile stays. In the demo it is a
 *  sample: nothing to connect. */
function switchMetaMask(latest: Latest, on: boolean): void {
  const props = latest.current;
  const save = () => {
    setTempEnabled(latest.current, 'metamask', !on);
    persistEnabled(latest.current, 'metamask', !on);
  };
  if (on || props.demoPage) { save(); return; }
  // (the view gone meanwhile, Back or Settings closed: its props are as they were then, and saving over
  // them would undo what changed since. Left off: switched on again, it is asked again)
  metaMaskReadable(props).then((ok) => { if (ok && latest.open) save(); });
}

/** the props a view has now, for what is done after a wait, and whether it is still open */
interface Latest { current: Props; open: boolean }
function useLatest(props: Props): Latest {
  const latest = useRef<Latest>({ current: props, open: true });
  latest.current.current = props;
  useEffect(() => {
    const now = latest.current;
    now.open = true;
    return () => { now.open = false; };
  }, []);
  return latest.current;
}

/** Whether MetaMask, switched on, has something to read: it is on only where MetaMask is on this device and
 *  gives its accounts (they are kept on the wallet's list of addresses once it is on, see MetaMaskLoader).
 *  The wallet's addresses are read without it, each as an address of its own: MetaMask not here, or
 *  turned down, it stays off. */
function metaMaskReadable(props: Props): Promise<boolean> {
  return props.metaMaskHasProvider ? props.metaMaskHandleConnect() : Promise.resolve(false);
}

/** Discard this integration's pending inputs + toggle, restoring the persisted values. */
function revertIntegrationTemp(props: Props, name: string): void {
  const s = props.userData.settings;
  switch (name) {
    case 'binance':
      props.setBinanceSettingsEnabled(s.binanceIntegrationEnabled);
      props.setBinanceApiKeyInput(s.binanceIntegrationApiKey);
      props.setBinanceApiSecretInput(s.binanceIntegrationApiSecret);
      props.setBinanceApiKeysInputInvalid(false);
      break;
    case 'okx':
      props.setOkxSettingsEnabled(s.okxIntegrationEnabled);
      props.setOkxApiKeyInput(s.okxIntegrationApiKey);
      props.setOkxApiSecretInput(s.okxIntegrationApiSecret);
      props.setOkxApiPassPhraseInput(s.okxIntegrationPassPhrase);
      props.setOkxApiSubAccountNameInput(s.okxIntegrationSubAccountName);
      props.setOkxApiKeysInputInvalid(false);
      break;
    case 'monobank':
      props.setMonobankSettingsEnabled(s.monobankIntegrationEnabled);
      props.setMonobankApiTokenInput(s.monobankIntegrationToken);
      props.setMonobankApiTokenInputInvalid(false);
      break;
    case 'metamask':
      props.setMetaMaskSettingsEnabled(!!(s.metaMask && s.metaMask.enabled));
      break;
    default: {
      const enabled = !!(s.integrations && s.integrations[name] && s.integrations[name].enabled);
      const set = new Set(props.enabledCcxtIntegrations);
      enabled ? set.add(name) : set.delete(name);
      props.setEnabledCcxtIntegrations(set);
      props.setCurrentIntegrationApiKey(null);
      props.setCurrentIntegrationApiSecret(null);
      props.setCurrentIntegrationApiPassword(null);
      props.setCurrentIntegrationApiAdditionalSetting(null);
      props.setCurrentSettingInputsInvalid(false);
    }
  }
}

function DefaultView({ props, pinNoteScrolled }: { props: Props; pinNoteScrolled: React.MutableRefObject<boolean> }) {
  const latest = useLatest(props); // the latest props, for what is done after a wait
  const [pending, setPending] = useState<Record<string, boolean>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  // "PIN set" / "PIN changed" is at the bottom, under Security: Settings opens at the top, so on a
  // phone it is scrolled into view (once, see pinNoteScrolled), or the user wouldn't see that the PIN
  // was saved
  const pinNote = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!props.pinChanged || pinNoteScrolled.current) return;
    pinNote.current?.scrollIntoView?.({ block: 'center' });
    pinNoteScrolled.current = true;
  }, [props.pinChanged, pinNoteScrolled]);

  // Quick toggle from the list. Enabling re-validates the SAVED credentials and persists
  // only on success (window stays open); on failure the toggle snaps back + shows a note.
  // Disabling persists immediately. MetaMask is a wallet connect, not inputs (switchMetaMask).
  function onListToggle(key: string) {
    const on = integrationEnabled(props, key);
    // the demo's integrations are samples: they switch on and off, with nothing to check or connect
    if (props.demoPage) {
      setTempEnabled(props, key, !on);
      persistEnabled(props, key, !on);
      return;
    }
    if (key === 'metamask') { switchMetaMask(latest, on); return; }
    setErrors((e) => ({ ...e, [key]: '' }));
    if (on) {
      setTempEnabled(props, key, false);
      persistEnabled(props, key, false);
      return;
    }
    setTempEnabled(props, key, true); // optimistic
    setPending((p) => ({ ...p, [key]: true }));
    validateSavedCredentials(props, key).then((ok) => {
      setPending((p) => ({ ...p, [key]: false }));
      if (ok) {
        persistEnabled(props, key, true);
      } else {
        setTempEnabled(props, key, false); // revert
        setErrors((e) => ({ ...e, [key]: 'Could not connect — check the saved keys in this integration.' }));
      }
    });
  }

  const ccxtKeys = Array.from(new Set([
    ...Object.keys(props.userData.settings.integrations || {}),
    ...Array.from(props.enabledCcxtIntegrations),
  ])).filter((k) => !PARTNERS.some((p) => p.key === k));

  const rows = [
    ...PARTNERS,
    ...ccxtKeys.map((k) => ({ key: k, name: k.charAt(0).toUpperCase() + k.slice(1), mark: (k[0] || 'C').toUpperCase(), tint: '#9aa7b8' })),
  ];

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
            const err = errors[r.key];
            const busy = pending[r.key];
            // a quick toggle makes sense once it has been set up (keys saved, a wallet connected)
            // or while it's on. One never set up shows no toggle, like the others: the row
            // opens its settings to set it up first.
            const showSwitch = isConfigured(props, r.key) || on || props.demoPage;
            return (
              <div className={"intg cfg" + (on ? " on" : "")} key={r.key} onClick={() => props.setIntegrationWindowNameSelected(r.key)}>
                <SourceMark className="intg__chip" icon={sourceIconUrl(r.key)} mark={r.mark} tint={r.tint} />
                <div className="intg__main">
                  <div className="intg__name">{r.name}</div>
                  <div className={"intg__status" + (on && !err ? " live" : "")}>
                    {err
                      ? <span style={{ color: 'var(--danger)' }}>{err}</span>
                      : busy
                        ? 'Connecting…'
                        : <>{on && <span className="ldot" />}{statusNote(props, r.key, on)}</>}
                  </div>
                </div>
                {showSwitch && (
                  <button className={"switch" + (on ? " on" : "")} title={on ? 'Disconnect' : 'Connect'} disabled={busy}
                    onClick={(e) => { e.stopPropagation(); onListToggle(r.key); }} />
                )}
                <span className="intg__chev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg></span>
              </div>
            );
          })}
        </div>
        <div className="addintg">
          <ExchangePicker props={props} taken={rows.map((r) => r.key)} />
        </div>
      </div>

      <div className="sect">
        <div className="sect__label">Backup</div>
        <div className="duo">
          <button className="optbtn" onClick={() => props.setImportOrExportSettingRequested('export')}>
            {/* arrows from the wallet's side: a token goes out (up) on export, comes in (down) on import */}
            <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 15V3M8 7l4-4 4 4M4 21h16" /></svg></span>
            <span>Export<small>Copy a backup token</small></span>
          </button>
          <button className="optbtn" onClick={() => props.setImportOrExportSettingRequested('import')}>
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

const titleCase = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);

/** "+ Add exchange integration…": opens a search over the exchanges ccxt supports. */
function ExchangePicker({ props, taken }: { props: Props; taken: string[] }) {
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

  const query = q.trim().toLowerCase();
  const matches = (exchanges || [])
    .filter((e) => !taken.includes(e) && (!query || e.toLowerCase().includes(query)))
    // names starting with what was typed come first
    .sort((a, b) => Number(!a.toLowerCase().startsWith(query)) - Number(!b.toLowerCase().startsWith(query)));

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
              {titleCase(e)}
            </li>
          ))}
      </ul>
    </div>
  );
}

interface FieldBinding {
  id: string;
  label: string;
  secret?: boolean;
  optional?: boolean;
  defaultValue: string;
  setValue: (v: string) => void;
  invalid: boolean;
  setInvalid: (b: boolean) => void;
}

function IntegrationConfig({ props, name }: { props: Props; name: string }) {
  // Cancel / Back discard the pending inputs + toggle (revert to persisted) and
  // return to the list — nothing is saved unless Save passes validation.
  // (MetaMask has nothing pending: all of it is saved at once, so Back only goes back)
  const isMM = name === 'metamask';
  const cancel = () => { if (!isMM) revertIntegrationTemp(props, name); props.setIntegrationWindowNameSelected(null); };
  const latest = useLatest(props); // the latest props, for what is done after a wait
  const s = props.userData.settings;
  const demo = props.demoPage;
  const askReal = useContext(AskRealWallet);

  // MetaMask "hide small balances" is a display preference, not a credential — it persists
  // immediately (controlled by userData), bypassing the pending/Save flow Cancel would revert.
  const hideMmDust = s.metaMask?.hideSmallAssets !== false;
  const setHideMmDust = (v: boolean) => {
    const nd = { ...props.userData };
    nd.settings.metaMask = { ...nd.settings.metaMask, hideSmallAssets: v };
    props.setUserData(nd);
  };

  const enabled = integrationEnabled(props, name); // shared temporary (pending) state
  const [shown, setShown] = useState<Record<string, boolean>>({});
  // Keys and tokens are hidden; showing them asks for the PIN, once while this integration is open
  // (a wallet without a PIN, e.g. the demo, has nothing to ask).
  const [showAllowed, setShowAllowed] = useState(!props.userDataHolder.pinCodeEncrypted);
  const [askingPinFor, setAskingPinFor] = useState<string | null>(null);
  function toggleShown(id: string) {
    if (shown[id]) { setShown((sh) => ({ ...sh, [id]: false })); return; }
    if (!showAllowed) { setAskingPinFor(id); return; }
    setShown((sh) => ({ ...sh, [id]: true }));
  }

  // a failed Save sets the per-integration invalid flag — surface it as a message.
  const invalid = name === 'binance' ? props.binanceApiKeysInputInvalid
    : name === 'okx' ? props.okxApiKeysInputInvalid
      : name === 'monobank' ? props.monobankApiTokenInputInvalid
        : props.currentSettingInputsInvalid;

  let fields: FieldBinding[] = [];
  if (name === 'binance') {
    fields = [
      { id: 'key', label: 'binance API key', secret: true, defaultValue: s.binanceIntegrationApiKey || '', setValue: props.setBinanceApiKeyInput, invalid: props.binanceApiKeysInputInvalid, setInvalid: props.setBinanceApiKeysInputInvalid },
      { id: 'secret', label: 'binance API secret', secret: true, defaultValue: s.binanceIntegrationApiSecret || '', setValue: props.setBinanceApiSecretInput, invalid: props.binanceApiKeysInputInvalid, setInvalid: props.setBinanceApiKeysInputInvalid },
    ];
  } else if (name === 'okx') {
    fields = [
      { id: 'key', label: 'OKX API key', secret: true, defaultValue: s.okxIntegrationApiKey || '', setValue: props.setOkxApiKeyInput, invalid: props.okxApiKeysInputInvalid, setInvalid: props.setOkxApiKeysInputInvalid },
      { id: 'secret', label: 'OKX API secret', secret: true, defaultValue: s.okxIntegrationApiSecret || '', setValue: props.setOkxApiSecretInput, invalid: props.okxApiKeysInputInvalid, setInvalid: props.setOkxApiKeysInputInvalid },
      { id: 'pass', label: 'OKX API pass-phrase', secret: true, defaultValue: s.okxIntegrationPassPhrase || '', setValue: props.setOkxApiPassPhraseInput, invalid: props.okxApiKeysInputInvalid, setInvalid: props.setOkxApiKeysInputInvalid },
      { id: 'sub', label: 'OKX API sub-account name', optional: true, defaultValue: s.okxIntegrationSubAccountName || '', setValue: props.setOkxApiSubAccountNameInput, invalid: false, setInvalid: props.setOkxApiKeysInputInvalid },
    ];
  } else if (name === 'monobank') {
    fields = [
      { id: 'token', label: 'monobank API token', secret: true, defaultValue: s.monobankIntegrationToken || '', setValue: props.setMonobankApiTokenInput, invalid: props.monobankApiTokenInputInvalid, setInvalid: props.setMonobankApiTokenInputInvalid },
    ];
  } else if (!isMM) {
    // generic ccxt exchange
    const cfg = (s.integrations && s.integrations[name]) || undefined;
    fields = [
      { id: 'key', label: name + ' API key', secret: true, defaultValue: (cfg && cfg.apiKey) || '', setValue: props.setCurrentIntegrationApiKey, invalid: props.currentSettingInputsInvalid, setInvalid: props.setCurrentSettingInputsInvalid },
      { id: 'secret', label: name + ' API secret', secret: true, defaultValue: (cfg && cfg.apiSecret) || '', setValue: props.setCurrentIntegrationApiSecret, invalid: props.currentSettingInputsInvalid, setInvalid: props.setCurrentSettingInputsInvalid },
    ];
  }

  const partner = PARTNERS.find((p) => p.key === name);
  const title = partner ? partner.name : titleCase(name); // as in the list and the exchange search
  const tint = partner ? partner.tint : '#9aa7b8';
  const mark = partner ? partner.mark : (name[0] || 'C').toUpperCase();
  const mmAddrs = keptMetaMaskAddresses(props);
  // an address MetaMask gives here is its: it goes with MetaMask. One it doesn't give (here, or with
  // MetaMask not on this device) can be taken off the wallet, asked first in a window of its own
  // MetaMask's while it is on (off, its addresses are the wallet's own, and can be taken off)
  const inMetaMask = (a: string) => metaMaskGives(props).some((m) => sameAddress(m, a));
  const removable = (a: string) => !demo && !inMetaMask(a) && mmAddrs.includes(a);
  const [removing, setRemoving] = useState<string | null>(null);
  // asked only while it can still be removed: MetaMask may start giving it (or it may go) meanwhile, and
  // then the question is gone, not just hidden (it isn't back when MetaMask stops giving it again)
  const asking = removing && removable(removing) ? removing : null;
  // the question closed (removed, or gone by itself): the keyboard goes on from the next address that can
  // be removed (the one before, at the end), or from Back when there is none, not from the page under the
  // Settings window
  const panel = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<string | null>(null);
  const focusNear = (address: string) => {
    const at = mmAddrs.indexOf(address);
    focusAfter.current = mmAddrs.slice(at + 1).find(removable)
      || mmAddrs.slice(0, Math.max(at, 0)).reverse().find(removable) || '';
  };
  useEffect(() => {
    if (removing && !asking) { focusNear(removing); setRemoving(null); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [removing, asking]);
  useEffect(() => {
    const next = focusAfter.current;
    if (next === null) return;
    focusAfter.current = null;
    const button = next ? panel.current?.querySelector<HTMLElement>(`[aria-label="Remove ${next}"]`) : null;
    (button || panel.current?.querySelector<HTMLElement>('.backbtn'))?.focus();
  });
  // kept (Cancel, Escape, Back, a tap beside): back to its own button. Not to where the focus was as the
  // question opened: a click doesn't focus a button in Safari (nor on a Mac's other browsers, some
  // settings), so that was the page, and the keyboard went on from there
  const keep = (address: string) => {
    focusAfter.current = address;
    setRemoving(null);
  };
  const remove = (address: string) => {
    focusNear(address);
    setRemoving(null);
    props.removeMetaMaskAddress(address);
  };

  return (
    <div className="dlg__body" ref={panel}>
      {askingPinFor && (
        <ShowKeysPin props={props} title={title}
                     onCancel={() => setAskingPinFor(null)}
                     onAllowed={() => { setShowAllowed(true); setShown((sh) => ({ ...sh, [askingPinFor]: true })); setAskingPinFor(null); }} />
      )}
      <div className="cfg-head">
        <Back onClick={cancel} />
        <div className="cfg-title">
          <SourceMark className="intg__chip" icon={sourceIconUrl(name)} mark={mark} tint={tint} />
          <b>{title}</b>
        </div>
      </div>

      <div className="enable-row">
        {/* (MetaMask goes on only where it is on this device: elsewhere its switch can't be turned, and the
            panel says why) */}
        <button className={"switch" + (enabled ? " on" : "")}
                disabled={isMM && !props.metaMaskHasProvider && !demo}
                title={isMM && !props.metaMaskHasProvider && !demo ? 'MetaMask isn’t on this device' : undefined}
                onClick={() => (isMM ? switchMetaMask(latest, enabled) : toggleIntegration(props, name, enabled))} />
        <div className="enable-row__txt">
          <b>Enable {title} integration</b>
          <small>Sync balances automatically from {title}</small>
        </div>
      </div>

      {/* (MetaMask's: the wallet's addresses, their search and small balances are read with it off too, and
          stay usable; only what is MetaMask's own is dimmed then) */}
      <div className={"cfg-fields" + (enabled || isMM ? "" : " off")}>
        {isMM ? (
          <>
            {!props.metaMaskHasProvider && !demo && !mmAddrs.length && (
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
                    <div className="wallet-card__addr" key={a}>
                      <AddressCopy address={a} />
                      {inMetaMask(a) ? <span className="wallet-card__src">MetaMask</span>
                        : demo ? null
                        : (
                          <button className={'copybtn wallet-card__rm' + (asking === a ? ' on' : '')} title="Remove this address"
                                  aria-label={'Remove ' + a} onClick={() => setRemoving(a)}>
                            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6" /></svg>
                          </button>
                        )}
                    </div>
                  ))}
                </div>
                {asking && (
                  <ConfirmAddressRemove address={asking} onCancel={() => keep(asking)} onRemove={() => remove(asking)} />
                )}
              </div>
            )}
            {mmAddrs.length > 0 && !props.metaMaskHasProvider && !demo && (
              <div className="cfg-note">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></svg>
                MetaMask isn’t on this device. {mmAddrs.length > 1 ? 'These addresses are' : 'This address is'} still read from public nodes; new MetaMask accounts are added where it is.
              </div>
            )}
            {mmAddrs.length > 0 && !demo && (
              <div className="cfg-note scan-row">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                <span className="scan-row__txt">Popular tokens are searched every 30 minutes, all tokens once a day.</span>
                {props.refresh.metaMaskScan && props.refresh.metaMaskScan.total ? (
                  <span className="scan-row__pct">{Math.floor(props.refresh.metaMaskScan.done * 100 / props.refresh.metaMaskScan.total)}%</span>
                ) : (
                  // (the wallet's addresses are read with MetaMask off too: their search can be asked for then)
                  <button className="btn scan-row__btn" onClick={props.searchAllMetaMaskTokens}>Search all now</button>
                )}
              </div>
            )}
            {props.metaMaskIsConnecting && <progress style={{ width: '100%' }} />}
            {props.metaMaskIsError && <div className="import-err" style={{ marginTop: 10 }}>{props.metaMaskErrorMessage}</div>}
            <div className={"cfg-fields" + (enabled ? "" : " off")}>
              <div className="cfg-note">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                Read-only access. We never request transaction permissions or your seed phrase.
              </div>
            </div>
            <div className="enable-row" style={{ marginTop: 4 }}>
              <button className={"switch" + (hideMmDust ? " on" : "")} title={hideMmDust ? 'Showing only ≥ $0.01' : 'Showing all'}
                onClick={() => setHideMmDust(!hideMmDust)} />
              <div className="enable-row__txt">
                <b>Hide small balances</b>
                <small>Don’t show address balances worth less than $0.01</small>
              </div>
            </div>
          </>
        ) : (
          <>
            {fields.map((f) => (
              <div className="field" key={f.id}>
                <label>{f.label}{f.optional && <span style={{ color: 'var(--ink-3)', fontWeight: 400, marginLeft: 6 }}>optional</span>}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    type={f.secret && !shown[f.id] && !demo ? 'password' : 'text'}
                    // the demo's keys are not needed, and real ones are never typed into it
                    disabled={!enabled || demo}
                    defaultValue={demo ? '' : f.defaultValue}
                    placeholder={demo ? 'Not needed in the demo' : f.label}
                    className={f.invalid ? 'invalid' : ''}
                    style={{ paddingRight: f.secret ? 44 : 12 }}
                    // Keys/tokens: keep the browser's helpers away — no saving/autofill, no
                    // autocorrect/capitalisation on phones (they'd silently change the key), and no
                    // spellcheck (Chrome's enhanced spellcheck sends field text to Google).
                    autoComplete="off"
                    autoCorrect="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    // A pasted key often carries a trailing space/newline → "invalid key" with no hint.
                    // Not for the OKX pass-phrase: the user chose it and it may legitimately hold spaces.
                    onChange={(e) => { f.setValue(f.id === 'pass' ? e.target.value : e.target.value.trim()); f.setInvalid(false); }}
                  />
                  {f.secret && !demo && (
                    <button onClick={() => toggleShown(f.id)} title={shown[f.id] ? 'Hide' : 'Show'} aria-label={(shown[f.id] ? 'Hide ' : 'Show ') + f.label}
                      style={{ position: 'absolute', right: 6, top: 6, width: 30, height: 28, border: 0, background: 'none', color: 'var(--ink-3)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
                        {shown[f.id] ? <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /> : <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM1 1l22 22" />}
                        <circle cx="12" cy="12" r="3" />
                      </svg>
                    </button>
                  )}
                </div>
              </div>
            ))}
            {KEY_HELP[name] && !demo && (
              <a className="cfg-help" href={KEY_HELP[name].href} target="_blank" rel="noreferrer">
                {KEY_HELP[name].text}
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
              </a>
            )}
            {(props.binanceUserDataLoading || props.okxUserDataLoading || props.monobankUserDataLoading || props.loadingUserDataFromResource === name) && <progress style={{ width: '100%' }} />}
            {invalid && (
              <div className="import-err" style={{ marginTop: 10 }}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><path d="M12 8v5M12 16h.01" /></svg>
                Could not connect — please check the {title} {name === 'monobank' ? 'token' : 'keys'} and try again.
              </div>
            )}
            {!demo && (
              <div className="cfg-note">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
                Use read-only keys. Keys are encrypted and stored locally on this device.
              </div>
            )}
          </>
        )}
      </div>

      {/* outside the fields, which are dimmed and closed while the sample is switched off */}
      {demo && (isMM
        ? <DemoNote onConnect={() => askReal('your MetaMask')}>The demo shows a sample wallet and its tokens.</DemoNote>
        : <DemoNote onConnect={() => askReal(`your ${title} account`)}>The demo shows sample balances: no keys are needed.</DemoNote>)}

      {/* MetaMask has nothing to save: its switch and all else are saved at once (Back goes back) */}
      {!isMM && (
        <div className="cfg-foot">
          <button className="btn" onClick={cancel}>Cancel</button>
          <button className="btn btn--p" onClick={() => {
            // the demo saves only whether a sample integration is on: there are no keys to check
            if (demo) { persistEnabled(props, name, enabled); props.stateReset(); return; }
            onSaveSetting(props, () => props.stateReset());
          }}>Save</button>
        </div>
      )}
    </div>
  );
}

/** In the demo, under an integration's settings: what it shows, and the way to connect one's own. */
function DemoNote({ children, onConnect }: { children: React.ReactNode; onConnect: () => void }) {
  return (
    <p className="pin-changed demo-note" role="note">
      {children}{' '}
      <button className="pin-changed__link" onClick={onConnect}>Connect your own</button>
    </p>
  );
}

/** The wallet confirmed (a passkey, the PIN or the pass-phrase) before an integration's saved keys are
 *  shown (once while that integration is open). */
function ShowKeysPin({ props, title, onCancel, onAllowed }: { props: Props; title: string; onCancel: () => void; onAllowed: () => void }) {
  return <ConfirmWallet props={props} title="Show saved keys" purpose={`to show the ${title} keys`}
                        onBack={onCancel} onChecked={() => onAllowed()} />;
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

function ExportView({ props }: { props: Props }) {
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

function ExportToken({ props }: { props: Props }) {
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

function ImportView({ props }: { props: Props }) {
  // Nothing is replaced unless the token decrypts (with its PIN, if it has one) into a valid backup;
  // on failure the dialog stays open with the reason.
  const state = useBackupImport(props, () => props.stateReset());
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
