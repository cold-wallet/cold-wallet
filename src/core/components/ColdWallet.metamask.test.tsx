// MetaMask switched on in the whole app: its request isn't Settings', and may be answered once that is closed.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');
vi.mock('../../wagmiConfig', () => ({ wagmiConfig: () => ({}) }));
vi.mock('@wagmi/core', () => ({ readContracts: vi.fn(async () => []), getPublicClient: vi.fn() }));

const A = '0x00000000000000000000000000000000000000a1';
const CONNECTING = 'Connecting… Allow it in MetaMask.';

async function enterPin() {
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
}
const openSettings = async () => { fireEvent.click(screen.getByTitle('Settings')); await screen.findByText('Exchanges and banks'); };
const closeSettings = () => fireEvent.click(screen.getByTitle('Close'));
const row = () => screen.getByText('MetaMask', { selector: '.intg__name' }).closest('.intg') as HTMLElement;
const flip = () => fireEvent.click(row().querySelector('.switch') as HTMLElement);

/** an open wallet with MetaMask off, on a device with MetaMask that gives nothing until it is allowed */
async function start() {
  const mm = { give: (_: string[]): void => undefined, refuse: (_: number): void => undefined, changed: (_: string[]): void => undefined, asks: 0 };
  vi.stubGlobal('ethereum', {
    isMetaMask: true,
    request: ({ method }: { method: string }) => (method === 'eth_requestAccounts'
      ? new Promise((yes, no) => { mm.asks++; mm.give = yes; mm.refuse = (code) => no(Object.assign(new Error('no'), { code })); })
      : Promise.resolve(method === 'eth_accounts' ? [] : '0x1')),
    on: (event: string, f: (a: string[]) => void) => { if (event === 'accountsChanged') mm.changed = f; },
    removeListener: () => undefined,
  });
  const settings = new UserSettings();
  settings.metaMask.enabled = false;
  const sealed = await sealUserDataHolder(new UserData('u1', settings, []), await newPinKey('2580'));
  const useHolder = () => useState<UserDataHolder>(sealed) as ReturnType<UserDataStorageFactory['createStorage']>;
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: { createStorage: useHolder } as UserDataStorageFactory,
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await enterPin();
  await openSettings();
  await waitFor(() => expect(row().querySelector('.switch')).toBeTruthy());
  return mm;
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* none */ } unobserve() { /* none */ } disconnect() { /* none */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('allowed once Settings is closed, MetaMask is on, and its account is in the wallet', async () => {
  const mm = await start();
  flip();
  expect(row().textContent).toContain(CONNECTING);
  closeSettings();
  await act(async () => mm.give([A]));
  await openSettings();
  expect(row().textContent).toContain('0x0000…00a1');
  expect(row().classList.contains('on')).toBe(true);
  // (kept once balances may load: a moment after the wallet opens)
  await screen.findByText(/^1 address/, {}, { timeout: 3_000 });
});

it('opened again while MetaMask asks, Settings says so, and what is allowed then is taken', async () => {
  const mm = await start();
  flip();
  closeSettings();
  await openSettings();
  expect(row().textContent).toContain(CONNECTING);
  await act(async () => mm.give([A]));
  expect(row().textContent).toContain('0x0000…00a1');
  expect(mm.asks).toBe(1);
});

it('asking since before the page was reloaded, it is on as its accounts come', async () => {
  const mm = await start();
  flip();
  await act(async () => mm.refuse(-32002));
  expect(row().textContent).toContain(CONNECTING);
  await act(async () => mm.changed([A]));
  expect(row().textContent).toContain('0x0000…00a1');
});

it('turned down, says so until Settings is closed', async () => {
  const mm = await start();
  flip();
  await act(async () => mm.refuse(4001));
  expect(row().textContent).toContain('Not allowed in MetaMask');
  closeSettings();
  await openSettings();
  expect(row().textContent).toContain('Found · not connected');
});

it('allowed once the wallet is locked, it stays off', async () => {
  const mm = await start();
  flip();
  closeSettings();
  fireEvent.click(screen.getByTitle('Lock'));
  await screen.findByText('Enter PIN');
  await act(async () => mm.give([A]));
  await enterPin();
  await openSettings();
  expect(row().textContent).toContain('Found · not connected');
  expect(row().classList.contains('on')).toBe(false);
});

it('turned down once Settings is closed, says so when it is opened, and only then', async () => {
  const mm = await start();
  flip();
  closeSettings();
  await act(async () => mm.refuse(4001));
  await openSettings();
  expect(row().textContent).toContain('Not allowed in MetaMask');
  closeSettings();
  await openSettings();
  expect(row().textContent).toContain('Found · not connected');
});
