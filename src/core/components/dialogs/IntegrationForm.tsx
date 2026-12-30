// components/dialogs/IntegrationForm.tsx — the keys (or token) of one integration, and its switch.
//
// Each does one thing: Save keeps the keys, asking nobody; the switch turns the integration on with the keys saved.
// So keys can be saved, and changed again, as often as needed while it is off; while it is on (or being connected)
// they are shown but not changed. What is typed and not saved stays in this form, and goes with it.
import React, { useContext, useEffect, useRef, useState } from 'react';
import type { SettingsProps } from './settingsNav';
import type { ConfirmWalletProps } from '../passkey/ConfirmWallet';

export type IntegrationFormProps = ConfirmWalletProps & Pick<SettingsProps,
  | 'userData' | 'demoPage' | 'integrationSwitches' | 'saveIntegrationKeys' | 'removeIntegrationKeys' | 'refresh'
  | 'setIntegrationWindowNameSelected'>;
import ccxtConnector from '../../integrations/ccxt/ccxtConnector';
import {
  anythingSaved, ccxtFields, filled, isSwitchedOn, KeyField, Keys, ownFields, sameKeys, savedKeys,
} from '../../integrations/integrationKeys';
import { needsFixedAddress, proxySees } from '../../integrations/ccxt/exchangeProxy';
import { newSigningKey, publicKeyOf, readSigningKey, signsWithOwnKey } from '../../integrations/ccxt/signingKey';
import { ccxtName } from '../../integrations/ccxt/ccxtNames';
import { notReadHere } from '../../integrations/ccxt/exchangeAccounts';
import { goneText, incompleteText, onState, refusalText } from '../../integrations/connecting';
import { useRefreshStatus } from '../../refresh/useRefreshTracker';
import ConfirmWallet from '../passkey/ConfirmWallet';
import { SourceMark } from '../dashboard/AssetIcon';
import { sourceIconUrl } from '../../ui/assetIcons';
import { maskedInput } from '../../ui/maskedInput';
import copyText from '../../utils/copyText';
import { canPaste, NOT_PASTED } from '../../utils/pasting';
import { isTouch } from '../../utils/qrCamera';
import AskRealWallet from './AskRealWallet';
import ConfirmRemove from './ConfirmRemove';
import DemoNote from './DemoNote';
import PasteIcon from './PasteIcon';
import Back from './SettingsBack';
import { integrationLook } from './partners';

/** Where a token is given: the page itself, not one that explains how. Its button stands by the field. */
const TOKEN_PAGE: Record<string, string> = { monobank: 'https://api.monobank.ua/' };
/** where each of the others explains how to get the keys its fields ask for */
const KEY_HELP: Record<string, { href: string; text: string }> = {
  binance: { href: 'https://www.binance.com/en/support/faq/how-to-create-api-keys-on-binance-360002502072', text: 'How to create Binance API keys' },
  okx: { href: 'https://www.okx.com/help/api-faq', text: 'How to create OKX API keys' },
  revolutx: { href: 'https://developer.revolut.com/docs/guides/crypto-exchange/get-started/create-an-api-key', text: 'How to create Revolut X API keys' },
};

const OutIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></svg>
);

/** The integration's fields; null: it asks for something that can't be given here, or (`gone`) ccxt no longer has
 *  it. `known`: false while what a ccxt
 *  exchange asks for is being looked up (its library is big, and loads only when needed). */
function useFields(name: string, demo: boolean): { fields: KeyField[] | null; known: boolean; gone?: boolean } {
  const own = ownFields(name);
  const [required, setRequired] = useState<string[] | 'unknown' | 'gone' | null>(null);
  const look = !own && !demo;
  useEffect(() => {
    if (!look) return;
    let current = true;
    ccxtConnector.getRequiredCredentials(name)
      .then((r) => { if (current) setRequired(r ?? 'gone'); })
      // (offline: what nearly all of them ask for; switching it on tells the rest)
      .catch(() => { if (current) setRequired('unknown'); });
    return () => { current = false; };
  }, [look, name]);
  if (own) return { fields: own, known: true };
  if (required === 'gone') return { fields: null, known: true, gone: true };
  return { fields: ccxtFields(name, Array.isArray(required) ? required : undefined), known: !look || required !== null };
}

export default function IntegrationForm({ props, name }: { props: IntegrationFormProps; name: string }) {
  const { settings } = props.userData;
  const demo = !!props.demoPage;
  const askReal = useContext(AskRealWallet);
  const switches = props.integrationSwitches;
  const { name: title, mark, tint } = integrationLook(name);
  const what = name === 'monobank' ? 'token' as const : 'keys' as const;
  const { fields: asks, known, gone } = useFields(name, demo);
  const noAddress = !demo && needsFixedAddress(name);
  const fields = noAddress ? null : asks;

  const saved = savedKeys(settings, name);
  const [draft, setDraft] = useState<Keys>(saved);
  const changed = !sameKeys(draft, saved);
  /** fields changed since they were saved */
  const [edited, setEdited] = useState<Record<string, boolean>>({});
  const removable = anythingSaved(settings, name);
  const on = isSwitchedOn(settings, name);
  const connecting = switches.connecting(name);
  const refusal = switches.refused(name);
  const status = useRefreshStatus(props.refresh.store);
  const locked = on || connecting;
  // saved, and enough to ask with
  const ready = removable && !changed && !!fields && filled(fields, saved);
  // (one signed with the user's own key: what is given as it is that key, or nothing yet)
  const ownKey = signsWithOwnKey(ccxtName(name));
  const keyGiven = ownKey && draft.secret ? readSigningKey(draft.secret) : null;
  const canSave = !locked && known && changed && !!fields && filled(fields, draft) && (!ownKey || keyGiven instanceof Uint8Array);

  const [justSaved, setJustSaved] = useState(false);
  const [removing, setRemoving] = useState(false);
  const switchButton = useRef<HTMLButtonElement>(null);
  const switchRow = useRef<HTMLDivElement>(null);

  const keep = (keys: Keys) => props.saveIntegrationKeys(name, keys);
  function save() {
    keep(draft);
    setEdited({});
    // (what was typed could be shown without the PIN; saved, it can't)
    setShown({});
    setJustSaved(true);
  }
  /** A private key made here, kept at once: its public half may be on the exchange before anything else is saved. One
   *  saved before is replaced only once that is confirmed, and the API key with it: it was given for the old pair. */
  const [replacingKey, setReplacingKey] = useState(false);
  function makeKey() {
    const replaced = !!saved.secret;
    const secret = newSigningKey();
    keep({ ...saved, secret, ...(replaced ? { key: '' } : {}) });
    setDraft((d) => ({ ...d, secret, ...(replaced ? { key: '' } : {}) }));
    setEdited((e) => ({ ...e, secret: false, ...(replaced ? { key: false } : {}) }));
    setShown((sh) => ({ ...sh, secret: false }));
    setJustSaved(false);
    setReplacingKey(false);
  }
  /** The public key copied, for a moment: "Copied" is said of that one only, not of one made or pasted after it. */
  const [copied, setCopied] = useState<string | null>(null);
  const copiedReset = useRef<ReturnType<typeof setTimeout>>();
  // (nothing is set once the form is gone: a copy still answering when it was closed)
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; clearTimeout(copiedReset.current); };
  }, []);
  async function copyPublic(text: string) {
    clearTimeout(copiedReset.current);
    const done = await copyText(text);
    if (!alive.current) return;
    setCopied(done ? text : null);
    if (done) copiedReset.current = setTimeout(() => { if (alive.current) setCopied(null); }, 1600);
  }
  // what comes next is the switch at the top: on a phone it may be out of view
  useEffect(() => {
    if (!justSaved) return;
    switchButton.current?.focus({ preventScroll: true });
    switchRow.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }, [justSaved]);

  const [shown, setShown] = useState<Record<string, boolean>>({});
  // Keys and tokens are hidden; showing a saved one asks for the PIN, once while this integration is open
  // (a wallet without a PIN, e.g. the demo, has nothing to ask). One typed or pasted here and not saved yet is shown
  // at once: who gave it knows it, and nothing of the saved one is left in its field (see dots).
  const [showAllowed, setShowAllowed] = useState(!props.userDataHolder.pinCodeEncrypted);
  const [askingPinFor, setAskingPinFor] = useState<string | null>(null);
  function toggleShown(id: string) {
    if (shown[id]) { setShown((sh) => ({ ...sh, [id]: false })); return; }
    if (!showAllowed && !edited[id]) { setAskingPinFor(id); return; }
    setShown((sh) => ({ ...sh, [id]: true }));
  }

  /** What stands in the field in place of a saved key that is hidden: a screen reader says what is in it. Typing or
   *  pasting there starts a new key. */
  const dots = (f: KeyField) => (f.secret && !shown[f.id] && !edited[f.id] ? '•'.repeat((draft[f.id] || '').length) : '');

  // The token: a button to the page that gives it, beside the field; on a phone under it, with one that pastes it. Not
  // shown while the integration is on: the token isn't changed then.
  const tokenPage = demo || locked ? undefined : TOKEN_PAGE[name];
  const touch = isTouch();
  const pastes = !!tokenPage && canPaste();
  const tokenField = useRef<HTMLInputElement>(null);
  const [notPasted, setNotPasted] = useState(false);
  // (the browser may ask first, and the integration be turned on, or the form closed, meanwhile)
  const takes = useRef(false);
  takes.current = !!tokenPage;
  async function pasteToken(id: string) {
    let copied = '';
    try {
      copied = (await navigator.clipboard.readText()).trim();
    } catch { /* (not allowed: said below, as when there is nothing) */ }
    if (!alive.current || !takes.current) return;
    setNotPasted(!copied);
    if (!copied) { tokenField.current?.focus(); return; }
    setDraft((d) => ({ ...d, [id]: copied }));
    setEdited((d) => ({ ...d, [id]: true }));
    setJustSaved(false);
  }
  const getToken = tokenPage && (
    <a className="btn addr-form__take" href={tokenPage} target="_blank" rel="noreferrer"><OutIcon />Get a token</a>
  );

  const doing = onState(status, name, title, what);

  let state = 'Off';
  let note: string;
  let failed = false;
  if (demo) {
    if (on) state = 'On';
    note = `Sample balances of ${title}`;
  } else if (connecting) {
    state = 'Connecting…';
    note = 'Switch it off to cancel';
  } else if (!fields) {
    if (on) state = 'On';
    note = gone ? 'It can’t be connected' : 'It can’t be connected yet';
  } else if (on && !filled(fields, saved) && doing.why !== 'closed' && doing.why !== 'country') {
    // (an earlier version didn't ask for a pass-phrase, and saved it as on; to one closed to browsers, or to this
    // country, it is no help)
    state = 'On';
    failed = true;
    note = incompleteText(what);
  } else if (on) {
    ({ state, note, failed = false } = doing);
  } else if (changed) {
    note = removable ? 'Save the changes to turn it on' : `Save the ${what} to turn it on`;
  } else if (!ready) {
    note = removable && known ? 'Fill in what is missing and save to turn it on' : `Save the ${what} to turn it on`;
  } else if (refusal) {
    failed = true;
    note = refusalText(refusal, title, what);
  } else {
    const kept = what === 'token' ? 'Token saved' : 'Keys saved';
    note = justSaved ? `${kept}. Turn it on to load balances.` : kept;
  }
  const next = justSaved && ready && !locked && !refusal;
  const help = KEY_HELP[name];
  const notRead = notReadHere(name);
  const sees = proxySees(name);

  /** Under the private key: a button that makes one, while there is none; its public half, to give the exchange; or
   *  what is wrong with what is given. */
  const publicKey = keyGiven instanceof Uint8Array ? publicKeyOf(draft.secret || '') : null;
  function signingKey() {
    if (!draft.secret) {
      return locked ? null : (
        <>
          <button className="btn" style={{ flex: 'none', height: 36, padding: '0 14px', marginTop: 8 }} onClick={() => (saved.secret ? setReplacingKey(true) : makeKey())}>Make a key pair here</button>
          <small className="hint">Or paste the private key you made, with its BEGIN and END lines.</small>
        </>
      );
    }
    if (!publicKey) {
      return <small className="hint hint--error" role="alert">{keyGiven === 'public'
        ? 'This is the public key. The private one goes here.'
        : 'This isn’t an Ed25519 private key. Paste all of it, with its BEGIN and END lines.'}</small>;
    }
    return (
      <div style={{ marginTop: 10 }}>
        <label id="own-key-public-label">Public key for {title}</label>
        {/* (as tall as the key is wrapped, on a phone too; a tap takes all of it) */}
        <div id="own-key-public" className="own-key" aria-labelledby="own-key-public-label">{publicKey.trim()}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
          <button className="btn" style={{ flex: 'none', height: 32, padding: '0 14px' }}
                  onClick={() => { void copyPublic(publicKey.trim()); }}>
            {copied === publicKey.trim() ? 'Copied' : 'Copy'}
          </button>
          <small className="hint" style={{ marginTop: 0 }}>Add it on {title} in Profile → API Keys, then paste the API key it gives below.</small>
        </div>
      </div>
    );
  }

  return (
    <div className="dlg__body">
      {askingPinFor && (
        // the wallet confirmed (a passkey, the PIN or the pass-phrase) before the saved keys are shown
        <ConfirmWallet props={props} title={`Show saved ${what}`} purpose={`to show the ${title} ${what}`}
                       onBack={() => setAskingPinFor(null)}
                       onChecked={() => { setShowAllowed(true); setShown((sh) => ({ ...sh, [askingPinFor]: true })); setAskingPinFor(null); }} />
      )}
      {replacingKey && (
        <ConfirmRemove title={`Replace the ${title} private key?`} action="Replace" onCancel={() => setReplacingKey(false)} onRemove={makeKey}
                       text={`The saved private key is deleted, and the API key with it: ${title} takes that API key only with the old key. Add the new public key on ${title} and paste the API key it gives.`} />
      )}
      {removing && (
        <ConfirmRemove title={`Remove the ${title} ${what}?`} onCancel={() => setRemoving(false)}
                       text={`${what === 'token' ? 'It is' : 'They are'} deleted from this wallet. Nothing changes on ${title} itself.`}
                       onRemove={() => { props.removeIntegrationKeys(name); props.setIntegrationWindowNameSelected(null); }} />
      )}
      <div className="cfg-head">
        {/* (what is typed and not saved is dropped) */}
        <Back onClick={() => props.setIntegrationWindowNameSelected(null)} />
        <div className="cfg-title">
          <SourceMark className="intg__chip" icon={sourceIconUrl(name)} mark={mark} tint={tint} />
          <b>{title}</b>
        </div>
      </div>

      <div className={'enable-row' + (next ? ' enable-row--next' : '')} ref={switchRow}>
        <button className={'switch' + (locked ? ' on' : '')} ref={switchButton}
                title={connecting ? 'Cancel' : on ? 'Disconnect' : 'Connect'}
                disabled={!locked && !ready && !demo}
                onClick={() => { setJustSaved(false); switches.turn(name, !locked); }} />
        <div className="enable-row__txt">
          <b>{state}</b>
          <small role="status" className={failed ? 'is-error' : next ? 'is-next' : undefined}>{note}</small>
        </div>
      </div>

      <div className={'cfg-fields' + (demo && !on ? ' off' : '')}>
        {(fields || []).map((f) => (
          <div className="field" key={f.id}>
            <label>{f.label}{f.optional && <span style={{ color: 'var(--ink-3)', fontWeight: 400, marginLeft: 6 }}>optional</span>}</label>
            <div className={getToken && !touch ? 'addr-form__row' : undefined}>
              <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                <input
                  ref={tokenPage ? tokenField : undefined}
                  {...maskedInput(!!f.secret && !shown[f.id] && !demo)}
                  // the demo's keys are not needed, and real ones are never typed into it
                  disabled={demo}
                  // (not disabled while it is on: a key shown can be selected and copied)
                  readOnly={locked}
                  value={demo ? '' : dots(f) || draft[f.id] || ''}
                  placeholder={demo ? 'Not needed in the demo' : f.label}
                  style={{ paddingRight: f.secret ? 44 : 12 }}
                  // a key is one whole, whatever is in it: the browser would pick only the part up to the next - / + or =,
                  // and one longer than the field would be copied cut, unnoticed
                  onDoubleClick={f.secret ? (e) => e.currentTarget.select() : undefined}
                  // Keys/tokens: keep the browser's helpers away — no saving/autofill, no
                  // autocorrect/capitalisation on phones (they'd silently change the key), and no
                  // spellcheck (Chrome's enhanced spellcheck sends field text to Google).
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="off"
                  spellCheck={false}
                  // A pasted key often carries a trailing space/newline → "invalid key" with no hint.
                  onChange={(e) => {
                    const text = dots(f) ? e.target.value.replaceAll('•', '') : e.target.value;
                    const typed = f.verbatim ? text : text.trim();
                    setDraft((d) => ({ ...d, [f.id]: typed }));
                    setEdited((d) => ({ ...d, [f.id]: true }));
                    setJustSaved(false);
                    setNotPasted(false);
                  }}
                />
                {/* (nothing to show in an empty one) */}
                {f.secret && !demo && !!draft[f.id] && (
                  <button onClick={() => toggleShown(f.id)} title={shown[f.id] ? 'Hide' : 'Show'} aria-label={(shown[f.id] ? 'Hide ' : 'Show ') + f.label}
                    style={{ position: 'absolute', right: 6, top: 6, width: 30, height: 28, border: 0, background: 'none', color: 'var(--ink-3)', cursor: 'pointer', display: 'grid', placeItems: 'center' }}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ width: 16, height: 16 }}>
                      {shown[f.id] ? <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /> : <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM1 1l22 22" />}
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  </button>
                )}
              </div>
              {!touch && getToken}
            </div>
            {getToken && (
              <>
                {touch && (
                  <div className="addr-form__takes">
                    {getToken}
                    {pastes && <button type="button" className="btn addr-form__take" onClick={() => { void pasteToken(f.id); }}><PasteIcon />Paste</button>}
                  </div>
                )}
                <small className="hint" role="status">{notPasted ? NOT_PASTED
                  : pastes ? 'Sign in on the page it opens and copy the token, then tap Paste.' : 'Sign in on the page it opens, copy the token and paste it here.'}</small>
              </>
            )}
            {ownKey && f.id === 'secret' && !demo && signingKey()}
          </div>
        ))}
        {help && !demo && (
          <a className="cfg-help" href={help.href} target="_blank" rel="noreferrer">
            {help.text}
            <OutIcon />
          </a>
        )}
        {!demo && (
          <div className="cfg-note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
            {gone ? goneText(title)
              : noAddress ? `${title} gives keys only for fixed IP addresses. Requests to it go through our proxy, whose address changes, so it can’t be connected here yet.`
              : !fields ? `${title} asks for more than an API key and a secret, so it can’t be connected here yet.`
              : locked ? `Turn it off to change the ${what}.`
                : what === 'token' ? 'The token gives read-only access. It is encrypted and stored on this device.'
                  : 'Use read-only keys. They are encrypted and stored on this device.'}
            {sees && fields && ` ${title} can’t be reached from a browser directly, so requests go through our proxy on AWS. It passes them on and doesn’t store your keys or balances.`}
            {sees && fields && !locked && ' Leave the keys without an IP limit: the proxy’s address changes.'}
          </div>
        )}
        {!demo && fields && notRead && (
          <div className="cfg-note">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5v.5" /></svg>
            Not supported yet: {notRead}
          </div>
        )}
      </div>

      {/* outside the fields, which are dimmed while the sample is switched off */}
      {demo && <DemoNote onConnect={() => askReal(`your ${title} account`)}>The demo shows sample balances: no keys are needed.</DemoNote>}

      {/* (the demo has nothing to save; while it is on, nothing changes) */}
      {!demo && !locked && (fields || removable) && (
        <div className="cfg-foot">
          {removable && <button className="btn btn--remove" onClick={() => setRemoving(true)}>Remove {what}</button>}
          {fields && <button className="btn btn--p" disabled={!canSave} onClick={save}>{justSaved && !changed ? 'Saved' : 'Save'}</button>}
        </div>
      )}
    </div>
  );
}
