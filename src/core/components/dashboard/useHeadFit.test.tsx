import React, { useRef } from 'react';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import useHeadFit from './useHeadFit';

// jsdom lays nothing out: each element's sizes are given here, the head's width needed by the step it is at
let needed: (fit: string) => number = () => 0;
let panelSize = { w: 600, h: 300 };

function Panel({ dep = 0 }: { dep?: number }) {
  const head = useRef<HTMLDivElement | null>(null);
  useHeadFit(head, [dep]);
  return (
    <div className="panel" data-testid="panel"
      ref={(el) => {
        if (!el) return;
        Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => panelSize.w });
        Object.defineProperty(el, 'clientHeight', { configurable: true, get: () => panelSize.h });
      }}>
      <div ref={(el) => {
        head.current = el;
        if (!el) return;
        Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => 400 });
        Object.defineProperty(el, 'scrollWidth', { configurable: true, get: () => needed(el.dataset.fit ?? '') });
      }} data-testid="head" />
    </div>
  );
}

const sideways = (matches: boolean) => vi.stubGlobal('matchMedia', (q: string) => ({ matches, media: q }));

describe("Allocation's head", () => {
  afterEach(() => { vi.unstubAllGlobals(); panelSize = { w: 600, h: 300 }; });

  it('lets go of what it needs to, a step at a time, until its line fits', () => {
    needed = (fit) => ({ '': 520, notitle: 450, 'notitle narrow': 390 } as Record<string, number>)[fit] ?? 380;
    const { getByTestId } = render(<Panel />);
    expect(getByTestId('head').dataset.fit).toBe('notitle narrow');
  });

  it('keeps all of it where it fits', () => {
    needed = () => 400;
    const { getByTestId } = render(<Panel />);
    expect(getByTestId('head').dataset.fit).toBe('');
  });

  it('goes on lines of its own, its title back, where nothing else does', () => {
    needed = () => 900;
    const { getByTestId } = render(<Panel />);
    expect(getByTestId('head').dataset.fit).toBe('wrap narrow icon');
  });

  it('fits again when what it holds changes', () => {
    needed = () => 400;
    const { getByTestId, rerender } = render(<Panel dep={1} />);
    expect(getByTestId('head').dataset.fit).toBe('');
    needed = (fit) => (fit === '' ? 480 : 380);
    rerender(<Panel dep={2} />);
    expect(getByTestId('head').dataset.fit).toBe('notitle');
  });

  it('on a phone on its side, goes above the donut where the panel is hardly wider than tall', () => {
    needed = () => 0;
    sideways(true);
    panelSize = { w: 330, h: 300 };
    expect(render(<Panel />).getByTestId('panel').dataset.shape).toBe('tall');
  });

  it('stays beside it where the panel is wider, or the phone upright', () => {
    needed = () => 0;
    sideways(true);
    panelSize = { w: 400, h: 300 };
    expect(render(<Panel />).getByTestId('panel').dataset.shape).toBeUndefined();
    sideways(false);
    panelSize = { w: 330, h: 300 };
    expect(render(<Panel />).getAllByTestId('panel')[1].dataset.shape).toBeUndefined();
  });
});
