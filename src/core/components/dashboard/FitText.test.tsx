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
});
