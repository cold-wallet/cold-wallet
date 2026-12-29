// @vitest-environment node
// (no window here, as in the build: what asks the browser something while it is drawn fails)
import whitepaper from '../docs/whitepaper.html?raw';
import startPage from '../index.html?raw';
import { landingHtml, structuredData, textFiles, textOf } from './forAgents';
import { GITHUB, INSTAGRAM, QUESTIONS, SAFE, TELEGRAM, THREADS, X } from './core/components/landing/facts';
import { EXCHANGES } from './core/components/landing/sources';
import { exchangeTitle } from './core/integrations/ccxt/exchangeNames';
import { HOLDER_KEY } from './core/services/storedWallet';

const files = textFiles(whitepaper);
const said = [...SAFE.flatMap((s) => [s.title, s.text]), ...QUESTIONS.flatMap((s) => [s.q, s.a])];

describe('what is given to those who run no scripts', () => {
  it('is the landing in full: what the app never asks for, the questions, every exchange', () => {
    const text = textOf(landingHtml());
    for (const words of [...said, ...EXCHANGES.map(exchangeTitle)]) expect(text).toContain(words);
  });

  it('has the same in llms.txt and in the structured data', () => {
    for (const words of said) expect(files['llms.txt']).toContain(words);
    const data = JSON.stringify(structuredData());
    for (const { q, a } of QUESTIONS) for (const words of [q, a]) expect(data).toContain(JSON.stringify(words));
  });

  it.each([['X', X], ['Threads', THREADS], ['Instagram', INSTAGRAM], ['Telegram', TELEGRAM], ['GitHub', GITHUB]])(
    'says where the project is on %s: on the landing, in llms.txt and in the structured data', (name, address) => {
      expect(address).toMatch(/^https:\/\/[\w.]+\/./);
      expect(landingHtml()).toContain(`<a href="${address}" target="_blank" rel="noopener noreferrer" aria-label="${name}">`);
      expect(files['llms.txt']).toContain(`](${address})`);
      expect(structuredData()['@graph'][0].sameAs).toContain(address);
    });

  it('says everywhere what can be counted: fiat, crypto, stocks and funds', () => {
    const meta = [...startPage.matchAll(/<meta (?:property="og:description" )?content="([^"]*)"(?:\s+name="description")?>/g)].map((m) => m[1])
      .filter((t) => t.startsWith('Free, open-source'));
    expect(meta).toHaveLength(2);
    const lead = textOf(landingHtml()).split('## ')[0];
    for (const text of [...meta, lead, files['llms.txt'].split('\n')[2], structuredData()['@graph'][0].description]) {
      expect(text).toMatch(/\bfiat, crypto, stocks and funds\b/);
    }
  });

  it('names no wallet as the only one that can be connected', () => {
    const texts = [textOf(landingHtml()), files['llms.txt'], files['whitepaper.txt']];
    for (const text of texts) expect(text).toMatch(/MetaMask, Rabby|MetaMask or Rabby|MetaMask or another/);
  });

  it('says of the proxy that it passes signed requests on, without the secret, and what keeps a key safe', () => {
    expect(files['llms.txt']).toContain('It passes on requests already signed on your device, without the secret key');
    expect(files['llms.txt']).toContain('give the app read-only API keys');
  });

  it('leads from llms.txt to files that are there', () => {
    const texts = [...files['llms.txt'].matchAll(/https:\/\/cold-wallet\.app\/([\w-]+\.txt)/g)].map((m) => m[1]);
    expect(texts).toEqual(['privacy-policy.txt', 'terms.txt', 'whitepaper.txt']);
    for (const name of texts) expect(files[name].length).toBeGreaterThan(3000);
  });

  it('is plain text: no tags, no entities, no list marks without words', () => {
    for (const text of Object.values(files)) {
      expect(text).not.toMatch(/<\/?[a-z]|&(#|amp|quot|lt|gt|nbsp)/);
      expect(text).not.toMatch(/^-\s*$/m);
    }
  });
});

describe('textOf', () => {
  it('keeps headings, lists and where links lead', () => {
    expect(textOf('<h1>A &amp; B</h1><ul><li><p>one <b>two</b></p></li><li>see <a class="x" href="/terms">Terms</a></li></ul>'
      + '<p>it&#x27;s <a href="mailto:a@b.c">a@b.c</a><br/>end<svg><path/></svg></p>'))
      .toBe("# A & B\n\n- one two\n\n- see Terms (https://cold-wallet.app/terms)\n\nit's a@b.c\nend\n");
  });
});

describe('the start page', () => {
  /** its script, run at an address: whether it hides the landing */
  const hidden = (pathname: string, wallet: string | null | Error) => {
    const added: string[] = [];
    const script = /<script>\s*(\(function \(\) \{\s*var at[^]*?)<\/script>/.exec(startPage)![1];
    new Function('location', 'localStorage', 'document', script)(
      { pathname },
      { getItem: () => { if (wallet instanceof Error) throw wallet; return wallet; } },
      { documentElement: { classList: { add: (c: string) => added.push(c) } } });
    return added.includes('is-app');
  };

  it.each([
    ['/', null, false], ['/', '{}', true], ['/', new Error('denied'), true],
    // (the router takes an address in any case, and with a slash after it)
    ['/landing', '{}', false], ['/landing/', '{}', false], ['/Landing', null, false],
    ['/app', null, true], ['/demo', null, true], ['/terms', null, true], ['/privacy-policy', null, true],
  ])('at %s, with %s stored: the landing hidden: %s', (at, wallet, is) => {
    expect(hidden(at, wallet)).toBe(is);
  });

  it('asks for the wallet where the app keeps it, and has the place for the landing', () => {
    expect(startPage).toContain(`localStorage.getItem('${HOLDER_KEY}')`);
    expect(startPage).toContain('<div class="root" id="root"></div>');
  });
});
