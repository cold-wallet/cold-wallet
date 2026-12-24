// components/dialogs/AddressForm.tsx — an address to track, and what to call it: in Settings → Addresses and
// in Add asset. The network is told by the address itself (see detectAddress). It is typed, pasted, or read off a QR
// with the camera (see QrScan). Renaming, the address stays.
import React, { useEffect, useRef, useState } from 'react';
import type { TrackedAddress } from '../../domain/UserData';
import { NAME_ERROR_TEXT, validateAssetName } from '../../utils/amount';
import { addressProblem, detectAddress } from '../../utils/detectAddress';
import { shortAddress } from '../../ui/visual';
import { trackedAddress } from '../../integrations/metamask/walletAddresses';
import { widerKey } from '../../integrations/chains/chainAddresses';
import { hasCamera, isTouch } from '../../utils/qrCamera';
import QrScan from './QrScan';

/** What is read of an address of each network, said once it is pasted. */
const READ_OF = {
  evm: 'EVM address: its tokens are looked for on Ethereum, BNB Smart Chain, Base, Arbitrum, Polygon and other networks.',
  tron: 'Tron address: its TRX, staked too, and its TRC-20 tokens are read.',
  ton: 'TON address: its TON and its jettons are read.',
  bitcoin: 'Bitcoin address: its BTC is read. Wallets change it with each payment: add the wallet’s xpub to count all of it.',
  litecoin: 'Litecoin address: its LTC is read. Wallets change it with each payment: add the wallet’s xpub to count all of it.',
  solana: 'Solana address: its SOL and its tokens are read. Staked SOL isn’t: add it by hand.',
} as const;
/** What is read of a wallet's key: its addresses are worked out here, and only they are asked about. */
const readOfKey = (coins: string) =>
  `Wallet key: the addresses it makes are read, and their ${coins} added up. The key stays here: only those addresses are asked about.`;

const QrIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2" /></svg>
);
const PasteIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="8" y="2" width="8" height="4" rx="1" /><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /></svg>
);

/** How to come by the address, by what there is here to take it with. */
const howTo = (paste: boolean, scan: boolean) => paste
  ? `In your wallet’s app open Receive and copy the address, then tap Paste.${scan ? ' Scan QR reads one off another screen or a hardware wallet.' : ''}`
  : scan ? 'In your wallet’s app open Receive: scan the QR there, or copy the address and paste it.'
    : 'In your wallet’s app open Receive, copy the address and paste it here.';
const NOT_PASTED = 'The browser didn’t give what was copied: paste it into the field.';

interface AddressFormProps {
  /** over the form; the camera has one of its own */
  head?: React.ReactNode;
  /** the wallet's addresses: one isn't added twice, nor are two called the same */
  tracked: TrackedAddress[];
  /** what was pasted elsewhere (Add asset's search) */
  initial?: string;
  /** the address whose name is changed */
  renaming?: TrackedAddress;
  /** the wallet's key an address is one of (see Refresh.keyOfAddress) */
  keyOf?: (address: string) => TrackedAddress | undefined;
  onSave: (address: string, name: string | null) => void;
  onCancel: () => void;
}

export default function AddressForm({ head, tracked, initial = '', renaming, keyOf, onSave, onCancel }: AddressFormProps) {
  const [text, setText] = useState(initial);
  const [name, setName] = useState(renaming?.name ?? '');
  // a mistake is said once the field is left or the form is sent, not at each character typed
  const [checked, setChecked] = useState(!!initial);
  const [nameChecked, setNameChecked] = useState(false);

  // On a phone the wallet is on the same screen, so what is copied there is pasted with a tap; a laptop reads it off the
  // phone with its camera. (Not asked for, nor its library loaded, before that is pressed.)
  const touch = isTouch();
  const canPaste = touch && !!navigator.clipboard?.readText;
  const [camera, setCamera] = useState(false);
  useEffect(() => {
    if (renaming) return;
    let here = true;
    void hasCamera().then((has) => { if (here) setCamera(has); });
    return () => { here = false; };
  }, [renaming]);
  const [scanning, setScanning] = useState(false);
  const [notPasted, setNotPasted] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const take = (taken: string) => {
    setText(taken);
    setChecked(true);
    setNotPasted(false);
  };
  async function paste() {
    setScanning(false);
    try {
      const copied = await navigator.clipboard.readText();
      take(copied.trim());
    } catch {
      // (not allowed, or nothing of the kind here)
      setNotPasted(true);
      field.current?.focus();
    }
  }

  const found = detectAddress(text);
  const network = found.kind === 'evm' || found.kind === 'tron' || found.kind === 'ton' || found.kind === 'bitcoin'
    || found.kind === 'litecoin' || found.kind === 'solana' ? found.kind : null;
  const address = renaming ? renaming.address : network && 'address' in found ? found.address : null;
  const listed = renaming || !address ? undefined : trackedAddress(tracked, address);
  // (a wallet's key on the list written more narrowly, a zpub of this xpub: it is written as this one now)
  const widens = listed && address && widerKey(address, listed.address) ? listed : undefined;
  const already = widens ? undefined : listed;
  const inKey = renaming || !address || already ? undefined : keyOf?.(address);
  const said = found.kind === 'bitcoin' || found.kind === 'litecoin' ? found : null;
  const problem = renaming ? null
    : already ? `Already on your list${already.name ? ` as “${already.name}”` : ''}.`
    : inKey ? `Already counted in ${inKey.name ? `“${inKey.name}”` : shortAddress(inKey.address)}: it is one of its addresses.`
      : checked || found.kind === 'other'
        ? (found.kind === 'empty' ? (checked ? 'Paste an address.' : null) : addressProblem(found))
        : null;

  const valid = validateAssetName(name);
  const called = valid.ok ? valid.value : null;
  const same = called === null ? undefined
    : tracked.find((a) => a.address !== address && a !== widens && a.name?.toLowerCase() === called.toLowerCase());
  // (no name is fine: it is called by itself)
  const nameProblem = !valid.ok && valid.error !== 'empty' ? NAME_ERROR_TEXT[valid.error]
    : same ? `${shortAddress(same.address)} is called that already.` : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setChecked(true);
    setNameChecked(true);
    if (!address || already || inKey || nameProblem) return;
    // (one widened keeps its name, unless another is given)
    onSave(address, called ?? widens?.name ?? null);
  }

  if (scanning) return <QrScan onBack={() => setScanning(false)} onPaste={() => void paste()}
                               onRead={(address) => { take(address); setScanning(false); }} />;

  const scanButton = camera && (
    <button type="button" className="btn addr-form__take" onClick={() => setScanning(true)}><QrIcon />Scan QR</button>
  );
  return (
    <>
    {head}
    <form onSubmit={submit} noValidate>
      {renaming ? (
        <code className="addr-form__whole">{renaming.address}</code>
      ) : (
        <div className="field">
          <label htmlFor="addr-form-address">Address</label>
          <div className="addr-form__row">
            <input id="addr-form-address" ref={field} className={'addr-form__address' + (problem && !already ? ' invalid' : '')} value={text}
                   placeholder="0x…, T…, UQ…, bc1… or xpub…" autoFocus={!initial && !text}
                   aria-invalid={!!problem} aria-describedby="addr-form-said"
                   autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                   onChange={(e) => { setText(e.target.value); setChecked(false); setNotPasted(false); }}
                   onBlur={() => { if (text.trim()) setChecked(true); }} />
            {!touch && scanButton}
          </div>
          {touch && (canPaste || camera) && (
            <div className="addr-form__takes">
              {canPaste && <button type="button" className="btn addr-form__take" onClick={() => void paste()}><PasteIcon />Paste</button>}
              {scanButton}
            </div>
          )}
          {/* (there from the start, so what is put in it is read out) */}
          <small id="addr-form-said" role="status"
                 className={'hint' + (problem ? ' hint--error' : address ? ' hint--notice' : '')}>
            {problem ?? (widens ? `The same key as ${widens.name ? `“${widens.name}”` : shortAddress(widens.address)} on your list: it is written as this one now, and its other kinds of address are read too.`
              : said?.key ? readOfKey(said.either ? 'BTC and LTC' : found.kind === 'bitcoin' ? 'BTC' : 'LTC')
              : network && address ? READ_OF[network]
                : notPasted ? NOT_PASTED : howTo(canPaste, camera))}
          </small>
        </div>
      )}
      <div className="field">
        <label htmlFor="addr-form-name">Name <span className="addr-form__opt">optional</span></label>
        <input id="addr-form-name" value={name} placeholder={address ? shortAddress(address) : 'What to call it'}
               autoFocus={!!renaming || !!initial || (!!text && !touch)} autoComplete="off" className={nameChecked && nameProblem ? 'invalid' : ''}
               aria-invalid={nameChecked && !!nameProblem} aria-describedby="addr-form-name-said"
               onChange={(e) => { setName(e.target.value); setNameChecked(false); }} onBlur={() => setNameChecked(true)} />
        <small id="addr-form-name-said" role="status" className={'hint' + (nameChecked && nameProblem ? ' hint--error' : '')}>
          {nameChecked && nameProblem ? nameProblem : 'Shown on the dashboard in place of the address.'}
        </small>
      </div>
      <div className="dialog__actions">
        <button type="button" className="btn" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn--p">{renaming ? 'Save' : 'Add address'}</button>
      </div>
    </form>
    </>
  );
}
