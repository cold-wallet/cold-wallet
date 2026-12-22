// The Group field of a balance typed in (see AssetDTO.group), in the real window: what it lists, and what is saved.
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type Props from '../Props';
import EditDialog from './EditDialog';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import UserData, { UserSettings } from '../../domain/UserData';
import { settled, startOver } from '../../utils/backTestKit';

afterEach(startOver);

const binanceHeld = new AssetDTO('binance_BTC', 'BTC', '1', 'BTC', 8, AssetType.crypto, true);
const typed = (group?: string) => Object.assign(new AssetDTO('t1', 'USDT', '1500', 'USDT Earn', 2, AssetType.crypto), group ? { group } : {});
const safe = Object.assign(new AssetDTO('t2', 'USD', '100', 'Cash', 2, AssetType.fiat), { group: 'own:Safe at home' });

const A = '0x00000000000000000000000000000000000000ab';
const wallets = { addresses: [{ network: 'evm', address: A, addedAt: 1, name: 'Main' }] };
const walletHeld = [
  Object.assign(new AssetDTO('metamask ETH', 'ETH', '1', 'ETH', 8, AssetType.crypto), { address: A, isMetaMaskAsset: true }),
  Object.assign(new AssetDTO('address USDC', 'USDC', '1', 'USDC', 6, AssetType.crypto), { address: A, addressName: 'Main' }),
];

function open(editing: AssetDTO | null, assets: AssetDTO[], withWallets = false) {
  const userData = new UserData('u1', Object.assign(new UserSettings(), { binanceIntegrationEnabled: true }, withWallets ? wallets : {}), assets);
  const changeUserData = vi.fn();
  const base: Record<string, unknown> = {
    binanceCurrencies: null,
    currencyOptions: () => [],
    userData,
    allAssets: [binanceHeld, ...(withWallets ? walletHeld : []), ...assets],
    metaMaskSettingsEnabled: withWallets,
    changeUserData,
  };
  const props = new Proxy(base, {
    get: (t, k: string) => (k in t ? t[k] : /^(set|prefetch)/.test(k) ? vi.fn() : undefined),
  }) as unknown as Props;
  render(<EditDialog props={props} editing={editing} onClose={vi.fn()} onSettings={vi.fn()} />);
  // a new one: BTC picked, its amount and name typed (an edited one opens with its own)
  if (!editing) {
    fireEvent.click(screen.getByText('BTC', { selector: '.asset-card__code' }));
    const field = (label: string) => screen.getByText(label, { selector: 'label' }).closest('.field')?.querySelector('input') as HTMLInputElement;
    fireEvent.change(field('Amount'), { target: { value: '0.25' } });
    fireEvent.change(field('Name'), { target: { value: 'BTC amount' } });
  }
  /** what was saved: the holding of id `id` */
  const saved = (id?: string) => {
    const change = changeUserData.mock.calls[0][0] as (now: UserData) => UserData;
    const after = change(userData).assets;
    return id ? after.find((a) => a.id === id) : after[0];
  };
  return { saved };
}

const pick = () => screen.getByRole('button', { name: /^Group:/ });
const options = () => [...screen.getByRole('listbox', { name: 'Group' }).querySelectorAll('button')]
  .map((b) => b.querySelector('.group-opt__name')?.textContent);

describe('the Group field', () => {
  it('lists New group… first, then Cash / Manual, the sources on now, and the user\'s own groups', async () => {
    open(null, [safe]);
    await settled();
    expect(pick()).toHaveTextContent('Cash / Manual');
    fireEvent.click(pick());
    expect(options()).toEqual(['New group…', 'Cash / Manual', 'Binance', 'Safe at home']);
  });

  it('saves the source chosen', async () => {
    const { saved } = open(null, []);
    await settled();
    fireEvent.click(pick());
    fireEvent.click(screen.getByRole('option', { name: 'Binance' }));
    expect(pick()).toHaveTextContent('Binance');
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    expect(saved()).toMatchObject({ currency: 'BTC', group: 'binance' });
  });

  it('turns into a field for a new group\'s name, and back to the list with the choice kept when emptied', async () => {
    const { saved } = open(null, []);
    await settled();
    fireEvent.click(pick());
    fireEvent.click(screen.getByRole('option', { name: 'Binance' }));
    fireEvent.click(pick());
    fireEvent.click(screen.getByRole('button', { name: 'New group…' }));
    const name = screen.getByRole('textbox', { name: 'New group name' });
    fireEvent.change(name, { target: { value: 'P' } });
    fireEvent.change(name, { target: { value: '' } });
    expect(pick()).toHaveTextContent('Binance');
    fireEvent.click(pick());
    fireEvent.click(screen.getByRole('button', { name: 'New group…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New group name' }), { target: { value: ' Pension  fund ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    expect(saved()).toMatchObject({ group: 'own:Pension fund' });
  });

  it('takes a group of that name when there is one', async () => {
    const { saved } = open(null, [safe]);
    await settled();
    fireEvent.click(pick());
    fireEvent.click(screen.getByRole('button', { name: 'New group…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New group name' }), { target: { value: 'safe at HOME' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    expect(saved()).toMatchObject({ group: 'own:Safe at home' });
  });

  it('says a name too long, and saves nothing', async () => {
    const { saved } = open(null, []);
    await settled();
    fireEvent.click(pick());
    fireEvent.click(screen.getByRole('button', { name: 'New group…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New group name' }), { target: { value: 'x'.repeat(41) } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Keep it to 40 characters.');
    expect(() => saved()).toThrow();
  });

  it('keeps an edited balance\'s group: one chosen back to Cash / Manual is none', async () => {
    const edited = typed('binance');
    const { saved } = open(edited, [edited]);
    await settled();
    expect(pick()).toHaveTextContent('Binance');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved('t1')).toMatchObject({ amount: '1500', group: 'binance' });
  });

  it('keeps the group of a source switched off (shown in Cash / Manual until it is on again)', async () => {
    const edited = typed('okx');
    const { saved } = open(edited, [edited]);
    await settled();
    expect(pick()).toHaveTextContent('Cash / Manual');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved('t1')).toMatchObject({ group: 'okx' });
  });

  it('takes a balance out of a group, chosen Cash / Manual', async () => {
    const edited = typed('binance');
    const { saved } = open(edited, [edited]);
    await settled();
    fireEvent.click(pick());
    fireEvent.click(screen.getByRole('option', { name: 'Cash / Manual' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved('t1')?.group).toBeUndefined();
  });

  it('lists no MetaMask or address, and takes neither\'s name for a new group', async () => {
    const { saved } = open(null, [], true);
    await settled();
    fireEvent.click(pick());
    expect(options()).toEqual(['New group…', 'Cash / Manual', 'Binance']);
    fireEvent.click(screen.getByRole('button', { name: 'New group…' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'New group name' }), { target: { value: 'main' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add asset' }));
    expect(screen.getByRole('alert')).toHaveTextContent('MetaMask and addresses list only what they hold');
    expect(() => saved()).toThrow();
  });

  it('takes an edited balance out of MetaMask\'s or an address\'s group it was put in before', async () => {
    const edited = typed('metamask');
    const { saved } = open(edited, [edited], true);
    await settled();
    expect(pick()).toHaveTextContent('Cash / Manual');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved('t1')?.group).toBeUndefined();
  });

  it('opens and saves a balance whose stored group isn\'t text, in Cash / Manual', async () => {
    const edited = Object.assign(typed(), { group: 5 });
    const { saved } = open(edited, [edited]);
    await settled();
    expect(pick()).toHaveTextContent('Cash / Manual');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(saved('t1')?.group).toBeUndefined();
  });
});
