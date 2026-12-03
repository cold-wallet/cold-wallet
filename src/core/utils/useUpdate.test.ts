import { act, renderHook } from '@testing-library/react';
import useUpdate, { UPDATE_CHECK_EVERY, UPDATE_RETRY_AFTER } from './useUpdate';

const { newerBuild, reloadInto, takeBack, promptOpen, prompted } = vi.hoisted(() => ({
  newerBuild: vi.fn(), reloadInto: vi.fn(), takeBack: vi.fn(), promptOpen: vi.fn(), prompted: new Set<() => void>(),
}));
vi.mock('./update', () => ({ newerBuild, reloadInto }));
vi.mock('../services/passkey', () => ({
  passkeyPromptOpen: promptOpen,
  onPasskeyPrompt: (f: () => void) => { prompted.add(f); return () => prompted.delete(f); },
}));

const start = (locked = true, nothingToLose = () => true) => renderHook(
  (p: { locked: boolean }) => useUpdate({ locked: p.locked, lockReason: 'idle', nothingToLose }), { initialProps: { locked } });
const askPasskey = () => act(() => prompted.forEach((f) => f()));
const away = (ms = UPDATE_CHECK_EVERY) => vi.setSystemTime(Date.now() + ms);
const press = (type: string) => act(() => { document.querySelector('button')!.dispatchEvent(new Event(type, { bubbles: true })); });
const key = (k: string, held: KeyboardEventInit = {}) => act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...held })); });
const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')); });

beforeEach(() => {
  document.body.innerHTML = '<p>Your portfolio is locked.</p><button><svg></svg>1</button>';
  vi.useFakeTimers({ toFake: ['Date'] });
  newerBuild.mockReset().mockResolvedValue(2);
  reloadInto.mockReset().mockReturnValue(takeBack);
  takeBack.mockReset();
  promptOpen.mockReset().mockReturnValue(false);
});
afterEach(() => vi.useRealTimers());

describe('useUpdate', () => {
  it('reloads into a newer version when someone comes back to the lock screen', async () => {
    start();
    away();
    await comeBack();
    expect(reloadInto).toHaveBeenCalledWith(2, 'idle');
  });

  it.each([
    ['visibilitychange', () => document], // all that a phone may send
    ['pageshow', () => window],
  ])('also when only %s tells that someone is back', async (event, target) => {
    start();
    away();
    await act(async () => { target().dispatchEvent(new Event(event)); });
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('does not ask as the page is left', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    start();
    away();
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    expect(newerBuild).not.toHaveBeenCalled();
    visibility.mockRestore();
  });

  it('asks the site only every few minutes, and leaves the page when it is the newest', async () => {
    newerBuild.mockResolvedValue(null);
    start();
    await comeBack(); // just loaded
    expect(newerBuild).not.toHaveBeenCalled();
    away();
    await comeBack();
    await comeBack();
    expect(newerBuild).toHaveBeenCalledTimes(1);
    expect(reloadInto).not.toHaveBeenCalled();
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
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('asks also when the clock was set back meanwhile', async () => {
    start();
    away(-24 * 60 * 60_000);
    await comeBack();
    expect(reloadInto).toHaveBeenCalledTimes(1);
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
    await comeBack();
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
    expect(reloadInto).toHaveBeenCalledTimes(1);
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
    const { rerender } = start();
    away();
    await comeBack();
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
});
