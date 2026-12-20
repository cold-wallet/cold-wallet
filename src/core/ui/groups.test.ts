import { describe, expect, it } from 'vitest';
import AssetDTO, { AssetType } from '../domain/AssetDTO';
import { UserSettings } from '../domain/UserData';
import { groupNamed, groupSources, ownGroups } from './groups';

const typed = (id: string, group?: string) => Object.assign(new AssetDTO(id, 'USD', '5', 'Cash', 2, AssetType.fiat), group ? { group } : {});
const A = '0x00000000000000000000000000000000000000ab';

describe('the sources a balance typed in can be put in', () => {
  it('are those on now: integrations switched on, MetaMask while on, the addresses (holding nothing too), each once', () => {
    const settings = Object.assign(new UserSettings(), {
      binanceIntegrationEnabled: true, okxIntegrationEnabled: false,
      integrations: { kraken: { enabled: true, apiKey: 'k', apiSecret: 's' }, bybit: { enabled: false, apiKey: 'k', apiSecret: 's' } },
      addresses: [{ network: 'evm', address: A, addedAt: 1, name: 'Main' }],
    });
    const binanceHeld = new AssetDTO('binance_BTC', 'BTC', '1', 'BTC', 8, AssetType.crypto, true);
    expect(groupSources(settings, true, [binanceHeld, typed('t1')]).map((s) => [s.key, s.label])).toEqual([
      ['binance', 'Binance'], ['ccxt:kraken', 'Kraken'], ['metamask', 'MetaMask'], [`address:${A}`, 'Main'],
    ]);
    expect(groupSources(settings, false, []).map((s) => s.key)).not.toContain('metamask');
  });
  it('are also those a balance comes from with no setting for it (the demo\'s)', () => {
    const okxHeld = new AssetDTO('okx_BTC', 'BTC', '1', 'BTC', 8, AssetType.crypto, false, false, true);
    expect(groupSources(new UserSettings(), false, [okxHeld]).map((s) => s.key)).toEqual(['okx']);
  });
});

describe('the groups of the user\'s own', () => {
  it('are those a balance typed in is in, each once, by name; one emptied is gone', () => {
    const own = ownGroups([typed('1', 'own:Safe'), typed('2', 'own:Pension'), typed('3', 'own:Safe'), typed('4', 'binance'), typed('5')]);
    expect(own.map((s) => s.label)).toEqual(['Pension', 'Safe']);
    expect(ownGroups([typed('5')])).toEqual([]);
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
