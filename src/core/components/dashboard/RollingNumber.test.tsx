import React from 'react';
import { act, render } from '@testing-library/react';
import RollingNumber from './RollingNumber';
import RollsSeen from './RollsSeen';
import HoldingRow from './HoldingRow';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import type { Valued } from '../../ui/portfolio';
import { planRoll, rollValue, type RollColumn } from '../../ui/roll';

const cols = (parts: ReturnType<typeof planRoll>) => (parts || []).filter((p): p is RollColumn => typeof p !== 'string');

describe('rollValue', () => {
  it('reads formatted amounts and refuses what is not one', () => {
    expect(rollValue('$61,192.16')).toBe(61192.16);
    expect(rollValue('-$5.00')).toBe(-5);
    expect(rollValue('1,234.5')).toBe(1234.5);
    expect(rollValue('*****')).toBeNull();
    expect(rollValue('<$0.01')).toBeNull();
    expect(rollValue('1.23e24')).toBeNull();
  });
});

describe('planRoll', () => {
  it('rolls only the digits that changed, through the digits between', () => {
    const parts = planRoll('$1,234.56', '$1,237.56')!;
    expect(parts[0]).toBe('$1,23');
    expect(parts[1]).toEqual({ cells: ['7', '6', '5', '4'], fromTop: false });
    expect(parts[2]).toBe('.56');
  });

  it('a growing value moves down (new digit from above), a shrinking one up', () => {
    // growing: the strip starts at its bottom (old digit) and slides down to the top (new digit)
    expect(cols(planRoll('$3.00', '$7.00'))[0]).toEqual({ cells: ['7', '6', '5', '4', '3'], fromTop: false });
    // shrinking: starts at its top (old digit) and slides up to the bottom (new digit)
    expect(cols(planRoll('$7.00', '$3.00'))[0]).toEqual({ cells: ['7', '6', '5', '4', '3'], fromTop: true });
  });

  it('goes the way of the value through 9 → 0, like a carry', () => {
    const [tens, units] = cols(planRoll('$19', '$20'));
    expect(tens).toEqual({ cells: ['2', '1'], fromTop: false });
    expect(units).toEqual({ cells: ['0', '9'], fromTop: false });
    expect(cols(planRoll('$20', '$19'))[1]).toEqual({ cells: ['0', '9'], fromTop: true });
  });

  it('lines digits up by place when the length changes; a new leading digit comes from blank', () => {
    const parts = planRoll('$9.99', '$10.01')!;
    const c = cols(parts);
    expect(c[0]).toEqual({ cells: ['1', ' '], fromTop: false });
    expect(c[1].cells[0]).toBe('0');
    expect(c[1].cells[c[1].cells.length - 1]).toBe('9');
    expect(parts.map((p) => (typeof p === 'string' ? p : p.cells[p.fromTop ? p.cells.length - 1 : 0])).join('')).toBe('$10.01');
  });

  it('counts a negative amount the way its size goes, not round the dial', () => {
    // a debt growing from -5,000 to -5,200: the value shrinks (the strip moves up) and the
    // hundreds count 0 → 2, two steps
    expect(cols(planRoll('-5,000.00', '-5,200.00'))[0]).toEqual({ cells: ['0', '1', '2'], fromTop: true });
    // paid down to -4,900: the value grows (the strip moves down), counting 5 → 4 and 2 → 9
    const [thousands, hundreds] = cols(planRoll('-5,200.00', '-4,900.00'));
    expect(thousands).toEqual({ cells: ['4', '5'], fromTop: false });
    expect(hundreds).toEqual({ cells: ['9', '0', '1', '2'], fromTop: false });
  });

  it('rolls away a leading digit and its separator the new value no longer has', () => {
    const parts = planRoll('$1,000.00', '$999.99')!;
    expect(parts[0]).toBe('$');
    expect(parts[1]).toEqual({ cells: ['1', '\u00A0'], fromTop: true, out: true });
    expect(parts[2]).toEqual({ cells: [',', '\u00A0'], fromTop: true, out: true });
    expect(cols(parts).filter((c) => !c.out)).toHaveLength(5);
  });

  it('nothing to roll: same value, a mask, the sub-cent floor', () => {
    expect(planRoll('$5.00', '$5.00')).toBeNull();
    expect(planRoll('*****', '$5.00')).toBeNull();
    expect(planRoll('$5.00', '*****')).toBeNull();
    expect(planRoll('<$0.01', '$0.02')).toBeNull();
  });
});

describe('RollingNumber', () => {
  let finish: Array<() => void>;
  const realMatchMedia = window.matchMedia;
  beforeEach(() => {
    finish = [];
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = vi.fn(() => {
      let done!: () => void;
      const finished = new Promise<void>((r) => { done = r; });
      finish.push(done);
      return { finished, cancel: vi.fn() };
    });
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
    window.matchMedia = realMatchMedia;
  });
  const land = () => act(async () => { const f = finish; finish = []; f.forEach((done) => done()); });

  it('shows plain text at first, rolls a change, and is plain text again once it lands', async () => {
    const { container, rerender } = render(<RollingNumber text="$10.00" />);
    expect(container.innerHTML).toBe('$10.00');
    rerender(<RollingNumber text="$12.00" />);
    expect(container.querySelectorAll('.roll__strip')).toHaveLength(1);
    expect(container.querySelector('.roll__digit')!.textContent).toBe('2');
    expect(container.querySelector('.roll__strip')!.textContent).toBe('210');
    await land();
    expect(container.innerHTML).toBe('$12.00');
  });

  it('a change during a roll lets it land, then rolls on to the newest value', async () => {
    const { container, rerender } = render(<RollingNumber text="$10" />);
    rerender(<RollingNumber text="$12" />);
    rerender(<RollingNumber text="$15" />);
    // still rolling to $12: nothing snapped
    expect(container.querySelector('.roll__digit')!.textContent).toBe('2');
    await land();
    // then from $12 on to $15
    expect(container.querySelector('.roll__strip')!.textContent).toBe('5432');
    await land();
    expect(container.innerHTML).toBe('$15');
  });

  it('a switch to the mask during a roll shows it at once', () => {
    const { container, rerender } = render(<RollingNumber text="$10" />);
    rerender(<RollingNumber text="$12" />);
    rerender(<RollingNumber text="*****" />);
    expect(container.innerHTML).toBe('*****');
  });

  it('a switch to another currency during a roll shows it at once, not after the roll has landed', () => {
    const { container, rerender } = render(<RollingNumber text="Rp 984,000" />);
    rerender(<RollingNumber text="Rp 985,000" />);
    expect(container.querySelector('.roll__strip')).toBeTruthy();
    // (the same sum in dollars: no roll from rupiahs on to it)
    rerender(<RollingNumber text="$61.20" />);
    expect(container.innerHTML).toBe('$61.20');
  });

  it('a change back to the value it is rolling to lets the roll land', async () => {
    const { container, rerender } = render(<RollingNumber text="$10" />);
    rerender(<RollingNumber text="$12" />);
    rerender(<RollingNumber text="$15" />);
    rerender(<RollingNumber text="$12" />);
    expect(container.querySelector('.roll__digit')?.textContent).toBe('2');
    await land();
    expect(container.innerHTML).toBe('$12');
  });

  it('a new subject shows its amount without a roll', () => {
    const { container, rerender } = render(<RollingNumber text="$10" subject="a" />);
    rerender(<RollingNumber text="$90" subject="b" />);
    expect(container.innerHTML).toBe('$90');
  });

  it('changes at once under a screen that covers it, and once that is gone: with the last change or before it. Then it rolls', () => {
    const at = (text: string, seen: boolean) => <RollsSeen.Provider value={seen}><RollingNumber text={text} /></RollsSeen.Provider>;
    for (const first of ['$22', '$15']) {
      const { container, rerender, unmount } = render(at('$10', false));
      rerender(at('$15', false));
      expect(container.innerHTML).toBe('$15');
      rerender(at(first, true));
      expect(container.innerHTML).toBe(first);
      rerender(at('$23', true));
      expect(container.querySelector('.roll__strip')).not.toBeNull();
      unmount();
    }
  });

  it('keeps still with reduced motion', () => {
    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;
    const { container, rerender } = render(<RollingNumber text="$10" />);
    rerender(<RollingNumber text="$11" />);
    expect(container.innerHTML).toBe('$11');
  });

  it('keeps still in an amount cut short by "…", also when an inline span sits between them', () => {
    const { container, rerender } = render(
      <div style={{ textOverflow: 'ellipsis' }}><span className="amt-num"><RollingNumber text="$10" /></span></div>,
    );
    const box = container.firstChild as HTMLElement;
    Object.defineProperty(box, 'scrollWidth', { value: 200, configurable: true });
    Object.defineProperty(box, 'clientWidth', { value: 100, configurable: true });
    rerender(<div style={{ textOverflow: 'ellipsis' }}><span className="amt-num"><RollingNumber text="$12" /></span></div>);
    expect(container.querySelector('.roll__strip')).toBeNull();
    expect(container.textContent).toBe('$12');
  });

  it('keeps still where it is hidden (the written-out form of a huge amount on a phone)', () => {
    const proto = HTMLElement.prototype as unknown as { checkVisibility?: () => boolean };
    proto.checkVisibility = () => false;
    try {
      const { container, rerender } = render(<RollingNumber text="$10" />);
      rerender(<RollingNumber text="$12" />);
      expect(container.querySelector('.roll__strip')).toBeNull();
    } finally {
      delete proto.checkVisibility;
    }
  });

  it('puts the cents in their own span, rolling or not', () => {
    const { container, rerender } = render(<RollingNumber text="$1,234.56" centsClass="cents" />);
    expect(container.querySelector('.cents')!.textContent).toBe('.56');
    rerender(<RollingNumber text="$1,234.59" centsClass="cents" />);
    expect(container.querySelector('.cents .roll__strip')).not.toBeNull();
    expect(container.querySelector('.cents')!.textContent!.startsWith('.5')).toBe(true);
    rerender(<RollingNumber text="<$0.01" centsClass="cents" />);
    expect(container.querySelector('.cents')).toBeNull();
    expect(container.textContent).toBe('<$0.01');
  });
});

describe('the dashboard rolls its amounts', () => {
  const realMatchMedia = window.matchMedia;
  beforeEach(() => {
    (HTMLElement.prototype as unknown as { animate: unknown }).animate = vi.fn(() => ({ finished: new Promise<void>(vi.fn()), cancel: vi.fn() }));
    window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia;
  });
  afterEach(() => {
    delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
    window.matchMedia = realMatchMedia;
  });

  it('a holding whose value changes rolls its USD value and its amount', () => {
    const holding = (amount: string, usd: number) => ({
      asset: new AssetDTO('a1', 'EUR', amount, 'Savings', 2, AssetType.fiat), id: 'a1', code: 'EUR', kind: 'fiat', usd,
      priced: true, pending: false, source: { key: 'manual', label: 'Manual', mark: 'M', tint: '#999', icon: null },
      manual: true, color: '#999', sym: '€', scale: 2, unitUsd: 1.15,
    }) as unknown as Valued;
    const props = { hidden: false, active: false, onSelect: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
    const { container, rerender } = render(<HoldingRow h={holding('10', 11.5)} {...props} />);
    expect(container.querySelector('.roll__strip')).toBeNull();
    rerender(<HoldingRow h={holding('12', 13.8)} {...props} />);
    expect(container.querySelector('.row__amt .roll__strip')).not.toBeNull();
    expect(container.querySelector('.row__usd .roll__strip')).not.toBeNull();
  });
});

describe('rollValue and planRoll in other currencies', () => {
  it('read the number whatever the currency\'s sign or code', () => {
    expect(rollValue('€1,234.50')).toBe(1234.5);
    expect(rollValue('-₴12.00')).toBe(-12);
    expect(rollValue('zł 12')).toBe(12);
    expect(rollValue('CHF 3.10')).toBe(3.1);
    expect(rollValue('₿0.2500000')).toBe(0.25);
    expect(rollValue('<€0.01')).toBeNull();
    expect(rollValue('<₿0.0000001')).toBeNull();
  });

  it('roll a change of the sum, not the same sum shown in another currency', () => {
    expect(planRoll('€9.99', '€10.01')).not.toBeNull();
    expect(planRoll('$100.00', '€92.00')).toBeNull();
    expect(planRoll('$100.00', 'CA$100.50')).toBeNull();
  });
});
