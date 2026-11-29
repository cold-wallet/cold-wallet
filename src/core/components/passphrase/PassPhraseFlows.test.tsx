import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import type Props from '../Props';
import PassPhraseSettings from './PassPhraseSettings';
import SettingsDialog from '../dialogs/SettingsDialog';
import WORDS from '../../services/passPhraseWords';
import { wordlist as walletWordlist } from '@scure/bip39/wordlists/english';

function typePin(pin: string) {
  pin.split('').forEach((d) => fireEvent.keyDown(window, { key: d }));
  fireEvent.keyDown(window, { key: 'Enter' });
}
const status = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');
const CHECK = { pinKey: null, proof: null };

function settings(overrides: Partial<Props> = {}) {
  const props = {
    passPhraseInfo: null,
    verifyPin: vi.fn(async (pin: string) => (pin === '2580' ? CHECK : null)),
    setPassPhrase: vi.fn(async () => undefined),
    setPassPhraseSettingsRequested: vi.fn(),
    setImportOrExportSettingRequested: vi.fn(),
    ...overrides,
  } as unknown as Props;
  render(<PassPhraseSettings props={props} />);
  return props;
}

async function toWords() {
  fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
  typePin('2580');
  await screen.findByText('Write down your pass-phrase');
  await waitFor(() => expect(screen.getAllByRole('listitem')[0].textContent?.trim()).not.toBe(''));
  return screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
}

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Settings: pass-phrase', () => {
  it('explains it first, and that it can be changed but not removed', () => {
    settings();
    expect(screen.getByText(/protects your backups/)).toBeTruthy();
    expect(screen.getByText(/can be changed, but not removed/)).toBeTruthy();
    expect(screen.queryByText(/Remove/)).toBeNull();
  });

  it('asks for the PIN, shows six words to write down, checks three of them, then saves', async () => {
    const props = settings();
    fireEvent.click(screen.getByRole('button', { name: 'Set a pass-phrase' }));
    typePin('1111');
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    typePin('2580');
    await screen.findByText('Write down your pass-phrase');
    await waitFor(() => expect(screen.getAllByRole('listitem')[0].textContent?.trim()).not.toBe(''));
    const words = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(words).toHaveLength(6);
    words.forEach((w) => expect(WORDS).toContain(w));
    expect(screen.queryByText(/copy/i)).toBeNull(); // written down, not copied
    expect(screen.queryByText(/seed/i)).toBeNull();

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
    expect(props.setPassPhrase).toHaveBeenCalledWith(words.join(' '), CHECK);
    expect(screen.getByText(/protected by the PIN alone/)).toBeTruthy();
    fireEvent.click(screen.getByText('Export backup'));
    expect(props.setPassPhraseSettingsRequested).toHaveBeenCalledWith(false);
    expect(props.setImportOrExportSettingRequested).toHaveBeenCalledWith('export');
  });

  it('takes a pass-phrase of one\'s own only when it is strong, and typed twice the same', async () => {
    const props = settings();
    await toWords();
    fireEvent.click(screen.getByText('Use my own pass-phrase'));
    const next = () => screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement;
    type('Pass-phrase', 'short one');
    await waitFor(() => expect(status()).toMatch(/at least 16 characters/), { timeout: 5000 });
    expect(next().disabled).toBe(true);
    type('Pass-phrase', walletWordlist.slice(30, 42).join(' '));
    await waitFor(() => expect(status()).toMatch(/recovery phrase/), { timeout: 5000 });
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
    expect(props.setPassPhrase).toHaveBeenCalledWith('Velvet otters juggle 41 spicy comets at dawn', CHECK);
  }, 20_000);

  it('says older backups keep the old pass-phrase after a change', async () => {
    settings({ passPhraseInfo: { id: 'x', phraseSetAt: Date.UTC(2026, 10, 12), pin: 'pin-device' } } as Partial<Props>);
    expect(screen.getByText(/Set on/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Change pass-phrase' }));
    typePin('2580');
    await screen.findByText('Write down your pass-phrase');
    await waitFor(() => expect(screen.getAllByRole('listitem')[0].textContent?.trim()).not.toBe(''));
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

  it('notes a browser that can\'t keep a device key', () => {
    settings({ passPhraseInfo: { id: 'x', phraseSetAt: 1, pin: 'pin' } } as Partial<Props>);
    expect(screen.getByText(/can’t keep a device key/)).toBeTruthy();
  });
});

describe('Settings: export', () => {
  function exportView(overrides: Partial<Props>) {
    const props = {
      importOrExportSettingRequested: 'export',
      setImportOrExportSettingRequested: vi.fn(),
      setPassPhraseSettingsRequested: vi.fn(),
      stateReset: vi.fn(),
      userDataHolder: { pinCodeEncrypted: true, encryptedData: 'cw2.abc', demo: false },
      passPhraseInfo: null,
      ...overrides,
    } as unknown as Props;
    render(<SettingsDialog props={props} />);
    return props;
  }

  it('tells a PIN-only wallet its backup has only the PIN, and offers a pass-phrase', () => {
    const props = exportView({});
    expect(screen.getByText(/protected only by your PIN/)).toBeTruthy();
    fireEvent.click(screen.getByText('Set a pass-phrase'));
    expect(props.setPassPhraseSettingsRequested).toHaveBeenCalledWith(true);
  });

  it('tells a wallet with a pass-phrase that restoring needs it', () => {
    exportView({ passPhraseInfo: { id: 'x', phraseSetAt: 1, pin: 'pin-device' } } as Partial<Props>);
    expect(screen.getByText(/asks for your pass-phrase/)).toBeTruthy();
    expect(screen.queryByText(/protected only by your PIN/)).toBeNull();
  });
});
