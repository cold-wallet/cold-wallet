import { searchOrder } from './searchOrder';

const T = (n: number) => ('0x' + n.toString(16).padStart(40, '0')) as `0x${string}`;
const req = (symbol: string, chainId: number, token?: string, coinId?: string) => ({ symbol, chainId, token, coinId });

describe('the order the tokens are searched in', () => {
  it('ETH, then the top list in its order, then Binance\'s coins, then the long tail', () => {
    const { list, popular } = searchOrder([
      req('ZZZ', 1, T(1)),
      req('ENA', 1, T(2)),     // on Binance, not in the top list
      req('USDC', 1, T(3)),    // top list, 2nd
      req('ETH', 1),           // Ethereum's own coin
      req('USDT', 1, T(4)),    // top list, 1st
      req('ETH', 56, T(5)),    // ETH on BNB Chain
    ], new Set(['ENA', 'USDT', 'USDC', 'ETH']));
    expect(list.map((r) => `${r.symbol}/${r.chainId}`)).toEqual(['ETH/1', 'ETH/56', 'USDT/1', 'USDC/1', 'ENA/1', 'ZZZ/1']);
    expect(popular).toBe(5);
  });

  it('every chain\'s own coin first of all, by chain, then ETH\'s contracts', () => {
    const { list, popular } = searchOrder([
      req('USDT', 1, T(1)),
      req('ETH', 8453, T(2)),  // a contract under ETH's symbol
      req('FTM', 250),
      req('BNB', 56),
      req('ETH', 8453),
      req('ETH', 1),
    ], new Set(['USDT']));
    expect(list.map((r) => `${r.symbol}/${r.chainId}${r.token ? '*' : ''}`))
      .toEqual(['ETH/1', 'ETH/8453', 'BNB/56', 'FTM/250', 'ETH/8453*', 'USDT/1*']);
    expect(popular).toBe(6);
  });

  it('a symbol on the busiest chains first, the directory\'s coin before the ones it leaves out', () => {
    const { list } = searchOrder([
      req('USDT', 250, T(1)),
      req('USDT', 56, T(2)),
      req('USDT', 42161, T(3), 'bridged-usdt'),
      req('USDT', 42161, T(4)),
      req('USDT', 1, T(5)),
    ], new Set());
    expect(list.map((r) => `${r.chainId}${r.coinId ? '*' : ''}`)).toEqual(['1', '42161', '42161*', '56', '250']);
  });

  it('is the same whatever order the directory gave (a search\'s place in it is kept)', () => {
    const requests = [req('AAA', 1, T(3)), req('BBB', 1, T(2)), req('AAA', 1, T(1)), req('CCC', 137, T(4)), req('BBB', 10, T(5))];
    const once = searchOrder(requests, new Set(['BBB'])).list;
    const again = searchOrder([...requests].reverse(), new Set(['BBB'])).list;
    expect(again).toEqual(once);
    expect(once.map((r) => r.token)).toEqual([T(2), T(5), T(1), T(3), T(4)]);
  });

  it('leaves the requests it was given as they were', () => {
    const requests = [req('ZZZ', 1, T(1)), req('ETH', 1)];
    searchOrder(requests, new Set());
    expect(requests[0].symbol).toBe('ZZZ');
  });
});
