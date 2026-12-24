// A wallet as it is saved today, with MetaMask on, through the whole app: which of its addresses are listed under
// MetaMask and which on their own, what MetaMask's refresh button reads, and what is left of the wallet's settings
// once MetaMask is switched off.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import StorageRepositoryFactory from '../../web/storage/StorageRepositoryFactory';
import InMemoryStorage from '../../web/storage/InMemoryStorage';
import { sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type StorageFactory from '../domain/StorageFactory';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';

vi.unmock('./ColdWallet');
const { chain } = vi.hoisted(() => ({ chain: { getPublicClient: vi.fn() } }));
const detected = vi.hoisted(() => ({ none: false }));
vi.mock('@metamask/detect-provider', () => ({ default: async () => (detected.none ? null : {}) }));
vi.mock('../../wagmiConfig', () => ({ wagmiConfig: () => ({}) }));
vi.mock('@wagmi/core', () => ({ readContracts: vi.fn(async () => []), getPublicClient: chain.getPublicClient }));

/** the one MetaMask gives here */
const GIVEN = '0x00000000000000000000000000000000000000a1';
/** the wallet's other one */
const COLD = '0x00000000000000000000000000000000000000c0';

/** the addresses whose ETH was read */
let read: string[] = [];
/** MetaMask on this device: what it gives as the page asks, and what it tells of later */
const metaMask = { gives: async (): Promise<string[]> => [GIVEN], changed: (_: string[]): void => undefined };

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'Date', 'performance'] });
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe() { /* none */ } unobserve() { /* none */ } disconnect() { /* none */ } });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined, addListener: () => undefined, removeListener: () => undefined }));
  for (const say of ['error', 'info', 'warn'] as const) vi.spyOn(console, say).mockImplementation(() => undefined);
  read = [];
  detected.none = false;
  chain.getPublicClient.mockReset().mockImplementation((_config: unknown, { chainId }: { chainId: number }) => (chainId === 1 ? {
    getBalance: async ({ address }: { address: string }) => { read.push(address); return address === GIVEN ? 15n * 10n ** 17n : 2n * 10n ** 18n; },
  } : null));
  metaMask.gives = async () => [GIVEN];
  vi.stubGlobal('ethereum', {
    isMetaMask: true,
    request: async ({ method }: { method: string }) => (method === 'eth_accounts' ? metaMask.gives() : '0x1'),
    on: (event: string, f: (a: string[]) => void) => { if (event === 'accountsChanged') metaMask.changed = f; }, removeListener: () => undefined,
  });
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const run = async (seconds: number) => { for (let i = 0; i < seconds; i++) await pass(1_000); };

/** the groups of the dashboard, each with the amounts of its holdings */
const groups = () => Object.fromEntries([...document.querySelectorAll<HTMLElement>('.list .group')].map((g) =>
  [g.querySelector('.group__name')?.textContent, [...g.querySelectorAll('.row')].map((r) => r.querySelector('.row__usd')?.textContent?.replace(/\s+/g, ' '))]));

/** @param given the accounts MetaMask gave on the last visit, as they are kept on this device */
async function open(given?: string[]) {
  const settings = new UserSettings();
  // (as it is saved today: MetaMask on, small balances shown, both addresses on the wallet's list)
  settings.metaMask = { enabled: true, accounts: {}, hideSmallAssets: false };
  settings.addresses = [{ network: 'evm', address: GIVEN, addedAt: 1 }, { network: 'evm', address: COLD, name: 'Cold', addedAt: 2 }];
  const sealed = await sealUserDataHolder(new UserData('u1', settings, []), await newPinKey('2580'));
  const useHolder = () => useState<UserDataHolder>(sealed) as ReturnType<UserDataStorageFactory['createStorage']>;
  const store = (saved: Record<string, unknown> = {}): StorageFactory => {
    const storage = new InMemoryStorage();
    Object.entries(saved).forEach(([key, value]) => storage.setItem(key, JSON.stringify(value)));
    const [repo, nullable] = StorageRepositoryFactory(storage);
    return { createStorage: repo, createStorageNullable: nullable };
  };
  render(<ColdWallet properties={{
    storageFactory: store(),
    userDataStorageFactory: { createStorage: useHolder } as UserDataStorageFactory,
    integrationUserDataStorageFactory: store(given && { metamaskGiven: given }),
  }} />);
  await screen.findByText('Enter PIN');
  for (const d of '2580') fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
  for (let i = 0; i < 20 && Object.values(groups()).flat().length < 2; i++) await pass(1_000);
}
const openSettings = async () => { fireEvent.click(screen.getByTitle('Settings')); await screen.findByText('Integrations'); };
const metaMaskRow = () => screen.getByText('MetaMask', { selector: '.intg__name' }).closest('.intg') as HTMLElement;

it('lists the address MetaMask gives under MetaMask, the other on its own; MetaMask off, each on its own, as much in it', async () => {
  await open();
  expect(groups()).toEqual({ MetaMask: ['1.5 ETH'], Cold: ['2 ETH'] });
  await openSettings();
  expect(metaMaskRow().classList.contains('on')).toBe(true);
  expect(metaMaskRow().textContent).toContain('0x0000…00a1');
  fireEvent.click(metaMaskRow().querySelector('.switch') as HTMLElement);
  await waitFor(() => expect(groups()).toEqual({ '0x0000…00a1': ['1.5 ETH'], Cold: ['2 ETH'] }));
  // and on again: what it gives is known already
  fireEvent.click(metaMaskRow().querySelector('.switch') as HTMLElement);
  await waitFor(() => expect(groups()).toEqual({ MetaMask: ['1.5 ETH'], Cold: ['2 ETH'] }));
}, 30_000);

it('MetaMask\'s refresh button reads the addresses it gives, and shows it while it does; the other\'s, its own', async () => {
  await open();
  const button = (name: string) => screen.getByRole('button', { name: 'Refresh ' + name });
  /** the addresses read, and the buttons busy, once one is pressed */
  const pressed = async (name: string) => {
    await run(30); // (one read seconds ago isn't read again)
    read = [];
    let answer = (): void => undefined;
    const wait = new Promise<void>((r) => { answer = r; });
    const client = chain.getPublicClient.getMockImplementation()!;
    chain.getPublicClient.mockImplementation((c: unknown, on: { chainId: number }) => (on.chainId === 1
      ? { getBalance: async (a: { address: string }) => { read.push(a.address); await wait; return 10n ** 18n; } } : null));
    fireEvent.click(button(name));
    await pass(50);
    const busy = ['MetaMask', 'Cold'].filter((n) => button(n).getAttribute('aria-busy') === 'true');
    const asked = [...new Set(read)];
    answer();
    await pass(50);
    chain.getPublicClient.mockImplementation(client);
    return { asked, busy };
  };
  expect(await pressed('MetaMask')).toEqual({ asked: [GIVEN], busy: ['MetaMask'] });
  expect(await pressed('Cold')).toEqual({ asked: [COLD], busy: ['Cold'] });
}, 60_000);

it('switched off, MetaMask leaves the rest of the wallet\'s settings as they were', async () => {
  await open();
  await openSettings();
  fireEvent.click(metaMaskRow().querySelector('.switch') as HTMLElement);
  await waitFor(() => expect(metaMaskRow().classList.contains('on')).toBe(false));
  fireEvent.click(screen.getByText('Addresses', { selector: '.intg__name' }));
  const small = await screen.findByRole('button', { name: 'Hide small balances' });
  expect(small.getAttribute('aria-pressed')).toBe('false');
  expect(within(small.closest('.dlg__body') as HTMLElement).getByText('Cold')).toBeTruthy();
}, 30_000);

it('what MetaMask gives while the wallet is open is followed: another account joins it, one it stops giving is its own', async () => {
  await open();
  await act(async () => metaMask.changed([GIVEN, COLD]));
  await waitFor(() => expect(groups()).toEqual({ MetaMask: ['1.5 ETH', '2 ETH'] }));
  await act(async () => metaMask.changed([]));
  await waitFor(() => expect(groups()).toEqual({ '0x0000…00a1': ['1.5 ETH'], Cold: ['2 ETH'] }));
}, 30_000);

it('while MetaMask hasn\'t answered yet, the address it gave last time is listed under it', async () => {
  metaMask.gives = () => new Promise(() => undefined);
  await open([GIVEN]);
  expect(groups()).toEqual({ MetaMask: ['1.5 ETH'], Cold: ['2 ETH'] });
}, 30_000);

it('on a device without MetaMask, a wallet that has it on lists the address on its own', async () => {
  vi.stubGlobal('ethereum', undefined);
  detected.none = true;
  await open([GIVEN]);
  await run(4);
  expect(groups()).toEqual({ '0x0000…00a1': ['1.5 ETH'], Cold: ['2 ETH'] });
}, 30_000);
