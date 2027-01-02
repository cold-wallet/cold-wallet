import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import type UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import type * as Update from '../utils/update';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

// a page just opened, asking the site for a newer version before the PIN
const { newerBuild, reloadInto } = vi.hoisted(() => ({ newerBuild: vi.fn(), reloadInto: vi.fn() }));
vi.mock('../utils/update', async (real) => ({ ...await real<typeof Update>(), newerBuild, reloadInto, hasVersion: () => true, openedNotReloaded: () => true }));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: async () => [] },
}));

function open(holder: UserDataHolder) {
  const useHolder = () => useState(holder) as ReturnType<UserDataStorageFactory['createStorage']>;
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder, storedSealed: () => holder.encryptedData } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
}
const locked = async () => sealUserDataHolder(new UserData('u1', new UserSettings(), []), await newPinKey('2580'));
const cover = () => document.querySelector('.vault')?.getAttribute('data-cover');
let answer: (build: number | null) => void;

beforeEach(() => {
  newerBuild.mockReset().mockImplementation(() => new Promise((r) => { answer = r; }));
  reloadInto.mockReset().mockReturnValue(vi.fn());
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* nothing to measure */ } unobserve() { /* nothing */ } disconnect() { /* nothing */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('the PIN comes once the site has nothing newer, and opens the wallet', async () => {
  open(await locked());
  expect(cover()).toBe('quiet');
  await act(async () => answer(null));
  expect(cover()).toBeNull();
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
  expect(reloadInto).not.toHaveBeenCalled();
});

it('a digit typed meanwhile counts: the PIN is there with it, and the page isn\'t reloaded', async () => {
  open(await locked());
  fireEvent.keyDown(document.body, { key: '2' });
  expect(cover()).toBeNull();
  expect(screen.getByLabelText('1 of 8 digits entered')).toBeTruthy();
  await act(async () => answer(2));
  expect(reloadInto).not.toHaveBeenCalled();
  for (const d of '580') fireEvent.keyDown(document.body, { key: d });
  fireEvent.keyDown(document.body, { key: 'Enter' });
  await screen.findByTitle('Settings');
});

it('a newer version: "Updating" stays until the page goes, and takes no digit', async () => {
  open(await locked());
  await act(async () => answer(2));
  expect(reloadInto).toHaveBeenCalledWith(2, 'updated', false);
  expect(cover()).toBe('updating');
  fireEvent.keyDown(document.body, { key: '2' });
  expect(screen.getByLabelText('0 of 8 digits entered')).toBeTruthy();
  await waitFor(() => expect(cover()).toBe('updating'));
});
