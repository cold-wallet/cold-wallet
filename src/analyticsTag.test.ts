// @vitest-environment node
// The Google tag of index.html, run as the browser runs it, at the addresses the page is opened at.
// @ts-expect-error -- jsdom (the test environment's) comes without types here; only its constructor and window are used
import { JSDOM } from 'jsdom';
import startPage from '../index.html?raw';

const ID = 'G-2CWGTRX202';
// the script that sets up gtag (the page's first one)
const tagScript = [...startPage.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]).find((s) => s.includes('gtag'));

function openAt(url: string) {
  const dom = new JSDOM(`<!DOCTYPE html><html><head><script>${tagScript}</script></head><body></body></html>`,
    { url, runScripts: 'dangerously' });
  const w = dom.window as unknown as Window & { dataLayer: IArguments[]; gtag: (...args: unknown[]) => void };
  const tag = w.document.querySelector<HTMLScriptElement>('script[src*="googletagmanager.com"]');
  return { w, tag, queued: w.dataLayer.map((args) => [...args]) };
}

describe('the Google tag', () => {
  it('is set up by a script of the page, not loaded by the page itself', () => {
    expect(tagScript).toBeDefined();
    expect(startPage).not.toMatch(/<script[^>]+src="https:\/\/www\.googletagmanager\.com/);
  });

  it.each(['https://cold-wallet.app/', 'https://cold-wallet.app/landing', 'https://cold-wallet.app/demo?x=1',
    'https://www.cold-wallet.app/'])('counts the visit at %s', (url) => {
    const { tag, queued } = openAt(url);
    expect(tag?.src).toBe(`https://www.googletagmanager.com/gtag/js?id=${ID}`);
    expect(tag?.async).toBe(true);
    expect(queued[0][0]).toBe('js');
    expect(queued[1]).toEqual(['config', ID]);
  });

  it.each(['https://dev.cold-wallet.app/', 'http://localhost:4173/', 'http://localhost:3000/app',
    'http://127.0.0.1:4173/', 'https://dev.d1a2b3.amplifyapp.com/', 'https://cold-wallet.app.example.com/'])(
    'sends nothing from %s, and gtag is there all the same', (url) => {
      const { w, tag, queued } = openAt(url);
      expect(tag).toBeNull();
      expect(queued).toEqual([]);
      w.gtag('event', 'x');
      expect(w.dataLayer).toHaveLength(1);
    });
});
