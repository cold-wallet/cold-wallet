import { ESPLORA, Esplora, GAP, readUtxo } from './readUtxo';
import { ChainReadError } from './readChains';
import { keyAddress, UtxoKey, utxoKeyOf } from './utxoKeys';

const XPUB = 'xpub6BosfCnifzxcFwrSzQiqu2DBVTshkCXacvNsWGYJVVhhawA7d4R5WSWGFNbi8Aw6ZRc1brxMyWMzG3DSSSSoekkudhUd9yLb6qx39T9nMdj';
const ZPUB = 'zpub6rFR7y4Q2AijBEqTUquhVz398htDFrtymD9xYYfG1m4wAcvPhXNfE3EfH1r1ADqtfSdVCToUG868RvUUkgDKf31mGDtKsAYz2oz2AGutZYs';
const BTC = 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh';

const stats = (funded: number, spent = 0, pending = 0) => ({
  chain_stats: { funded_txo_sum: funded, spent_txo_sum: spent, tx_count: funded || spent ? 1 : 0 },
  mempool_stats: { funded_txo_sum: pending, spent_txo_sum: 0, tx_count: pending ? 1 : 0 },
});
/** a server that knows these addresses' histories (the rest have none), and what it was asked */
function server(history: { [address: string]: ReturnType<typeof stats> }) {
  const asked: string[] = [];
  const get: Esplora = async (host, path) => {
    const address = path.replace('/address/', '');
    asked.push(`${host} ${address}`);
    return history[address] ?? stats(0);
  };
  return { get, asked };
}

describe('a Bitcoin or Litecoin address', () => {
  it('holds what it was paid and didn\'t spend, what isn\'t in a block yet too', async () => {
    const { get, asked } = server({ [BTC]: stats(150_000, 50_000, 7) });
    const read = await readUtxo(BTC, 'bitcoin', get);
    expect(read).toEqual({ network: 'bitcoin', missed: [], balances: [
      { network: 'bitcoin', address: BTC, symbol: 'BTC', decimals: 8, value: '100007', formatted: '0.00100007' }] });
    expect(asked).toEqual([`${ESPLORA.bitcoin[0]} ${BTC}`]);
  });

  it('is asked of the next server where the first doesn\'t answer, and that one is asked from then on', async () => {
    const asked: string[] = [];
    const get: Esplora = async (host) => {
      asked.push(host);
      if (host === ESPLORA.bitcoin[0]) throw new ChainReadError(false, 'blockstream.info didn’t answer');
      return stats(0);
    };
    await readUtxo(ZPUB, 'bitcoin', get, undefined, false);
    expect(asked.slice(0, 3)).toEqual([ESPLORA.bitcoin[0], ESPLORA.bitcoin[1], ESPLORA.bitcoin[1]]);
    expect(asked.filter((h) => h === ESPLORA.bitcoin[0])).toHaveLength(1);
  });

  it('a broken answer fails the read', async () => {
    await expect(readUtxo(BTC, 'bitcoin', async () => ({ chain_stats: {} }))).rejects.toBeInstanceOf(ChainReadError);
  });
});

describe('a wallet\'s key', () => {
  const key = utxoKeyOf(ZPUB) as UtxoKey;
  const at = (line: 0 | 1, i: number) => keyAddress(key, 'bitcoin', 'p2wpkh', line, i);

  it('is the sum of its addresses: each line asked till GAP in a row were never used', async () => {
    const { get, asked } = server({ [at(0, 0)]: stats(1000), [at(0, 2)]: stats(500, 500), [at(1, 0)]: stats(250) });
    const read = await readUtxo(ZPUB, 'bitcoin', get, undefined, false);
    expect(read.balances[0]).toMatchObject({ symbol: 'BTC', value: '1250', address: ZPUB });
    expect(read.found).toEqual({ bitcoin: { kinds: ['p2wpkh'], used: [at(0, 0), at(0, 2), at(1, 0)] } });
    // (0/0 … 0/22, then 1/0 … 1/20)
    expect(asked).toHaveLength(3 + GAP + 1 + GAP);
  });

  it('with no history: its change line isn\'t asked', async () => {
    const { get, asked } = server({});
    const read = await readUtxo(ZPUB, 'bitcoin', get, undefined, false);
    expect(read).toMatchObject({ network: 'bitcoin', found: { bitcoin: { kinds: [], used: [] } } });
    expect(read.balances[0].value).toBe('0');
    expect(asked).toHaveLength(GAP);
  });

  it('a plain xpub: each kind is tried, and once one has a history only it is asked', async () => {
    const xpub = utxoKeyOf(XPUB) as UtxoKey;
    const used = keyAddress(xpub, 'bitcoin', 'p2wpkh', 0, 0);
    const { get, asked } = server({ [used]: stats(10) });
    const read = await readUtxo(XPUB, 'bitcoin', get, undefined, false);
    expect(read.found).toEqual({ bitcoin: { kinds: ['p2wpkh'], used: [used] } });
    expect(asked).toHaveLength(GAP * 3 + (1 + GAP) + GAP);
    const again = server({ [used]: stats(10) });
    await readUtxo(XPUB, 'bitcoin', again.get, read.found, false);
    expect(again.asked).toHaveLength(1 + GAP + GAP);
  });

  it('with no history on Bitcoin is looked for on Litecoin, and is Litecoin\'s where it has one there', async () => {
    const ltc = keyAddress(key, 'litecoin', 'p2wpkh', 0, 0);
    const { get, asked } = server({ [ltc]: stats(3_00000000) });
    const read = await readUtxo(ZPUB, 'bitcoin', get);
    expect(read).toMatchObject({ network: 'litecoin', otherChecked: true,
      found: { bitcoin: { kinds: [], used: [] }, litecoin: { kinds: ['p2wpkh'], used: [ltc] } } });
    expect(read.balances.map((b) => [b.symbol, b.value])).toEqual([['BTC', '0'], ['LTC', '300000000']]);
    expect(read.balances[1]).toMatchObject({ network: 'litecoin', address: ZPUB });
    expect(asked.filter((a) => a.startsWith(ESPLORA.litecoin[0]))).toHaveLength(1 + GAP + GAP);
    // (Litecoin's on the list now: read there first, and on Bitcoin only now and then)
    const again = server({ [ltc]: stats(3_00000000) });
    const next = await readUtxo(ZPUB, 'litecoin', again.get, read.found, false);
    expect(next.network).toBe('litecoin');
    expect(again.asked.every((a) => a.startsWith(ESPLORA.litecoin[0]))).toBe(true);
  });

  it('with a history on both networks holds both coins, each read every time', async () => {
    const ltc = keyAddress(key, 'litecoin', 'p2wpkh', 0, 0);
    const history = { [at(0, 0)]: stats(1000), [ltc]: stats(2_00000000) };
    const read = await readUtxo(ZPUB, 'bitcoin', server(history).get);
    expect(read.network).toBe('bitcoin');
    expect(read.balances.map((b) => [b.symbol, b.value, b.address])).toEqual([['BTC', '1000', ZPUB], ['LTC', '200000000', ZPUB]]);
    expect(read.found).toEqual({ bitcoin: { kinds: ['p2wpkh'], used: [at(0, 0)] }, litecoin: { kinds: ['p2wpkh'], used: [ltc] } });
    // (not a time to look on the other network: Litecoin is read all the same, as it has a history there)
    const again = server(history);
    const next = await readUtxo(ZPUB, 'bitcoin', again.get, read.found, false);
    expect(next.balances.map((b) => b.symbol)).toEqual(['BTC', 'LTC']);
    expect(again.asked.some((a) => a.startsWith(ESPLORA.litecoin[0]))).toBe(true);
  });

  it('with a history on both, the other\'s server not answering: that one is missed, to be asked again', async () => {
    const ltc = keyAddress(key, 'litecoin', 'p2wpkh', 0, 0);
    const known = { bitcoin: { kinds: ['p2wpkh' as const], used: [at(0, 0)] }, litecoin: { kinds: ['p2wpkh' as const], used: [ltc] } };
    const get: Esplora = async (host, path) => {
      if (host === ESPLORA.litecoin[0]) throw new ChainReadError(false, 'litecoinspace.org didn’t answer (525)');
      return path.endsWith(at(0, 0)) ? stats(1000) : stats(0);
    };
    const read = await readUtxo(ZPUB, 'bitcoin', get, known, false);
    expect(read.balances.map((b) => b.symbol)).toEqual(['BTC']);
    expect(read.missedNetworks).toEqual(['litecoin']);
    expect(read.failure?.message).toMatch(/litecoinspace/);
    expect(read.found?.litecoin).toEqual(known.litecoin);
  });

  it('looked for on Litecoin while its server doesn\'t answer is read as Bitcoin\'s, to be looked for again', async () => {
    const get: Esplora = async (host) => {
      if (host === ESPLORA.litecoin[0]) throw new ChainReadError(false, 'litecoinspace.org didn’t answer (525)');
      return stats(0);
    };
    const read = await readUtxo(ZPUB, 'bitcoin', get);
    expect(read).toMatchObject({ network: 'bitcoin', found: { bitcoin: { kinds: [], used: [] } } });
    expect(read.missedNetworks).toBeUndefined();
    expect(read.otherChecked).toBeUndefined();
  });

  it('not looked for on Litecoin this time stays Bitcoin\'s, with nothing', async () => {
    const { get, asked } = server({ [keyAddress(key, 'litecoin', 'p2wpkh', 0, 0)]: stats(1) });
    const read = await readUtxo(ZPUB, 'bitcoin', get, undefined, false);
    expect(read).toMatchObject({ network: 'bitcoin' });
    expect(read.otherChecked).toBeUndefined();
    expect(asked.some((a) => a.startsWith(ESPLORA.litecoin[0]))).toBe(false);
  });
});
