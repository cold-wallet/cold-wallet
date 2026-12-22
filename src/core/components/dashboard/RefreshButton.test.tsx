import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import RefreshButton from './RefreshButton';
import type { ButtonView } from '../../refresh/describe';
import type { RefreshStore } from '../../refresh/useRefreshTracker';

const NOTHING = {};
const store: RefreshStore = { current: () => NOTHING, subscribe: () => () => undefined };

const view = (v: Partial<ButtonView>) => () => ({ spinning: false, tone: 'idle', blockedUntil: 0, title: 'Refresh', ...v } as ButtonView);

describe('RefreshButton', () => {
  it('spins and reports busy while its part loads; a click still works (it joins the request)', () => {
    const onClick = vi.fn();
    render(<RefreshButton store={store} className="act refresh" label="Refresh BTC" view={view({ spinning: true })} onClick={onClick} />);
    const button = screen.getByRole('button', { name: 'Refresh BTC' });
    expect(button.className).toContain('spinning');
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('shows a part being retried in amber, one that will not load in red', () => {
    const { rerender } = render(<RefreshButton store={store} className="act refresh" label="r" view={view({ spinning: true, tone: 'warn' })} onClick={() => undefined} />);
    expect(screen.getByRole('button').className).toContain('is-warn');
    rerender(<RefreshButton store={store} className="act refresh" label="r" view={view({ tone: 'error' })} onClick={() => undefined} />);
    expect(screen.getByRole('button').className).toContain('is-error');
  });

  it('while a rate limit holds: a click loads nothing but says how long is left; it comes back by itself', () => {
    vi.useFakeTimers();
    try {
      const until = Date.now() + 4_000;
      const onClick = vi.fn();
      render(<RefreshButton store={store} className="act refresh" label="Refresh Monobank" onClick={onClick}
                            view={(_status, now) => ({ spinning: false, tone: 'idle', blockedUntil: until, title: `available in ${Math.ceil((until - now) / 1000)} s` })} />);
      const button = screen.getByRole('button', { name: 'Refresh Monobank' }) as HTMLButtonElement;
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.title).toBe('available in 4 s');
      expect(button.className).toContain('is-waiting');
      expect(button.className).not.toContain('show-wait');   // the seconds show on hover only…

      fireEvent.click(button);
      expect(onClick).not.toHaveBeenCalled();
      expect(button.className).toContain('show-wait');       // …or for a moment after a click
      expect(screen.getByRole('status').textContent).toBe('in 4s');
      act(() => { vi.advanceTimersByTime(1_000); });
      expect(screen.getByRole('status').textContent).toBe('in 3s');

      act(() => { vi.advanceTimersByTime(3_000); });
      expect(button.getAttribute('aria-disabled')).toBeNull();
      expect(button.className).not.toContain('is-waiting');
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
  describe('held down on a touch screen', () => {
    const lines = 'Refresh WhiteBIT\nCollateral account failed: No answer · retrying in 24s\nUpdated 1 min ago';
    const touch = (el: Element, type: 'pointerDown' | 'pointerMove' | 'pointerUp', x = 10, y = 10) =>
      fireEvent[type](el, { pointerType: 'touch', clientX: x, clientY: y });
    const shown = () => document.querySelector('[role="tooltip"]');
    let onClick: ReturnType<typeof vi.fn>;
    let onRow: ReturnType<typeof vi.fn>;
    let button: HTMLElement;
    // (jsdom lays nothing out: the button where a phone shows it, or nowhere)
    let shownAt: { left: number, top: number, width: number, height: number };
    const rendered = (title: string) => (
      // (in a holding's row, which a click selects)
      <div onClick={onRow} onPointerDown={onRow}>
        <RefreshButton store={store} className="act refresh" label="Refresh WhiteBIT" view={view({ tone: 'warn', title })} onClick={onClick} />
      </div>
    );
    let rerender: (ui: React.ReactElement) => void;
    beforeEach(() => {
      vi.useFakeTimers();
      onClick = vi.fn();
      onRow = vi.fn();
      shownAt = { left: 100, top: 300, width: 24, height: 24 };
      vi.spyOn(HTMLButtonElement.prototype, 'getBoundingClientRect').mockImplementation(() => {
        const { left, top, width, height } = shownAt;
        return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
      });
      ({ rerender } = render(rendered(lines)));
      button = screen.getByRole('button', { name: 'Refresh WhiteBIT' });
      onRow.mockClear();
    });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
    const hold = () => {
      touch(button, 'pointerDown');
      act(() => { vi.advanceTimersByTime(500); });
    };

    it('says what its tooltip says, and the tap that ends the press refreshes nothing', () => {
      touch(button, 'pointerDown');
      act(() => { vi.advanceTimersByTime(499); });
      expect(shown()).toBeNull();
      act(() => { vi.advanceTimersByTime(1); });
      const tip = shown() as HTMLElement;
      expect([...tip.children].map((line) => [line.className, line.textContent])).toEqual([
        ['refresh-tip__head', 'Refresh WhiteBIT'],
        ['refresh-tip__line', 'Collateral account failed: No answer · retrying in 24s'],
        ['refresh-tip__when', 'Updated 1 min ago'],
      ]);
      expect(tip.className).toContain('refresh-tip--warn');
      expect(button.getAttribute('aria-describedby')).toBe(tip.id);
      touch(button, 'pointerUp');
      fireEvent.click(button);
      expect(onClick).not.toHaveBeenCalled();
      // (a tap on the tip keeps it, and is no tap of the row the button is in; one elsewhere closes it, and the next
      // tap of the button refreshes)
      onRow.mockClear();
      fireEvent.pointerDown(tip);
      fireEvent.click(tip);
      expect(shown()).not.toBeNull();
      expect(onRow).not.toHaveBeenCalled();
      fireEvent.pointerDown(document.body);
      expect(shown()).toBeNull();
      touch(button, 'pointerDown');
      touch(button, 'pointerUp');
      fireEvent.click(button);
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('a tap refreshes and shows nothing; a finger that moves scrolls', () => {
      touch(button, 'pointerDown');
      act(() => { vi.advanceTimersByTime(200); });
      touch(button, 'pointerUp');
      fireEvent.click(button);
      act(() => { vi.advanceTimersByTime(1_000); });
      expect(onClick).toHaveBeenCalledTimes(1);
      expect(shown()).toBeNull();

      touch(button, 'pointerDown');
      touch(button, 'pointerMove', 10, 30);
      act(() => { vi.advanceTimersByTime(1_000); });
      expect(shown()).toBeNull();
    });

    it('closes when its button is no longer shown (a phone\'s row no longer failing)', () => {
      hold();
      expect(shown()).not.toBeNull();
      shownAt = { left: 0, top: 0, width: 0, height: 0 };
      rerender(rendered('Refresh WhiteBIT\nUpdated just now'));
      expect(shown()).toBeNull();
    });

    it('a press that sent no click (Android) keeps no later click from refreshing', () => {
      hold();
      touch(button, 'pointerUp');
      act(() => { vi.advanceTimersByTime(400); });
      fireEvent.keyDown(document, { key: 'Escape' });
      fireEvent.click(button); // (Enter, or a screen reader)
      expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('a scroll closes it; a mouse held down shows nothing (it has the tooltip on hover)', () => {
      touch(button, 'pointerDown');
      act(() => { vi.advanceTimersByTime(500); });
      expect(shown()).not.toBeNull();
      fireEvent.scroll(window);
      expect(shown()).toBeNull();

      fireEvent.pointerDown(button, { pointerType: 'mouse' });
      act(() => { vi.advanceTimersByTime(1_000); });
      expect(shown()).toBeNull();
    });
  });
});
