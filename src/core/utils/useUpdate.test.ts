import { act, renderHook } from '@testing-library/react';
import useUpdate, { UPDATE_CHECK_EVERY, UPDATE_RETRY_AFTER } from './useUpdate';

const { newerBuild, reloadInto, promptOpen, prompts } = vi.hoisted(() => ({ newerBuild: vi.fn(), reloadInto: vi.fn(), promptOpen: vi.fn(), prompts: vi.fn() }));
vi.mock('./update', () => ({ newerBuild, reloadInto }));
vi.mock('../services/passkey', () => ({ passkeyPromptOpen: promptOpen, passkeyPrompts: prompts }));

const start = (locked = true, nothingToLose = () => true) => renderHook(
  (p: { locked: boolean }) => useUpdate({ locked: p.locked, lockReason: 'idle', nothingToLose }), { initialProps: { locked } });
const away = (ms = UPDATE_CHECK_EVERY) => vi.setSystemTime(Date.now() + ms);
const press = (type: string) => act(() => { document.querySelector('button')!.dispatchEvent(new Event(type, { bubbles: true })); });
const key = (k: string, held: KeyboardEventInit = {}) => act(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, ...held })); });
const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')); });

beforeEach(() => {
  document.body.innerHTML = '<p>Your portfolio is locked.</p><button><svg></svg>1</button>';
  vi.useFakeTimers({ toFake: ['Date'] });
  newerBuild.mockReset().mockResolvedValue(2);
  reloadInto.mockReset();
  promptOpen.mockReset().mockReturnValue(false);
  prompts.mockReset().mockReturnValue(0);
});
afterEach(() => vi.useRealTimers());

describe('useUpdate', () => {
  it('reloads into a newer version when someone comes back to the lock screen', async () => {
    start();
    away();
    await comeBack();
    expect(reloadInto).toHaveBeenCalledWith(2, 'idle');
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
    prompts.mockReturnValue(1); // confirmed or cancelled while the new files load
    await act(async () => answer(2));
    away();
    await comeBack();
    expect(reloadInto).not.toHaveBeenCalled();
    await act(async () => rerender({ locked: false }));
    away();
    await act(async () => rerender({ locked: true }));
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('not when the wallet here is not the stored one', async () => {
    start(true, () => false);
    away();
    await comeBack();
    expect(newerBuild).not.toHaveBeenCalled();
  });
});
