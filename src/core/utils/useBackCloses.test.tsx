import React, { useState } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useBackCloses, { leave, stay } from './useBackCloses';
import { back, depth, forward, settled, startOver } from './backTestKit';

/** the browser shows its entries (the Navigation API): here, `ahead` entries of this page just ahead,
 *  then `other` of another page */
function showEntries(ahead: () => number, other = 0) {
  const nav = {
    get currentEntry() { return { url: location.href, sameDocument: true, index: 0 }; },
    entries: () => [{ url: location.href, sameDocument: true, index: 0 },
      ...Array.from({ length: ahead() }, (_, i) => ({ url: location.href, sameDocument: true, index: i + 1 })),
      ...Array.from({ length: other }, (_, i) => ({ url: 'http://localhost/terms', sameDocument: false, index: ahead() + i + 1 }))],
  };
  Object.defineProperty(window, 'navigation', { value: nav, configurable: true });
  return () => { delete (window as unknown as { navigation?: unknown }).navigation; };
}

afterEach(startOver);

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

  it('a step that is still open after Back (one with a Back of its own before it) gets its entry again, gone forward into where the browser doesn\'t show its entries', async () => {
    function Steps() {
      const [step, setStep] = useState(2);
      useBackCloses(step > 0 && (() => setStep((s) => s - 1)));
      return <p>step {step}</p>;
    }
    render(<Steps />);
    await settled();
    expect(depth()).toBe(1);
    const push = vi.spyOn(window.history, 'pushState');
    try {
      await back();
      expect(push).not.toHaveBeenCalled();
    } finally { push.mockRestore(); }
    expect(screen.getByText('step 1')).toBeTruthy();
    expect(depth()).toBe(1);
    await back();
    expect(screen.getByText('step 0')).toBeTruthy();
    expect(depth()).toBe(0);
  });

  it('a step still open after Back goes forward into the entry Back left, not one added (a browser skips added ones)', async () => {
    function Steps() {
      const [step, setStep] = useState(2);
      useBackCloses(step > 0 && (() => setStep((s) => s - 1)));
      return <p>step {step}</p>;
    }
    render(<Steps />);
    await settled();
    // (from here the browser shows one entry of ours ahead, as it has after Back)
    const hide = showEntries(() => 1);
    const push = vi.spyOn(window.history, 'pushState');
    try {
      await back();
      expect(screen.getByText('step 1')).toBeTruthy();
      expect(depth()).toBe(1);
      expect(push).not.toHaveBeenCalled();
    } finally { push.mockRestore(); hide(); }
  });

  it('Back while it can\'t be left goes forward again into the entry, not one added', async () => {
    render(<Page startOpen blocked />);
    await settled();
    const hide = showEntries(() => 1);
    const push = vi.spyOn(window.history, 'pushState');
    try {
      await back();
      expect(screen.getByText('close outer')).toBeTruthy();
      expect(depth()).toBe(1);
      expect(push).not.toHaveBeenCalled();
    } finally { push.mockRestore(); hide(); }
  });

  it('an entry ahead of another page (or loaded anew) isn\'t gone into: one is added', async () => {
    render(<Page />);
    await settled();
    const hide = showEntries(() => 0, 1);
    const push = vi.spyOn(window.history, 'pushState');
    try {
      fireEvent.click(screen.getByText('open'));
      await settled();
      expect(push).toHaveBeenCalledTimes(1);
      expect(depth()).toBe(1);
    } finally { push.mockRestore(); hide(); }
  });

  it('the router adding an entry takes away those ahead: not gone into then', async () => {
    render(<Page />);
    fireEvent.click(screen.getByText('open'));
    await settled();
    fireEvent.click(screen.getByText('close outer'));
    await settled();
    // (the router goes to another page and back: the window's entry ahead is gone)
    window.history.pushState({ idx: 1 }, '', '/terms');
    await back();
    window.history.replaceState({ idx: 0 }, '', '/');
    const go = vi.spyOn(window.history, 'go');
    try {
      fireEvent.click(screen.getByText('open'));
      await settled();
      expect(go).not.toHaveBeenCalledWith(1);
      expect(depth()).toBe(1);
    } finally { go.mockRestore(); }
  });

  it('a window opened again with a tap gets an entry of its own at once (before it is drawn), not the one left ahead', async () => {
    render(<Page />);
    fireEvent.pointerDown(screen.getByText('open'));
    fireEvent.click(screen.getByText('open'));
    await settled();
    fireEvent.click(screen.getByText('close outer'));
    await settled();
    const hide = showEntries(() => 1);
    const push = vi.spyOn(window.history, 'pushState');
    const go = vi.spyOn(window.history, 'go');
    try {
      fireEvent.pointerDown(screen.getByText('open'));
      fireEvent.click(screen.getByText('open'));
      await settled();
      expect(push).toHaveBeenCalledTimes(1);
      expect(go).not.toHaveBeenCalledWith(1);
      expect(depth()).toBe(1);
    } finally { push.mockRestore(); go.mockRestore(); hide(); }
    await back();
    expect(screen.queryByText('close outer')).toBeNull();
  });

  it('a tap before Back doesn\'t count: a step still open after Back goes forward into its entry, none added', async () => {
    function Steps() {
      const [step, setStep] = useState(0);
      useBackCloses(step > 0 && (() => setStep((s) => s - 1)));
      return <button onClick={() => setStep((s) => s + 1)}>step {step}</button>;
    }
    render(<Steps />);
    fireEvent.pointerDown(screen.getByText('step 0'));
    fireEvent.click(screen.getByText('step 0'));
    fireEvent.click(screen.getByText('step 1'));
    await settled();
    expect(depth()).toBe(1);
    const hide = showEntries(() => (depth() === 0 ? 1 : 0));
    const push = vi.spyOn(window.history, 'pushState');
    try {
      await back();
      expect(screen.getByText('step 1')).toBeTruthy();
      expect(push).not.toHaveBeenCalled();
      expect(depth()).toBe(1);
    } finally { push.mockRestore(); hide(); }
  });

  // (where the browser doesn't show its entries, the page counts those ahead from its own moves)
  async function openAndClose() {
    fireEvent.click(screen.getByText('open'));
    await settled();
    fireEvent.click(screen.getByText('close outer'));
    await settled();
    expect(depth()).toBe(0);
  }
  async function opensWithItsOwnEntry() {
    const push = vi.spyOn(window.history, 'pushState');
    try {
      fireEvent.click(screen.getByText('open'));
      await settled();
      expect(push).toHaveBeenCalledTimes(1);
      expect(depth()).toBe(1);
    } finally { push.mockRestore(); }
    await back();
    expect(screen.queryByText('close outer')).toBeNull();
  }

  it('back from another page as it was left (the back-forward cache): those ahead aren\'t counted on', async () => {
    render(<Page />);
    await openAndClose();
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    await opensWithItsOwnEntry();
  });

  it('a link within the page (#…) takes away those ahead: not counted on', async () => {
    render(<Page />);
    await openAndClose();
    window.dispatchEvent(new Event('hashchange'));
    await opensWithItsOwnEntry();
  });

  it('gone forward where there turns out to be nothing: an entry is added after all', async () => {
    render(<Page />);
    await openAndClose();
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    try {
      fireEvent.click(screen.getByText('open'));
      await settled();
      expect(go).toHaveBeenCalledWith(1);
      expect(depth()).toBe(0);
      await act(() => new Promise((r) => setTimeout(r, 450)));
      expect(depth()).toBe(1);
    } finally { go.mockRestore(); }
    await back();
    expect(screen.queryByText('close outer')).toBeNull();
  });

  it('a page left with windows open goes back over their entries first (each would be a Back that loads it again)', async () => {
    render(<Page startOpen startInner />);
    await settled();
    expect(depth()).toBe(2);
    const load = vi.fn(() => expect(depth()).toBe(0));
    await act(async () => { leave(load); });
    expect(load).not.toHaveBeenCalled();
    await settled();
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('with nothing open the page is left at once', () => {
    const load = vi.fn();
    leave(load);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a load taken back: what is still open gets its entries again', async () => {
    render(<Page startOpen />);
    await settled();
    const load = vi.fn();
    await act(async () => { leave(load); });
    await settled();
    expect(depth()).toBe(0);
    await act(async () => { stay(); });
    await settled();
    expect(depth()).toBe(1);
    await back();
    expect(screen.queryByText('close outer')).toBeNull();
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
