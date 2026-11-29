import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import type Props from '../Props';
import RepairPin from './RepairPin';
import PassPhraseSettings from './PassPhraseSettings';
import { PinBrokenNote } from '../dialogs/SettingsDialog';
import PinCodeOnLogin from '../unauthorized/PinCodeOnLogin';
import { DeviceKeyMissingError } from '../../services/KeyVault';

const CHECK = { pinKey: null, proof: { method: 'passphrase' } };
function typePin(pin: string) {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
}
const statuses = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');
const typePhrase = (value: string) => {
  fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
};

function repair(over: Partial<Record<string, unknown>> = {}) {
  const props = {
    verifyPassPhrase: vi.fn(async (p: string) => (p === 'right words' ? CHECK : null)),
    setWalletPin: vi.fn(async () => undefined),
    passPhraseInfo: { id: 'x', phraseSetAt: 1, phraseKind: 'own', pin: 'pin-device' },
    ...over,
  } as unknown as Props;
  const onBack = vi.fn();
  const onDone = vi.fn();
  render(<RepairPin props={props} title="Fix the PIN" onBack={onBack} onDone={onDone} />);
  return { props, onBack, onDone };
}

describe('putting the PIN right with the pass-phrase', () => {
  it('takes the pass-phrase, then a PIN for this device, and warns about closing the page', async () => {
    const { props, onDone } = repair();
    expect(screen.getByText(/If you close or reload the page first, you'll need the pass-phrase/)).toBeTruthy();
    typePhrase('wrong words');
    await waitFor(() => expect(statuses()).toMatch(/Wrong pass-phrase/));
    typePhrase('right words');
    await screen.findByText('Step 2 of 3');
    typePin('5555');
    typePin('5555');
    await waitFor(() => expect(props.setWalletPin).toHaveBeenCalledWith('5555', CHECK));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(CHECK));
  });

  it('never calls a browser failure a wrong pass-phrase', async () => {
    repair({ verifyPassPhrase: vi.fn(async () => { throw new Error('out of memory'); }) });
    typePhrase('right words');
    await waitFor(() => expect(statuses()).toMatch(/couldn't check the pass-phrase/));
    expect(statuses()).not.toMatch(/Wrong/);
  });

  it('without the pass-phrase, explains what that means and offers no way to set a new PIN or pass-phrase', () => {
    const { props, onBack } = repair();
    fireEvent.click(screen.getByText('Forgot the pass-phrase?'));
    expect(screen.getByText(/can't be put right in this browser without the pass-phrase/)).toBeTruthy();
    expect(screen.getByText(/write down what you need/)).toBeTruthy();
    expect(screen.queryByLabelText(/^Word|Pass-phrase/)).toBeNull();
    expect(screen.queryByText(/Choose/)).toBeNull();
    fireEvent.click(screen.getByText('Close'));
    expect(onBack).toHaveBeenCalled();
    expect(props.setWalletPin).not.toHaveBeenCalled();
  });

  it('in Settings → Pass-phrase, puts the PIN right first, then goes on to the new pass-phrase', async () => {
    const props = {
      passPhraseInfo: { id: 'x', phraseSetAt: 1, phraseKind: 'own', pin: 'pin-device' },
      verifyPin: vi.fn(async () => { throw new DeviceKeyMissingError(); }),
      verifyPassPhrase: vi.fn(async () => CHECK),
      setWalletPin: vi.fn(async () => undefined),
      setPassPhrase: vi.fn(async () => undefined),
      setPassPhraseSettingsRequested: vi.fn(),
      setImportOrExportSettingRequested: vi.fn(),
    } as unknown as Props;
    render(<PassPhraseSettings props={props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change pass-phrase' }));
    typePin('2580');
    await screen.findByText(/no longer has the key/);
    typePhrase('old words');
    await screen.findByText('Step 2 of 3');
    typePin('5555');
    typePin('5555');
    await screen.findByText('Write down your pass-phrase');
    expect(props.setWalletPin).toHaveBeenCalledWith('5555', CHECK);
  });

  it('says when the PIN no longer opens the wallet here, and leads to the fix', () => {
    const props = { setShowConfigsWindow: vi.fn(), setPinRepairRequested: vi.fn() } as unknown as Props;
    render(<PinBrokenNote props={props} />);
    expect(screen.getByText(/Your PIN no longer opens this wallet in this browser/)).toBeTruthy();
    expect(screen.getByText(/once this page is closed or reloaded, you.ll need the pass-phrase/)).toBeTruthy();
    fireEvent.click(screen.getByText('Fix now'));
    expect(props.setShowConfigsWindow).toHaveBeenCalledWith(true);
    expect(props.setPinRepairRequested).toHaveBeenCalledWith(true);
  });

  it('the lock screen points at the pass-phrase when the PIN could not be checked', async () => {
    render(<PinCodeOnLogin props={{
      unlock: vi.fn(async () => { throw new Error('key store unavailable'); }),
      startOver: vi.fn(),
      unlockOptions: { methods: ['pin', 'passphrase'], deviceKeyMissing: false, phraseSetAt: 1, phraseKind: null },
      checkPassPhrase: vi.fn(),
      unlockWithPassPhrase: vi.fn(),
    }} />);
    typePin('2580');
    await waitFor(() => expect(statuses()).toMatch(/or unlock with your pass-phrase/));
  });
});
