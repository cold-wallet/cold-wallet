import React from 'react';
import { act, render, fireEvent, screen, waitFor } from '@testing-library/react';
import type Props from '../Props';
import type { SettingsProps } from '../dialogs/settingsNav';
import PassPhraseSettings from './PassPhraseSettings';
import SettingsDialog from '../dialogs/SettingsDialog';
import WORDS from '../../services/passPhraseWords';
import PinCodeOnLogin from '../unauthorized/PinCodeOnLogin';
import { DeviceKeyMissingError } from '../../services/KeyVault';
import type { UnlockOptions } from '../../services/UserDataService';

function typePin(pin: string) {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
}
const status = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');
const CHECK = { pinKey: null, proof: null };

function settings(overrides: Partial<SettingsProps> = {}) {
  const props = {
    vaultInfo: null,
    userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.abc', demo: false },
    verifyPin: vi.fn(async (pin: string) => (pin === '2580' ? CHECK : null)),
    setPassPhrase: vi.fn(async () => undefined),
    setPassPhraseSettingsRequested: vi.fn(),
    setImportOrExportSettingRequested: vi.fn(),
    ...overrides,
  } as unknown as SettingsProps;
  render(<PassPhraseSettings props={props} />);
  return props;
}

async function toWords() {
  fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
  typePin('2580');
  await screen.findByText('Write down your pass-phrase');
  await reveal();
  return screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
}

/** Tap the cover over the words once they are made, and wait for them to show. */
async function reveal() {
  const cover = await screen.findByRole('button', { name: /Tap to reveal/ });
  await waitFor(() => expect((cover as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(cover);
  await waitFor(() => expect(screen.getAllByRole('listitem')[0].textContent).toMatch(/^[a-z]+$/));
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Settings: pass-phrase', () => {
  it('explains it first, and that it can be changed but not removed', () => {
    settings();
    expect(screen.getByText(/protects your backups/)).toBeTruthy();
    expect(screen.getByText(/can be changed, but not removed/)).toBeTruthy();
    expect(screen.queryByText(/Remove/)).toBeNull();
  });

  it('closes with Close, as the PIN and passkey screens do (nothing to cancel before one is set)', () => {
    const props = settings();
    expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.setPassPhraseSettingsRequested).toHaveBeenCalledWith(false);
  });

  it('keeps the words hidden until tapped, and asks to check that no one is watching', async () => {
    settings();
    fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
    typePin('2580');
    await screen.findByText('Write down your pass-phrase');
    expect(screen.getByText(/Make sure no one is watching/)).toBeTruthy();
    expect((screen.getByText('I wrote them down') as HTMLButtonElement).disabled).toBe(true);
    screen.getAllByRole('listitem', { hidden: true }).forEach((li) => expect(WORDS).not.toContain(li.textContent));
    await reveal();
    expect((screen.getByText('I wrote them down') as HTMLButtonElement).disabled).toBe(false);
  });

  it('takes only letters in the check fields, and a space goes on to the next one', async () => {
    settings();
    const words = await toWords();
    fireEvent.click(screen.getByText('I wrote them down'));
    const [first, second] = screen.getAllByRole('textbox');
    fireEvent.change(first, { target: { value: 'Ab1.c' } });
    expect((first as HTMLInputElement).value).toBe('abc');
    first.focus();
    fireEvent.keyDown(first, { key: ' ' });
    expect(document.activeElement).toBe(second);
    fireEvent.keyDown(second, { key: 'Backspace' });
    expect(document.activeElement).toBe(first);
    expect(words).toHaveLength(6);
    // several words at once (a phone's suggestion, swipe typing): each into its own field
    const third = screen.getAllByRole('textbox')[2];
    fireEvent.change(first, { target: { value: 'One two Three' } });
    expect([first, second, third].map((f) => (f as HTMLInputElement).value)).toEqual(['one', 'two', 'three']);
  });

  it('asks for the PIN, shows six words to write down, checks three of them, then saves', async () => {
    const props = settings();
    fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    typePin('2580');
    await screen.findByText('Write down your pass-phrase');
    await reveal();
    const words = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(words).toHaveLength(6);
    words.forEach((w) => expect(WORDS).toContain(w));
    // written down, not copied (the random words themselves may be "hardcopy" or "linseed")
    const said = (text: RegExp) => screen.queryAllByText(text).filter((el) => el.tagName !== 'LI');
    expect(said(/copy/i)).toEqual([]);
    expect(said(/seed/i)).toEqual([]);

    fireEvent.click(screen.getByText('I wrote them down'));
    const fields = screen.getAllByRole('textbox');
    expect(fields).toHaveLength(3);
    const positions = screen.getAllByText(/^Word \d$/).map((el) => Number(el.textContent?.slice(5)) - 1);
    fields.forEach((f) => fireEvent.change(f, { target: { value: 'wrong' } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    expect(status()).toMatch(/don't match/);
    expect(props.setPassPhrase).not.toHaveBeenCalled();

    fields.forEach((f, i) => fireEvent.change(f, { target: { value: ` ${words[positions[i]].toUpperCase()} ` } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await screen.findByText('Pass-phrase set');
    expect(props.setPassPhrase).toHaveBeenCalledWith(words.join(' '), CHECK, 'generated');
    expect(screen.getByText(/protected by the PIN alone/)).toBeTruthy();
    fireEvent.click(screen.getByText('Export backup'));
    expect(props.setPassPhraseSettingsRequested).toHaveBeenCalledWith(false);
    expect(props.setImportOrExportSettingRequested).toHaveBeenCalledWith('export');
  });

  it('a first pass-phrase offers a passkey next (it is what a wallet needs for one); not in the demo, not on a change', async () => {
    const props = settings({ passkeysHere: true, setPasskeySettingsRequested: vi.fn() } as Partial<SettingsProps>);
    const words = await toWords();
    fireEvent.click(screen.getByText('I wrote them down'));
    const positions = screen.getAllByText(/^Word \d$/).map((el) => Number(el.textContent?.slice(5)) - 1);
    screen.getAllByRole('textbox').forEach((f, i) => fireEvent.change(f, { target: { value: words[positions[i]] } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await screen.findByText('Pass-phrase set');
    fireEvent.click(screen.getByText(/Add a passkey/));
    expect(props.setPassPhraseSettingsRequested).toHaveBeenCalledWith(false);
    expect(props.setPasskeySettingsRequested).toHaveBeenCalledWith(true);
  });

  it('says a passkey unlocks day to day too, where the wallet has one', () => {
    settings({ vaultInfo: { id: 'w', hasPassPhrase: true, phraseSetAt: 1, phraseKind: 'own', pin: 'pin-device', passkeys: [{ cred: 'c', label: 'Mac', at: 1 }] } } as Partial<Props>);
    expect(screen.getByText(/Day to day you still unlock with a passkey or your PIN/)).toBeTruthy();
  });

  it('takes a pass-phrase of one\'s own only when it is strong, and typed twice the same', async () => {
    const props = settings();
    await toWords();
    fireEvent.click(screen.getByText('Use my own pass-phrase'));
    const next = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    type('Pass-phrase', 'short one');
    await waitFor(() => expect(status()).toMatch(/at least 16 characters/), { timeout: 5000 });
    expect(next().disabled).toBe(true);
    type('Pass-phrase', 'one two three four five six seven eight nine ten eleven twelve');
    await waitFor(() => expect(status()).toMatch(/at most 10 words/), { timeout: 5000 });
    expect(next().disabled).toBe(true);
    type('Pass-phrase', 'Velvet otters juggle 41 spicy comets at dawn');
    await waitFor(() => expect(next().disabled).toBe(false), { timeout: 5000 });
    fireEvent.click(next());
    type('Pass-phrase again', 'velvet otters juggle');
    fireEvent.click(screen.getByText('Save pass-phrase'));
    expect(status()).toMatch(/doesn't match/);
    type('Pass-phrase again', 'velvet  otters juggle 41 spicy comets at dawn');
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await screen.findByText('Pass-phrase set');
    expect(props.setPassPhrase).toHaveBeenCalledWith('Velvet otters juggle 41 spicy comets at dawn', CHECK, 'own');
  }, 20_000);

  it('says older backups keep the old pass-phrase after a change', async () => {
    settings({ vaultInfo: { id: 'x', hasPassPhrase: true, passkeys: [], phraseSetAt: Date.UTC(2026, 10, 12), phraseKind: 'generated', pin: 'pin-device' } } as Partial<Props>);
    expect(screen.getByText(/Set on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change pass-phrase' }));
    typePin('2580');
    await screen.findByText('Write down your pass-phrase');
    await reveal();
    const words = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    fireEvent.click(screen.getByText('I wrote them down'));
    const positions = screen.getAllByText(/^Word \d$/).map((el) => Number(el.textContent?.slice(5)) - 1);
    screen.getAllByRole('textbox').forEach((f, i) => fireEvent.change(f, { target: { value: words[positions[i]] } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await screen.findByText('Pass-phrase changed');
    expect(screen.getByText(/still open with the old pass-phrase/)).toBeTruthy();
  });

  it('never calls a browser failure while saving anything but that', async () => {
    settings({ setPassPhrase: vi.fn(async () => { throw new Error('out of memory'); }) } as Partial<Props>);
    const words = await toWords();
    fireEvent.click(screen.getByText('I wrote them down'));
    const positions = screen.getAllByText(/^Word \d$/).map((el) => Number(el.textContent?.slice(5)) - 1);
    screen.getAllByRole('textbox').forEach((f, i) => fireEvent.change(f, { target: { value: words[positions[i]] } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await waitFor(() => expect(status()).toMatch(/This browser couldn't save the pass-phrase/));
  });

  it('opened from Export: once saved, straight back to the export, which says it is set', async () => {
    const props = settings({ importOrExportSettingRequested: 'export', setPassPhraseJustSet: vi.fn() } as Partial<SettingsProps>);
    const words = await toWords();
    fireEvent.click(screen.getByText('I wrote them down'));
    const positions = screen.getAllByText(/^Word \d$/).map((el) => Number(el.textContent?.slice(5)) - 1);
    screen.getAllByRole('textbox').forEach((f, i) => fireEvent.change(f, { target: { value: words[positions[i]] } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await waitFor(() => expect(props.setPassPhraseSettingsRequested).toHaveBeenCalledWith(false));
    expect(props.setPassPhraseJustSet).toHaveBeenCalledWith(true);
    expect(screen.queryByText('Pass-phrase set')).toBeNull();
    expect(props.setImportOrExportSettingRequested).not.toHaveBeenCalled(); // the export stays open underneath
  });

  it('notes a PIN not tied to this browser, without blaming the browser (it may tie it at the next use)', () => {
    settings({ vaultInfo: { id: 'x', hasPassPhrase: true, passkeys: [{ cred: 'c', label: 'Mac', at: 1 }], phraseSetAt: 1, phraseKind: null, pin: 'pin' } } as Partial<Props>);
    expect(screen.getByText(/the PIN alone protects the wallet for now: using the PIN once ties it to this browser/)).toBeTruthy();
    expect(screen.queryByText(/can’t keep a device key/)).toBeNull();
  });

  it('no such note once the PIN is tied to this browser', () => {
    settings({ vaultInfo: { id: 'x', hasPassPhrase: true, passkeys: [], phraseSetAt: 1, phraseKind: null, pin: 'pin-device' } } as Partial<Props>);
    expect(screen.queryByText(/the PIN alone protects the wallet/)).toBeNull();
  });
});

describe('Settings: export', () => {
  // Settings opened at Export (as the not-saved note's "Export backup" opens it); where it goes from there is its own
  function exportView(overrides: Partial<Props>) {
    const props = {
      integrationSwitches: { refused: () => null, forgetRefusal: vi.fn() }, metaMaskSwitch: { refused: false, forgetRefusal: vi.fn() }, userData: { settings: {} },
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.abc', demo: false },
      vaultInfo: null,
      makeBackup: () => new Promise(() => undefined), // the token itself isn't looked at here
      ...overrides,
    } as unknown as Props;
    const onClose = vi.fn();
    const view = render(<SettingsDialog props={props} start="export" onClose={onClose} />);
    return { props, onClose, rerender: view.rerender };
  }
  // the pass-phrase screen in place of Settings, at its start
  const passPhraseShown = () => screen.getByText(/Day to day you still unlock/);

  it('tells a PIN-only wallet its backup has only the PIN, and offers a pass-phrase', () => {
    const { onClose } = exportView({});
    expect(screen.getByText(/protected only by your PIN/)).toBeTruthy();
    fireEvent.click(screen.getByText('Set a pass-phrase'));
    expect(passPhraseShown()).toBeTruthy();
    expect(screen.queryByText(/protected only by your PIN/)).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('tells a wallet with passkeys that they stay out of the backup', () => {
    exportView({ vaultInfo: { id: 'x', hasPassPhrase: true, phraseSetAt: 1, pin: 'pin-device', passkeys: [{ cred: 'c', label: 'Mac', at: 1 }] } } as Partial<Props>);
    expect(screen.getByText(/your PIN and passkeys aren’t part of it/)).toBeTruthy();
  });

  it('a wallet with passkeys only makes no token: it is sent to set a pass-phrase or a PIN first', () => {
    exportView({ vaultInfo: { id: 'x', hasPassPhrase: false, phraseSetAt: null, phraseKind: null, pin: null, passkeys: [{ cred: 'c', label: 'Mac', at: 1 }] } } as Partial<Props>);
    expect(screen.getByText(/opens with a pass-phrase or a PIN, and this wallet has neither yet/)).toBeTruthy();
    expect(screen.queryByText('Copy token')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
    expect(passPhraseShown()).toBeTruthy();
    // back here once it is set (or left): the export stays open underneath
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.getByText(/opens with a pass-phrase or a PIN, and this wallet has neither yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Set a PIN' }));
    expect(screen.queryByText(/has neither yet/)).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Set a PIN' })).toBeTruthy(); // in place of Settings
  });

  it('a PIN still tied to this browser (an earlier version) makes no token yet: it says to unlock with it once', () => {
    exportView({ vaultInfo: { id: 'x', hasPassPhrase: false, phraseSetAt: null, phraseKind: null, pin: 'pin-device', passkeys: [{ cred: 'c', label: 'Mac', at: 1 }] } } as Partial<Props>);
    expect(screen.getByText(/once you unlock with it again: lock the wallet, unlock it with the PIN, then export/)).toBeTruthy();
    expect(screen.queryByText(/has neither yet/)).toBeNull();
    expect(screen.queryByText('Copy token')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Set a PIN' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Set a pass-phrase' })).toBeTruthy();
  });

  it('a wallet with a PIN and a passkey but no pass-phrase: a token with the PIN, and the warning', () => {
    exportView({ vaultInfo: { id: 'x', hasPassPhrase: false, phraseSetAt: null, phraseKind: null, pin: 'pin', passkeys: [{ cred: 'c', label: 'Mac', at: 1 }] } } as Partial<Props>);
    expect(screen.getByText('Copy token')).toBeTruthy();
    expect(screen.getByText(/asks for the PIN this wallet has now; your passkeys aren’t part of it/)).toBeTruthy();
    expect(screen.getByText(/protected only by your PIN: if the token gets out, a PIN can be guessed/)).toBeTruthy();
  });

  it('back from setting the pass-phrase: says it is set, above the token', async () => {
    const { props, onClose, rerender } = exportView({
      verifyPin: vi.fn(async (pin: string) => (pin === '2580' ? CHECK : null)),
      setPassPhrase: vi.fn(async () => undefined),
    } as Partial<Props>);
    expect(screen.queryByText('Pass-phrase set. This backup opens with it.')).toBeNull();
    fireEvent.click(screen.getByText('Set a pass-phrase'));
    const words = await toWords();
    fireEvent.click(screen.getByText('I wrote them down'));
    const positions = screen.getAllByText(/^Word \d$/).map((el) => Number(el.textContent?.slice(5)) - 1);
    screen.getAllByRole('textbox').forEach((f, i) => fireEvent.change(f, { target: { value: words[positions[i]] } }));
    fireEvent.click(screen.getByText('Save pass-phrase'));
    await screen.findByText('Pass-phrase set. This backup opens with it.');
    // the wallet, saved with it, has a pass-phrase now
    rerender(<SettingsDialog props={{ ...props, vaultInfo: { id: 'x', hasPassPhrase: true, passkeys: [], phraseSetAt: 1, phraseKind: null, pin: 'pin-device' } }} start="export" onClose={onClose} />);
    expect(screen.getByText('Pass-phrase set. This backup opens with it.')).toBeTruthy();
    expect(screen.getByText('Copy token')).toBeTruthy();
  });

  it('shows the token once it is made, and a new one when the wallet is saved meanwhile', async () => {
    const props = { vaultInfo: null, integrationSwitches: { refused: () => null, forgetRefusal: vi.fn() }, metaMaskSwitch: { refused: false, forgetRefusal: vi.fn() }, userData: { settings: {} },
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.abc', demo: false } } as unknown as Props;
    let done: (token: string) => void = () => undefined;
    const onClose = vi.fn();
    const { rerender } = render(<SettingsDialog props={{ ...props, makeBackup: () => new Promise((r) => { done = r; }) }} start="export" onClose={onClose} />);
    expect((screen.getByText('Copy token').closest('button') as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByText(/characters/)).toBeNull();
    await act(async () => { done('cwb1_first'); });
    expect(screen.getByText('cwb1_first')).toBeTruthy();
    expect(screen.getByText('10 characters')).toBeTruthy();
    const late = done;
    rerender(<SettingsDialog props={{ ...props, makeBackup: () => new Promise((r) => { done = r; }) }} start="export" onClose={onClose} />);
    expect(screen.getByText('cwb1_first')).toBeTruthy(); // until the new one is there
    await act(async () => { done('cwb1_second'); late('cwb1_first'); });
    expect(screen.getByText('cwb1_second')).toBeTruthy();
  });

  it('tells a wallet with a pass-phrase that restoring needs it', () => {
    exportView({ vaultInfo: { id: 'x', hasPassPhrase: true, passkeys: [], phraseSetAt: 1, phraseKind: null, pin: 'pin-device' } } as Partial<Props>);
    expect(screen.getByText(/asks for your pass-phrase/)).toBeTruthy();
    expect(screen.queryByText(/protected only by your PIN/)).toBeNull();
  });
});

describe('lock screen with a pass-phrase', () => {
  const BOTH: UnlockOptions = { methods: ['pin', 'passphrase'], deviceKeyMissing: false, phraseSetAt: 1, phraseKind: 'own' };
  function lock(over: Record<string, unknown> = {}) {
    const p = {
      unlock: vi.fn(async (pin: string) => pin === '2580'),
      startOver: vi.fn(),
      unlockOptions: BOTH,
      checkPassPhrase: vi.fn(async (phrase: string) => (phrase === 'right words' ? { proof: {} } : null)),
      unlockWithPassPhrase: vi.fn(async () => true),
      ...over,
    };
    render(<PinCodeOnLogin props={p as never} />);
    return p;
  }

  it('offers the pass-phrase for a forgotten PIN, then a new PIN', async () => {
    const p = lock();
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    expect(screen.getByText(/then choose a new PIN/)).toBeTruthy();
    type('Pass-phrase', 'wrong words');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(status()).toMatch(/Wrong pass-phrase/));
    type('Pass-phrase', 'right words');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByText('Choose a new PIN');
    expect(screen.getByText(/your pass-phrase unlocks the wallet/)).toBeTruthy(); // not "lost forever"
    typePin('7777');
    typePin('7777');
    await waitFor(() => expect(p.unlockWithPassPhrase).toHaveBeenCalledWith({ proof: {} }, '7777'));
  });

  it('asks for generated words one by one, and can switch to a single line', async () => {
    const p = lock({ unlockOptions: { ...BOTH, phraseKind: 'generated' } });
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    expect(screen.getAllByLabelText(/^Word \d$/)).toHaveLength(6);
    fireEvent.click(screen.getByText('Type it as one line instead'));
    expect(screen.queryAllByLabelText(/^Word \d$/)).toHaveLength(0);
    type('Pass-phrase', 'right words');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(p.checkPassPhrase).toHaveBeenCalledWith('right words'));
  });

  it('goes straight to the pass-phrase when this browser lost the device key', () => {
    lock({ unlockOptions: { methods: ['passphrase'], deviceKeyMissing: true, phraseSetAt: 1, phraseKind: 'own' } });
    expect(screen.getByText(/no longer has the key that lets your PIN open this wallet/)).toBeTruthy();
    expect(screen.queryByText('Back')).toBeNull(); // the PIN can't be used here
  });

  it('switches to the pass-phrase when the PIN turns out unusable here, with no way back to it', async () => {
    lock({ unlock: vi.fn(async () => { throw new DeviceKeyMissingError(); }) });
    typePin('2580');
    await screen.findByText(/no longer has the key/);
    expect(status()).not.toMatch(/Wrong PIN|couldn't check/);
    expect(screen.queryByText('Back')).toBeNull();
  });

  it('never calls a browser failure a wrong pass-phrase', async () => {
    lock({ checkPassPhrase: vi.fn(async () => { throw new Error('out of memory'); }) });
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    type('Pass-phrase', 'right words');
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(status()).toMatch(/This browser couldn't check the pass-phrase/));
    expect(status()).not.toMatch(/Wrong/);
  });

  it('keeps the start screen as the last resort, after the pass-phrase', () => {
    const p = lock();
    expect(screen.queryByText('Forgot PIN?')).toBeNull();
    fireEvent.click(screen.getByText('Forgot PIN? Use your pass-phrase'));
    fireEvent.click(screen.getByText('Forgot the pass-phrase too?'));
    expect(screen.getByText(/Without its PIN or its pass-phrase/)).toBeTruthy();
    fireEvent.click(screen.getByText('Cancel'));
    expect(screen.getByRole('button', { name: 'Continue' })).toBeTruthy(); // back on the pass-phrase
    fireEvent.click(screen.getByText('Forgot the pass-phrase too?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    expect(p.startOver).toHaveBeenCalled();
  });

  it('a wallet without a pass-phrase keeps "Forgot PIN?"', () => {
    lock({ unlockOptions: { methods: ['pin'], deviceKeyMissing: false, phraseSetAt: null, phraseKind: null } });
    expect(screen.getByText('Forgot PIN?')).toBeTruthy();
    expect(screen.queryByText(/pass-phrase/)).toBeNull();
  });
});

