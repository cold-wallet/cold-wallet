import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { initUserDataHolder, sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

// records what each render told it: whether an update may reload the page now
const { useUpdate, checkNow } = vi.hoisted(() => {
  sessionStorage.setItem('lockedBeforeUpdate', 'idle'); // this page was just reloaded by an update
  return { useUpdate: vi.fn(), checkNow: vi.fn() };
});
vi.mock('../utils/useUpdate', () => ({ default: useUpdate }));
const told = () => useUpdate.mock.lastCall?.[0] as { locked: boolean; lockReason: string | null; nothingToLose: () => boolean; screen?: () => string; newerShown?: () => boolean };
const mayReload = () => told().locked;

vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: async () => [] },
}));

/** `stored`: what this browser has in place of `holder`, when it isn't the same */
function open(holder: UserDataHolder, startInDemoMode = false, stored = holder.encryptedData) {
  const useHolder = () => useState(holder) as ReturnType<UserDataStorageFactory['createStorage']>;
  render(<ColdWallet startInDemoMode={startInDemoMode} properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder, storedSealed: () => stored } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
}
const locked = async () => sealUserDataHolder(new UserData('u1', new UserSettings(), []), await newPinKey('2580'));
const noWallet = () => initUserDataHolder(new UserData(), true);

beforeEach(() => {
  useUpdate.mockReset().mockReturnValue({ checkNow });
  checkNow.mockReset();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('an update may reload the page', () => {
  it('while the wallet is locked, never while it is open', async () => {
    open(await locked());
    await screen.findByText('Enter PIN');
    expect(mayReload()).toBe(true);
    expect(told().nothingToLose()).toBe(true);
    for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
    fireEvent.click(screen.getByTitle('Confirm'));
    await screen.findByTitle('Settings');
    const unlocked = useUpdate.mock.calls.findIndex(([p]) => !p.locked);
    fireEvent.click(screen.getByTitle('Settings'));
    fireEvent.click(await screen.findByText('Export'));
    await screen.findByText('Export backup');
    expect(unlocked).toBeGreaterThan(0);
    expect(useUpdate.mock.calls.slice(unlocked).every(([p]) => p.locked === false)).toBe(true);
    fireEvent.click(screen.getByTitle('Lock'));
    await screen.findByText('Enter PIN');
    expect(mayReload()).toBe(true);
    expect(told().lockReason).toBe('manual');
  });

  it('not while the wallet here could not be saved: a reload would lose what is new in it', async () => {
    open(await locked(), false, (await locked()).encryptedData);
    await screen.findByText('Enter PIN');
    expect(told().nothingToLose()).toBe(false);
  });

  it('not in a locked demo, which only this page has', async () => {
    const { pinCodeEncrypted, encryptedData } = await locked();
    open(new UserDataHolder(pinCodeEncrypted, encryptedData, true));
    await screen.findByText('Enter PIN');
    expect(useUpdate.mock.calls.some(([p]) => p.locked)).toBe(false);
  });

  it('not on the start screen over the locked wallet', async () => {
    open(await locked());
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    await screen.findByRole('note');
    expect(mayReload()).toBe(false);
  });

  it.each([['without a wallet', false], ['in the demo', true]])('not %s', async (_, demo) => {
    open(noWallet(), demo);
    await waitFor(() => expect(useUpdate).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 50));
    expect(useUpdate.mock.calls.some(([p]) => p.locked)).toBe(false);
  });
});

it('data saved by a newer version: the lock screen asks for the update at once', async () => {
  const sealed = await locked();
  // the same wallet, its key made the way only a newer version takes (stronger Argon2 parameters)
  const envelope = JSON.parse(atob(sealed.encryptedData.slice('cw2.'.length)));
  const newer = 'cw2.' + btoa(JSON.stringify({ ...envelope, kdf: { ...envelope.kdf, m: 512 * 1024 } }));
  open(new UserDataHolder(sealed.pinCodeEncrypted, newer, false));
  await screen.findByText('Enter PIN');
  expect(checkNow).not.toHaveBeenCalled();
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByText(/saved by a newer version/);
  expect(checkNow).toHaveBeenCalledTimes(1);
  expect(told().screen?.()).toBe('newer');
  expect(told().newerShown?.()).toBe(true);
});

it('while the update it asks for is on its way, the lock screen says so in place of "reload"', async () => {
  useUpdate.mockReturnValue({ checkNow, updating: true });
  const sealed = await locked();
  const envelope = JSON.parse(atob(sealed.encryptedData.slice('cw2.'.length)));
  open(new UserDataHolder(sealed.pinCodeEncrypted, 'cw2.' + btoa(JSON.stringify({ ...envelope, kdf: { ...envelope.kdf, m: 512 * 1024 } })), false));
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  expect(await screen.findByText('Updating Cold Wallet…')).toBeTruthy();
  expect(screen.queryByText(/Reload the page/)).toBeNull();
});

it('after it, the lock screen says why the wallet was locked before', async () => {
  open(await locked());
  await screen.findByText(/Locked after 5 minutes/);
  expect(told().lockReason).toBe('idle');
});
