// A page left open across a new version: a part of the app it needs is no longer on the site. The dashboard says so,
// with a button that brings the new version; nothing reloads an open wallet by itself.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import type { IntegrationSettingsData } from '../domain/UserData';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import { page } from '../utils/page';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

const { site } = vi.hoisted(() => ({ site: { build: null as number | null } }));
vi.mock('../utils/update', async (original) => ({ ...await original<object>(), newerOnSite: async () => site.build }));
vi.mock('ccxt', () => { throw new TypeError('Failed to fetch dynamically imported module: https://example.com/assets/ccxt-1.js'); });

const nothing = () => undefined;
async function open() {
  const data = new UserData('u1', new UserSettings(), []);
  data.settings.integrations = { whitebit: { enabled: true, apiKey: 'k', apiSecret: 's', password: null, additionalSetting: null } as IntegrationSettingsData };
  const holder = await sealUserDataHolder(data, await newPinKey('2580'));
  const useHolder = () => useState(holder) as ReturnType<UserDataStorageFactory['createStorage']>;
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder, storedSealed: () => holder.encryptedData } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
}
const note = () => screen.queryByText(/The app has a new version, and/);

beforeEach(() => {
  sessionStorage.clear();
  window.name = '';
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe = nothing; unobserve = nothing; disconnect = nothing; });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: nothing, removeEventListener: nothing, addListener: nothing, removeListener: nothing }));
  vi.spyOn(console, 'error').mockImplementation(nothing);
  vi.spyOn(console, 'info').mockImplementation(nothing);
  vi.spyOn(console, 'warn').mockImplementation(nothing);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// (first: what is found out stays for the page)
it('says nothing of a version while the site has this one', async () => {
  await open();
  await act(async () => { await new Promise((r) => setTimeout(r, 300)); });
  expect(note()).toBeNull();
});

it('says there is a new version, and brings it with a click', async () => {
  site.build = 101;
  const reload = vi.spyOn(page, 'reload').mockImplementation(nothing);
  await open();
  await waitFor(() => expect(note()).not.toBeNull());
  expect(reload).not.toHaveBeenCalled();
  // (the list of exchanges to add comes with that part too: closing it and trying again wouldn't help)
  fireEvent.click(screen.getByTitle('Settings'));
  fireEvent.click(await screen.findByText('Add exchange integration'));
  await screen.findByText(/The app has a new version, needed to add an exchange/);
  expect(screen.queryByText(/try again/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  expect(reload).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem('updatedTo')).toBe('101');
  // (the lock screen after it says why it is shown)
  expect(sessionStorage.getItem('lockedBeforeUpdate')).toBe('updated');
  // a reload that didn't bring it: a click tries again
  fireEvent.click(screen.getByRole('button', { name: 'Update' }));
  expect(reload).toHaveBeenCalledTimes(2);
});
