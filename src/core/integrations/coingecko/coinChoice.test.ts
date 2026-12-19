import { coinsBySymbol } from './coinChoice';

const coin = (id: string, symbol: string) => ({ id, symbol, name: id });

describe('which coin a symbol stands for', () => {
  const list = [coin('big-pump', 'pump'), coin('pump-fun', 'pump'), coin('another-pump', 'PUMP'), coin('only-one', 'one'),
    coin('first-tail', 'tail'), coin('second-tail', 'tail')];

  it('the one worth the most, whatever its place in the list', () => {
    const chosen = coinsBySymbol(list, new Map([['pump-fun', 1e9], ['big-pump', 1e3]]));
    expect(chosen.PUMP.id).toBe('pump-fun');
    expect(chosen.ONE.id).toBe('only-one');
  });

  it('the first of the list where none of them has a market cap known (or none came)', () => {
    expect(coinsBySymbol(list, new Map([['pump-fun', 1e9]])).TAIL.id).toBe('first-tail');
    expect(coinsBySymbol(list, new Map()).PUMP.id).toBe('big-pump');
  });

  it('one with a market cap over the first without one', () => {
    expect(coinsBySymbol(list, new Map([['second-tail', 5]])).TAIL.id).toBe('second-tail');
  });

  it('leaves out an entry with no symbol', () => {
    expect(Object.keys(coinsBySymbol([...list, { id: 'x', name: 'x' } as never], new Map()))).toEqual(['PUMP', 'ONE', 'TAIL']);
  });
});
