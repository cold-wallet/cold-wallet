import { afterBatch, listKey, balancesOf, isAddress, nextScan, readScanStates, scanProgress, searchAllAgain, uniqueAddresses, wasSearched, withoutAddress } from './scanQueue';

const A = '0x00000000000000000000000000000000000000a1';
const B = '0x00000000000000000000000000000000000000b2';
const REST = 30 * 60_000;
const NOW = 1_800_000_000_000;

describe('the saved token searches', () => {
  it('saved as one search of one address: it goes on as that address\'s', () => {
    expect(readScanStates({ sig: A, index: 600, completedAt: 0, updatedAt: NOW - 1_000 }))
      .toEqual({ [A]: { index: 600, completedAt: 0, updatedAt: NOW - 1_000, searched: false } });
  });

  it('saved as one search of several: each was searched when it was, none goes on from its place', () => {
    expect(readScanStates({ sig: `${A},${B.toUpperCase()}`, index: 600, completedAt: 0, updatedAt: NOW, searched: true }))
      .toEqual({
        [A]: { index: 0, completedAt: 0, updatedAt: NOW, searched: true },
        [B]: { index: 0, completedAt: 0, updatedAt: NOW, searched: true },
      });
  });

  it('none, or not one: nothing', () => {
    expect(readScanStates(null)).toEqual({});
    expect(readScanStates('x')).toEqual({});
    expect(readScanStates({ sig: '', index: 0, completedAt: 0, updatedAt: 0 })).toEqual({});
  });
});

const DAY = 24 * 60 * 60_000;

describe('the address searched next', () => {
  it('one half done lately first, from where it was', () => {
    const states = { [B]: { index: 300, completedAt: 0, updatedAt: NOW - 1_000 } };
    expect(nextScan(states, [A, B], 1000, NOW, REST)).toEqual({ address: B, index: 300, until: 1000 });
  });

  it('a half-done search too old, or past the end of the list, starts over', () => {
    expect(nextScan({ [A]: { index: 300, completedAt: 0, updatedAt: NOW - REST } }, [A], 1000, NOW, REST)).toEqual({ address: A, index: 0, until: 1000 });
    expect(nextScan({ [A]: { index: 1200, completedAt: 0, updatedAt: NOW } }, [A], 1000, NOW, REST)).toEqual({ address: A, index: 0, until: 1000 });
  });

  it('then the first that doesn\'t rest; none while they all do', () => {
    const doneA = { [A]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000, searched: true } };
    expect(nextScan(doneA, [A, B], 1000, NOW, REST)).toEqual({ address: B, index: 0, until: 1000 });
    const both = { ...doneA, [B]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000 } };
    expect(nextScan(both, [A, B], 1000, NOW, REST)).toBeNull();
    expect(nextScan(both, [A, B], 1000, NOW + REST, REST)).toEqual({ address: A, index: 0, until: 1000 });
  });

  it('the same address in another case is the same search', () => {
    const states = { [A]: { index: 0, completedAt: NOW, updatedAt: NOW } };
    expect(nextScan(states, [A.toUpperCase()], 1000, NOW, REST)).toBeNull();
  });

  it('the popular tokens of every address before the rest of any: one past them waits for a new one\'s', () => {
    const states = { [A]: { index: 600, completedAt: 0, updatedAt: NOW - 1_000 } };
    // A is past its 300 popular tokens: B, never searched, has its popular ones searched first
    expect(nextScan(states, [A, B], 1000, NOW, REST, 300, DAY)).toEqual({ address: B, index: 0, until: 1000 });
    // B in its popular ones goes on with them
    const bStarted = { ...states, [B]: { index: 150, completedAt: 0, updatedAt: NOW - 1_000 } };
    expect(nextScan(bStarted, [A, B], 1000, NOW, REST, 300, DAY)).toEqual({ address: B, index: 150, until: 1000 });
    // past them both: the first half done goes on
    const both = { ...states, [B]: { index: 300, completedAt: 0, updatedAt: NOW - 1_000 } };
    expect(nextScan(both, [A, B], 1000, NOW, REST, 300, DAY)).toEqual({ address: A, index: 600, until: 1000 });
  });

  it('after half an hour only the popular tokens are searched again; all of them after a day', () => {
    const searched = { [A]: { index: 0, completedAt: NOW - 60_000, popularAt: NOW - 60_000, updatedAt: NOW - 60_000, searched: true } };
    expect(nextScan(searched, [A], 1000, NOW, REST, 300, DAY)).toBeNull();
    expect(nextScan(searched, [A], 1000, NOW + REST, REST, 300, DAY)).toEqual({ address: A, index: 0, until: 300 });
    // the popular ones searched since: it rests again, half an hour from then
    const popularAgain = { [A]: { ...searched[A], popularAt: NOW + REST } };
    expect(nextScan(popularAgain, [A], 1000, NOW + REST + 60_000, REST, 300, DAY)).toBeNull();
    expect(nextScan(popularAgain, [A], 1000, NOW - 60_000 + DAY, REST, 300, DAY)).toEqual({ address: A, index: 0, until: 1000 });
  });

  it('an address whose rest is over has its popular tokens searched before another\'s rest', () => {
    const states = {
      [A]: { index: 600, completedAt: 0, updatedAt: NOW - 1_000 },
      [B]: { index: 0, completedAt: NOW - REST, updatedAt: NOW - REST, searched: true },
    };
    expect(nextScan(states, [A, B], 1000, NOW, REST, 300, DAY)).toEqual({ address: B, index: 0, until: 300 });
  });

  it('a search of all the tokens left in its long tail: the popular ones again first, then on from where it was', () => {
    // a short visit an hour ago got to 5000 of 18 000 and was closed
    const left = { [A]: { index: 5000, completedAt: NOW - 2 * DAY, popularAt: NOW - 2 * DAY, updatedAt: NOW - 2 * REST, tailIndex: 5000, searched: true } };
    expect(nextScan(left, [A], 18_000, NOW, REST, 1200, DAY)).toEqual({ address: A, index: 0, until: 18_000 });
    // the popular ones searched again: on from 5000, not from 1200
    const popularDone = { [A]: { ...left[A], index: 1200, updatedAt: NOW - 1_000 } };
    expect(nextScan(popularDone, [A], 18_000, NOW, REST, 1200, DAY)).toEqual({ address: A, index: 5000, until: 18_000 });
    // while in the popular ones it goes on with them
    const inPopular = { [A]: { ...left[A], index: 600, updatedAt: NOW - 1_000 } };
    expect(nextScan(inPopular, [A], 18_000, NOW, REST, 1200, DAY)).toEqual({ address: A, index: 600, until: 18_000 });
    // the popular ones searched lately: straight on from where the tail was
    const popularLately = { [A]: { ...left[A], popularAt: NOW - 60_000 } };
    expect(nextScan(popularLately, [A], 18_000, NOW, REST, 1200, DAY)).toEqual({ address: A, index: 5000, until: 18_000 });
  });

  it('a tail place kept in another token list (the directory changed since) is not gone on from', () => {
    const left = { [A]: { index: 1200, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 5000, tailList: 'old' } };
    expect(nextScan(left, [A], 18_000, NOW, REST, 1200, DAY, 'new')).toEqual({ address: A, index: 1200, until: 18_000 });
    expect(nextScan(left, [A], 18_000, NOW, REST, 1200, DAY, 'old')).toEqual({ address: A, index: 5000, until: 18_000 });
    expect(scanProgress(left, [A], 18_000, NOW, REST, DAY, 1200, 'new')).toEqual({ done: 1200, total: 18_000 });
  });

  it('a tail place past the end of the list (it got shorter) is not gone on from', () => {
    const left = { [A]: { index: 1200, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 20_000 } };
    expect(nextScan(left, [A], 18_000, NOW, REST, 1200, DAY)).toEqual({ address: A, index: 1200, until: 18_000 });
  });

  it('asked to search all the tokens again: every address from the start, to the end', () => {
    const states = {
      [A]: { index: 0, completedAt: NOW - 60_000, popularAt: NOW - 60_000, updatedAt: NOW - 60_000, searched: true },
      [B]: { index: 120, completedAt: NOW - 60_000, popularAt: NOW - 60_000, updatedAt: NOW - 1_000, searched: true },
    };
    const again = searchAllAgain(states, [A, B]);
    expect(nextScan(again, [A, B], 1000, NOW, REST, 300, DAY)).toEqual({ address: A, index: 0, until: 1000 });
    expect(wasSearched(again[A])).toBe(true);
    expect(again[B].index).toBe(0);
  });
});

describe('how far the search is', () => {
  it('of all the tokens, over all the addresses: one not due counts as searched, one half done as far as it is', () => {
    const states = {
      [A]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000, searched: true },
      [B]: { index: 250, completedAt: 0, updatedAt: NOW - 1_000 },
    };
    expect(scanProgress(states, [A, B], 1000, NOW, REST, DAY)).toEqual({ done: 1250, total: 2000 });
  });

  it('a search of the popular tokens alone leaves no place to count', () => {
    // a day after the last whole search; the popular ones were last searched up to 1200 of 1225
    const states = { [A]: { index: 0, completedAt: NOW - DAY, popularAt: NOW - 2 * REST, updatedAt: NOW - 2 * REST, tailIndex: 1200 } };
    expect(scanProgress(states, [A], 18_000, NOW, REST, DAY, 1225)).toEqual({ done: 0, total: 18_000 });
  });

  it('counts the long tail searched on earlier visits', () => {
    const left = { [A]: { index: 300, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 5000 } };
    expect(scanProgress(left, [A], 10_000, NOW, REST, DAY)).toEqual({ done: 5000, total: 10_000 });
  });

  it('none while only the popular tokens are searched again, while they all rest, or before the tokens are known', () => {
    const popularOnly = { [A]: { index: 100, completedAt: NOW - 2 * REST, popularAt: NOW - 2 * REST, updatedAt: NOW - 1_000 } };
    expect(scanProgress(popularOnly, [A], 1000, NOW, REST, DAY)).toBeNull();
    const resting = { [A]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000 } };
    expect(scanProgress(resting, [A], 1000, NOW, REST, DAY)).toBeNull();
    expect(scanProgress({}, [A], 0, NOW, REST)).toBeNull();
    expect(scanProgress({}, [], 1000, NOW, REST)).toBeNull();
  });
});

describe('after a batch', () => {
  it('moves the address on, and keeps when it was last searched', () => {
    const states = { [A]: { index: 0, completedAt: NOW - REST, updatedAt: NOW - REST, searched: true } };
    expect(afterBatch(states, A, 300, false, NOW)[A]).toEqual({ index: 300, completedAt: NOW - REST, updatedAt: NOW, searched: true, tailIndex: 300 });
  });

  it('at the end of the list: searched, resting from now; the others stay as they were', () => {
    const other = { index: 5, completedAt: 0, updatedAt: 1 };
    expect(afterBatch({ [B]: other }, A, 1000, true, NOW)).toEqual({
      [A]: { index: 0, completedAt: NOW, popularAt: NOW, updatedAt: NOW, searched: true },
      [B]: other,
    });
    expect(wasSearched(afterBatch({}, A, 1000, true, NOW)[A])).toBe(true);
  });

  it('a batch in another token list starts the tail\'s place over', () => {
    const states = { [A]: { index: 1200, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 5000, tailList: 'old' } };
    expect(afterBatch(states, A, 1500, false, NOW, false, 'new')[A]).toMatchObject({ tailIndex: 1500, tailList: 'new' });
    expect(afterBatch(states, A, 1500, false, NOW, false, 'old')[A]).toMatchObject({ tailIndex: 5000, tailList: 'old' });
  });

  it('keeps how far the long tail got, and forgets it at the end of the list', () => {
    const states = { [A]: { index: 1200, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 5000 } };
    expect(afterBatch(states, A, 1500, false, NOW)[A].tailIndex).toBe(5000);
    expect(afterBatch(states, A, 5300, false, NOW)[A].tailIndex).toBe(5300);
    expect(afterBatch(states, A, 18_000, true, NOW)[A].tailIndex).toBeUndefined();
    expect(searchAllAgain(states, [A])[A].tailIndex).toBeUndefined();
  });

  it('at the end of the popular tokens, when only they were searched: they rest from now', () => {
    const states = { [A]: { index: 0, completedAt: NOW - REST * 3, popularAt: NOW - REST, updatedAt: NOW - REST, searched: true } };
    expect(afterBatch(states, A, 300, false, NOW, true)[A])
      .toEqual({ index: 0, completedAt: NOW - REST * 3, popularAt: NOW, updatedAt: NOW, searched: true });
  });
});

it('the balances of one address, whatever its case', () => {
  const data = { [A.toUpperCase()]: { ETH: {} }, [B]: { USDC: {} } } as never;
  expect(Object.keys(balancesOf(data, A))).toEqual([A.toUpperCase()]);
});

it('addresses without repeats, in their order', () => {
  expect(uniqueAddresses([A, B, '0x' + A.slice(2).toUpperCase()])).toEqual([A, B]);
});

it('only addresses are searched: what an edited backup put there instead is left out', () => {
  expect(uniqueAddresses(['', 'hello', '0x123', A + '0', 'ox' + A.slice(2), A])).toEqual([A]);
  expect(isAddress(A)).toBe(true);
  expect(isAddress('0x' + 'G'.repeat(40))).toBe(false);
  expect(isAddress(undefined)).toBe(false);
});

it('what is kept under an address is taken away in any case', () => {
  expect(withoutAddress({ ['0x' + A.slice(2).toUpperCase()]: 1, [B]: 2 }, A)).toEqual({ [B]: 2 });
  expect(withoutAddress(undefined as never, A)).toEqual({});
});

describe('the key of a token list', () => {
  const t = (n: number) => ({ chainId: 1, token: '0x' + n.toString(16).padStart(40, '0'), symbol: 'T' + n });
  it('is the same for the same list, another for a token swapped or a popular count changed', () => {
    const list = [t(1), t(2), t(3)];
    expect(listKey(list, 2)).toBe(listKey([t(1), t(2), t(3)], 2));
    expect(listKey([t(1), t(4), t(3)], 2)).not.toBe(listKey(list, 2));
    expect(listKey(list, 1)).not.toBe(listKey(list, 2));
  });
});
