import { afterBatch, balancesOf, isAddress, nextScan, readScanStates, scanProgress, uniqueAddresses, wasSearched, withoutAddress } from './scanQueue';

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

describe('the address searched next', () => {
  it('one half done lately first, from where it was', () => {
    const states = { [B]: { index: 300, completedAt: 0, updatedAt: NOW - 1_000 } };
    expect(nextScan(states, [A, B], 1000, NOW, REST)).toEqual({ address: B, index: 300 });
  });

  it('a half-done search too old, or past the end of the list, starts over', () => {
    expect(nextScan({ [A]: { index: 300, completedAt: 0, updatedAt: NOW - REST } }, [A], 1000, NOW, REST)).toEqual({ address: A, index: 0 });
    expect(nextScan({ [A]: { index: 1200, completedAt: 0, updatedAt: NOW } }, [A], 1000, NOW, REST)).toEqual({ address: A, index: 0 });
  });

  it('then the first that doesn\'t rest; none while they all do', () => {
    const doneA = { [A]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000, searched: true } };
    expect(nextScan(doneA, [A, B], 1000, NOW, REST)).toEqual({ address: B, index: 0 });
    const both = { ...doneA, [B]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000 } };
    expect(nextScan(both, [A, B], 1000, NOW, REST)).toBeNull();
    expect(nextScan(both, [A, B], 1000, NOW + REST, REST)).toEqual({ address: A, index: 0 });
  });

  it('the same address in another case is the same search', () => {
    const states = { [A]: { index: 0, completedAt: NOW, updatedAt: NOW } };
    expect(nextScan(states, [A.toUpperCase()], 1000, NOW, REST)).toBeNull();
  });

  it('the popular tokens of every address before the rest of any: one past them waits for a new one\'s', () => {
    const states = { [A]: { index: 600, completedAt: 0, updatedAt: NOW - 1_000 } };
    // A is past its 300 popular tokens: B, not started, has its popular ones searched first
    expect(nextScan(states, [A, B], 1000, NOW, REST, 300)).toEqual({ address: B, index: 0 });
    // B in its popular ones goes on with them
    const bStarted = { ...states, [B]: { index: 150, completedAt: 0, updatedAt: NOW - 1_000 } };
    expect(nextScan(bStarted, [A, B], 1000, NOW, REST, 300)).toEqual({ address: B, index: 150 });
    // past them both: the first half done goes on
    const both = { ...states, [B]: { index: 300, completedAt: 0, updatedAt: NOW - 1_000 } };
    expect(nextScan(both, [A, B], 1000, NOW, REST, 300)).toEqual({ address: A, index: 600 });
  });

  it('an address whose rest is over has its popular tokens searched before another\'s rest', () => {
    const states = {
      [A]: { index: 600, completedAt: 0, updatedAt: NOW - 1_000 },
      [B]: { index: 0, completedAt: NOW - REST, updatedAt: NOW - REST, searched: true },
    };
    expect(nextScan(states, [A, B], 1000, NOW, REST, 300)).toEqual({ address: B, index: 0 });
  });
});

describe('how far the search is', () => {
  it('over all the addresses: one resting counts as searched, one half done as far as it is', () => {
    const states = {
      [A]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000, searched: true },
      [B]: { index: 250, completedAt: 0, updatedAt: NOW - 1_000 },
    };
    expect(scanProgress(states, [A, B], 1000, NOW, REST)).toEqual({ done: 1250, total: 2000 });
  });

  it('none while they all rest, or before the tokens are known', () => {
    const resting = { [A]: { index: 0, completedAt: NOW - 60_000, updatedAt: NOW - 60_000 } };
    expect(scanProgress(resting, [A], 1000, NOW, REST)).toBeNull();
    expect(scanProgress({}, [A], 0, NOW, REST)).toBeNull();
    expect(scanProgress({}, [], 1000, NOW, REST)).toBeNull();
  });
});

describe('after a batch', () => {
  it('moves the address on, and keeps that it was searched before', () => {
    const states = { [A]: { index: 0, completedAt: NOW - REST, updatedAt: NOW - REST, searched: true } };
    expect(afterBatch(states, A, 300, false, NOW)[A]).toEqual({ index: 300, completedAt: 0, updatedAt: NOW, searched: true });
  });

  it('at the end of the list: searched, resting from now; the others stay as they were', () => {
    const other = { index: 5, completedAt: 0, updatedAt: 1 };
    expect(afterBatch({ [B]: other }, A, 1000, true, NOW)).toEqual({
      [A]: { index: 0, completedAt: NOW, updatedAt: NOW, searched: true },
      [B]: other,
    });
    expect(wasSearched(afterBatch({}, A, 1000, true, NOW)[A])).toBe(true);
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
