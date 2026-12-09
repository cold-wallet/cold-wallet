import React, { useState } from 'react';
import { act, render } from '@testing-library/react';
import FitText from './FitText';

// 200px of room; text as wide as 0.6 of its font-size per character
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() { /* never resized here */ } unobserve() { /* */ } disconnect() { /* */ } });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(200);
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return (this.textContent ?? '').length * parseFloat(this.style.fontSize || '32') * 0.6;
  });
});
afterAll(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('FitText', () => {
  it('starts no bigger than the stylesheet lets it (--fit-max), again when the window changes', () => {
    const { container } = render(<FitText max={32} min={16} style={{ '--fit-max': '24px' } as React.CSSProperties}>$1</FitText>);
    const box = container.firstChild as HTMLElement;
    expect(box.style.fontSize).toBe('24px');
    // (a short screen no longer: the stylesheet's cap gone)
    box.style.removeProperty('--fit-max');
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(box.style.fontSize).toBe('32px');
    // (never bigger than its own max)
    box.style.setProperty('--fit-max', '40px');
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(box.style.fontSize).toBe('32px');
  });

  it('shrinks an amount to fit, and grows it back when what is inside changes by itself', async () => {
    // (as RollingNumber does: wider while a digit rolls away, re-rendering only itself)
    let roll: (rolling: boolean) => void = () => undefined;
    function Amount() {
      const [rolling, setRolling] = useState(false);
      roll = setRolling;
      return <span>{rolling ? '$36,474.758888' : '$36,474.75'}</span>;
    }
    const { container } = render(<FitText max={32} min={16}><Amount /></FitText>);
    const box = container.firstChild as HTMLElement;
    expect(box.style.fontSize).toBe('32px');
    await act(async () => roll(true));
    expect(box.style.fontSize).toBe('23px');
    // the roll has landed: the amount is as wide as before, at full size again
    await act(async () => roll(false));
    expect(box.style.fontSize).toBe('32px');
  });

  it('leaves out a leading digit rolling away: its place closes halfway through the roll', () => {
    // $100,000.00 → $99,999.99, just fitting at full size: the "1," rolling away doesn't shrink it
    const width = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const size = parseFloat((this.closest('[style]') as HTMLElement | null)?.style.fontSize || '32');
      return { width: (this.textContent ?? '').length * size * 0.6 } as DOMRect;
    });
    const { container } = render(<FitText max={32} min={16}><span className="roll__col roll__col--out">1,</span>$99,999.99</FitText>);
    expect((container.firstChild as HTMLElement).style.fontSize).toBe('32px');
    width.mockRestore();
  });
});
