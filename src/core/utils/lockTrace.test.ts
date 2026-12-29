// Why an open wallet was found locked, said on the lock screen of the dev site.
import { act, renderHook } from '@testing-library/react';
import type { LockReason } from '../services/storedWallet';
import useLockTrace, { ALIVE_EVERY, forgetTraceForTests } from './lockTrace';
import * as opening from './pageOpening';
import * as page from './page';

const at = (h: number, m: number, s: number) => new Date(2026, 11, 29, h, m, s);
type State = { on?: boolean, open: boolean, locked: boolean, reason?: LockReason | null };
/** the app on a page: `load` true is a page loaded anew */
function app(state: State, load = true) {
  if (load) forgetTraceForTests();
  return renderHook((s: State) => useLockTrace({ on: true, reason: null, ...s }), { initialProps: state });
}
const LOCKED: State = { open: false, locked: true }, OPEN: State = { open: true, locked: false };
const how = (o: Partial<opening.Opening>) => vi.spyOn(opening, 'pageOpening').mockReturnValue({ how: 'reload', discarded: false, hidden: false, ...o });

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers({ now: at(21, 30, 0) });
  how({ how: 'navigate' });
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

it('a page that just ended with the wallet open: said so, with when it was last alive', () => {
  const first = app(LOCKED);
  expect(first.result.current).toEqual(['21:30:00 page loaded: navigate; none known before it']);
  first.rerender(OPEN);
  expect(first.result.current).toEqual([]);
  act(() => { vi.advanceTimersByTime(ALIVE_EVERY * 2 + 1000); });
  first.unmount();
  vi.setSystemTime(at(21, 30, 14));
  how({ discarded: true });
  expect(app(LOCKED).result.current).toEqual([
    '21:30:14 page loaded: reload, discarded to save memory; the one before (open) closed by the browser or crashed, last alive 21:30:10',
  ]);
});

it('a page that was left is told from one that ended, and whether the app itself did it', () => {
  for (const [byApp, said] of [[false, 'not by the app'], [true, 'by the app']] as const) {
    vi.spyOn(page, 'askedToLeave').mockReturnValue(byApp);
    const first = app(LOCKED);
    first.rerender(OPEN);
    window.dispatchEvent(new Event('pagehide'));
    first.unmount();
    expect(app(LOCKED).result.current.at(-1)).toContain(`the one before (open) left 21:30:00 ${said}`);
  }
});

it('one come back to as it was left isn\'t taken for left', () => {
  const first = app(LOCKED);
  window.dispatchEvent(new Event('pagehide'));
  window.dispatchEvent(new Event('pageshow'));
  first.unmount();
  expect(app(LOCKED).result.current.at(-1)).toContain('the one before (locked) closed by the browser or crashed');
});

it('locked on the same page: by what, also where nothing says so', () => {
  const { result, rerender } = app(LOCKED);
  for (const [reason, said] of [['idle', 'no activity'], ['manual', 'the lock button'], [null, 'something unknown']] as const) {
    rerender(OPEN);
    rerender({ ...LOCKED, reason });
    expect(result.current).toEqual([`21:30:00 locked by ${said}, same page`]);
  }
});

it('the app started anew without the page being loaded', () => {
  const first = app(LOCKED);
  first.rerender(OPEN);
  first.unmount();
  expect(app(LOCKED, false).result.current).toEqual(['21:30:00 the app started anew, same page']);
});

it('a page loaded again before the wallet is opened doesn\'t hide what came before it; the last one is said with it', () => {
  const first = app(LOCKED);
  first.rerender(OPEN);
  first.unmount();
  for (let i = 0; i < 4; i++) app(LOCKED).unmount();
  vi.setSystemTime(at(21, 31, 0));
  const said = app(LOCKED).result.current;
  expect(said).toHaveLength(2);
  expect(said[0]).toContain('21:30:00 page loaded: navigate; the one before (open) closed');
  expect(said[1]).toContain('21:31:00 page loaded: navigate; the one before (locked) closed');
});

it('nothing is said or kept elsewhere', () => {
  const { result, rerender } = app({ ...LOCKED, on: false });
  rerender({ ...OPEN, on: false });
  rerender({ ...LOCKED, on: false });
  act(() => { vi.advanceTimersByTime(ALIVE_EVERY * 2); });
  window.dispatchEvent(new Event('pagehide'));
  expect(result.current).toEqual([]);
  expect(sessionStorage.length).toBe(0);
});

it('what is kept can\'t be read: the page goes on', () => {
  sessionStorage.setItem('lockTrace', '{"seen":');
  expect(app(LOCKED).result.current[0]).toContain('none known before it');
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
  expect(() => app(LOCKED)).not.toThrow();
});
