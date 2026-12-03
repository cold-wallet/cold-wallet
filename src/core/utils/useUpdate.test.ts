import { act, renderHook } from '@testing-library/react';
import useUpdate, { UPDATE_CHECK_EVERY } from './useUpdate';

const { newerVersion, reloadInto, promptOpen } = vi.hoisted(() => ({ newerVersion: vi.fn(), reloadInto: vi.fn(), promptOpen: vi.fn() }));
vi.mock('./update', () => ({ newerVersion, reloadInto }));
vi.mock('../services/passkey', () => ({ passkeyPromptOpen: promptOpen }));

const start = (safe = true, nothingToLose = () => true) => renderHook(
  (p: { safe: boolean }) => useUpdate({ safe: p.safe, lockReason: 'idle', nothingToLose }), { initialProps: { safe } });
const away = (ms = UPDATE_CHECK_EVERY) => vi.setSystemTime(Date.now() + ms);
const comeBack = () => act(async () => { window.dispatchEvent(new Event('focus')); });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  newerVersion.mockReset().mockResolvedValue('b');
  reloadInto.mockReset();
  promptOpen.mockReset().mockReturnValue(false);
});
afterEach(() => vi.useRealTimers());

describe('useUpdate', () => {
  it('reloads into a newer version when someone comes back to the lock screen', async () => {
    start();
    away();
    await comeBack();
    expect(reloadInto).toHaveBeenCalledWith('b', 'idle');
  });

  it('asks the site only every few minutes, and leaves the page when it is the newest', async () => {
    newerVersion.mockResolvedValue(null);
    start();
    await comeBack(); // just loaded
    expect(newerVersion).not.toHaveBeenCalled();
    away();
    await comeBack();
    await comeBack();
    expect(newerVersion).toHaveBeenCalledTimes(1);
    expect(reloadInto).not.toHaveBeenCalled();
  });

  it('offline: asks again at the next return', async () => {
    newerVersion.mockRejectedValueOnce(new Error('offline'));
    start();
    away();
    await comeBack();
    expect(reloadInto).not.toHaveBeenCalled();
    await comeBack();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('leaves an open wallet alone until it locks itself', async () => {
    const { rerender } = start(false);
    act(() => { window.dispatchEvent(new Event('keydown')); });
    away();
    await comeBack();
    expect(newerVersion).not.toHaveBeenCalled();
    await act(async () => rerender({ safe: true }));
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('does not reload right after Lock was pressed', async () => {
    const { rerender } = start(false);
    away();
    act(() => { window.dispatchEvent(new Event('pointerdown')); });
    await act(async () => rerender({ safe: true }));
    expect(newerVersion).not.toHaveBeenCalled();
    away();
    await comeBack();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('not once something was typed or pressed there, also while the site is asked', async () => {
    start();
    act(() => { window.dispatchEvent(new Event('keydown')); });
    away();
    await comeBack();
    expect(newerVersion).not.toHaveBeenCalled();

    let answer: (v: string) => void = () => undefined;
    newerVersion.mockReturnValue(new Promise((r) => { answer = r; }));
    start();
    away();
    await comeBack();
    act(() => { window.dispatchEvent(new Event('pointerdown')); });
    await act(async () => answer('b'));
    expect(reloadInto).not.toHaveBeenCalled();
  });

  it.each(['click', 'input'])('not after a %s that came without a pointer or a key (a screen reader, autofill)', async (type) => {
    start();
    act(() => { window.dispatchEvent(new Event(type)); });
    away();
    await comeBack();
    expect(newerVersion).not.toHaveBeenCalled();
  });

  it('not while the browser asks for a passkey', async () => {
    promptOpen.mockReturnValue(true);
    start();
    away();
    await comeBack();
    expect(newerVersion).not.toHaveBeenCalled();
    promptOpen.mockReturnValue(false); // cancelled: the next return
    await comeBack();
    expect(reloadInto).toHaveBeenCalledTimes(1);
  });

  it('not when the wallet here is not the stored one', async () => {
    start(true, () => false);
    away();
    await comeBack();
    expect(newerVersion).not.toHaveBeenCalled();
  });
});
