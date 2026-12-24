import { describe, expect, it } from 'vitest';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { UserSettings } from '../domain/UserData';
import { groupNamed, groupSources, isWalletGroup, isWalletName, ownGroups } from './groups';

const typed = (id: string, group?: string) => Object.assign(new AssetDTO(id, 'USD', '5', 'Cash', 2, AssetType.fiat), group ? { group } : {});
const A = '0x00000000000000000000000000000000000000ab';

describe('the sources a balance typed in can be put in', () => {
  it('are the integrations switched on, each once; not MetaMask or the addresses', () => {
    const settings = Object.assign(new UserSettings(), {
      binanceIntegrationEnabled: true, okxIntegrationEnabled: false,
      integrations: { kraken: { enabled: true, apiKey: 'k', apiSecret: 's' }, bybit: { enabled: false, apiKey: 'k', apiSecret: 's' } },
      addresses: [{ network: 'evm', address: A, addedAt: 1, name: 'Main' }],
    });
    const binanceHeld = new AssetDTO('binance_BTC', 'BTC', '1', 'BTC', 8, AssetType.crypto, true);
    const metaMaskHeld = Object.assign(new AssetDTO('metamask ETH', 'ETH', '1', 'ETH', 8, AssetType.crypto), { address: A, isMetaMaskAsset: true });
    const addressHeld = Object.assign(new AssetDTO('address ETH', 'ETH', '1', 'ETH', 8, AssetType.crypto), { address: A });
    expect(groupSources(settings, [binanceHeld, metaMaskHeld, addressHeld, typed('t1')]).map((s) => [s.key, s.label])).toEqual([
      ['binance', 'Binance'], ['ccxt:kraken', 'Kraken'],
    ]);
  });
  it('are also those a balance comes from with no setting for it (the demo\'s)', () => {
    const okxHeld = new AssetDTO('okx_BTC', 'BTC', '1', 'BTC', 8, AssetType.crypto, false, false, true);
    expect(groupSources(new UserSettings(), [okxHeld]).map((s) => s.key)).toEqual(['okx']);
  });
});

describe('the groups of the user\'s own', () => {
  it('are those a balance typed in is in, each once, by name; one emptied is gone', () => {
    const own = ownGroups([typed('1', 'own:Safe'), typed('2', 'own:Pension'), typed('3', 'own:Safe'), typed('4', 'binance'), typed('5')]);
    expect(own.map((s) => s.label)).toEqual(['Pension', 'Safe']);
    expect(ownGroups([typed('5')])).toEqual([]);
    expect(ownGroups([Object.assign(typed('6'), { group: 5 })])).toEqual([]);
  });
});

describe('a group named in the window', () => {
  const sources = [{ key: 'binance', label: 'Binance', mark: 'B', tint: '', icon: null }];
  const own = [{ key: 'own:Safe at home', label: 'Safe at home', mark: 'S', tint: '', icon: null }];
  it('is the one of that name, whatever its case and spaces, or a new one of the user\'s', () => {
    expect(groupNamed('  safe  AT home ', sources, own, 'Cash / Manual')).toBe('own:Safe at home');
    expect(groupNamed('BINANCE', sources, own, 'Cash / Manual')).toBe('binance');
    expect(groupNamed('cash / manual', sources, own, 'Cash / Manual')).toBeUndefined();
    expect(groupNamed(' Pension  fund ', sources, own, 'Cash / Manual')).toBe('own:Pension fund');
  });
});

describe('MetaMask and the addresses', () => {
  it('are no group of a balance typed in', () => {
    expect(isWalletGroup('metamask')).toBe(true);
    expect(isWalletGroup('wallet:io.rabby')).toBe(true);
    expect(isWalletGroup('wallet:')).toBe(false);
    expect(isWalletGroup(`address:${A}`)).toBe(true);
    expect(isWalletGroup('binance')).toBe(false);
    expect(isWalletGroup('own:Safe')).toBe(false);
  });
  it('give no name to a group of the user\'s: MetaMask, another connected wallet, an address\'s name, or the address', () => {
    const settings = Object.assign(new UserSettings(), { addresses: [{ network: 'evm', address: A, addedAt: 1, name: 'Main' }], browserWallets: { 'wallet:io.rabby': { name: 'Rabby Wallet', since: 1 } } });
    expect(isWalletName(' metamask ', settings)).toBe(true);
    expect(isWalletName('rabby  wallet', settings)).toBe(true);
    expect(isWalletName('MAIN', settings)).toBe(true);
    expect(isWalletName(A.toUpperCase(), settings)).toBe(true);
    expect(isWalletName('Pension', settings)).toBe(false);
    expect(isWalletName('Main', null)).toBe(false);
  });
});
