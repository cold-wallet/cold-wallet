import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import TreemapChart from './TreemapChart';
import type { ArcSeg, ClassSlice } from '../../ui/portfolio';

const classes: ClassSlice[] = [{ key: 'fiat', label: 'Fiat', usd: 10_000, pct: 100, color: '#2a5' }];
const seg = (id: string, label: string, usd: number, amount: string, fullName: string): ArcSeg => ({
  a0: 0, a1: 0, usd, pct: usd / 100, color: '#2a5', label, key: 'hold:' + id, id, kind: 'fiat',
  srcLabel: 'Manual', amount, scale: 2, unitUsd: usd / Number(amount), fullName,
});
// one big tile and one too narrow for its amount
const leafSegs = [seg('a', 'USD', 9_700, '9700', 'USD cash'), seg('b', 'UAH', 300, '12500.55', 'UAH deposit')];

const draw = (hidden = false) =>
  render(<TreemapChart classes={classes} leafSegs={leafSegs} hot={null} setHot={vi.fn()} hidden={hidden} />);

describe('TreemapChart', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  describe('before its box is measured', () => {
    it('labels big tiles without amounts', () => {
      draw();
      expect(screen.getByText('USD')).toBeTruthy();
      expect(screen.queryByText('9,700')).toBeNull();
    });
    it('names the amount in the tooltip, unless amounts are hidden', () => {
      const { container, unmount } = draw();
      expect(container.querySelector('[aria-label^="12,500.55 UAH · UAH deposit · Manual"]')).toBeTruthy();
      unmount();
      const hidden = draw(true);
      expect(hidden.container.querySelector('[aria-label^="UAH deposit · Manual"]')).toBeTruthy();
      expect(hidden.container.textContent).not.toContain('12,500');
    });
  });

  it('says beside a tile pointed at or tapped what it doesn\'t say itself, unless amounts are hidden', () => {
    const tip = (hot: string | null, hidden = false) => {
      const { container, unmount } = render(<TreemapChart classes={classes} leafSegs={leafSegs} hot={hot} setHot={vi.fn()} hidden={hidden} />);
      const text = [...container.querySelectorAll('.tm-tip > *')].map((e) => e.textContent);
      unmount();
      return text;
    };
    expect(tip(null)).toEqual([]);
    expect(tip('hold:b')).toEqual(['UAH deposit · Manual', '12,500.55\u00A0UAH · 3.00%']);
    expect(tip('hold:b', true)).toEqual(['UAH deposit · Manual', '3.00%']);
  });

  it('takes the focus at a phone\'s first tap after the lock screen went away from under the finger, and at a tap', () => {
    const setHot = vi.fn();
    const { container } = render(<TreemapChart classes={classes} leafSegs={leafSegs} hot={null} setHot={setHot} hidden={false} />);
    const tile = container.querySelector('.tm-cell:not(.tm-probe)') as HTMLElement;
    // a mouseover "from" the page under what is gone, with no mouseout at it: React's mouseenter never comes
    tile.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: container.querySelector('.treemap') }));
    expect(setHot).toHaveBeenLastCalledWith('hold:a');
    setHot.mockClear();
    fireEvent.click(tile);
    expect(setHot).toHaveBeenLastCalledWith('hold:a');
  });

  it('names neither fiat nor crypto: their shares are on the cards', () => {
    const { container } = draw();
    expect(container.querySelector('.tm-group')).toBeTruthy();
    expect(container.textContent).not.toMatch(/Fiat|Crypto/i);
  });

  it('writes in dark on light tiles only', () => {
    const { container } = render(<TreemapChart classes={classes} hot={null} setHot={vi.fn()} hidden={false}
      leafSegs={[{ ...leafSegs[0], color: '#0e4a38' }, { ...leafSegs[1], color: '#93d9b9' }]} />);
    const light = [...container.querySelectorAll('.tm-cell:not(.tm-probe)')].map((t) => t.classList.contains('tm-cell--light'));
    expect(light).toEqual([false, true]);
  });

  it('dims the other tiles only for a key that has a tile', () => {
    const at = (hot: string | null, segs = leafSegs) =>
      <TreemapChart classes={classes} leafSegs={segs} hot={hot} setHot={vi.fn()} hidden={false} />;
    const { container, rerender } = render(at('hold:b'));
    const dimmed = () => !!container.querySelector('.treemap.has-hover');
    expect(dimmed()).toBe(true);
    // the holding lost its price under the pointer: its tile is gone
    rerender(at('hold:b', [leafSegs[0]]));
    expect(dimmed()).toBe(false);
    // the donut's currency or type, focused just before the switch to the treemap
    rerender(at('cur:USD'));
    expect(dimmed()).toBe(false);
    rerender(at('type:fiat'));
    expect(dimmed()).toBe(false);
  });

  describe('measured', () => {
    let lineHeight: number;
    let measureText: ReturnType<typeof vi.fn<[string], { width: number }>>;
    beforeEach(() => {
      // a 600×300 treemap; every line 15px tall; 7px a character
      lineHeight = 15;
      measureText = vi.fn((t: string) => ({ width: t.length * 7 }));
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(600);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(300);
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ height: lineHeight, width: 0 } as DOMRect));
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        { font: '', measureText } as unknown as CanvasRenderingContext2D);
    });

    it('keeps a tip inside the treemap: over the middle of a tile with no room above or under it, moved back from an edge', () => {
      const rect = (left: number, width: number, height = 15, top = 0) =>
        ({ left, width, height, right: left + width, top, bottom: top + height, x: left, y: top, toJSON: () => ({}) }) as DOMRect;
      // the tip, drawn first from the tile's right edge, would end 100 px past the treemap's
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        if (this.classList.contains('treemap')) return rect(0, 600, 300);
        if (this.classList.contains('tm-tip')) return rect(500, 200, 40, 130);
        return rect(0, 0);
      });
      render(<TreemapChart classes={classes} leafSegs={leafSegs} hot="hold:b" setHot={vi.fn()} hidden={false} />);
      const tip = document.querySelector('.tm-tip') as HTMLElement;
      // UAH is as tall as the treemap
      expect(tip.style.top).toBe('50%');
      expect(tip.style.transform).toBe('translate(-104px, 0px) translateY(-50%)');
    });

    it('puts a tip on the side of its tile it fits on by its height, over the middle where neither has room', () => {
      // half the treemap, then two quarters on top of each other: the lower one has 150 px above it (and a
      // name longer than it is wide: it has a tip)
      const segs = [seg('a', 'USD', 5_000, '5000', 'USD cash'), seg('b', 'EUR', 2_500, '2500', 'EUR cash'), seg('c', 'UAH', 2_500, '100000', 'UAH deposit kept at a savings bank in another city for a while')];
      const placed = (tipHeight: number) => {
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
          const rect = (width: number, height: number, top = 0) =>
            ({ left: 0, width, height, right: width, top, bottom: top + height, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
          if (this.classList.contains('treemap')) return rect(600, 300);
          if (this.classList.contains('tm-tip')) return rect(100, tipHeight, 20);
          return rect(0, lineHeight);
        });
        const { container, unmount } = render(<TreemapChart classes={classes} leafSegs={segs} hot="hold:c" setHot={vi.fn()} hidden={false} />);
        const tip = container.querySelector('.tm-tip') as HTMLElement;
        const at = { top: tip.style.top, bottom: tip.style.bottom };
        unmount();
        return at;
      };
      expect(placed(40).bottom).not.toBe('');
      // one that wraps onto more lines is taller than the 150 px above
      expect(placed(200)).toEqual({ top: '75%', bottom: '' });
    });

    it('has no tip in the expanded view: the line under its title says it', () => {
      render(<TreemapChart detailed classes={classes} leafSegs={leafSegs} hot="hold:b" setHot={vi.fn()} hidden={false} />);
      expect(document.querySelector('.tm-tip')).toBeNull();
    });

    it('measures its texts again once a font has loaded', () => {
      const fonts = new EventTarget();
      Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
      try {
        // at first nothing on the page has a size to read
        lineHeight = 0;
        draw();
        expect(screen.queryByText('9,700')).toBeNull();
        lineHeight = 15;
        act(() => { fonts.dispatchEvent(new Event('loadingdone')); });
        expect(screen.getByText('9,700')).toBeTruthy();
      } finally {
        delete (document as { fonts?: unknown }).fonts;
      }
    });

    it('measures nothing again on hover', () => {
      // the hovered tile is the parent's state, as on the dashboard
      function Hover() {
        const [hot, setHot] = React.useState<string | null>(null);
        return <TreemapChart classes={classes} leafSegs={leafSegs} hot={hot} setHot={setHot} hidden={false} />;
      }
      const { container } = render(<Hover />);
      const before = measureText.mock.calls.length;
      expect(before).toBeGreaterThan(0);
      fireEvent.mouseEnter(container.querySelector('.tm-cell:not(.tm-probe)') as HTMLElement);
      expect(container.querySelector('.treemap.has-hover')).toBeTruthy();
      expect(measureText.mock.calls.length).toBe(before);
    });

    it('shows the name and the amount where they fit whole, and nothing where even the ticker does not', () => {
      draw();
      // (with its source, as in the legend)
      expect(screen.getByText('USD cash · Manual')).toBeTruthy();
      // USD fills 97% of 600 px; UAH is 18 px wide: no room even for its ticker
      expect(screen.getByText('9,700')).toBeTruthy();
      expect(screen.queryByText('12,500.55')).toBeNull();
    });
    it('gives no tooltip to a tile that shows its amount, and keeps it on the others', () => {
      const { container, rerender } = draw();
      expect(screen.getByText('9,700').closest('.tm-cell')?.getAttribute('aria-label')).toBeNull();
      expect(container.querySelector('[aria-label^="12,500.55 UAH · UAH deposit · Manual"]')).toBeTruthy();
      // nor a tip beside it while it is pointed at
      rerender(<TreemapChart classes={classes} leafSegs={leafSegs} hot="hold:a" setHot={vi.fn()} hidden={false} />);
      expect(container.querySelector('.tm-tip')).toBeNull();
    });
    it('says on a tile called as another is its source, as the donut\'s labels do', () => {
      const [one] = leafSegs;
      const twice = ['Main', 'Savings'].map((srcLabel, i) => ({ ...one, key: 'hold:t' + i, id: 't' + i, srcLabel, usd: 5000, pct: 50 }));
      const { container } = render(<TreemapChart classes={[{ ...classes[0], usd: 10000 }]} leafSegs={twice} hot="hold:t1" setHot={vi.fn()} hidden={false} />);
      expect(screen.getAllByText('9,700')).toHaveLength(2);
      expect([...container.querySelectorAll('.tm-cell:not(.tm-probe) b')].map((e) => e.textContent).sort()).toEqual([`${one.fullName} · Main`, `${one.fullName} · Savings`]);
      // (told on the tile: nothing beside it to repeat it)
      expect(container.querySelector('.tm-tip')).toBeNull();
    });
    it('names a holding on its tile as the legend does, with its ticker; without its coin\'s name where that doesn\'t fit', () => {
      const [one] = leafSegs;
      const spot = { ...one, label: 'BTC', code: 'BTC', fullName: 'Spot · Bitcoin', short: 'Spot · BTC', tile: 'Spot · BTC Bitcoin', srcLabel: 'Binance' };
      const tile = (usd: number) => {
        const { container, unmount } = render(<TreemapChart classes={[{ ...classes[0], usd: 10000 }]} hot={null} setHot={vi.fn()} hidden={false}
          leafSegs={[{ ...spot, usd, pct: usd / 100 }, { ...one, key: 'hold:z', id: 'z', usd: 10000 - usd, pct: 100 - usd / 100 }]} />);
        const said = [...container.querySelectorAll('.tm-cell:not(.tm-probe)')].find((e) => e.textContent?.startsWith('Spot'));
        const label = said?.getAttribute('aria-label')?.match(/Spot · Bitcoin · Binance/)?.[0];
        const out = [said?.querySelector('b')?.textContent, (said as HTMLElement | undefined)?.style.width, ...(label ? [label] : [])];
        unmount();
        return out;
      };
      // 7 px a letter: 540 px wide, all of it; 150 px, its ticker without its coin's name (140 px)
      expect(tile(9000)).toEqual(['Spot · BTC Bitcoin · Binance', '90%']);
      expect(tile(2500)).toEqual(['Spot · BTC · Binance', '25%']);
      // 90 px: without its source too, which its tip then says
      expect(tile(1500)).toEqual(['Spot · BTC', '15%', 'Spot · Bitcoin · Binance']);
    });
    it('gives a tip in the change view too only to a tile that doesn\'t say its name, its source and its change', () => {
      const change = { fmt: (n: number) => '$' + Math.abs(n).toFixed(0), over: '7 days' };
      const delta = { change: -50, pct: -0.5, isNew: false, then: 10050 };
      const segs = leafSegs.map((l) => ({ ...l, delta }));
      const { container, rerender } = render(<TreemapChart classes={classes} leafSegs={segs} hot="hold:a" setHot={vi.fn()} hidden={false} change={change} />);
      // USD's tile says "USD cash · Manual" and −$50 −0.5%: nothing beside it; its title still says all of it
      expect(screen.getByText('USD cash · Manual')).toBeTruthy();
      expect(container.querySelector('.tm-tip')).toBeNull();
      expect(container.querySelector('[aria-label^="USD cash · Manual · 9,700 USD · "][aria-label$="over 7 days"]')).toBeTruthy();
      // UAH's is too small for its name
      rerender(<TreemapChart classes={classes} leafSegs={segs} hot="hold:b" setHot={vi.fn()} hidden={false} change={change} />);
      expect(container.querySelector('.tm-tip')?.textContent).toMatch(/^UAH deposit · Manual/);
    });
    it('shows no amount while amounts are hidden', () => {
      draw(true);
      expect(screen.getByText('USD cash · Manual')).toBeTruthy();
      expect(screen.queryByText('9,700')).toBeNull();
    });
    it('says the worth too in the expanded view, unless amounts are hidden', () => {
      const { container, rerender } = render(<TreemapChart detailed classes={classes} leafSegs={leafSegs} hot={null} setHot={vi.fn()} hidden={false} />);
      expect(screen.getByText('$9,700 · 97.0%')).toBeTruthy();
      expect(container.querySelector('[aria-label^="12,500.55 UAH · $300 · UAH deposit"]')).toBeTruthy();
      rerender(<TreemapChart detailed classes={classes} leafSegs={leafSegs} hot={null} setHot={vi.fn()} hidden />);
      expect(container.textContent).not.toContain('$');
      expect(container.querySelector('[aria-label*="$"]')).toBeNull();
    });
  });
  describe('the small holdings of a type, as one tile', () => {
    const dust = Array.from({ length: 30 }, (_, i) => seg('d' + i, 'T' + i, 0.4 - i / 100, '1', 'Token ' + i));
    const draw = (hot: string | null, hidden = false) =>
      render(<TreemapChart classes={classes} leafSegs={[...leafSegs, ...dust]} hot={hot} setHot={vi.fn()} hidden={hidden} />);
    const rows = (c: HTMLElement) => [...c.querySelectorAll('.tm-tip li')].map((l) => l.textContent);

    it('is pointed at as one, and lists them on its tip, as many as the treemap has room for', () => {
      const { container } = draw('others:fiat');
      expect(container.querySelectorAll('.tm-cell.hot')).toHaveLength(1);
      expect(container.querySelector('.tm-tip b')?.textContent).toBe('Other fiat');
      expect(container.querySelector('.tm-tip > span')?.textContent).toBe('30 holdings · $7.65 · 0.08%');
      const listed = rows(container);
      // (before it is measured the treemap is 500px tall: 24 of them, and how many more)
      expect(listed).toHaveLength(25);
      expect(listed[0]).toBe('Token 0 · Manual$0.40');
      expect(listed[24]).toBe('+6 more');
      // (a screen reader hears the first ten, and how many more)
      expect(container.querySelector('.tm-cell.hot')?.getAttribute('aria-label'))
        .toMatch(/^Other fiat · 30 holdings · \$7\.65 · 0\.08%: Token 0 · Manual \$0\.40, .*Token 9 · Manual \$0\.31, and 20 more$/);
    });

    it('is lit by one of them pointed at in the list beside the treemap, which is marked on its tip, there if it was cut', () => {
      const { container } = draw('hold:d29');
      expect(container.querySelector('.tm-cell.hot')?.getAttribute('aria-label')).toMatch(/^Other fiat · 30 holdings/);
      expect(container.querySelector('.tm-tip li.on')?.textContent).toBe('Token 29 · Manual$0.11');
    });

    it('is drawn as big as 0.5% of the treemap at least, though they are worth 0.08% together', () => {
      const { container } = draw(null);
      const tile = container.querySelector('[aria-label^="Other fiat"]') as HTMLElement;
      const area = (parseFloat(tile.style.width) * parseFloat(tile.style.height)) / 100;
      expect(area).toBeGreaterThanOrEqual(0.499);
      expect(area).toBeLessThan(0.6);
    });

    it('says their shares only while amounts are hidden', () => {
      const { container } = draw('others:fiat', true);
      expect(rows(container)[0]).toBe('Token 0 · Manual0.00%');
      expect(container.querySelector('.tm-tip')?.textContent).not.toContain('$');
    });
  });
});
