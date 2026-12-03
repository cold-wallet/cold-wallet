import React, { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { initUserDataHolder, sealUserDataHolder } from '../services/UserDataService';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

// records what each render told it: whether an update may reload the page now
const { useUpdate } = vi.hoisted(() => ({ useUpdate: vi.fn() }));
vi.mock('../utils/useUpdate', () => ({ default: useUpdate }));
const mayReload = () => useUpdate.mock.lastCall?.[0].locked as boolean;

vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getExchangesAsync: async () => [] },
}));

function open(holder: UserDataHolder, startInDemoMode = false) {
  const useHolder = () => useState(holder) as ReturnType<UserDataStorageFactory['createStorage']>;
  render(<ColdWallet startInDemoMode={startInDemoMode} properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
}
const locked = async () => sealUserDataHolder(new UserData('u1', new UserSettings(), []), await newPinKey('2580'));
const noWallet = () => initUserDataHolder(new UserData(), true);

beforeEach(() => {
  useUpdate.mockReset();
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
