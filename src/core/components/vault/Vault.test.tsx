import React from 'react';
import { render } from '@testing-library/react';
import Vault from './Vault';
import { setVaultTimingsForTests, VAULT_TIMINGS, type VaultPhase } from './useVault';

// jsdom has no Web Animations: record what the wheels are asked to do, and let a test say at
// which angle the wheel stands.
type Call = { frames: Keyframe[]; options: KeyframeAnimationOptions };
let calls: Call[] = [];
let angle = 0;
const rad = (deg: number) => (deg * Math.PI) / 180;

beforeEach(() => {
  calls = [];
  angle = 0;
  setVaultTimingsForTests(VAULT_TIMINGS);
  (HTMLElement.prototype as unknown as { animate: unknown }).animate = function (frames: Keyframe[], options: KeyframeAnimationOptions) {
    calls.push({ frames, options });
    return { cancel: vi.fn() } as unknown as Animation;
  };
  const real = window.getComputedStyle;
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
    if (el.classList.contains('vault-wheel')) {
      return { transform: `matrix(${Math.cos(rad(angle))}, ${Math.sin(rad(angle))}, 0, 0, 0, 0)` } as CSSStyleDeclaration;
    }
    return real(el);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete (HTMLElement.prototype as unknown as { animate?: unknown }).animate;
  setVaultTimingsForTests({ checkMin: 0, open: 0, close: 0, latch: 0 });
});

function vault(first: VaultPhase) {
  const skip = () => undefined;
  const view = render(<Vault phase={first} onSkip={skip} />);
  return { to: (phase: VaultPhase) => view.rerender(<Vault phase={phase} onSkip={skip} />) };
}
const targets = () => calls.map((c) => c.frames[c.frames.length - 1].transform);

describe('Vault wheel', () => {
  it('steps one spoke per step while the PIN is checked, then rests', () => {
    vault('shut').to('checking');
    expect(calls).toHaveLength(2); // one wheel on each door
    const { frames, options } = calls[0];
    expect(frames.map((f) => f.transform)).toEqual(['rotate(0deg)', 'rotate(60deg)', 'rotate(60deg)']);
    const step = options.duration as number;
    expect((frames[1].offset ?? 0) * step).toBeCloseTo(VAULT_TIMINGS.checkMin); // the turn takes one check
    expect(step).toBeGreaterThan(VAULT_TIMINGS.checkMin); // then a rest on the spoke
    expect(options.iterations).toBe(Infinity);
  });

  it('settles a dial caught mid-step on the next spoke as the doors open', () => {
    const v = vault('shut');
    v.to('checking');
    calls = [];
    angle = 44;
    v.to('opening');
    expect(calls).toHaveLength(2);
    expect(parseFloat(String(calls[0].frames[0].transform).slice(7))).toBeCloseTo(44); // from where it stood
    expect(targets()).toEqual(['rotate(60deg)', 'rotate(60deg)']);
  });

  it('does not turn a dial already resting on a spoke when the doors open', () => {
    const v = vault('shut');
    v.to('checking');
    calls = [];
    angle = 60;
    v.to('opening');
    expect(calls).toHaveLength(0);
  });

  it('eases a dial back onto the nearest spoke on a wrong PIN', () => {
    const v = vault('shut');
    v.to('checking');
    calls = [];
    angle = 20;
    v.to('shut');
    expect(targets()).toEqual(['rotate(0deg)', 'rotate(0deg)']);
    v.to('checking');
    calls = [];
    angle = 41;
    v.to('shut');
    expect(targets()).toEqual(['rotate(60deg)', 'rotate(60deg)']);
  });

  it('turns the wheel back a spoke as the doors lock', () => {
    vault('closing').to('latching');
    expect(targets()).toEqual(['rotate(-60deg)', 'rotate(-60deg)']);
  });

  it('does not turn at all with reduced motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce'), media: q }));
    const v = vault('shut');
    v.to('checking');
    v.to('opening');
    expect(calls).toHaveLength(0);
  });
});
