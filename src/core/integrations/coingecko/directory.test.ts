import { makeDirectory, MarketCaps, remakeDirectory, restFits } from './directory';

const coin = (id: string, symbol: string, platforms?: { [p: string]: string }) => ({ id, symbol, name: id, ...(platforms ? { platforms } : {}) });
const addr = (n: number) => `0x${n.toString(16).padStart(40, '0')}`;
// as CoinGecko lists them: impostors first, a canonical coin under a symbol of its own (RNDR), a coin with no symbol
const list = [
  coin('big-pump', 'pump', { ethereum: addr(1), 'polygon-pos': addr(2), solana: 'x' }),
  coin('the-ticker-is-eth', 'eth', { ethereum: addr(3) }),
  coin('pump-fun', 'pump', { solana: 'pump' }),
  coin('ethereum', 'eth'),
  coin('rndr-impostor', 'rndr', { 'binance-smart-chain': addr(4) }),
  coin('render-token', 'render', { ethereum: addr(5) }),
  coin('weth', 'weth', { ethereum: addr(6) }),
  coin('polygon-weth', 'weth', { 'polygon-pos': addr(7) }),
  coin('ape-3', 'ape', { base: addr(8) }),
  coin('apecoin', 'ape', { ethereum: addr(9) }),
  coin('only-one', 'one', { ethereum: addr(10) }),
  { id: 'no-symbol', name: 'x' } as never,
];

describe('the coin directory', () => {
  it('each symbol\'s coin the one worth the most, the canonical ones over it; the coins it leaves out kept', () => {
    const made = makeDirectory(list, { 'pump-fun': 9e8, apecoin: 5e8, 'the-ticker-is-eth': 1e13 });
    expect(made.currencies.PUMP.id).toBe('pump-fun');
    expect(made.currencies.APE.id).toBe('apecoin');
    expect(made.currencies.ETH.id).toBe('ethereum');
    expect(made.currencies.RNDR.id).toBe('render-token');
    expect(made.currencies.PUMP.platforms).toEqual({ solana: 'pump' }); // (Solana's kept: it is read)
    expect(made.tokens[1].PUMP).toEqual([[addr(1), 'big-pump']]);
    // the coins left out, and each coin held whose symbol others share, in the list's order
    expect(made.rest.map((c) => (typeof c === 'string' ? `=${c}` : c.id))).toEqual([
      'big-pump', 'the-ticker-is-eth', '=pump-fun', '=ethereum', 'rndr-impostor', '=weth', 'polygon-weth', 'ape-3', '=apecoin']);
  });

  it('GRAM and TON are the same coin, renamed, whatever else goes by that name', () => {
    const made = makeDirectory([coin('gram-impostor', 'gram'), coin('the-open-network', 'gram'), coin('ton-impostor', 'ton')], { 'gram-impostor': 1e12 });
    expect([made.currencies.GRAM.id, made.currencies.TON.id]).toEqual(['the-open-network', 'the-open-network']);
  });

  it('made again with other market caps: just as it would be made of the list', () => {
    const capsSets: (MarketCaps | null)[] = [null, {}, { 'pump-fun': 9e8 }, { 'big-pump': 1, 'pump-fun': 1 }, { 'ape-3': 7, 'polygon-weth': 9e12, 'rndr-impostor': 3 },
      { apecoin: 5e8, 'pump-fun': 9e8, 'the-ticker-is-eth': 1e13 }];
    capsSets.forEach((first) => capsSets.forEach((then) => {
      expect(remakeDirectory(makeDirectory(list, first), then)).toEqual(makeDirectory(list, then));
    }));
    // (and again, from one made again)
    expect(remakeDirectory(remakeDirectory(makeDirectory(list, null), { 'pump-fun': 1 }), { 'big-pump': 2 }))
      .toEqual(makeDirectory(list, { 'big-pump': 2 }));
  });

  it('tells the coins left out of another time from those that go with the directory', () => {
    const before = makeDirectory(list, null);
    const after = makeDirectory(list, { 'pump-fun': 9e8 });
    expect(restFits(before.currencies, before.rest)).toBe(true);
    expect(restFits(after.currencies, after.rest)).toBe(true);
    expect(restFits(before.currencies, after.rest)).toBe(false);
    expect(restFits(after.currencies, before.rest)).toBe(false);
  });
});
