import React from 'react';
import { act, fireEvent, render } from '@testing-library/react';
import ChartModal from './ChartModal';
import { LEAVE_MS } from './useLingeringHover';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import { assetSlices, chartData, classSlices, totalUsd, type Valued } from '../../ui/portfolio';

const holding = (id: string, code: string, amount: string, usd: number, source: string,
                 kind: 'fiat' | 'crypto' = 'fiat'): Valued => ({
  asset: new AssetDTO(id, code, amount, `${code} ${source}`, 2, kind === 'fiat' ? AssetType.fiat : AssetType.crypto),
  id, code, kind, usd, manual: false, color: '#2a5', sym: '$', scale: 2, unitUsd: usd / Number(amount),
  priced: true, approx: false, pending: false,
  source: { key: source.toLowerCase(), label: source, mark: '', tint: '', icon: null } as unknown as Valued['source'],
});

interface Opts { hidden?: boolean; of?: number; onClose?: () => void }
const modal = (valued: Valued[], chart: 'donut' | 'tree', { hidden = false, of, onClose = () => undefined }: Opts = {}) => {
  const total = totalUsd(valued);
  const classes = classSlices(valued, total);
  const data = chartData(valued, assetSlices(valued, total), classes, total);
  return <ChartModal total={total} classes={classes} typeSegs={data.typeSegs} curSegs={data.curSegs}
                     leafSegs={data.leafSegs} of={of} chart={chart} hidden={hidden} onClose={onClose} />;
};
const open = (valued: Valued[], chart: 'donut' | 'tree', opts?: Opts) => render(modal(valued, chart, opts));
/** the line under the title: what the pointer is on, or the total */
const line = (container: HTMLElement) => container.querySelector('.fs__sub')?.textContent?.replace(/\u00A0/g, ' ');
const tile = (container: HTMLElement, name: string) => container.querySelector(`.fs__chart [aria-label*="${name}"]`) as HTMLElement;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('ChartModal', () => {
  const valued = [holding('a', 'USD', '700', 700, 'Cash'), holding('b', 'USD', '300', 300, 'Bank')];

  it('closes on Escape and gives the keyboard back to what had it', () => {
    const opener = document.body.appendChild(document.createElement('button'));
    opener.focus();
    const onClose = vi.fn();
    const { getByRole, unmount } = open(valued, 'donut', { onClose });
    expect(document.activeElement).toBe(getByRole('dialog', { name: 'Portfolio breakdown' }));
    fireEvent.keyDown(window, { key: 'Enter' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(document.activeElement).toBe(opener);
    opener.remove();
  });

  it('keeps Tab on its own buttons, both ways', () => {
    const under = document.body.appendChild(document.createElement('button'));
    const { getByRole, getByTitle } = open(valued, 'donut');
    const donut = getByRole('button', { name: 'Donut' }), tree = getByRole('button', { name: 'Treemap' }), close = getByTitle('Close');
    const tab = (shiftKey = false) => { fireEvent.keyDown(document.activeElement as Element, { key: 'Tab', shiftKey }); return document.activeElement; };
    expect([tab(), tab(), tab(), tab()]).toEqual([tree, donut, close, tree]);
    expect(tab(true)).toBe(close);
    getByRole('dialog').focus();
    expect(tab(true)).toBe(close);
    under.remove();
  });

  it('cuts only the name in the line under the title, not the amount and the worth', () => {
    const { container } = open(valued, 'tree');
    fireEvent.mouseEnter(tile(container, 'Bank'));
    expect(container.querySelector('.fs__name')?.textContent).toBe('Bank');
    expect(container.querySelector('.fs__rest')?.textContent?.replace(/\u00A0/g, ' ')).toBe(' · Bank · 300 USD · $300.00 · 30.00%');
  });

  it('says the total under the title, and how many holdings are not counted yet', () => {
    expect(line(open(valued, 'tree').container)).toBe('$1,000.00 · 2 holdings');
    expect(line(open(valued, 'tree', { of: 3 }).container)).toBe('$1,000.00 · 2 of 3 holdings');
  });

  it('says no sums and amounts while they are hidden', () => {
    const { container } = open(valued, 'tree', { hidden: true });
    fireEvent.mouseEnter(tile(container, 'Bank'));
    expect(line(container)).toMatch(/^Bank · Bank · \*/);
    expect(container.textContent).not.toMatch(/300|700|1,000/);
  });
});

describe('ChartModal treemap', () => {
  // two holdings of one currency: the treemap draws each as its own tile
  const valued = [holding('a', 'USD', '700', 700, 'Cash'), holding('b', 'USD', '300', 300, 'Bank')];

  it('draws a tile per holding, not per currency', () => {
    const { container } = open(valued, 'tree');
    expect(container.querySelectorAll('.fs__chart .tm-cell:not(.tm-probe)')).toHaveLength(2);
  });

  it('says the hovered holding, and the total again once the pointer leaves the treemap', () => {
    const { container } = open(valued, 'tree');
    const bank = tile(container, 'Bank');
    fireEvent.mouseEnter(bank);
    expect(line(container)).toBe('Bank · Bank · 300 USD · $300.00 · 30.00%');
    // the pointer moving on to the next tile says that one, never the total in between
    const cash = tile(container, 'Cash');
    fireEvent.mouseOut(bank, { relatedTarget: cash });
    expect(line(container)).toMatch(/^Cash · Cash · 700 USD/);
    // leaving the treemap says the total again, a moment later
    fireEvent.mouseOut(cash, { relatedTarget: document.body });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(line(container)).toBe('$1,000.00 · 2 holdings');
  });

  it('says a holding too small for a slice of the donut', () => {
    const { container } = open([holding('a', 'USD', '1000000', 1000000, 'Cash'), holding('b', 'USD', '1', 1, 'Bank')], 'tree');
    fireEvent.mouseEnter(tile(container, 'Bank'));
    expect(line(container)).toMatch(/^Bank · Bank · \d+ USD/);
  });
});

describe('ChartModal donut', () => {
  // fiat first, currencies by value, holdings by value: USD Cash, USD Bank, EUR Bank, then BTC (named by their sources)
  const valued = [
    holding('b', 'USD', '300', 300, 'Bank'), holding('btc', 'BTC', '0.01', 1000, 'Binance', 'crypto'),
    holding('a', 'USD', '700', 700, 'Cash'), holding('e', 'EUR', '200', 200, 'Bank'),
  ];
  const arcs = (container: HTMLElement) => [...container.querySelectorAll('.fs__chart path.arc')] as HTMLElement[];
  const total = '$2,200.00 · 4 holdings';

  it("is the dashboard's donut: the same rings, in the dashboard's order", () => {
    const { container } = open(valued, 'donut');
    // holdings (4), currencies (3), types (2); outer ring first
    expect(arcs(container)).toHaveLength(9);
    expect(container.querySelector('.fs__chart .donut__c-sub')?.textContent).toBe('4 holdings');
    fireEvent.mouseEnter(arcs(container)[0]);
    expect(line(container)).toMatch(/^Cash · Cash · 700 USD/);
  });

  it('says the total again once the pointer is on the view switch, wherever it came from', () => {
    const { container } = open(valued, 'donut');
    const total = line(container);
    fireEvent.mouseEnter(arcs(container)[1]);
    expect(line(container)).toMatch(/^Bank · Bank · \d+ USD/);
    // a mouseover "from" a node React hasn't seen the pointer leave: no mouseenter comes
    const seg = container.querySelector('.fs__tools > .seg') as Element;
    expect(seg.textContent).toMatch(/Donut/);
    act(() => { seg.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: container.querySelector('.fs__head') })); });
    expect(line(container)).toBe(total);
  });

  it('says what the hovered slice holds, and the total once the pointer leaves the slice', () => {
    const { container } = open(valued, 'donut');
    const svg = container.querySelector('.fs__chart svg') as Element;
    const [, bank, , , usd, , , fiat] = arcs(container);
    fireEvent.mouseEnter(bank);
    expect(line(container)).toMatch(/^Bank · Bank · \d+ USD/);
    // across the gap between two rings the line goes on to the next slice, not the total in between
    fireEvent.mouseOut(bank, { relatedTarget: svg });
    act(() => { vi.advanceTimersByTime(LEAVE_MS / 2); });
    expect(line(container)).toMatch(/^Bank · Bank · \d+ USD/);
    fireEvent.mouseOut(svg, { relatedTarget: usd });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(line(container)).toBe('USD · 2 holdings · $1,000.00 · 45.45%');
    fireEvent.mouseOut(usd, { relatedTarget: fiat });
    expect(line(container)).toBe('Fiat · 3 holdings · $1,200.00 · 54.55%');
    // the centre says what the pointer is on
    expect(container.querySelector('.fs__chart .donut__c-label')?.textContent).toBe('Type');
    // leaving the slice, even for the hole or the corners of the chart, goes back to the total
    fireEvent.mouseOut(fiat, { relatedTarget: svg });
    act(() => { vi.advanceTimersByTime(LEAVE_MS); });
    expect(line(container)).toBe(total);
    expect(container.querySelector('.fs__chart .donut__c-label')?.textContent).toBe('Total');
  });

  it('follows a price update while a slice is hovered, as the centre does', () => {
    const { container, rerender } = open(valued, 'donut');
    fireEvent.mouseEnter(arcs(container)[4]); // USD: 1,000 of 2,200
    // the cash grows to 1,900: USD is 2,200 of 3,400
    rerender(modal(valued.map((h) => (h.id === 'a' ? { ...h, usd: 1900 } : h)), 'donut'));
    expect(line(container)).toBe('USD · 2 holdings · $2,200.00 · 64.71%');
    // (how much USD there is stays as it was: only its price moved)
    expect([...container.querySelectorAll('.fs__chart .donut__c-sub')].map((e) => e.textContent)).toEqual(['1,000\u00A0USD', '64.71%']);
  });

  it('says the total once the hovered slice goes away, and not that slice again when it comes back', () => {
    const { container, rerender } = open(valued, 'donut');
    fireEvent.mouseEnter(arcs(container)[2]); // EUR Bank
    expect(line(container)).toMatch(/^Bank · Bank · 200 EUR/);
    rerender(modal(valued.filter((h) => h.id !== 'e'), 'donut'));
    expect(line(container)).toBe('$2,000.00 · 3 holdings');
    rerender(modal(valued, 'donut'));
    expect(line(container)).toBe(total);
  });

  it('says the total once the ring of the hovered slice is no longer drawn', () => {
    const { container, rerender } = open(valued, 'donut');
    fireEvent.mouseEnter(arcs(container)[4]); // USD, two holdings of it
    expect(line(container)).toMatch(/^USD · 2 holdings/);
    // one of them loses its price: every currency is one holding now, so there is no currency ring
    rerender(modal(valued.filter((h) => h.id !== 'b'), 'donut'));
    expect(line(container)).toBe('$1,900.00 · 3 holdings');
    expect(container.querySelector('.fs__chart .donut__c-label')?.textContent).toBe('Total');
    // the ring is back, the pointer isn't
    rerender(modal(valued, 'donut'));
    expect(line(container)).toBe(total);
  });

  describe('measured', () => {
    beforeEach(() => {
      // a 1400×800 chart; 34px a label, 7px a character
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1400);
      vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800);
      vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(34);
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
        { font: '', measureText: (t: string) => ({ width: t.length * 7 }) } as unknown as CanvasRenderingContext2D);
    });
    const labels = (container: HTMLElement) => [...container.querySelectorAll('.dlabel:not(.dlabel--probe)')] as HTMLElement[];
    const lit = (container: HTMLElement) => labels(container).filter((l) => l.classList.contains('hot'))
      .map((l) => l.textContent?.replace(/\u00A0/g, ' ').replace(/ · [\d.]+%$/, '')).sort();

    it('names every holding around the donut, with its amount and share, the worth in the middle alone', () => {
      const { container } = open(valued, 'donut');
      expect(labels(container).map((l) => l.textContent?.replace(/\u00A0/g, ' ')).sort()).toEqual([
        // (as their rows: the code is the amount's; the source where two are called the same)
        'Bank · Bank200 EUR · 9.1%', 'Bank · Bank300 USD · 13.6%', 'Binance0.01 BTC · 45.5%', 'Cash700 USD · 31.8%',
      ]);
    });
    it('says where two of the same name are held', () => {
      const spot = (id: string, usd: number, source: string) => { const h = holding(id, 'BTC', '0.01', usd, source); h.asset.name = 'BTC Spot'; return h; };
      const { container } = open([spot('a', 500, 'Binance'), spot('b', 500, 'OKX'), holding('c', 'EUR', '200', 200, 'Bank')], 'donut');
      expect(labels(container).map((l) => l.querySelector('b')?.title).sort()).toEqual(['Bank', 'Spot · Binance', 'Spot · OKX']);
    });
    it('says only the shares while amounts are hidden', () => {
      const { container } = open(valued, 'donut', { hidden: true });
      expect(labels(container).map((l) => l.querySelector('.num')?.textContent).sort()).toEqual(['13.6%', '31.8%', '45.5%', '9.1%']);
    });
    it('a label focuses its slice; a slice, a currency or a type keeps its labels lit', () => {
      const { container } = open(valued, 'donut');
      const [cash, , , , usd, , , fiat] = arcs(container);
      fireEvent.mouseEnter(labels(container).find((l) => l.textContent?.includes('EUR')) as HTMLElement);
      expect(arcs(container).filter((a) => a.classList.contains('hot'))).toHaveLength(1);
      expect(line(container)).toMatch(/^Bank · Bank · 200 EUR/);
      fireEvent.mouseEnter(cash);
      expect(lit(container)).toEqual(['Cash700 USD']);
      fireEvent.mouseEnter(usd);
      expect(lit(container)).toEqual(['Bank · Bank300 USD', 'Cash700 USD']);
      fireEvent.mouseEnter(fiat);
      expect(lit(container)).toEqual(['Bank · Bank200 EUR', 'Bank · Bank300 USD', 'Cash700 USD']);
    });
  });
  it('says what the small holdings\' tile is, and lists them on its tip, the line under the title not being room for them', () => {
    const { container } = open([...valued, holding('c', 'EUR', '2', 2, 'Cash'), holding('d', 'UAH', '30', 1, 'Bank')], 'tree');
    fireEvent.mouseOver(tile(container, 'Other fiat'));
    expect(line(container)).toMatch(/^Other fiat · 2 holdings · \$3/);
    expect([...container.querySelectorAll('.tm-tip li')].map((l) => l.textContent)).toEqual(['Cash · Cash$2.00', 'Bank · Bank$1.00']);
  });
});
