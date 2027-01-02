// What locked the wallet, said under the PIN on the dev site and on this computer, never on the app's own address.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import type UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import { forgetTraceForTests } from '../utils/lockTrace';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');
const { onDevSite } = vi.hoisted(() => ({ onDevSite: vi.fn() }));
vi.mock('../utils/devSite', () => ({ onDevSite }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: async () => [] },
}));

const trace = () => document.querySelector('.lock-trace')?.textContent ?? null;
async function open() {
  const holder = await sealUserDataHolder(new UserData('u1', new UserSettings(), []), await newPinKey('2580'));
  const useHolder = () => useState<UserDataHolder>(holder) as ReturnType<UserDataStorageFactory['createStorage']>;
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await screen.findByText('Enter PIN');
}
async function unlockAndLock() {
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
  expect(trace()).toBeNull();
  await act(async () => { fireEvent.click(screen.getByTitle('Lock')); });
  await screen.findByText('Enter PIN');
}

beforeEach(() => {
  forgetTraceForTests();
  sessionStorage.clear();
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  for (const say of ['error', 'info', 'warn'] as const) vi.spyOn(console, say).mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('on the dev site: how the page was opened, then what locked it', async () => {
  onDevSite.mockReturnValue(true);
  await open();
  expect(trace()).toContain('page loaded');
  await unlockAndLock();
  await waitFor(() => expect(trace()).toMatch(/^\d\d:\d\d:\d\d locked by the lock button, same page$/));
});

it('on the app\'s own address: nothing is said or kept', async () => {
  onDevSite.mockReturnValue(false);
  await open();
  await unlockAndLock();
  expect(trace()).toBeNull();
  expect(sessionStorage.getItem('lockTrace')).toBeNull();
});
