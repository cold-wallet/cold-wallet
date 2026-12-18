// components/dialogs/AddressForm.tsx — an address to track, and what to call it: in Settings → Addresses and
// in Add asset. The network is told by the address itself (see detectAddress). Renaming, the address stays.
import React, { useState } from 'react';
import type { TrackedAddress } from '../../domain/UserData';
import { NAME_ERROR_TEXT, validateAssetName } from '../../utils/amount';
import { addressProblem, detectAddress } from '../../utils/detectAddress';
import { shortAddress } from '../../ui/visual';
import { trackedAddress } from '../../integrations/metamask/walletAddresses';

/** What is read of an address of each network, said once it is pasted. */
const READ_OF = {
  evm: 'EVM address: its tokens are looked for on Ethereum, BNB Smart Chain, Base, Arbitrum, Polygon and other networks.',
  tron: 'Tron address: its TRX, staked too, and its TRC-20 tokens are read.',
  ton: 'TON address: its TON and its jettons are read.',
} as const;

interface AddressFormProps {
  /** the wallet's addresses: one isn't added twice, nor are two called the same */
  tracked: TrackedAddress[];
  /** what was pasted elsewhere (Add asset's search) */
  initial?: string;
  /** the address whose name is changed */
  renaming?: TrackedAddress;
  onSave: (address: string, name: string | null) => void;
  onCancel: () => void;
}

export default function AddressForm({ tracked, initial = '', renaming, onSave, onCancel }: AddressFormProps) {
  const [text, setText] = useState(initial);
  const [name, setName] = useState(renaming?.name ?? '');
  // a mistake is said once the field is left or the form is sent, not at each character typed
  const [checked, setChecked] = useState(!!initial);
  const [nameChecked, setNameChecked] = useState(false);

  const found = detectAddress(text);
  const network = found.kind === 'evm' || found.kind === 'tron' || found.kind === 'ton' ? found.kind : null;
  const address = renaming ? renaming.address : network && 'address' in found ? found.address : null;
  const already = renaming || !address ? undefined : trackedAddress(tracked, address);
  const problem = renaming ? null
    : already ? `Already on your list${already.name ? ` as “${already.name}”` : ''}.`
      : checked || found.kind === 'other'
        ? (found.kind === 'empty' ? (checked ? 'Paste an address.' : null) : addressProblem(found))
        : null;

  const valid = validateAssetName(name);
  const called = valid.ok ? valid.value : null;
  const same = called === null ? undefined
    : tracked.find((a) => a.address !== address && a.name?.toLowerCase() === called.toLowerCase());
  // (no name is fine: it is called by itself)
  const nameProblem = !valid.ok && valid.error !== 'empty' ? NAME_ERROR_TEXT[valid.error]
    : same ? `${shortAddress(same.address)} is called that already.` : null;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setChecked(true);
    setNameChecked(true);
    if (!address || already || nameProblem) return;
    onSave(address, called);
  }

  return (
    <form onSubmit={submit} noValidate>
      {renaming ? (
        <code className="addr-form__whole">{renaming.address}</code>
      ) : (
        <div className="field">
          <label htmlFor="addr-form-address">Address</label>
          <input id="addr-form-address" className={'addr-form__address' + (problem && !already ? ' invalid' : '')} value={text}
                 placeholder="0x…, T… or UQ…" autoFocus={!initial}
                 aria-invalid={!!problem} aria-describedby="addr-form-said"
                 autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                 onChange={(e) => { setText(e.target.value); setChecked(false); }}
                 onBlur={() => { if (text.trim()) setChecked(true); }} />
          {/* (there from the start, so what is put in it is read out) */}
          <small id="addr-form-said" role="status"
                 className={'hint' + (problem ? ' hint--error' : address ? ' hint--notice' : '')}>
            {problem ?? (network && address ? READ_OF[network]
              : 'Balances are read from public nodes. Nothing is signed, no keys are needed.')}
          </small>
        </div>
      )}
      <div className="field">
        <label htmlFor="addr-form-name">Name <span className="addr-form__opt">optional</span></label>
        <input id="addr-form-name" value={name} placeholder={address ? shortAddress(address) : 'What to call it'}
               autoFocus={!!renaming || !!initial} autoComplete="off" className={nameChecked && nameProblem ? 'invalid' : ''}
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
  );
}
