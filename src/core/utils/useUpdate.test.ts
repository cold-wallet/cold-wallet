import { act, renderHook } from '@testing-library/react';
import useUpdate, { RELOAD_LANDS_IN, RETURN_CHECK_GAP, SHOWN_QUIET, UPDATE_CHECK_EVERY, UPDATE_RETRY_AFTER, type LockScreenState } from './useUpdate';

const { newerBuild, reloadInto, takeBack, promptOpen, prompted, unremembered } = vi.hoisted(() => ({
  newerBuild: vi.fn(), reloadInto: vi.fn(), takeBack: vi.fn(), promptOpen: vi.fn(), prompted: new Set<() => void>(),
  unremembered: vi.fn(),
}));
vi.mock('./update', () => ({ newerBuild, reloadInto, reloadedUnremembered: unremembered }));
vi.mock('../services/passkey', () => ({
  passkeyPromptOpen: promptOpen,
  onPasskeyPrompt: (f: () => void) => { prompted.add(f); return () => prompted.delete(f); },
}));

// what a reload would take away on the lock screen
let screen: LockScreenState = 'pristine';
const start = (locked = true, nothingToLose = () => true, passkeyAsked = () => false) => renderHook(
  (p: { locked: boolean }) => useUpdate({ locked: p.locked, lockReason: 'idle', nothingToLose, screen: () => screen, passkeyAsked }),
  { initialProps: { locked } });
const askPasskey = () => act(() => prompted.forEach((f) => f()));
const away = (ms = UPDATE_CHECK_EVERY) => vi.setSystemTime(Date.now() + ms);
const press = (type: string) => act(() => { document.querySelector('button')!.dispatchEvent(new Event(type, { bubbles: true })); });
const key = (k: string, held: KeyboardEventInit = {}) => act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...held })); });
const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')); });
let visibility: { mockRestore: () => void } | null = null;
/** the page is left (hidden), or shown again */
const leave = () => act(async () => {
  visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
  document.dispatchEvent(new Event('visibilitychange'));
});
const show = () => act(async () => {
  visibility?.mockRestore();
  visibility = null;
  document.dispatchEvent(new Event('visibilitychange'));
});

beforeEach(() => {
  document.body.innerHTML = '<p>Your portfolio is locked.</p><button><svg></svg>1</button>';
  vi.useFakeTimers({ toFake: ['Date'] });
  newerBuild.mockReset().mockResolvedValue(2);
  reloadInto.mockReset().mockReturnValue(takeBack);
  takeBack.mockReset();
  promptOpen.mockReset().mockReturnValue(false);
  unremembered.mockReset().mockReturnValue(false);
  screen = 'pristine';
});
afterEach(() => {
  visibility?.mockRestore();
  visibility = null;
  vi.useRealTimers();
});

describe('useUpdate', () => {
  it('someone back to the lock screen: asks, and the version found waits, its files loaded, for the page to be left', async () => {
    // (a reload on its way can't be taken back for sure: on a slow connection it came after the PIN typed)
    start();
    away();
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(reloadInto).not.toHaveBeenCalled();
    await leave();
    expect(reloadInto).toHaveBeenCalledWith(2, 'idle', false);
  });

  it.each([
    ['visibilitychange', () => document], // all that a phone may send
    ['pageshow', () => window],
  ])('also when only %s tells that someone is back', async (event, target) => {
    start();
    away();
    await act(async () => { target().dispatchEvent(new Event(event)); });
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(reloadInto).not.toHaveBeenCalled();
  });

  it('a timer late on a shown page (the device slept, the browser said nothing as it woke): someone is back, the version waits', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    start();
    vi.setSystemTime(Date.now() + 60 * 60_000); // asleep: no timer ran
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY); }); // the one tick as it wakes
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(reloadInto).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY); }); // on time: nobody touched it since
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('...a timer late on a hidden page is only held back by the browser: the page is reloaded', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    start();
    await leave(); // just loaded: not asked yet
    vi.setSystemTime(Date.now() + 2 * 60_000);
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY); });
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('a reload begun while the page was hidden, on its way as it is shown: waited for, nothing typed taken back meanwhile', async () => {
    // (a phone may hold it back until the page is shown: on a slow connection it would come after the PIN)
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    const { result } = start();
    vi.advanceTimersByTime(UPDATE_CHECK_EVERY);
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(1);
    expect(result.current.landing).toBe(false);
    await show();
    expect(result.current.landing).toBe(true); // the lock screen says it is updating, takes no digit
    key('2');
    press('pointerdown');
    await comeBack(); // another event of the return: not asked meanwhile, the take-back kept
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(takeBack).not.toHaveBeenCalled();
    // it didn't come: taken back, and the version waits for the next time the page is left
    await act(async () => { vi.advanceTimersByTime(RELOAD_LANDS_IN); });
    expect(takeBack).toHaveBeenCalledTimes(1);
    expect(result.current.landing).toBe(false);
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(2);
  });

  it('...taken back at once if the wallet opens meanwhile (in another way, or another tab)', async () => {
    const { result, rerender } = start();
    away();
    await leave();
    await show();
    expect(result.current.landing).toBe(true);
    await act(async () => rerender({ locked: false }));
    expect(takeBack).toHaveBeenCalledTimes(1);
    expect(result.current.landing).toBe(false);
  });

  it('...not for "saved by a newer version": that reload is the one asked for', async () => {
    const { result } = start();
    away();
    screen = 'newer';
    await act(async () => result.current.checkNow());
    await leave();
    await show();
    expect(result.current.landing).toBe(false);
    expect(takeBack).not.toHaveBeenCalled();
  });

  it('asked as the page was left, answered once it is shown again: the version waits', async () => {
    let answer: (build: number) => void = () => undefined;
    newerBuild.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    start();
    away();
    await leave(); // asked; a phone holds the answer back while hidden
    await show();
    await act(async () => answer(2));
    expect(reloadInto).not.toHaveBeenCalled();
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('a shown page nobody came back to or touched for minutes: reloaded by itself', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    start();
    await act(async () => { vi.advanceTimersByTime(SHOWN_QUIET - 60_000); });
    await comeBack(); // found: someone is there
    expect(newerBuild).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(reloadInto).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(SHOWN_QUIET); });
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('reloads as the page is left: nobody sees it, and back it is new already', async () => {
    start();
    away();
    await leave();
    expect(reloadInto).toHaveBeenCalledWith(2, 'idle', false);
  });

  it('asks again each time someone comes back, but not for each event of one return', async () => {
    newerBuild.mockResolvedValue(null);
    start();
    await comeBack(); // just loaded
    expect(newerBuild).not.toHaveBeenCalled();
    away(RETURN_CHECK_GAP);
    await comeBack();
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1);
    away(RETURN_CHECK_GAP);
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(2);
    expect(reloadInto).not.toHaveBeenCalled();
  });

  it('back minutes after it asked as the wallet locked itself: asks again (a version out meanwhile)', async () => {
    newerBuild.mockResolvedValueOnce(null);
    const { rerender } = start(false);
    away();
    await act(async () => rerender({ locked: true })); // locked itself, nobody there: asked, nothing new
    expect(newerBuild).toHaveBeenCalledTimes(1);
    await leave();
    away(3 * 60_000); // released meanwhile
    await show();
    expect(newerBuild).toHaveBeenCalledTimes(2);
    await leave();
    expect(reloadInto).toHaveBeenCalledWith(2, 'idle', false);
  });

  it('a page reloaded into a version asks again at the next return, not minutes later', async () => {
    start(); // just reloaded into one
    away(RETURN_CHECK_GAP);
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1);
  });

  it('asks by itself every few minutes while it stays locked with nobody there', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    newerBuild.mockResolvedValueOnce(null);
    start();
    await leave(); // just loaded: not yet
    expect(newerBuild).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY); });
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(reloadInto).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY); });
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('tells whether the passkey was asked for by itself, for the reloaded page', async () => {
    start(true, () => true, () => true);
    away();
    await leave();
    expect(reloadInto).toHaveBeenCalledWith(2, 'idle', true);
  });

  it('offline: asks again at a later return, not at each one', async () => {
    newerBuild.mockRejectedValueOnce(new Error('offline'));
    start();
    away();
    await comeBack();
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(reloadInto).not.toHaveBeenCalled();
    away(UPDATE_RETRY_AFTER);
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(2);
  });

  it('asks also when the clock was set back meanwhile', async () => {
    start();
    away(-24 * 60 * 60_000);
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1);
  });

  it('leaves an open wallet alone until it locks itself', async () => {
    const { rerender } = start(false);
    key('2');
    away();
    await comeBack();
    expect(newerBuild).not.toHaveBeenCalled();
    await act(async () => rerender({ locked: true }));
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('does not reload right after Lock was pressed', async () => {
    const { rerender } = start(false);
    away();
    press('pointerdown');
    await act(async () => rerender({ locked: true }));
    expect(newerBuild).not.toHaveBeenCalled();
    away();
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('not once something was typed or pressed there, also while the site is asked', async () => {
    start();
    key('2');
    away();
    await comeBack();
    expect(newerBuild).not.toHaveBeenCalled();

    let answer: (build: number) => void = () => undefined;
    newerBuild.mockReturnValue(new Promise((r) => { answer = r; }));
    start();
    away();
    await comeBack();
    press('pointerdown');
    await act(async () => answer(2));
    expect(reloadInto).not.toHaveBeenCalled();
  });

  it.each(['click', 'input'])('not after a %s that came without a pointer or a key (a screen reader, autofill)', async (type) => {
    start();
    press(type);
    away();
    await comeBack();
    expect(newerBuild).not.toHaveBeenCalled();
  });

  it('after Cmd+Tab, Alt+Tab or a click next to everything too: nothing was begun by them', async () => {
    start();
    key('Meta', { metaKey: true });
    key('Tab', { metaKey: true });
    key('Alt', { altKey: true });
    key('Tab', { ctrlKey: true });
    key('Shift', { shiftKey: true });
    act(() => { document.querySelector('p')!.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    away();
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1);
  });

  it('not while the browser asks for a passkey', async () => {
    promptOpen.mockReturnValue(true);
    start();
    away();
    await comeBack();
    expect(newerBuild).not.toHaveBeenCalled();
  });

  it('not once a passkey was asked for without a click, until the wallet is locked again', async () => {
    let answer: (build: number) => void = () => undefined;
    newerBuild.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { rerender } = start();
    away();
    await comeBack();
    askPasskey(); // while the new files load
    await act(async () => answer(2));
    away();
    await comeBack();
    expect(reloadInto).not.toHaveBeenCalled();
    await act(async () => rerender({ locked: false }));
    away();
    await act(async () => rerender({ locked: true }));
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a digit of the PIN', () => key('2')],
    ['a button', () => press('pointerdown')],
    ['a passkey asked for', askPasskey],
    ['the wallet opened', null],
  ])('%s while the site has not answered the reload yet takes it back', async (_, doIt) => {
    // locked by itself on a screen nobody looked at for minutes: reloaded as it is shown
    const { rerender } = start(false);
    away();
    await act(async () => rerender({ locked: true }));
    expect(reloadInto).toHaveBeenCalledTimes(1);
    key('Meta', { metaKey: true }); // only leaving
    expect(takeBack).not.toHaveBeenCalled();
    if (doIt) doIt(); else await act(async () => rerender({ locked: false }));
    expect(takeBack).toHaveBeenCalledTimes(1);
    key('5');
    expect(takeBack).toHaveBeenCalledTimes(1);
  });

  it('not when the wallet here is not the stored one', async () => {
    start(true, () => false);
    away();
    await comeBack();
    expect(newerBuild).not.toHaveBeenCalled();
  });

  it('never while something is typed or checked on the lock screen: also with the page left', async () => {
    screen = 'busy';
    start();
    away();
    await comeBack();
    await leave();
    expect(newerBuild).not.toHaveBeenCalled();
  });

  it('what was said about the last attempt ("Wrong PIN") stays while shown; left, it goes', async () => {
    screen = 'message';
    start();
    away();
    await comeBack();
    expect(newerBuild).not.toHaveBeenCalled();
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('data saved by a newer version: asks and reloads at once, shown, also after a PIN was typed; then says it was updated', async () => {
    const { result } = start(); // just loaded: no minutes to wait for this
    key('2');
    screen = 'newer';
    await act(async () => result.current.checkNow());
    expect(reloadInto).toHaveBeenCalledWith(2, 'updated', false);
  });

  it('asks now only where it may: not while something is typed, nor right after a failed try', async () => {
    newerBuild.mockRejectedValueOnce(new Error('offline'));
    const { result } = start();
    await act(async () => result.current.checkNow()); // screen 'pristine', nothing begun: asked
    expect(newerBuild).toHaveBeenCalledTimes(1);
    screen = 'newer';
    await act(async () => result.current.checkNow());
    expect(newerBuild).toHaveBeenCalledTimes(1); // failed a moment ago
    away(UPDATE_RETRY_AFTER);
    screen = 'busy';
    await act(async () => result.current.checkNow());
    expect(newerBuild).toHaveBeenCalledTimes(1);
  });

  it('a version found earlier is asked for again as before after a failed try, not at each event', async () => {
    let answer: (build: number) => void = () => undefined;
    newerBuild.mockReturnValueOnce(new Promise((r) => { answer = r; })).mockRejectedValueOnce(new Error('offline'));
    start();
    away();
    await comeBack();
    key('2'); // while its files load
    await act(async () => answer(2)); // found: waits
    key('Backspace');
    await leave(); // asked again for it: offline
    expect(newerBuild).toHaveBeenCalledTimes(2);
    await show();
    await leave();
    expect(newerBuild).toHaveBeenCalledTimes(2);
    away(UPDATE_RETRY_AFTER);
    await show(); // found again: waits
    expect(reloadInto).not.toHaveBeenCalled();
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('a page reloaded with nothing remembered (by hand, or the browser lost the record): asks, reloads only minutes later', async () => {
    unremembered.mockReturnValue(true);
    start();
    away(RETURN_CHECK_GAP);
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1); // found
    expect(reloadInto).not.toHaveBeenCalled();
    away(RETURN_CHECK_GAP);
    await comeBack();
    await leave();
    expect(newerBuild).toHaveBeenCalledTimes(1); // known: not asked again meanwhile
    away(UPDATE_CHECK_EVERY - 2 * RETURN_CHECK_GAP);
    await show();
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('...and then by itself, as soon as it may, the page left meanwhile', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    unremembered.mockReturnValue(true);
    start();
    vi.advanceTimersByTime(RETURN_CHECK_GAP);
    await comeBack(); // found
    await leave();
    expect(reloadInto).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY - RETURN_CHECK_GAP); });
    expect(newerBuild).toHaveBeenCalledTimes(2);
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('...but not under the hands of someone who touched the shown page a moment ago', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    unremembered.mockReturnValue(true);
    start();
    vi.advanceTimersByTime(RETURN_CHECK_GAP);
    await comeBack(); // found
    vi.advanceTimersByTime(UPDATE_CHECK_EVERY - RETURN_CHECK_GAP - 1_000);
    // a click next to everything (bringing the window forward): nothing begun, but someone is there
    act(() => { document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })); });
    await act(async () => { vi.advanceTimersByTime(1_000); });
    expect(reloadInto).not.toHaveBeenCalled();
    await leave();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('asked for now while a check is on its way: done as it ends', async () => {
    let answer: (build: number | null) => void = () => undefined;
    newerBuild.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    const { result } = start();
    away();
    await comeBack(); // on its way
    screen = 'newer';
    await act(async () => result.current.checkNow());
    await act(async () => answer(null)); // asked before the version was out
    expect(newerBuild).toHaveBeenCalledTimes(2);
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('asked for now right after a failed try: done once the pause is over', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    newerBuild.mockRejectedValueOnce(new Error('offline'));
    const { result } = start();
    away();
    await comeBack(); // failed
    screen = 'newer';
    await act(async () => result.current.checkNow());
    expect(newerBuild).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(UPDATE_RETRY_AFTER); });
    expect(newerBuild).toHaveBeenCalledTimes(2);
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('a pass-phrase left as it was tried goes only with the page left and untouched for minutes', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    screen = 'left';
    start();
    away();
    key('a');
    await leave();
    expect(newerBuild).not.toHaveBeenCalled(); // touched a moment ago
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY); });
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('says an update asked for is on its way: while it is looked for and reloaded into', async () => {
    let answer: (b: number | null) => void = () => undefined;
    newerBuild.mockReturnValueOnce(new Promise((r) => { answer = r; }));
    screen = 'newer';
    const { result } = start();
    expect(result.current.updating).toBe(false);
    act(() => result.current.checkNow());
    expect(result.current.updating).toBe(true);
    await act(async () => answer(2));
    expect(reloadInto).toHaveBeenCalledTimes(1);
    expect(result.current.updating).toBe(true); // the page is going
    key('2'); // ...taken back
    expect(takeBack).toHaveBeenCalledTimes(1);
    expect(result.current.updating).toBe(false);
  });

  it('...and no more once it can\'t be: nothing newer on the site, the site out of reach, or something begun', async () => {
    screen = 'newer';
    const { result } = start();
    newerBuild.mockResolvedValueOnce(null);
    await act(async () => result.current.checkNow());
    expect(result.current.updating).toBe(false);
    away(UPDATE_RETRY_AFTER);
    newerBuild.mockRejectedValueOnce(new Error('offline'));
    await act(async () => result.current.checkNow());
    expect(result.current.updating).toBe(false);
    screen = 'busy';
    await act(async () => result.current.checkNow());
    expect(result.current.updating).toBe(false);
    expect(reloadInto).not.toHaveBeenCalled();
    expect(result.current.checkNow).toBe(result.current.checkNow);
  });

  it('a version found that waits out the minutes after a reload by hand: not "updating" (a reload by hand brings it), reloaded later', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    unremembered.mockReturnValue(true);
    const { result } = start();
    vi.advanceTimersByTime(60_000);
    screen = 'newer';
    await act(async () => result.current.checkNow());
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(result.current.updating).toBe(false);
    await act(async () => result.current.checkNow()); // asked again: still waiting
    expect(result.current.updating).toBe(false);
    await act(async () => { vi.advanceTimersByTime(UPDATE_CHECK_EVERY - 60_000); });
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('asked for while a check that fails is out: still on its way through the pause, then reloaded', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    let fail: (e: Error) => void = () => undefined;
    newerBuild.mockReturnValueOnce(new Promise((_, r) => { fail = r; }));
    const { result } = start();
    vi.advanceTimersByTime(UPDATE_CHECK_EVERY);
    await comeBack(); // the return check, out
    screen = 'newer';
    act(() => result.current.checkNow());
    await act(async () => fail(new Error('offline')));
    expect(result.current.updating).toBe(true);
    expect(reloadInto).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(UPDATE_RETRY_AFTER); });
    expect(reloadInto).toHaveBeenCalledTimes(1);
    expect(result.current.updating).toBe(true);
  });

  it('a pass-phrase left under "saved by a newer version": the page after says it was updated', async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    renderHook(() => useUpdate({ locked: true, lockReason: 'manual', nothingToLose: () => true, screen: () => 'left', newerShown: () => true }));
    away();
    await leave();
    expect(reloadInto).toHaveBeenCalledWith(2, 'updated', false);
  });
});
