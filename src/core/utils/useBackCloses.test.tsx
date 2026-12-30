import React, { useState } from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useBackCloses, { leave, stay, walletOpened } from './useBackCloses';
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

  it('closed by its own button, the page goes back over the window\'s entry: Back and Forward then open nothing', async () => {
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
    // (one of its own was ahead, and is gone since)
    await openAndClose();
    const hide = showEntries(() => 0, 1);
    const push = vi.spyOn(window.history, 'pushState');
    try {
      fireEvent.click(screen.getByText('open'));
      await settled();
      expect(push).toHaveBeenCalledTimes(1);
      expect(depth()).toBe(1);
    } finally { push.mockRestore(); hide(); }
  });

  // (Chrome shows it as of the same document, and loads the page anew to go into it: the wallet locks)
  it('an entry ahead kept from before the browser closed the tab isn\'t gone into: one is added, and gone into from then on', async () => {
    render(<Page />);
    await settled();
    const hide = showEntries(() => 2);
    const push = vi.spyOn(window.history, 'pushState'), go = vi.spyOn(window.history, 'go');
    try {
      fireEvent.click(screen.getByText('open'));
      await settled();
      expect([push.mock.calls.length, go.mock.calls]).toEqual([1, []]);
      expect(depth()).toBe(1);
      fireEvent.click(screen.getByText('close outer'));
      await settled();
      fireEvent.click(screen.getByText('open'));
      await settled();
      // (its own one, and not the one after it for the window inside)
      expect([push.mock.calls.length, go.mock.calls]).toEqual([1, [[-1], [1]]]);
      fireEvent.click(screen.getByText('open inner'));
      await settled();
      expect([push.mock.calls.length, go.mock.calls.length, depth()]).toEqual([2, 2, 2]);
    } finally { push.mockRestore(); go.mockRestore(); hide(); }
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

  // (an entry added on Back, not on a tap, is one the browser's Back skips: the next Back would leave the page)
  it.each([['shown by the browser', true], ['not shown', false]])('back as it was left with a window open: a step gone back to goes forward into its entry again, none added (entries %s)', async (_, shown) => {
    function Steps() {
      const [step, setStep] = useState(3);
      useBackCloses(step > 0 && (() => setStep((s) => s - 1)));
      return <p>step {step}</p>;
    }
    render(<Steps />);
    await settled();
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
    const hide = shown ? showEntries(() => 1 - depth()) : () => undefined;
    const push = vi.spyOn(window.history, 'pushState');
    try {
      for (const step of [2, 1]) {
        await back();
        expect(screen.getByText(`step ${step}`)).toBeTruthy();
        expect([push.mock.calls.length, depth()]).toEqual([0, 1]);
      }
      await back();
      expect(screen.getByText('step 0')).toBeTruthy();
      expect(depth()).toBe(0);
    } finally { push.mockRestore(); hide(); }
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

  // (the browser not making the move: nothing says so)
  it.each([['the window', 1], ['the window inside', 2]])('gone back over the entry of %s closed, and the browser doesn\'t move: the next one still has an entry, and Back closes it', async (_, deep) => {
    render(<Page startOpen startInner={deep === 2} />);
    await settled();
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => undefined);
    try {
      fireEvent.click(screen.getByText(deep === 2 ? 'close inner' : 'close outer'));
      await act(() => new Promise((r) => setTimeout(r, 850)));
      expect(go).toHaveBeenCalledTimes(1);
      expect(depth()).toBe(deep - 1);
    } finally { go.mockRestore(); }
    fireEvent.click(screen.getByText(deep === 2 ? 'open inner' : 'open'));
    await settled();
    expect(depth()).toBe(deep);
    await back();
    expect(screen.queryByText(deep === 2 ? 'close inner' : 'close outer')).toBeNull();
    expect(!!screen.queryByText('close outer')).toBe(deep === 2);
    expect(depth()).toBe(deep - 1);
  });

  // (Chrome loads the page anew to go into one kept from before it closed the tab: its Forward would lock the wallet)
  describe('entries ahead kept from before the browser closed the tab', () => {
    const activation = (isActive: boolean) => Object.defineProperty(navigator, 'userActivation', { value: { isActive }, configurable: true });
    afterEach(() => { delete (navigator as unknown as { userActivation?: unknown }).userActivation; });
    /** what `act` adds and how it moves, with `ahead` entries of this page ahead, then `other` of another page */
    async function movesOn(doIt: () => void, ahead: number, other = 0) {
      const hide = showEntries(() => ahead, other);
      const push = vi.spyOn(window.history, 'pushState'), go = vi.spyOn(window.history, 'go');
      try {
        doIt();
        await settled();
        return { added: push.mock.calls.length, went: go.mock.calls.map(([n]) => n) };
      } finally { push.mockRestore(); go.mockRestore(); hide(); }
    }
    const tap = () => { fireEvent.click(document.body); };

    it.each([['a tap', tap], ['a key', () => { fireEvent.keyDown(document.body, { key: '7' }); }]])('taken away on %s, once: an entry added and gone back over, the router\'s state and what is open as they were', async (_, doIt) => {
      window.history.replaceState({ idx: 4 }, '');
      render(<Page />);
      await settled();
      expect(await movesOn(doIt, 2)).toEqual({ added: 1, went: [-1] });
      expect([depth(), window.history.state.idx]).toEqual([0, 4]);
      expect(await movesOn(doIt, 2)).toEqual({ added: 0, went: [] });
      // Forward goes into the page's own one now, and comes straight back
      await forward();
      expect(depth()).toBe(0);
      expect(screen.queryByText('close outer')).toBeNull();
      // a window opened then goes into it as well
      expect(await movesOn(() => { fireEvent.click(screen.getByText('open')); }, 1)).toEqual({ added: 0, went: [1] });
      await back();
      expect(screen.queryByText('close outer')).toBeNull();
    });

    // (the browser's own keys load the page just after the page is told of them, and the move would take that back;
    // Enter and Space are a click then, where they press something)
    it.each([['F5', { key: 'F5' }], ['Cmd+R', { key: 'r', metaKey: true }], ['Ctrl+R', { key: 'r', ctrlKey: true }], ['Alt and a letter', { key: 'd', altKey: true }],
      ['Tab', { key: 'Tab' }], ['Enter', { key: 'Enter' }], ['Space', { key: ' ' }]])('not on %s; with the next tap', async (_, key) => {
      expect(await movesOn(() => { fireEvent.keyDown(document.body, key); }, 1)).toEqual({ added: 0, went: [] });
      expect(await movesOn(tap, 1)).toEqual({ added: 1, went: [-1] });
    });

    it('not on a key without a name (a browser filling a field in): no error either', async () => {
      const onError = vi.fn((e: ErrorEvent) => e.preventDefault());
      window.addEventListener('error', onError);
      try {
        expect(await movesOn(() => { document.body.dispatchEvent(new Event('keydown', { bubbles: true })); }, 1)).toEqual({ added: 0, went: [] });
        expect(onError).not.toHaveBeenCalled();
      } finally { window.removeEventListener('error', onError); }
    });

    // (Chrome takes the load back for a move through the history)
    const load = () => { window.dispatchEvent(new Event('beforeunload')); };
    it.each([['begun before the tap', () => { load(); tap(); }], ['begun by the tap itself', () => { tap(); load(); }],
      ['a character typed meanwhile', () => { load(); fireEvent.keyDown(document.body, { key: '7' }); }]])('not while a page is being loaded: %s', async (_, doIt) => {
      expect(await movesOn(doIt, 1)).toEqual({ added: 0, went: [] });
      expect(await movesOn(tap, 1)).toEqual({ added: 0, went: [] });
    });

    it.each([['taken back', () => stay()], ['made, and the page come back to as it was', () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })); }]])('a load %s: with the next tap', async (_, over) => {
      load();
      over();
      await settled();
      expect(await movesOn(tap, 1)).toEqual({ added: 1, went: [-1] });
    });

    // (a passkey asked for by itself opens it: the browser counts no tap then)
    describe('the wallet opened with no touch of the page', () => {
      beforeEach(() => { activation(false); });

      it('taken away, once; the router\'s state and what is open as they were', async () => {
        window.history.replaceState({ idx: 4 }, '');
        render(<Page />);
        await settled();
        expect(await movesOn(walletOpened, 2)).toEqual({ added: 1, went: [-1] });
        expect([depth(), window.history.state.idx]).toEqual([0, 4]);
        // (opened again after a lock, or tapped: these are the page's own)
        expect(await movesOn(walletOpened, 1)).toEqual({ added: 0, went: [] });
        activation(true);
        expect(await movesOn(tap, 1)).toEqual({ added: 0, went: [] });
      });

      it('a window opened then has its entry, and Back closes it', async () => {
        render(<Page />);
        await movesOn(walletOpened, 1);
        activation(true);
        fireEvent.click(screen.getByText('open'));
        await settled();
        expect(depth()).toBe(1);
        await back();
        expect(screen.queryByText('close outer')).toBeNull();
        expect(depth()).toBe(0);
      });

      it('a window that opens with it has its entry in their place: nothing else added', async () => {
        render(<Page />);
        await settled();
        expect(await movesOn(() => { walletOpened(); fireEvent.click(screen.getByText('open')); }, 1)).toEqual({ added: 1, went: [] });
        expect(depth()).toBe(1);
      });

      it('none ahead, or another page: nothing added', async () => {
        expect(await movesOn(walletOpened, 0)).toEqual({ added: 0, went: [] });
        expect(await movesOn(walletOpened, 0, 1)).toEqual({ added: 0, went: [] });
      });

      it('not while a page is being loaded; with the first tap once that is taken back', async () => {
        expect(await movesOn(() => { load(); walletOpened(); }, 1)).toEqual({ added: 0, went: [] });
        stay();
        await settled();
        activation(true);
        expect(await movesOn(tap, 1)).toEqual({ added: 1, went: [-1] });
      });
    });

    it('taken away also where what is tapped keeps the tap to itself', async () => {
      render(<button onClick={(e) => { e.nativeEvent.stopImmediatePropagation(); e.stopPropagation(); }}>own</button>);
      expect(await movesOn(() => { fireEvent.click(screen.getByText('own')); }, 1)).toEqual({ added: 1, went: [-1] });
    });

    it('not without a tap the browser counts (it would skip the page\'s own entry on Back); with the next one', async () => {
      activation(false);
      expect(await movesOn(tap, 1)).toEqual({ added: 0, went: [] });
      activation(true);
      expect(await movesOn(tap, 1)).toEqual({ added: 1, went: [-1] });
    });

    it('a window opened with the tap has its entry in their place: nothing else added', async () => {
      render(<Page />);
      await settled();
      expect(await movesOn(() => { fireEvent.click(screen.getByText('open')); }, 2)).toEqual({ added: 1, went: [] });
      expect(depth()).toBe(1);
      await back();
      expect(screen.queryByText('close outer')).toBeNull();
    });

    it('a move under way: with the next tap', async () => {
      render(<Page startOpen />);
      await settled();
      // (one of its own closed as the tap comes)
      expect((await movesOn(() => { fireEvent.click(screen.getByText('close outer')); }, 1)).added).toBe(0);
      window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }));
      expect(await movesOn(tap, 1)).toEqual({ added: 1, went: [-1] });
    });

    // (Forward goes to them as it should: another page of the site, or the same address loaded at another time)
    it.each([['another page', '/terms', true], ['the same address, loaded apart', '', false]])('left alone: %s ahead', async (_, path, sameDocument) => {
      const url = location.href, all = [{ url, sameDocument: true, index: 0 }, { url: path ? new URL(path, url).href : url, sameDocument, index: 1 }];
      Object.defineProperty(window, 'navigation', { value: { currentEntry: all[0], entries: () => all }, configurable: true });
      const push = vi.spyOn(window.history, 'pushState');
      try {
        tap();
        await settled();
        expect(push).not.toHaveBeenCalled();
      } finally { push.mockRestore(); delete (window as unknown as { navigation?: unknown }).navigation; }
    });

    it('none ahead: not looked for again on later taps', async () => {
      expect(await movesOn(tap, 0)).toEqual({ added: 0, went: [] });
      const entries = vi.fn(() => []);
      Object.defineProperty(window, 'navigation', { value: { currentEntry: { url: location.href, sameDocument: true, index: 0 }, entries }, configurable: true });
      try {
        tap();
        await settled();
        expect(entries).not.toHaveBeenCalled();
      } finally { delete (window as unknown as { navigation?: unknown }).navigation; }
    });

    it('left alone where they are the page\'s own, and where the browser doesn\'t show its entries', async () => {
      render(<Page startOpen />);
      await settled();
      await back();
      expect(depth()).toBe(0);
      expect(await movesOn(tap, 1)).toEqual({ added: 0, went: [] });
      const push = vi.spyOn(window.history, 'pushState');
      try { tap(); await settled(); expect(push).not.toHaveBeenCalled(); } finally { push.mockRestore(); }
    });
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

/** a window with a box: its own buttons and a field, one button off and one hidden */
function Box({ name, onClose, blocked, children }: { name: string; onClose: () => void; blocked?: boolean; children?: React.ReactNode }) {
  const box = React.useRef<HTMLDivElement>(null);
  useBackCloses(onClose, blocked, box);
  return (
    <div role="dialog" aria-label={name} ref={box} tabIndex={-1}>
      <button>{name} first</button>
      <button disabled>{name} off</button>
      <input aria-label={`${name} field`} />
      <code tabIndex={-1}>{name} text</code>
      <button hidden>{name} hidden</button>
      <a href="#x">{name} last</a>
      {children}
    </div>
  );
}

function Windows({ onOuter = () => undefined, blocked = false }: { onOuter?: () => void; blocked?: boolean }) {
  const [open, setOpen] = useState(false);
  const [inner, setInner] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>open</button>
      <button>under</button>
      {open && (
        <Box name="outer" onClose={() => { onOuter(); setOpen(false); }} blocked={blocked}>
          <button onClick={() => setInner(true)}>open inner</button>
          {inner && <Box name="inner" onClose={() => setInner(false)} />}
        </Box>
      )}
    </>
  );
}

const focused = () => (document.activeElement as HTMLElement | null)?.textContent || document.activeElement?.getAttribute('aria-label');
const key = (key: string, more: Partial<KeyboardEventInit> = {}) => fireEvent.keyDown(document.activeElement ?? window, { key, ...more });

describe('a window and the keyboard', () => {
  it('Escape closes the one on top, the keyboard back on what opened it; then the one under it', () => {
    render(<Windows />);
    const opener = screen.getByText('open');
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'outer' }));
    // (opened right after, without a pause: still the one on top)
    screen.getByText('open inner').focus();
    fireEvent.click(screen.getByText('open inner'));
    expect(key('Escape')).toBe(false);
    expect(screen.queryByRole('dialog', { name: 'inner' })).toBeNull();
    expect(focused()).toBe('open inner');
    key('Escape');
    expect(screen.queryByRole('dialog', { name: 'outer' })).toBeNull();
    expect(document.activeElement).toBe(opener);
    // (nothing open: Escape is no one's)
    expect(key('Escape')).toBe(true);
  });

  it('Tab goes round what is in the window on top, skipping what is off or hidden, and never out to the page', () => {
    render(<Windows />);
    fireEvent.click(screen.getByText('open'));
    const seen = [];
    for (let i = 0; i < 5; i++) { expect(key('Tab')).toBe(false); seen.push(focused()); }
    expect(seen).toEqual(['outer first', 'outer field', 'outer last', 'open inner', 'outer first']);
    key('Tab', { shiftKey: true });
    expect(focused()).toBe('open inner');
    // from outside it (a tap on the page under it took the focus): into it
    screen.getByText('under').focus();
    key('Tab', { shiftKey: true });
    expect(focused()).toBe('open inner');
    // (from what Tab doesn't stop at, between them: on to the one after it, or back to the one before it)
    const text = screen.getByText('outer text');
    text.focus();
    key('Tab');
    expect(focused()).toBe('outer last');
    text.focus();
    key('Tab', { shiftKey: true });
    expect(focused()).toBe('outer field');
    fireEvent.click(screen.getByText('open inner'));
    const inner = [];
    for (let i = 0; i < 4; i++) { key('Tab'); inner.push(focused()); }
    expect(inner).toEqual(['inner first', 'inner field', 'inner last', 'inner first']);
  });

  it('with nothing in it to go to (all off while it works), Tab takes the keyboard into the window and keeps it there', () => {
    function Busy() {
      const box = React.useRef<HTMLDivElement>(null);
      useBackCloses(() => undefined, true, box);
      return <div role="dialog" aria-label="busy" ref={box} tabIndex={-1}><button disabled>Cancel</button></div>;
    }
    render(<><button>under</button><Busy /></>);
    screen.getByText('under').focus();
    expect(key('Tab')).toBe(false);
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'busy' }));
    key('Tab', { shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'busy' }));
  });

  it('while it can\'t be left, Escape does nothing and isn\'t passed on', () => {
    const onOuter = vi.fn();
    render(<Windows onOuter={onOuter} blocked />);
    fireEvent.click(screen.getByText('open'));
    expect(key('Escape')).toBe(false);
    expect(onOuter).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'outer' })).toBeTruthy();
  });

  it('leaves a key that something in it took already (a list, a menu), and one typed with a modifier or while composing', () => {
    const onOuter = vi.fn();
    render(<Windows onOuter={onOuter} />);
    fireEvent.click(screen.getByText('open'));
    const field = screen.getByLabelText('outer field');
    field.focus();
    field.addEventListener('keydown', (e) => { if ((e as KeyboardEvent).key === 'Escape' && !(e as KeyboardEvent).shiftKey) e.preventDefault(); });
    key('Escape');
    key('Escape', { isComposing: true, shiftKey: true });
    key('Escape', { ctrlKey: true, shiftKey: true });
    key('Tab', { altKey: true });
    expect(onOuter).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(field);
    // (one no one took: it leaves the field, then the next closes)
    key('Escape', { shiftKey: true });
    key('Escape', { shiftKey: true });
    expect(onOuter).toHaveBeenCalledTimes(1);
  });

  it('Escape in a field leaves the field, what is typed kept, the keyboard on the window; the next one closes it', () => {
    const onOuter = vi.fn();
    render(<Windows onOuter={onOuter} />);
    fireEvent.click(screen.getByText('open'));
    const field = screen.getByLabelText('outer field') as HTMLInputElement;
    field.focus();
    fireEvent.change(field, { target: { value: 'a long key' } });
    expect(key('Escape')).toBe(false);
    expect(onOuter).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'outer' }));
    expect(field.value).toBe('a long key');
    // (Tab goes on from the field left: to the one after it, or back to the one before it)
    key('Tab');
    expect(focused()).toBe('outer last');
    field.focus();
    key('Escape');
    key('Tab', { shiftKey: true });
    expect(focused()).toBe('outer first');
    key('Escape');
    expect(onOuter).toHaveBeenCalledTimes(1);
  });

  it('under StrictMode (its effects taken off and put on again as it opens), closing still gives the keyboard back, each time', () => {
    render(<React.StrictMode><Windows /></React.StrictMode>);
    const opener = screen.getByText('open');
    for (let i = 0; i < 2; i++) {
      opener.focus();
      fireEvent.click(opener);
      expect(document.activeElement).toBe(screen.getByRole('dialog', { name: 'outer' }));
      key('Escape');
      expect(screen.queryByRole('dialog', { name: 'outer' })).toBeNull();
      expect(document.activeElement).toBe(opener);
    }
  });

  it('Escape held: one window closes, not the one under it', () => {
    const onOuter = vi.fn();
    render(<Windows onOuter={onOuter} />);
    fireEvent.click(screen.getByText('open'));
    fireEvent.click(screen.getByText('open inner'));
    key('Escape');
    expect(screen.queryByRole('dialog', { name: 'inner' })).toBeNull();
    expect(key('Escape', { repeat: true })).toBe(false);
    key('Escape', { repeat: true });
    expect(onOuter).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'outer' })).toBeTruthy();
  });

  it('a window opened from one that closes as it opens: on closing, the keyboard goes back where that one\'s did', () => {
    function Swap() {
      const [shown, setShown] = useState<'none' | 'first' | 'second'>('none');
      return (
        <>
          <button onClick={() => setShown('first')}>open</button>
          {shown === 'first' && <Box name="first" onClose={() => setShown('none')}><button onClick={() => setShown('second')}>next</button></Box>}
          {shown === 'second' && <Box name="second" onClose={() => setShown('none')} />}
        </>
      );
    }
    render(<Swap />);
    const opener = screen.getByText('open');
    opener.focus();
    fireEvent.click(opener);
    const next = screen.getByText('next');
    next.focus();
    fireEvent.click(next);
    expect(screen.getByRole('dialog', { name: 'second' }).contains(document.activeElement)).toBe(true);
    key('Escape');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('a field that takes the keyboard as it opens keeps it, and closing still gives it back', () => {
    function WithField({ onClose }: { onClose: () => void }) {
      const box = React.useRef<HTMLDivElement>(null);
      useBackCloses(onClose, false, box);
      return <div ref={box} tabIndex={-1}><input aria-label="typed" autoFocus /></div>;
    }
    function P() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>open</button>{open && <WithField onClose={() => setOpen(false)} />}</>;
    }
    render(<P />);
    const opener = screen.getByText('open');
    opener.focus();
    fireEvent.click(opener);
    expect(document.activeElement).toBe(screen.getByLabelText('typed'));
    key('Escape');
    key('Escape');
    expect(document.activeElement).toBe(opener);
  });
});
