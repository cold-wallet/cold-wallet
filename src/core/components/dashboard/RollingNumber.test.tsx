import React from 'react';
import { act, render } from '@testing-library/react';
import RollingNumber from './RollingNumber';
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

  it('nothing to roll: same value, a mask, the sub-cent floor', () => {
    expect(planRoll('$5.00', '$5.00')).toBeNull();
    expect(planRoll('*****', '$5.00')).toBeNull();
    expect(planRoll('$5.00', '*****')).toBeNull();
    expect(planRoll('<$0.01', '$0.02')).toBeNull();
  });
});

describe('RollingNumber', () => {
  let finish: Array<() => void>;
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
  });

  it('shows plain text at first, rolls a change, and is plain text again once it lands', async () => {
    const { container, rerender } = render(<RollingNumber text="$10.00" />);
    expect(container.innerHTML).toBe('$10.00');
    rerender(<RollingNumber text="$12.00" />);
    expect(container.querySelectorAll('.roll__strip')).toHaveLength(1);
    expect(container.textContent).toContain('$1');
    expect(container.querySelector('.roll__digit')!.textContent).toBe('2');
    await act(async () => { finish.forEach((f) => f()); });
    expect(container.innerHTML).toBe('$12.00');
  });

  it('a new subject shows its amount without a roll', () => {
    const { container, rerender } = render(<RollingNumber text="$10" subject="a" />);
    rerender(<RollingNumber text="$90" subject="b" />);
    expect(container.innerHTML).toBe('$90');
  });

  it('keeps still with reduced motion', () => {
    window.matchMedia = vi.fn(() => ({ matches: true })) as unknown as typeof window.matchMedia;
    const { container, rerender } = render(<RollingNumber text="$10" />);
    rerender(<RollingNumber text="$11" />);
    expect(container.innerHTML).toBe('$11');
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
