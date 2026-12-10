import { describe, expect, it } from 'vitest';
import { shades } from './historyShades';

const colors: Record<string, string> = { a: '#186047', b: '#217656', c: '#2b8b65', d: '#8ed7b6', e: '#8fd8b7', f: 'var(--line-2)', g: '#6f6f6f', h: '#808080' };
const of = (key: string) => colors[key];
const seen = (...keys: string[]) => keys.map((key) => ({ key, seen: true }));

describe('the layers of the History chart', () => {
  it('draws one about as light as the one under it darker, or lighter (a light one darker still) where darker would be as near', () => {
    // b is near a: darker would be as near (it is 1.2 times as light), so lighter; c then far enough from b as drawn
    expect([...shades(seen('a', 'b', 'c'), of)]).toEqual([['b', 'light'], ['c', 'dark']]);
    // d and e of nearly one color: e darker
    expect([...shades(seen('d', 'e'), of)]).toEqual([['e', 'dark']]);
    // h a little lighter than g, darker as near: a light one, so darker still rather than all but white
    expect([...shades(seen('g', 'h'), of)]).toEqual([['h', 'darker']]);
  });

  it('goes by the layer seen under it, and leaves alone colors it can\'t read', () => {
    expect([...shades([{ key: 'd', seen: true }, { key: 'a', seen: false }, { key: 'e', seen: true }], of)]).toEqual([['e', 'dark']]);
    expect([...shades(seen('f', 'a'), of)]).toEqual([]);
  });
});
