// The slideshow on the landing's first screen: it goes round by itself, once the next picture is there, and
// stays on a picture chosen by hand.
import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Slideshow from './Slideshow';
import { PHONE, SLIDES } from './slides';

const PICTURES = Object.keys(import.meta.glob('/public/shots/*.jpg', { query: '?url' }));

// (jsdom has no animations: React listens for the prefixed event there)
const ENDED = 'animation' in document.createElement('i').style && 'AnimationEvent' in window ? 'animationend' : 'webkitAnimationEnd';

let reduced = false, phone = false;
beforeEach(() => {
  reduced = phone = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === PHONE ? phone : reduced }));
});
afterEach(() => { vi.unstubAllGlobals(); });

const show = () => render(<Slideshow href="/demo" bar={null} />).container;
const title = (c: HTMLElement) => c.querySelector('.slides__texts .on b')?.textContent;
const load = (c: HTMLElement) => c.querySelectorAll('img').forEach((i) => fireEvent.load(i));
const swipe = (el: Element, dx: number, dy: number) => {
  fireEvent.touchStart(el, { touches: [{ clientX: 200, clientY: 200 }] });
  fireEvent.touchEnd(el, { changedTouches: [{ clientX: 200 + dx, clientY: 200 + dy }] });
};

describe('Slideshow', () => {
  it('has both pictures of every slide', () => {
    const wanted = SLIDES.flatMap((s) => ['wide', 'tall'].map((size) => `/public/shots/${size}-${s.key}.jpg`));
    expect(PICTURES.sort()).toEqual(wanted.sort());
  });

  it('goes round by itself, back to the first', () => {
    const c = show();
    load(c);
    for (const s of [...SLIDES.slice(1), SLIDES[0]]) {
      fireEvent(c.querySelector('.run')!, new Event(ENDED, { bubbles: true }));
      expect(title(c)).toBe(s.title);
      expect(c.querySelectorAll('picture.on')).toHaveLength(1);
    }
  });

  it('waits for the next picture', () => {
    const c = show();
    expect(c.querySelector('.run')).toBeNull();
    load(c);
    expect(c.querySelector('.run')).not.toBeNull();
  });

  it('stays on a picture chosen by hand, till it is played again', () => {
    const c = show();
    load(c);
    fireEvent.click(screen.getByRole('button', { name: 'Show: Heatmap' }));
    expect(title(c)).toBe('Heatmap');
    expect(c.querySelector('.run')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Play the slideshow' }));
    expect(c.querySelector('.run')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Pause the slideshow' }));
    expect(c.querySelector('.run')).toBeNull();
  });

  it('turns with a finger moved sideways, and not with one that scrolls the page', () => {
    const c = show();
    const w = c.querySelector('.window')!;
    swipe(w, -90, 20);
    expect(title(c)).toBe(SLIDES[1].title);
    swipe(w, 90, 20);
    swipe(w, 90, 20);
    expect(title(c)).toBe(SLIDES[SLIDES.length - 1].title);
    swipe(w, -60, 200);
    swipe(w, -10, 0);
    expect(title(c)).toBe(SLIDES[SLIDES.length - 1].title);
  });

  it('names the other device: the phone on a desktop, the desktop on a phone', () => {
    const c = show();
    fireEvent.click(screen.getByRole('button', { name: 'Show: On your phone too' }));
    expect(title(c)).toBe('On your phone too');
    cleanup();
    phone = true;
    const p = show();
    expect(screen.queryByRole('button', { name: 'Show: On your phone too' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show: On your desktop too' }));
    expect(title(p)).toBe('On your desktop too');
  });

  it('stands still where the system asks for less motion', () => {
    reduced = true;
    const c = show();
    load(c);
    expect(c.querySelector('.run')).toBeNull();
    expect(screen.getByRole('button', { name: 'Play the slideshow' })).toBeTruthy();
  });
});
