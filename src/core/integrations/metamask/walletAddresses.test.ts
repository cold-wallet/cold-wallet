import { UserSettings } from '../../domain/UserData';
import { addressLabel, metaMaskAddresses, trackedAddress, trackedAddresses, walletAddresses, withAddresses, withNamedAddress, withoutTrackedAddress } from './walletAddresses';

const A = '0x00000000000000000000000000000000000000aa';
const B = '0x00000000000000000000000000000000000000bb';
const MIXED_A = '0x00000000000000000000000000000000000000AA';

const settings = (more: Partial<UserSettings> = {}) => Object.assign(new UserSettings(), more);
const older = (...accounts: string[]) =>
  settings({ metaMask: { enabled: true, accounts: Object.fromEntries(accounts.map((a) => [a, {}])) } });

describe('the wallet\'s addresses', () => {
  it('are its list, and those an older wallet kept with MetaMask, each once and in lower case', () => {
    const s = older(MIXED_A, B);
    s.addresses = [{ network: 'evm', address: A, name: 'Main', addedAt: 5 }];
    expect(trackedAddresses(s)).toEqual([
      { network: 'evm', address: A, name: 'Main', addedAt: 5 },
      { network: 'evm', address: B, addedAt: 0 },
    ]);
    expect(walletAddresses(s)).toEqual([A, B]);
  });

  it('leave out what isn\'t an address (an edited backup), and a list that isn\'t one', () => {
    const s = older('0xnope', A);
    s.addresses = [{ network: 'evm', address: 'hello', addedAt: 0 }, null as never, { network: 'evm', address: MIXED_A, name: ' ', addedAt: 1 }];
    expect(trackedAddresses(s)).toEqual([{ network: 'evm', address: A, addedAt: 1 }]);
    expect(walletAddresses(settings({ addresses: 'x' as never }))).toEqual([]);
    expect(walletAddresses(null)).toEqual([]);
  });

  it('take new ones at the end, with when they came; those an older wallet kept move onto the list', () => {
    const s = withAddresses(older(A), [B, MIXED_A, 'nope'], 7);
    expect(s.addresses).toEqual([{ network: 'evm', address: A, addedAt: 0 }, { network: 'evm', address: B, addedAt: 7 }]);
    expect(s.metaMask.accounts).toEqual({});
    expect(s.metaMask.enabled).toBe(true); // (the rest of MetaMask's settings as they were)
    expect(walletAddresses(s)).toEqual([A, B]);
  });

  it('are given a name, put on the list by it if they aren\'t there; the name changed or taken away, the rest stays', () => {
    const other = { network: 'solana', address: 'SoLAddr', addedAt: 3 } as never;
    let s = withNamedAddress(settings({ addresses: [other, { network: 'evm', address: A, addedAt: 5, note: 'x' } as never] }), MIXED_A, 'Main', 9);
    s = withNamedAddress(s, B, 'Cold', 9);
    expect(s.addresses).toEqual([other, { network: 'evm', address: A, addedAt: 5, note: 'x', name: 'Main' },
      { network: 'evm', address: B, addedAt: 9, name: 'Cold' }]);
    s = withNamedAddress(s, A, null, 9);
    expect(s.addresses?.[1]).toEqual({ network: 'evm', address: A, addedAt: 5, note: 'x' });
    expect(withNamedAddress(older(A), A, 'Old one', 9).addresses).toEqual([{ network: 'evm', address: A, addedAt: 0, name: 'Old one' }]);
  });

  it('changed, leave what was kept with MetaMask that is no address (the demo\'s sample) as it is', () => {
    const s = withNamedAddress(older(A, '0xdemo0123456789'), A, 'Main', 9);
    expect(Object.keys(s.metaMask?.accounts || {})).toEqual(['0xdemo0123456789']);
    expect(walletAddresses(s)).toEqual([A]);
  });

  it('let one go, in any case, wherever it was kept', () => {
    const s = withoutTrackedAddress({ ...older(A, B), addresses: [] } as UserSettings, MIXED_A);
    expect(walletAddresses(s)).toEqual([B]);
    const none = withoutTrackedAddress(s, B);
    expect(none.addresses).toEqual([]);
    // MetaMask stays as it was: on, it goes on with the addresses it gives where it is
    expect(none.metaMask.enabled).toBe(true);
  });
});

describe('a Tron or TON address', () => {
  const TRON = 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t';
  const TON = 'UQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_p0p';
  const TON_AS_EQ = 'EQCxE6mUtQJKFnGfaROTKOt1lZbDiiX1kCixRv7Nw2Id_sDs';

  it('is put on the list with its network, a Tron one as it is written, a TON one as wallets show it', () => {
    let s = withNamedAddress(settings(), TRON, 'Tron', 4);
    s = withNamedAddress(s, TON_AS_EQ, null, 5);
    s = withNamedAddress(s, A, null, 6);
    expect(trackedAddresses(s)).toEqual([
      { network: 'tron', address: TRON, name: 'Tron', addedAt: 4 },
      { network: 'ton', address: TON, addedAt: 5 },
      { network: 'evm', address: A, addedAt: 6 },
    ]);
    expect(walletAddresses(s)).toEqual([TRON, TON, A]);
  });

  it('is on it once, however it is written; renamed, or let go, by any of its forms', () => {
    let s = withNamedAddress(settings(), TON, null, 5);
    s = withNamedAddress(s, TON_AS_EQ, 'Telegram', 9);
    expect(s.addresses).toEqual([{ network: 'ton', address: TON, addedAt: 5, name: 'Telegram' }]);
    expect(trackedAddress(trackedAddresses(s), TON_AS_EQ)?.name).toBe('Telegram');
    s = withNamedAddress(s, TRON, null, 6);
    expect(trackedAddresses(withoutTrackedAddress(s, TON_AS_EQ))).toEqual([{ network: 'tron', address: TRON, addedAt: 6 }]);
    expect(trackedAddresses(withoutTrackedAddress(s, TRON.toLowerCase()))).toEqual([{ network: 'ton', address: TON, addedAt: 5, name: 'Telegram' }]);
  });

  it('saved as another network\'s, or with a character wrong (an edited backup), is left out', () => {
    const s = settings({ addresses: [
      { network: 'evm', address: TRON, addedAt: 1 }, { network: 'tron', address: TRON.slice(0, -1) + 'u', addedAt: 2 },
      { network: 'ton', address: TON_AS_EQ, addedAt: 3 }, { network: 'ton', address: TON, addedAt: 4 },
    ] as never });
    expect(trackedAddresses(s)).toEqual([{ network: 'ton', address: TON, addedAt: 3 }]);
  });

  it('nothing is made of a text that is no address', () => {
    const s = settings();
    expect(withNamedAddress(s, 'hello', 'x', 1)).toBe(s);
  });
});

describe('an entry a newer version made', () => {
  const bitcoin = { network: 'bitcoin', address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', name: 'BTC', addedAt: 1 };
  // (another network whose addresses look the same)
  const other = { network: 'other', address: A, addedAt: 2 };
  const s = settings({ addresses: [bitcoin, { network: 'evm', address: MIXED_A, addedAt: 3, color: 'red' }, other] as never });

  it('of another network isn\'t read here, and stays as it is when the list changes', () => {
    expect(walletAddresses(s)).toEqual([A]);
    expect(withAddresses(s, [B], 7).addresses).toEqual([
      bitcoin, { network: 'evm', address: A, addedAt: 3, color: 'red' }, other, { network: 'evm', address: B, addedAt: 7 },
    ]);
    expect(withoutTrackedAddress(s, A).addresses).toEqual([bitcoin, other]);
  });
});

describe('the addresses MetaMask counts', () => {
  it('are those it gives here, while it is on', () => {
    expect([...metaMaskAddresses(true, [MIXED_A, 'nope'])]).toEqual([A]);
    expect([...metaMaskAddresses(false, [A])]).toEqual([]);
    expect([...metaMaskAddresses(true, undefined)]).toEqual([]);
  });
});

it('an address is called by its name, or shortened', () => {
  expect(addressLabel(A, 'Main')).toBe('Main');
  expect(addressLabel(A)).toBe('0x0000…00aa');
});
