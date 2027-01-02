import React from 'react';
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { useBackupImport } from './useBackupImport';
import BackupImportFields from './BackupImportFields';
import { longBackupToken } from '../../../services/backupToken';
import { sealUserDataHolder } from '../../../services/storedWallet';
import { newPinKey } from '../../../services/PinVault';
import { createV3 } from '../../../services/KeyVault';
import { BACKUP_ERROR_TEXT } from '../../../services/userDataValidation';
import UserDataHolder from '../../../domain/UserDataHolder';
import UserData, { UserSettings } from '../../../domain/UserData';
import AssetDTO, { AssetType } from '../../../domain/AssetDTO';
import type Props from '../../Props';
import { expectLogs } from '../../../../testLogs';

expectLogs(/^backup import (failed|rejected): /);

function Harness({ props, onImported }: { props: Props; onImported: () => void }) {
  const state = useBackupImport(props, onImported);
  return (
    <>
      <BackupImportFields state={state} />
      <button disabled={!state.canSubmit} onClick={state.submit}>Restore</button>
    </>
  );
}

function makeProps() {
  return {
    setImportDataBuffer: vi.fn(),
    importWallet: vi.fn(async () => undefined),
    loadBinanceUserData: vi.fn(),
    loadMonobankUserData: vi.fn(),
    loadOkxUserData: vi.fn(),
  } as unknown as Props;
}

async function pinToken(pin: string) {
  const data = new UserData('u1', new UserSettings(), [new AssetDTO('a', 'EUR', '100', 'Savings', 2, AssetType.fiat)]);
  return longBackupToken(await sealUserDataHolder(data, await newPinKey(pin)));
}

const textarea = () => screen.getByPlaceholderText(/Paste your backup token/) as HTMLTextAreaElement;
const restore = () => screen.getByText('Restore') as HTMLButtonElement;
const pinDialog = () => screen.queryByRole('dialog', { name: 'Enter backup PIN' });
const typePin = (pin: string) => pin.split('').forEach((d) => fireEvent.click(screen.getByRole('button', { name: d })));
const confirmPin = () => fireEvent.click(screen.getByTitle('Confirm'));
const status = () => screen.getByRole('status').textContent;
const statusBecomes = (re: RegExp) => waitFor(() => expect(status()).toMatch(re));

describe('backup import with a PIN', () => {
  it('asks for the PIN in the keypad dialog, refuses a wrong one, and imports only with the right one', async () => {
    const props = makeProps();
    const onImported = vi.fn();
    render(<Harness props={props} onImported={onImported} />);

    fireEvent.change(textarea(), { target: { value: await pinToken('4321') } });
    expect(pinDialog()).toBeNull();
    fireEvent.click(restore());

    // PIN dialog opens; nothing replaced yet; confirm disabled until 4 digits
    await waitFor(() => expect(pinDialog()).not.toBeNull());
    expect(status()).toMatch(/Enter the backup's PIN/);
    expect(props.importWallet).not.toHaveBeenCalled();
    typePin('12');
    expect((screen.getByTitle('Confirm') as HTMLButtonElement).disabled).toBe(true);

    // wrong PIN: error, entry cleared, nothing replaced, dialog stays
    typePin('11');
    confirmPin();
    await statusBecomes(/Wrong PIN/);
    expect(screen.getByLabelText('0 of 8 digits entered')).toBeTruthy();
    expect(props.importWallet).not.toHaveBeenCalled();
    expect(onImported).not.toHaveBeenCalled();

    // typing clears the error; the right PIN imports once, handing over the opened wallet
    typePin('4');
    expect(status()).toMatch(/Enter the backup's PIN/);
    typePin('321');
    confirmPin();
    await waitFor(() => expect(onImported).toHaveBeenCalledTimes(1));
    expect(props.importWallet).toHaveBeenCalledTimes(1);
    const [wallet, pin] = (props.importWallet as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(wallet.data.id).toBe('u1');
    expect(wallet.pinKey).toBeTruthy();
    expect(pin).toBe('4321');
  });

  it('says a backup is from a newer version at once, without asking for its PIN', async () => {
    const holder = await sealUserDataHolder(new UserData('u1', new UserSettings(), []), await newPinKey('4321'));
    const envelope = JSON.parse(atob(holder.encryptedData.slice(4)));
    envelope.kdf.m = 1024 * 1024; // more than this version takes
    const props = makeProps();
    render(<Harness props={props} onImported={vi.fn()} />);
    fireEvent.change(textarea(), { target: { value: longBackupToken(new UserDataHolder(true, 'cw2.' + btoa(JSON.stringify(envelope)), false)) } });
    fireEvent.click(restore());
    expect((await screen.findByRole('alert')).textContent).toMatch(/newer version/);
    expect(pinDialog()).toBeNull();
    expect(props.importWallet).not.toHaveBeenCalled();
  });

  it('the right PIN, but damaged data: says so at the token, and asks for no other PIN', async () => {
    const broken = { id: 'u1', settings: {}, assets: [{ id: 'a' }] } as unknown as UserData;
    const props = makeProps();
    render(<Harness props={props} onImported={vi.fn()} />);
    fireEvent.change(textarea(), { target: { value: longBackupToken(await sealUserDataHolder(broken, await newPinKey('4321'))) } });
    fireEvent.click(restore());
    await waitFor(() => expect(pinDialog()).not.toBeNull());
    typePin('4321');
    confirmPin();
    expect((await screen.findByRole('alert')).textContent).toMatch(/damaged or incomplete/);
    expect(pinDialog()).toBeNull();
    expect(props.importWallet).not.toHaveBeenCalled();
  });

  it('takes the PIN from the keyboard, not the token field underneath', async () => {
    const props = makeProps();
    render(<Harness props={props} onImported={vi.fn()} />);
    const token = await pinToken('4321');
    fireEvent.change(textarea(), { target: { value: token } });
    fireEvent.click(restore());
    await waitFor(() => expect(pinDialog()).not.toBeNull());
    const dialog = pinDialog() as HTMLElement;
    expect(document.activeElement).toBe(dialog);
    '4321'.split('').forEach((key) => fireEvent.keyDown(dialog, { key }));
    fireEvent.keyDown(dialog, { key: 'Enter' });
    await waitFor(() => expect(props.importWallet).toHaveBeenCalled());
    expect(textarea().value).toBe(token);
  });

  it('Back closes the PIN dialog and keeps the token, with nothing replaced', async () => {
    const props = makeProps();
    render(<Harness props={props} onImported={vi.fn()} />);
    const token = await pinToken('4321');
    fireEvent.change(textarea(), { target: { value: token } });
    fireEvent.click(restore());
    await waitFor(() => expect(pinDialog()).not.toBeNull());
    typePin('12');
    fireEvent.click(screen.getByText('Back'));
    expect(pinDialog()).toBeNull();
    expect(textarea().value).toBe(token);
    expect(props.importWallet).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();

    // Restore again opens a fresh PIN dialog
    fireEvent.click(restore());
    await waitFor(() => expect(screen.getByLabelText('0 of 8 digits entered')).toBeTruthy());
  });

  it('shows the reason and keeps the dialog for a token that is not a backup', async () => {
    const props = makeProps();
    const onImported = vi.fn();
    render(<Harness props={props} onImported={onImported} />);
    fireEvent.change(textarea(), { target: { value: 'definitely-not-a-backup-token' } });
    fireEvent.click(restore());
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn't a Cold Wallet backup/);
    expect(props.importWallet).not.toHaveBeenCalled();
    expect(onImported).not.toHaveBeenCalled();
  });
});

describe('backup import with a pass-phrase', () => {
  const PHRASE = 'tundra pebble outrun gravity sulfur lantern';
  async function phraseToken(kind?: 'generated' | 'own', phrase = PHRASE) {
    const data = new UserData('u1', new UserSettings(), [new AssetDTO('a', 'EUR', '100', 'Savings', 2, AssetType.fiat)]);
    const { sealed } = await createV3(data, phrase, await newPinKey('2580'), undefined, kind);
    return longBackupToken(new UserDataHolder(true, sealed, false));
  }
  const phraseDialog = () => screen.queryByRole('dialog', { name: 'Enter backup pass-phrase' });
  const statuses = () => screen.getAllByRole('status').map((s) => s.textContent).join(' ');

  it('asks for the pass-phrase, then a PIN for this device, and restores only once it is confirmed', async () => {
    const props = makeProps();
    const onImported = vi.fn();
    render(<Harness props={props} onImported={onImported} />);
    fireEvent.change(textarea(), { target: { value: await phraseToken() } });
    fireEvent.click(restore());
    await waitFor(() => expect(phraseDialog()).not.toBeNull());
    expect(screen.getByText(/the old one still opens this backup/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'not the words' } });
    fireEvent.click(screen.getByText('Check backup'));
    await waitFor(() => expect(statuses()).toMatch(/Wrong pass-phrase/));
    expect(props.importWallet).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'Tundra pebble outrun gravity sulfur lantern' } });
    fireEvent.click(screen.getByText('Check backup'));
    await screen.findByText('PIN for this device');
    expect(props.importWallet).not.toHaveBeenCalled();
    typePin('4444'); confirmPin();
    typePin('4444'); confirmPin();
    await waitFor(() => expect(props.importWallet).toHaveBeenCalledTimes(1));
    const [wallet, pin] = (props.importWallet as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(pin).toBe('4444');
    expect(wallet.data.id).toBe('u1');
    expect(wallet.phraseProof).toBeTruthy();
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });

  it('goes back to the token with nothing changed', async () => {
    const props = makeProps();
    render(<Harness props={props} onImported={vi.fn()} />);
    fireEvent.change(textarea(), { target: { value: await phraseToken() } });
    fireEvent.click(restore());
    await waitFor(() => expect(phraseDialog()).not.toBeNull());
    fireEvent.click(screen.getByText('Back'));
    expect(phraseDialog()).toBeNull();
    expect(props.importWallet).not.toHaveBeenCalled();
  });

  it('asks for a generated pass-phrase word by word', async () => {
    const props = makeProps();
    render(<Harness props={props} onImported={vi.fn()} />);
    const words = 'lurk service stonework clump awry rehab';
    fireEvent.change(textarea(), { target: { value: await phraseToken('generated', words) } });
    fireEvent.click(restore());
    await waitFor(() => expect(phraseDialog()).not.toBeNull());
    fireEvent.paste(screen.getByLabelText('Word 1'), { clipboardData: { getData: () => words } });
    await waitFor(() => expect((screen.getByText('Check backup') as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByText('Check backup'));
    await screen.findByText('PIN for this device');
  });

  it('offers a passkey for this device first where passkeys can be made, and restores from the click', async () => {
    const props = { ...makeProps(), passkeysHere: true, importWalletWithPasskey: vi.fn(async () => undefined) } as unknown as Props;
    const onImported = vi.fn();
    render(<Harness props={props} onImported={onImported} />);
    fireEvent.change(textarea(), { target: { value: await phraseToken() } });
    fireEvent.click(restore());
    await waitFor(() => expect(phraseDialog()).not.toBeNull());
    fireEvent.change(screen.getByLabelText('Pass-phrase'), { target: { value: 'tundra pebble outrun gravity sulfur lantern' } });
    fireEvent.click(screen.getByText('Check backup'));
    await screen.findByRole('dialog', { name: 'Unlock on this device' });
    expect(props.importWalletWithPasskey).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /Create passkey/ }));
    await waitFor(() => expect(props.importWalletWithPasskey).toHaveBeenCalledTimes(1));
    const [wallet, pending] = (props.importWalletWithPasskey as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(wallet.data.id).toBe('u1');
    expect(pending).toBeUndefined();
    expect(props.importWallet).not.toHaveBeenCalled();
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });

});

describe('backup import of a wallet without a pass-phrase (its PIN)', () => {
  async function pinV3Token(pin = '2580') {
    const { createV3With } = await import('../../../services/KeyVault');
    const data = new UserData('u1', new UserSettings(), []);
    const { sealed } = await createV3With(data, { pinKey: await newPinKey(pin), passkey: { made: { cred: 'c1', prf: crypto.getRandomValues(new Uint8Array(32)), salt: new Uint8Array(32) }, label: 'Mac' } });
    return longBackupToken(new UserDataHolder(true, sealed, false));
  }

  it('asks for its PIN, then restores it at once: no passkey step (one can be added later in Settings)', async () => {
    const props = { ...makeProps(), passkeysHere: true, importWalletWithPasskey: vi.fn(async () => undefined) } as unknown as Props;
    const onImported = vi.fn();
    render(<Harness props={props} onImported={onImported} />);
    fireEvent.change(textarea(), { target: { value: await pinV3Token() } });
    fireEvent.click(restore());
    await waitFor(() => expect(pinDialog()).not.toBeNull());
    typePin('1111'); confirmPin();
    await waitFor(() => expect(status()).toMatch(/Wrong PIN/));
    typePin('2580'); confirmPin();
    await waitFor(() => expect(props.importWallet).toHaveBeenCalledTimes(1));
    const [wallet] = (props.importWallet as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(wallet.pinProof).toBeTruthy(); // kept as it is: that PIN opens it here
    expect(screen.queryByRole('dialog', { name: 'Unlock on this device' })).toBeNull();
    expect(props.importWalletWithPasskey).not.toHaveBeenCalled();
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });

  it('a backup this browser couldn\'t save says so on the PIN, and can be tried again', async () => {
    const props = { ...makeProps(), passkeysHere: true } as unknown as Props;
    (props.importWallet as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('storage full'));
    const onImported = vi.fn();
    render(<Harness props={props} onImported={onImported} />);
    fireEvent.change(textarea(), { target: { value: await pinV3Token() } });
    fireEvent.click(restore());
    await waitFor(() => expect(pinDialog()).not.toBeNull());
    typePin('2580'); confirmPin();
    await waitFor(() => expect(status()).toBe(BACKUP_ERROR_TEXT.browser));
    expect(onImported).not.toHaveBeenCalled();
    typePin('2580'); confirmPin();
    await waitFor(() => expect(props.importWallet).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });

  it('where passkeys can\'t be made, restores it with the PIN at once', async () => {
    const props = makeProps();
    const onImported = vi.fn();
    render(<Harness props={props} onImported={onImported} />);
    fireEvent.change(textarea(), { target: { value: await pinV3Token() } });
    fireEvent.click(restore());
    await waitFor(() => expect(pinDialog()).not.toBeNull());
    typePin('2580'); confirmPin();
    await waitFor(() => expect(props.importWallet).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole('dialog', { name: 'Unlock on this device' })).toBeNull();
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });
});
