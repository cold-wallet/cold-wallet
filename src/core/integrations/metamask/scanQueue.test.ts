import { afterBatch, afterCatchUp, askedProgress, askPopular, balancesOf, behindAfter, behindOf, tokenId, tokenPlaces, isAddress, nextScan, popularGrew, readScanStates, scanOf, scanProgress, searchAllAgain, uniqueAddresses, wasSearched, withoutAddress } from './scanQueue';

const A = '0x00000000000000000000000000000000000000a1';
// a list of `length` tokens named by number, the first 1200 the popular ones; `removed` tokens of the
// tail taken out of it since, before the others: token n of the tail is at place n - removed
const id = (n: number) => `token ${n}`;
const placesOf = (length: number, removed = 0) => ({
  at: (i: number) => (i >= 0 && i < length ? id(i < 1200 ? i : i + removed) : undefined),
  find: (t: string) => {
    if (!t.startsWith('token ')) return -1;
    const n = Number(t.slice(6));
    return n < 1200 ? n : n - removed;
  },
});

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

  it('a tail place kept in a list that changed since is found again by its token', () => {
    // the list now has 40 tokens fewer before the one the tail was left at
    const left = { [A]: { index: 1200, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 5000, tailToken: id(5000) } };
    const shifted = placesOf(18_000, 40);
    expect(nextScan(left, [A], 18_000, NOW, REST, 1200, DAY, shifted)).toEqual({ address: A, index: 4960, until: 18_000 });
    expect(scanProgress(left, [A], 18_000, NOW, REST, DAY, 1200, shifted)).toEqual({ done: 4960, total: 18_000 });
    // the same list: where it was
    expect(nextScan(left, [A], 18_000, NOW, REST, 1200, DAY, placesOf(18_000))).toEqual({ address: A, index: 5000, until: 18_000 });
  });

  it('a tail place whose token is gone from the list (or is a popular one now) stays where it was', () => {
    const left = { [A]: { index: 1200, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 5000, tailToken: 'gone' } };
    expect(nextScan(left, [A], 18_000, NOW, REST, 1200, DAY, placesOf(18_000))).toEqual({ address: A, index: 5000, until: 18_000 });
    const nowPopular = { [A]: { ...left[A], tailToken: id(100) } };
    expect(nextScan(nowPopular, [A], 18_000, NOW, REST, 1200, DAY, placesOf(18_000))).toEqual({ address: A, index: 5000, until: 18_000 });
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

  it('keeps the token at the tail\'s place, found again in a list that changed', () => {
    const states = { [A]: { index: 1200, completedAt: 0, updatedAt: NOW - 1_000, tailIndex: 5000, tailToken: id(5000) } };
    expect(afterBatch(states, A, 1500, false, NOW, false, placesOf(18_000), 1200)[A]).toMatchObject({ tailIndex: 5000, tailToken: id(5000) });
    const shifted = placesOf(18_000, 40);
    expect(afterBatch(states, A, 1500, false, NOW, false, shifted, 1200)[A]).toMatchObject({ tailIndex: 4960, tailToken: id(5000) });
    expect(afterBatch(states, A, 5300, false, NOW, false, placesOf(18_000), 1200)[A]).toMatchObject({ tailIndex: 5300, tailToken: id(5300) });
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
    expect(afterBatch(states, A, 300, false, NOW, true, undefined, 300, 0)[A])
      .toEqual({ index: 0, completedAt: NOW - REST * 3, popularAt: NOW, updatedAt: NOW, searched: true });
  });
});

describe('the popular tokens asked for (a click on refresh)', () => {
  const MIN = 60_000;
  const next = (states: Parameters<typeof nextScan>[0], addresses = [A, B], now = NOW) => nextScan(states, addresses, 18_000, now, REST, 1200, DAY);
  const rested = (ago: number) => ({ index: 0, completedAt: NOW - ago, popularAt: NOW - ago, updatedAt: NOW - ago, searched: true });

  it('are searched though the address rests, only they, and it rests again after', () => {
    let states = askPopular({ [A]: rested(5 * MIN), [B]: rested(5 * MIN) }, [B], NOW, MIN);
    for (const index of [0, 300, 600, 900]) {
      expect(next(states)).toEqual({ address: B, index, until: 1200 });
      expect(askedProgress(states, [A, B], 18_000, NOW, REST, 1200)).toEqual({ done: index, total: 1200 });
      states = afterBatch(states, B, index + 300, false, NOW, index === 900, undefined, 1200, index);
    }
    expect(next(states)).toBeNull();
    expect(askedProgress(states, [A, B], 18_000, NOW, REST, 1200)).toBeNull();
    expect(states[B].completedAt).toBe(NOW - 5 * MIN); // all the tokens are still due when they were
  });

  it('come before a long tail being searched, which then goes on from where it was', () => {
    const tail = { [A]: { index: 6000, completedAt: 0, popularAt: NOW - 5 * MIN, updatedAt: NOW - 1_000, tailIndex: 6000 } };
    let states = askPopular(tail, [A], NOW, MIN);
    for (const index of [0, 300, 600, 900]) {
      expect(next(states, [A])).toEqual({ address: A, index, until: 18_000 });
      states = afterBatch(states, A, index + 300, false, NOW, false, undefined, 1200, index);
    }
    expect(next(states, [A])).toEqual({ address: A, index: 6000, until: 18_000 });
    expect(states[A].popularAt).toBe(NOW);
  });

  it('a batch of the long tail on its way as they were asked for, be it the last, leaves them asked for', () => {
    const states = askPopular({ [A]: { index: 17_900, completedAt: 0, popularAt: NOW - 5 * MIN, updatedAt: NOW } }, [A], NOW, MIN);
    expect(next(afterBatch(states, A, 18_000, true, NOW, true, undefined, 1200, 17_900), [A])).toEqual({ address: A, index: 0, until: 1200 });
  });

  it('are searched though all the tokens just were: the popular ones came first, minutes ago', () => {
    const tail = { [A]: { index: 17_900, completedAt: 0, popularAt: NOW - 2 * MIN, updatedAt: NOW, tailIndex: 17_900 } };
    const done = afterBatch(tail, A, 18_000, true, NOW, true, undefined, 1200, 17_900);
    expect(askPopular(done, [A], NOW + 1_000, MIN)[A].asked).toBe(true);
  });

  it('left half done on an earlier visit, they start over, gone on since or not; a batch of those on its way is let go', () => {
    const half = { [A]: { index: 600, popularFrom: NOW - 20 * MIN, completedAt: 0, updatedAt: NOW - 20 * MIN } };
    const goneOn = afterBatch(half, A, 900, false, NOW, false, undefined, 1200, 600);
    for (const states of [half, goneOn]) expect(next(askPopular(states, [A], NOW + 1_000, MIN), [A])?.index).toBe(0);
    const asked = askPopular(goneOn, [A], NOW + 1_000, MIN);
    expect(afterBatch(asked, A, 1200, false, NOW + 2_000, false, undefined, 1200, 900)).toBe(asked);
    // ended before the click: as old as their start
    const ended = afterBatch(goneOn, A, 1200, false, NOW, false, undefined, 1200, 900);
    expect(askPopular(ended, [A], NOW + 1_000, MIN)[A].asked).toBe(true);
  });

  it('begun a moment ago, they go on', () => {
    const states = { [A]: { index: 600, popularFrom: NOW - 5_000, completedAt: 0, updatedAt: NOW } };
    expect(next(askPopular(states, [A], NOW, MIN), [A])?.index).toBe(600);
  });

  it('at most once a minute for each address, and not again while they wait', () => {
    const lately = { [A]: rested(30_000) };
    expect(askPopular(lately, [A], NOW, MIN)).toBe(lately);
    expect(askPopular(lately, [A], NOW + 30_000, MIN)[A].asked).toBe(true);
    const waiting = askPopular({ [A]: rested(5 * MIN) }, [A], NOW, MIN);
    expect(askPopular(waiting, [A], NOW + 5 * MIN, MIN)).toBe(waiting);
  });

  it('the clock set back doesn\'t keep them from being asked for, nor from ending', () => {
    const ahead = askPopular({ [A]: rested(-DAY) }, [A], NOW, MIN);
    expect(ahead[A].asked).toBe(true);
    let states = ahead;
    for (const index of [0, 300, 600, 900]) states = afterBatch(states, A, index + 300, false, NOW, index === 900, undefined, 1200, index);
    expect(next(states, [A])).toBeNull();
  });

  it('an address never searched is left to its first search, which begins with them', () => {
    const none = {};
    expect(askPopular(none, [A], NOW, MIN)).toBe(none);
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

describe('the places of the tokens of a list', () => {
  const t = (n: number) => ({ chainId: 1, token: '0x' + n.toString(16).padStart(40, '0'), symbol: 'T' + n });
  it('gives the token at a place and the place of a token, by chain and contract', () => {
    const places = tokenPlaces([{ chainId: 1, symbol: 'ETH' }, t(1), { ...t(2), token: t(2).token.toUpperCase().replace('0X', '0x') }]);
    expect(places.at(1)).toBe(tokenId(t(1)));
    expect(places.at(3)).toBeUndefined();
    expect(places.find(tokenId(t(2)))).toBe(2);
    expect(places.find(tokenId({ chainId: 1, symbol: 'ETH' }))).toBe(0);
    expect(places.find(tokenId({ ...t(1), chainId: 137 }))).toBe(-1);
  });
});

describe('Binance\'s coins coming while a search goes on', () => {
  const t = (n: number) => ({ chainId: 1, token: '0x' + n.toString(16).padStart(40, '0'), symbol: 'T' + n });
  const eth = { chainId: 1, symbol: 'ETH' };
  // without Binance's coins only the first two are popular; with them, T3 and T5 move up among them
  const before = [eth, t(1), t(2), t(3), t(4), t(5)];
  const after = [eth, t(1), t(3), t(5), t(2), t(4)];
  /** searches one token a batch, from `states`, until the address's whole search is done (or `stop` tokens);
   *  the tokens searched */
  const run = (states: ReturnType<typeof readScanStates>, list: typeof before, popular: number, stop = 99) => {
    const places = tokenPlaces(list);
    const searched: string[] = [];
    for (let i = 0; i < stop; i++) {
      const next = nextScan(states, [A], list.length, NOW, REST, popular, DAY, places);
      if (!next) break;
      searched.push(tokenId(list[next.index]));
      const index = next.index + 1;
      const complete = index >= list.length;
      states = afterBatch(states, A, index, complete, NOW, complete || index >= next.until, places, popular, next.index);
      if (complete) break;
    }
    return { states, searched };
  };

  it('a search past the popular tokens goes back to those that moved up among them: none is passed by', () => {
    const half = run({}, before, 2, 3);   // ETH, T1, T2: T3 is next
    expect(half.searched).toEqual([eth, t(1), t(2)].map(tokenId));
    const rest = run(popularGrew(half.states, [A], 2), after, 4);
    expect(new Set([...half.searched, ...rest.searched])).toEqual(new Set(after.map(tokenId)));
    expect(wasSearched(scanOf(rest.states, A))).toBe(true);
  });

  it('one still among the first popular tokens, or not begun, is left as it is', () => {
    const half = run({}, before, 2, 1);
    expect(popularGrew(half.states, [A, B], 2)).toBe(half.states);
  });
});

describe('a network the search goes on without', () => {
  const DAY = 24 * REST * 2;
  const places = placesOf(10_000);
  const behind = (scan: object | undefined, now = NOW, at = places) => behindOf(scan as never, 10_000, now, REST, 1200, DAY, at);
  /** a batch of a whole search from `from` to `to`, with networks refusing at these places */
  const batch = (states: object, from: number, to: number, refused: [number, number][] = [], now = NOW) =>
    afterBatch(states as never, A, to, to >= 10_000, now, to >= 10_000, places, 1200, from,
      behindAfter(behind(scanOf(states as never, A), now), new Map(refused), places));

  it('is behind from the first place it refused, up to where the search has got; kept in the saved search', () => {
    let states = batch({}, 0, 300, [[250, 40]]);
    expect(behind(states[A])).toEqual([{ chainId: 250, at: 40, end: 300, whole: false }]);
    states = batch(JSON.parse(JSON.stringify(states)), 300, 1500);
    expect(behind(states[A])).toEqual([{ chainId: 250, at: 40, end: 1500, whole: false }]);
    // caught up on with the search still going on: the search asks that network itself from there on
    states = afterCatchUp(states, A, 250, 700, places);
    expect(behind(states[A])).toEqual([{ chainId: 250, at: 700, end: 1500, whole: false }]);
    states = afterCatchUp(states, A, 250, null, places);
    expect(behind(states[A])).toEqual([]);
    expect(states[A].behind).toBeUndefined();
    expect(wasSearched(states[A])).toBe(false);
  });

  it('a search that ended without a network is whole once it is caught up on, not before', () => {
    let states = batch(batch({}, 0, 5000, [[250, 40], [1, 3000]]), 5000, 10_000);
    expect(nextScan(states, [A], 10_000, NOW, REST, 1200, DAY, places)).toBeNull(); // (it rests: the others were read)
    expect(wasSearched(states[A])).toBe(false);
    expect(behind(states[A])).toEqual([{ chainId: 1, at: 3000, end: 10_000, whole: true }, { chainId: 250, at: 40, end: 10_000, whole: true }]);
    states = afterCatchUp(states, A, 1, null, places);
    expect(wasSearched(states[A])).toBe(false);
    // a search of the popular tokens alone meanwhile doesn't make it whole either
    states = afterBatch(states, A, 1200, false, NOW + REST, true, places, 1200, 0, behindAfter(behind(states[A], NOW + REST), new Map(), places));
    expect(wasSearched(states[A])).toBe(false);
    expect(behind(states[A])).toEqual([{ chainId: 250, at: 40, end: 10_000, whole: true }]);
    states = afterCatchUp(states, A, 250, null, places);
    expect(wasSearched(states[A])).toBe(true);
  });

  it('a new search of all the tokens takes over what the last one missed, and is whole only when it ends', () => {
    const old = batch({}, 0, 10_000, [[250, 40]]);
    expect(behind(old[A], NOW + DAY)).toEqual([]);
    const states = batch(old, 0, 300, [], NOW + DAY);
    expect(states[A].behind).toBeUndefined();
    expect(wasSearched(states[A])).toBe(false);
    expect(wasSearched(batch(states, 300, 10_000, [], NOW + DAY)[A])).toBe(true);
  });

  it('refusing only popular tokens searched again: behind to their end, and the address stays searched', () => {
    const done = batch({}, 0, 10_000);
    const again = afterBatch(done, A, 1200, false, NOW + REST, true, places, 1200, 0, behindAfter([], new Map([[250, 40]]), places));
    expect(behind(again[A], NOW + REST)).toEqual([{ chainId: 250, at: 40, end: 1200, whole: false }]);
    expect(wasSearched(again[A])).toBe(true);
  });

  it('its place is found again when the list changed; a search started over forgets it', () => {
    const states = batch(batch({}, 0, 5000, [[1, 3000]]), 5000, 10_000);
    expect(behind(states[A], NOW, placesOf(9_990, 10))).toMatchObject([{ chainId: 1, at: 2990 }]);
    const over = searchAllAgain(states, [A]);
    expect(behind(over[A])).toEqual([]);
    expect(afterCatchUp(over, A, 1, null, places)).toBe(over);
  });
});
