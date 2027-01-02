// A wallet whose user agreed to earlier Terms of Use and Privacy Policy, or was never asked since they have a
// date, is told once that they changed: a note on the dashboard, with both texts, until it is closed. A wallet
// made or restored with the box ticked in this visit, a demo, and a wallet told already get none.
import React, { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ColdWallet from './ColdWallet';
import inMemoryStorageFactory from '../../web/storage/InMemoryStorageFactory';
import { initUserDataHolder, sealUserDataHolder } from '../services/storedWallet';
import { newPinKey } from '../services/PinVault';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import type UserDataStorageFactory from '../domain/UserDataStorageFactory';
import { TERMS_DATE, termsChangedSince, termsDateText } from '../domain/termsDate';
import { expectLogs, NO_SOURCES } from '../../testLogs';

expectLogs(NO_SOURCES);

// setupTests replaces ColdWallet with a stub for the other tests; this one needs the real thing.
vi.unmock('./ColdWallet');

vi.mock('../integrations/binance/useBinanceLoader', () => ({
  default: () => ({
    binancePrices: null, binancePricesLoaded: true,
    binanceCurrencies: null, binanceCurrenciesLoaded: true,
    binanceUserData: null, setBinanceUserData: () => undefined,
    loadBinanceUserData: () => undefined,
  }),
}));
vi.mock('../integrations/ccxt/ccxtConnector', () => ({
  default: { loadUserData: vi.fn(), getExchanges: () => [], getRequiredCredentials: async () => ['apiKey', 'secret'], getExchangesAsync: vi.fn(async () => [] as string[]) },
}));

function memoryWallet(initial: UserDataHolder): UserDataStorageFactory {
  function useHolder() {
    const [value, setValue] = useState(initial);
    return [value, setValue] as ReturnType<UserDataStorageFactory['createStorage']>;
  }
  return { createStorage: useHolder } as UserDataStorageFactory;
}

/** a wallet locked with 2580 that keeps `terms` (none: made before they had a date) */
async function sealed(terms?: string) {
  const data = new UserData('u1', new UserSettings(), []);
  if (terms !== undefined) data.terms = terms;
  return sealUserDataHolder(data, await newPinKey('2580'));
}

async function enterPin(pin: string) {
  await screen.findByText('Enter PIN');
  for (const d of pin) fireEvent.click(screen.getByRole('button', { name: d }));
  fireEvent.click(screen.getByTitle('Confirm'));
  await screen.findByTitle('Settings');
}

async function open(terms?: string) {
  render(<ColdWallet properties={{
    storageFactory: inMemoryStorageFactory,
    userDataStorageFactory: memoryWallet(await sealed(terms)),
    integrationUserDataStorageFactory: inMemoryStorageFactory,
  }} />);
  await enterPin('2580');
}

const nothing = () => undefined;
const note = () => document.querySelector('.terms-note');
/** (the wallet's own effects have run by then) */
const settled = () => act(async () => { await new Promise((r) => setTimeout(r, 50)); });

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
  vi.stubGlobal('ResizeObserver', class { observe = nothing; unobserve = nothing; disconnect = nothing; });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener: nothing, removeEventListener: nothing, addListener: nothing, removeListener: nothing }));
  vi.spyOn(console, 'error').mockImplementation(nothing);
  vi.spyOn(console, 'info').mockImplementation(nothing);
  vi.spyOn(console, 'warn').mockImplementation(nothing);
});
afterEach(() => vi.restoreAllMocks());

describe('the date of the texts', () => {
  it('is a date, written as the pages write it', () => {
    expect(TERMS_DATE).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(termsDateText('2026-12-21')).toBe('December 21, 2026');
    expect(termsDateText('2027-01-05')).toBe('January 5, 2027');
  });

  it('is news to a wallet that keeps none, an earlier one, or something else', () => {
    expect(termsChangedSince(undefined)).toBe(true);
    expect(termsChangedSince('2023-09-07')).toBe(true);
    expect(termsChangedSince('yesterday')).toBe(true);
    expect(termsChangedSince(20261221)).toBe(true);
    expect(termsChangedSince(TERMS_DATE)).toBe(false);
    expect(termsChangedSince('9999-01-01')).toBe(false); // (it was open in a newer version)
  });
});

describe('a wallet from before the texts changed', () => {
  it('is told once, with both texts and their date', async () => {
    await open();
    const told = await waitFor(() => { const n = note(); if (!n) throw new Error('no note'); return n; });
    expect(told.textContent).toContain(`changed on ${termsDateText()}`);
    const links = [...told.querySelectorAll('a')];
    expect(links.map((a) => a.getAttribute('href'))).toEqual(['/terms', '/privacy-policy']);
    // (in a tab of their own: this one's wallet stays open)
    links.forEach((a) => expect(a.getAttribute('target')).toBe('_blank'));
  });

  it('is not told again once the note is closed, nor after the wallet is locked and opened', async () => {
    await open();
    await waitFor(() => expect(note()).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(note()).toBeNull());
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('2580');
    await settled();
    expect(note()).toBeNull();
  });

  it('is told again after a lock, while the note was left open', async () => {
    await open('2023-09-07');
    await waitFor(() => expect(note()).toBeTruthy());
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('2580');
    await waitFor(() => expect(note()).toBeTruthy());
  });
});

describe('no note', () => {
  it('for a wallet that was told of these texts', async () => {
    await open(TERMS_DATE);
    await settled();
    expect(note()).toBeNull();
  });

  it('for a wallet made with the box ticked, now or when it is opened again', async () => {
    render(<ColdWallet properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: memoryWallet(await sealed()),
      integrationUserDataStorageFactory: inMemoryStorageFactory,
    }} />);
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByText('Create new wallet'));
    for (let i = 0; i < 2; i++) {
      for (const d of '9999') fireEvent.click(screen.getByRole('button', { name: d }));
      fireEvent.click(screen.getByTitle('Confirm'));
    }
    await screen.findByRole('heading', { name: 'Add asset' });
    fireEvent.click(screen.getByText('Cancel'));
    await settled();
    expect(note()).toBeNull();
    fireEvent.click(screen.getByTitle('Lock'));
    await enterPin('9999');
    await settled();
    expect(note()).toBeNull();
  });

  it('for a wallet opened after the box was ticked on the start screen', async () => {
    render(<ColdWallet properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: memoryWallet(await sealed()),
      integrationUserDataStorageFactory: inMemoryStorageFactory,
    }} />);
    fireEvent.click(await screen.findByText('Forgot PIN?'));
    fireEvent.click(screen.getByText('Go to start screen'));
    fireEvent.click(await screen.findByRole('checkbox'));
    fireEvent.click(screen.getByText('Back to unlock'));
    await enterPin('2580');
    await settled();
    expect(note()).toBeNull();
  });

  it('in the demo', async () => {
    render(<ColdWallet startInDemoMode properties={{
      storageFactory: inMemoryStorageFactory,
      userDataStorageFactory: memoryWallet(initUserDataHolder(new UserData(), true)),
      integrationUserDataStorageFactory: inMemoryStorageFactory,
    }} />);
    await screen.findByTitle('Settings');
    await settled();
    expect(note()).toBeNull();
  });
});
