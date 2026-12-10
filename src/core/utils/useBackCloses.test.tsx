import React, { useState } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import useBackCloses from './useBackCloses';

/** how many of this page's entries are above the one the page had (0: none of ours) */
const depth = () => (window.history.state?.coldWalletLayer?.depth as number | undefined) ?? 0;
const settled = () => act(() => new Promise((r) => setTimeout(r, 30)));
const back = async () => { await act(async () => { window.history.back(); }); await settled(); };
const forward = async () => { await act(async () => { window.history.forward(); }); await settled(); };

function Win({ name, onClose, blocked, children }: { name: string; onClose: () => void; blocked?: boolean; children?: React.ReactNode }) {
  useBackCloses(onClose, blocked);
  return <div><button onClick={onClose}>close {name}</button>{children}</div>;
}

interface PageProps { startOpen?: boolean; startInner?: boolean; blocked?: boolean; onClose?: () => void }
function Page({ startOpen = false, startInner = false, blocked = false, onClose }: PageProps) {
  const [open, setOpen] = useState(startOpen);
  const [inner, setInner] = useState(startInner);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      {open && (
        <Win name="outer" onClose={() => { onClose?.(); setOpen(false); }} blocked={blocked}>
          <button onClick={() => setInner(true)}>open inner</button>
          {inner && <Win name="inner" onClose={() => setInner(false)} />}
        </Win>
      )}
    </>
  );
}

describe('useBackCloses', () => {
  it('adds no entry while nothing is open: Back leaves the page as usual', async () => {
    const before = window.history.length;
    render(<Page />);
    await settled();
    expect(window.history.length).toBe(before);
    expect(depth()).toBe(0);
  });

  it('Back closes the open window, and only it', async () => {
    const onClose = vi.fn();
    render(<Page onClose={onClose} />);
    fireEvent.click(screen.getByText('open'));
    await settled();
    expect(depth()).toBe(1);
    await back();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('close outer')).toBeNull();
    expect(depth()).toBe(0);
  });

  it('closed by its own button, the window takes its entry away: Back and Forward then open nothing', async () => {
    const onClose = vi.fn();
    render(<Page onClose={onClose} />);
    fireEvent.click(screen.getByText('open'));
    await settled();
    fireEvent.click(screen.getByText('close outer'));
    await settled();
    expect(depth()).toBe(0);
    // Forward onto the entry the window had: gone back over, nothing opens
    await forward();
    expect(depth()).toBe(0);
    expect(screen.queryByText('close outer')).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Back closes the one on top first, then the one under it', async () => {
    render(<Page />);
    fireEvent.click(screen.getByText('open'));
    await settled();
    fireEvent.click(screen.getByText('open inner'));
    await settled();
    expect(depth()).toBe(2);
    await back();
    expect(screen.queryByText('close inner')).toBeNull();
    expect(screen.getByText('close outer')).toBeTruthy();
    expect(depth()).toBe(1);
    await back();
    expect(screen.queryByText('close outer')).toBeNull();
    expect(depth()).toBe(0);
  });

  it('a window opened straight onto a step of its own: Back closes the step first', async () => {
    render(<Page startOpen startInner />);
    await settled();
    expect(depth()).toBe(2);
    await back();
    expect(screen.queryByText('close inner')).toBeNull();
    expect(screen.getByText('close outer')).toBeTruthy();
  });

  it('while it can\'t be left (its Back disabled), Back is taken back and nothing closes', async () => {
    const onClose = vi.fn();
    render(<Page startOpen blocked onClose={onClose} />);
    await settled();
    await back();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('close outer')).toBeTruthy();
    expect(depth()).toBe(1);
  });

  it('a step that is still open after Back (one with a Back of its own before it) gets its entry again', async () => {
    function Steps() {
      const [step, setStep] = useState(2);
      useBackCloses(step > 0 && (() => setStep((s) => s - 1)));
      return <p>step {step}</p>;
    }
    render(<Steps />);
    await settled();
    expect(depth()).toBe(1);
    await back();
    expect(screen.getByText('step 1')).toBeTruthy();
    expect(depth()).toBe(1);
    await back();
    expect(screen.getByText('step 0')).toBeTruthy();
    expect(depth()).toBe(0);
  });

  it('one window closing as another opens: still one entry', async () => {
    function Swap() {
      const [which, setWhich] = useState<'a' | 'b' | null>('a');
      return which && <Win key={which} name={which} onClose={() => setWhich(which === 'a' ? 'b' : null)} />;
    }
    render(<Swap />);
    await settled();
    fireEvent.click(screen.getByText('close a'));
    await settled();
    expect(screen.getByText('close b')).toBeTruthy();
    expect(depth()).toBe(1);
    await back();
    expect(screen.queryByText('close b')).toBeNull();
    expect(depth()).toBe(0);
  });
});
