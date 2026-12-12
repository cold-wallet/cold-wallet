// A tap on an address copies the whole of it: the old way at once (within the tap), the clipboard where
// that didn't work; it says so in its place for a moment. Where neither works, the whole address shows,
// selected, to copy by hand. The address shows as much as fits its row (see fitAddress).
import React from 'react';
import { render, fireEvent, screen, act } from '@testing-library/react';
import AddressCopy from './AddressCopy';

const A = '0xd8da6bf26964af9d7eed9e03e53415d37aa96045';

const clipboard = (writeText?: (t: string) => Promise<void>) =>
  Object.defineProperty(navigator, 'clipboard', { value: writeText ? { writeText } : undefined, configurable: true });
const execCommand = (done: boolean) => {
  const f = vi.fn(() => done);
  Object.defineProperty(document, 'execCommand', { value: f, configurable: true });
  return f;
};

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  clipboard(undefined);
  Object.defineProperty(document, 'execCommand', { value: undefined, configurable: true });
});

const tap = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy address ' + A })); });
const said = () => screen.getByRole('status').textContent;

describe('copying an address', () => {
  it('copies the old way at once, says so, then shows the address again', async () => {
    vi.useFakeTimers();
    const copied = execCommand(true);
    const writeText = vi.fn(async () => undefined);
    clipboard(writeText);
    render(<AddressCopy address={A} />);
    expect(said()).toBe(''); // there before anything is said, so that it is read out
    await tap();
    expect(copied).toHaveBeenCalledWith('copy');
    expect(writeText).not.toHaveBeenCalled();
    expect(said()).toBe('✓ Copied');
    expect(document.querySelector('textarea')).toBeNull(); // nothing left on the page
    act(() => { vi.advanceTimersByTime(2000); });
    expect(said()).toBe('');
  });

  it('copies by the clipboard where the old way doesn\'t work', async () => {
    execCommand(false);
    const writeText = vi.fn(async () => undefined);
    clipboard(writeText);
    render(<AddressCopy address={A} />);
    await tap();
    expect(writeText).toHaveBeenCalledWith(A);
    expect(said()).toBe('✓ Copied');
  });

  it('where neither works, shows the whole address selected to copy by hand, until a tap elsewhere', async () => {
    execCommand(false);
    clipboard(vi.fn(async () => { throw new Error('denied'); }));
    render(<><AddressCopy address={A} /><p>elsewhere</p></>);
    await tap();
    expect(said()).toBe('Couldn’t copy: select it and copy');
    const whole = document.querySelector('.addr-copy__whole') as HTMLElement;
    expect(whole.textContent).toBe(A);
    expect(document.activeElement).toBe(whole);
    expect(window.getSelection()?.toString()).toBe(A);

    fireEvent.pointerDown(whole); // selecting it keeps it
    expect(document.querySelector('.addr-copy__whole')).not.toBeNull();
    fireEvent.pointerDown(screen.getByText('elsewhere'));
    expect(document.querySelector('.addr-copy__whole')).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy address ' + A })).toBeTruthy();
  });

  it('says nothing and sets nothing once the row is gone', async () => {
    let answer: () => void = () => undefined;
    execCommand(false);
    clipboard(() => new Promise<void>((r) => { answer = r; }));
    const timers = vi.spyOn(window, 'setTimeout');
    const { unmount } = render(<AddressCopy address={A} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy address ' + A }));
    unmount();
    const before = timers.mock.calls.length;
    await act(async () => { answer(); await Promise.resolve(); await Promise.resolve(); });
    expect(timers.mock.calls.length).toBe(before);
  });
});

describe('the address in its row', () => {
  const CELL = 8;
  let rowWidth = 0;
  let markWidth = 0;
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('addr-copy__btn') ? rowWidth : 0;
    });
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('addr-copy__ico') ? markWidth : 0;
    });
    // monospaced, 8px a character at 13px
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({
      font: '', measureText: (t: string) => ({ width: t.length * CELL }),
    }) as unknown as CanvasRenderingContext2D);
  });
  const code = () => document.querySelector('.addr-copy__btn code') as HTMLElement;

  it('is whole where it fits', () => {
    rowWidth = 42 * CELL + 1; markWidth = 0;
    render(<AddressCopy address={A} />);
    expect(code().textContent).toBe(A);
    expect(code().style.fontSize).toBe('');
  });

  it('is whole and a little smaller where it is a little too wide', () => {
    rowWidth = 40 * CELL + 1; markWidth = 0;
    render(<AddressCopy address={A} />);
    expect(code().textContent).toBe(A);
    expect(parseFloat(code().style.fontSize)).toBeLessThan(13);
    expect(parseFloat(code().style.fontSize)).toBeGreaterThanOrEqual(13 * 0.9);
  });

  it('is cut in the middle where it is narrower, keeping its end; the copy mark\'s room is left where it shows', () => {
    rowWidth = 30 * CELL + 1; markWidth = 0;
    const { unmount } = render(<AddressCopy address={A} />);
    expect(code().textContent).toBe(A.slice(0, 23) + '…' + A.slice(-6));
    unmount();
    markWidth = 14; // a pointer: the mark and its gap, 20px, less for the address
    render(<AddressCopy address={A} />);
    expect(code().textContent).toBe(A.slice(0, 20) + '…' + A.slice(-6));
  });
});
