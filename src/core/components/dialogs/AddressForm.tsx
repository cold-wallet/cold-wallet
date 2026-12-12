// components/dialogs/AddressForm.tsx — an address to track, and what to call it: in Settings → Addresses and
// in Add asset. The network is told by the address itself (see detectAddress). Renaming, the address stays.
import React, { useState } from 'react';
import type { TrackedAddress } from '../../domain/UserData';
import { NAME_ERROR_TEXT, validateAssetName } from '../../utils/amount';
import { addressProblem, detectAddress, isSecret } from '../../utils/detectAddress';
import { shortAddress } from '../../ui/visual';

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
  const address = renaming ? renaming.address : found.kind === 'evm' ? found.address : null;
  const already = renaming ? undefined : tracked.find((a) => a.address === address);
  const problem = renaming ? null
    : already ? `Already on your list${already.name ? ` as “${already.name}”` : ''}.`
      : checked || found.kind === 'other' || isSecret(found)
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
                 placeholder="0x…" autoFocus={!initial}
                 aria-invalid={!!problem} aria-describedby="addr-form-said"
                 autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
                 onChange={(e) => { setText(e.target.value); setChecked(false); }}
                 onBlur={() => { if (text.trim()) setChecked(true); }} />
          {/* (there from the start, so what is put in it is read out) */}
          <small id="addr-form-said" role="status"
                 className={'hint' + (problem ? ' hint--error' : address ? ' hint--notice' : '')}>
            {problem ?? (address ? 'EVM address: its tokens are looked for on Ethereum, Base, Arbitrum, Polygon and other networks.'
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
