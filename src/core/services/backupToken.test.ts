import { deflateSync } from 'fflate';
import { createV3With, type VaultKeys } from './KeyVault';
import { newPinKey, seal, type PinKey } from './PinVault';
import { DEFAULT_PIN_CODE, initUserDataHolder } from './UserDataService';
import { longBackupToken, readShortToken, shortBackupToken } from './backupToken';
import { fullData, MAX_DATA_BYTES, packData, unpackData } from './backupData';
import { parseBackupToken } from './userDataValidation';
import { FIXED_TOKENS } from './backupTokens.fixture';
import UserData, { UserSettings } from '../domain/UserData';
import UserDataHolder from '../domain/UserDataHolder';
import AssetDTO, { AssetType } from '../domain/AssetDTO';

const PHRASE = 'seven quiet rivers carry old maps';
const json = (v: unknown) => JSON.parse(JSON.stringify(v));

function bigWallet(): UserData {
  const s = new UserSettings();
  s.monobankIntegrationEnabled = true;
  s.monobankIntegrationToken = 'mono-token';
  s.okxIntegrationSubAccountName = 'sub';
  s.integrations = { bybit: { enabled: false, apiKey: 'k', apiSecret: 's', password: null, additionalSetting: null } };
  s.metaMask = { enabled: true, accounts: { '0xabc': {} } as never, hideSmallAssets: false };
  // the wallet's addresses: kept with it, a name and when each came too
  s.addresses = [{ network: 'evm', address: '0x00000000000000000000000000000000000000ab', name: 'Холодний', addedAt: 1700000000000 },
    { network: 'evm', address: '0x00000000000000000000000000000000000000cd', addedAt: 0 }];
  const assets = Array.from({ length: 30 }, (_, i) => new AssetDTO(
    `0f0e0d0c-0000-4000-8000-${String(i).padStart(12, '0')}`, i % 2 ? 'BTC' : 'UAH', String(i + 0.125), i % 3 ? `Сейф № ${i} 🔐` : 'BTC cold', i % 2 ? 8 : 2,
    i % 2 ? AssetType.crypto : AssetType.fiat));
  // from an integration: its flags are kept
  assets.push(new AssetDTO('kraken_SOL SPOT', 'SOL', '3', 'SOL SPOT', 8, AssetType.crypto, false, false, false, true, 'kraken'));
  return new UserData('wallet-1', s, assets, 1700000000000);
}

type Made = { name: string; holder: UserDataHolder; vault?: VaultKeys; pinKey?: PinKey; pin?: string; phrase?: string; demo?: boolean };
async function everyKind(data: unknown): Promise<Made[]> {
  const pinKey = await newPinKey('2580');
  const byPin = await createV3With(data, { pinKey });
  const byPhrase = await createV3With(data, { pinKey, phrase: { text: PHRASE, kind: 'generated' } });
  return [
    { name: 'a PIN', holder: new UserDataHolder(true, await seal(data, pinKey), false), pinKey, pin: '2580' },
    { name: 'a PIN and a data key', holder: new UserDataHolder(true, byPin.sealed, false), vault: byPin.keys, pin: '2580' },
    { name: 'a pass-phrase', holder: new UserDataHolder(true, byPhrase.sealed, false), vault: byPhrase.keys, phrase: PHRASE },
    { name: 'the demo', holder: initUserDataHolder(data as UserData, true), demo: true },
    { name: 'the demo with a PIN', holder: new UserDataHolder(true, await seal(data, pinKey), true), pinKey, pin: '2580', demo: true },
  ];
}
const make = (m: Made) => shortBackupToken(m.holder, { vault: m.vault, pinKey: m.pinKey, noPin: DEFAULT_PIN_CODE });

describe('a short backup token', () => {
  it('gives back everything the wallet holds, whatever opens it', async () => {
    const data = { ...json(bigWallet()), historyKey: 'Rk1Yx2l0sZ8bq4n7uQvT3wE5rP6aJ9dCfGhKmNoLpXs=' };
    for (const m of await everyKind({ ...data, cacheKey: 'of this device' })) {
      const token = await make(m);
      expect(token).toMatch(/^cwb1_[A-Za-z0-9]+$/);
      expect(token.length / longBackupToken(m.holder).length).toBeLessThan(0.15);
      const pasted = ' ' + token.replace(/(.{50})/g, '$1\n') + '\n';
      const r = await parseBackupToken(pasted, m.pin, m.phrase, !!m.demo);
      if (!r.ok) throw new Error(`${m.name}: ${r.error}`);
      expect(r.wallet.data).toEqual(data);
      expect(atob(m.demo && !m.pin ? '' : r.wallet.holder.encryptedData.slice(4))).not.toContain('packed');
    }
  });

  it('keeps what this version does not know, and odd data, as it is', async () => {
    const odd = { id: 'w', later: { x: [1, null, 'é'] }, settings: { laterSetting: true, monobankIntegrationEnabled: null, metaMask: null },
      assets: [{ id: 'a', currency: 'EUR', amount: 5, name: 'EUR', decimalScale: 2, type: 1, normalizedName: 'renamed by hand', note: 'n', isOkxAsset: null }] };
    expect(unpackData(packData(odd))).toEqual(fullData(odd));
    const full = fullData(odd) as typeof odd;
    expect(full).toMatchObject(odd);
    expect(full.assets[0]).toMatchObject(odd.assets[0]);
    for (const v of [null, 'x', [], { assets: null, settings: 5 }, { assets: [null, 'x', { name: 5 }] }]) {
      expect(unpackData(packData(v))).toEqual(fullData(v));
    }
  });

  it('cut or changed anywhere: damaged, told before a PIN is asked for', async () => {
    const [m] = await everyKind(json(bigWallet()));
    const token = await make(m);
    for (const bad of [
      token.slice(0, -1), token.slice(0, -2), token.slice(0, token.length / 2), 'cwb1_', 'cwb1_AA', 'cwb1_***',
      token.slice(0, 20) + (token[20] === 'A' ? 'B' : 'A') + token.slice(21), token + 'AAAA', token + token,
    ]) {
      expect(await parseBackupToken(bad)).toEqual({ ok: false, error: 'damaged' });
      expect(await parseBackupToken(bad, '2580')).toEqual({ ok: false, error: 'damaged' });
    }
    expect(await parseBackupToken(token.slice(5))).toEqual({ ok: false, error: 'not-a-backup' });
  });

  it('opens with what came along when it was copied', async () => {
    const [m] = await everyKind(json(bigWallet()));
    const token = await make(m);
    for (const pasted of [
      `"${token}"`, `«${token}»`, '`' + token + '`', `_${token}_`, `${token}.`, `<${token}>`, `Backup token: ${token}`,
      '> ' + token.replace(/(.{70})/g, '$1\n> '), '\u200B' + token + '\u2060',
      token.slice(0, 2) + '\u200B' + token.slice(2, 60) + '\u00AD' + token.slice(60),
    ]) {
      expect((await parseBackupToken(pasted, '2580')).ok).toBe(true);
    }
  });

  it('opens with the text after it, also when it was broken into lines', async () => {
    const [m] = await everyKind(json(bigWallet()));
    const token = await make(m);
    const lines = token.replace(/(.{70})/g, '$1\n> ');
    for (const after of ['\nSent from my iPhone', '\nНадіслано з iPhone', '\n15:42', ' 406 characters Done', '</code>', '\n\n' + 'and more words '.repeat(500)]) {
      expect((await parseBackupToken(token + after, '2580')).ok).toBe(true);
      expect((await parseBackupToken(`On 3 Dec Anna wrote:\n> ${lines}${after}`, '2580')).ok).toBe(true);
      expect(await parseBackupToken(token.slice(0, -3) + after)).toEqual({ ok: false, error: 'damaged' });
    }
    // which of two is meant can't be told
    expect(await parseBackupToken(`${token}\n${await make(m)}`)).toEqual({ ok: false, error: 'damaged' });
  });

  it('of a later format: says so', async () => {
    expect(await parseBackupToken('cwb2_abc')).toEqual({ ok: false, error: 'newer-version' });
  });

  it("a demo's opens in the demo only, a wallet's outside it only", async () => {
    for (const m of await everyKind(json(bigWallet()))) {
      const r = await parseBackupToken(await make(m), m.pin, m.phrase, !m.demo);
      expect(r).toEqual({ ok: false, error: m.demo ? 'demo' : 'real-in-demo' });
    }
  });

  it('is not made without the key of the wallet, or with the key of another', async () => {
    const [byPin, byDataKey] = await everyKind(json(bigWallet()));
    const others = await everyKind(json(bigWallet()));
    await expect(make({ ...byPin, pinKey: undefined })).rejects.toThrow();
    await expect(make({ ...byPin, pinKey: others[0].pinKey })).rejects.toThrow();
    await expect(make({ ...byDataKey, vault: others[1].vault })).rejects.toThrow();
  });

  it('made to unpack into more than a wallet takes: refused', () => {
    expect(() => unpackData(deflateSync(new Uint8Array(MAX_DATA_BYTES + 1)))).toThrow(/too much/);
    expect(() => unpackData(packData({ id: 'w' }).subarray(0, 5))).toThrow();
  });

  it('anything else is not one', async () => {
    expect(await readShortToken('eyJwaW4', DEFAULT_PIN_CODE)).toBeNull();
  });
});

// Tokens made once and kept: a backup must open for good, whatever changes in the code above.
describe('tokens made before', () => {
  FIXED_TOKENS.forEach(({ name, token, pin, phrase, demo }) => it(name, async () => {
    const r = await parseBackupToken(token, pin, phrase, demo);
    if (!r.ok) throw new Error(r.error);
    expect(r.wallet.data.id).toBe('fixture');
    // every field, as it was: what new wallets start with may change, these may not
    expect(r.wallet.data.settings).toEqual({
      monobankIntegrationEnabled: false, monobankIntegrationToken: null,
      binanceIntegrationEnabled: false, binanceIntegrationApiKey: null, binanceIntegrationApiSecret: null,
      okxIntegrationEnabled: true, okxIntegrationApiKey: 'example', okxIntegrationApiSecret: null,
      okxIntegrationPassPhrase: null, okxIntegrationSubAccountName: null,
      integrations: {}, metaMask: { enabled: false, accounts: {}, hideSmallAssets: true },
    });
    expect(r.wallet.data.assets.map((a) => [a.id, a.currency, a.amount, a.name, a.normalizedName, a.isOkxAsset])).toEqual([
      ['a1', 'BTC', '0.015', 'Ledger', 'BTC Ledger', false],
      ['a2', 'UAH', '2500.5', 'UAH у сейфі', 'UAH у сейфі', false],
    ]);
  }));
});
