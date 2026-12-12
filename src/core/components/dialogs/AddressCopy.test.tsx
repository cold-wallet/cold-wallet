// A tap on an address copies the whole of it: by the clipboard, or the old way where that is refused; it
// says so in its place for a moment, or that it couldn't.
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
  clipboard(undefined);
  Object.defineProperty(document, 'execCommand', { value: undefined, configurable: true });
});

const tap = () => act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Copy address ' + A })); });

describe('copying an address', () => {
  it('copies the whole address and says so, then shows it again', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn(async () => undefined);
    clipboard(writeText);
    render(<AddressCopy address={A} />);
    await tap();
    expect(writeText).toHaveBeenCalledWith(A);
    expect(screen.getByRole('status').textContent).toBe('✓ Copied');
    act(() => { vi.advanceTimersByTime(2000); });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('copies the old way where the clipboard is refused (an in-app browser)', async () => {
    clipboard(vi.fn(async () => { throw new Error('denied'); }));
    const copied = execCommand(true);
    render(<AddressCopy address={A} />);
    await tap();
    expect(copied).toHaveBeenCalledWith('copy');
    expect(screen.getByRole('status').textContent).toBe('✓ Copied');
    expect(document.querySelector('textarea')).toBeNull(); // nothing left on the page
  });

  it('says it couldn\'t, where neither works', async () => {
    execCommand(false);
    render(<AddressCopy address={A} />);
    await tap();
    expect(screen.getByRole('status').textContent).toBe('Couldn’t copy');
  });
});
