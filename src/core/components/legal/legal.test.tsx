// The Terms of Use and the Privacy Policy: their sections are numbered without gaps, and the Policy names every
// exchange asked through our proxy, and those sent the pass-phrase, as the app has them.
import React from 'react';
import { render } from '@testing-library/react';
import Terms from './Terms';
import PrivacyPolicy from './PrivacyPolicy';
import { PROXY_HOSTS } from '../../../../proxy/exchanges';
import { DIRECT, PASS_PHRASE_SENT } from '../../integrations/ccxt/exchangeProxy';
import { exchangeTitle } from '../../integrations/ccxt/exchangeNames';
import { termsDateText } from '../../domain/termsDate';
import '../../../design.css';

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII',
  'XVIII', 'XIX', 'XX'];

/** The paragraph that starts with `label`, as text. */
const paragraph = (container: HTMLElement, label: string): string => {
  const found = [...container.querySelectorAll('p')].find((p) => (p.textContent ?? "").startsWith(label));
  if (!found) throw new Error(`no paragraph starts with "${label}"`);
  return found.textContent ?? "";
};

describe('Terms of Use', () => {
  it('numbers its sections without gaps, the contacts last', () => {
    const { container } = render(<Terms />);
    const titles = [...container.querySelectorAll('h3')].map((h) => (h.textContent ?? "").trim());
    expect(titles.pop()).toBe('CONTACT US');
    expect(titles.length).toBeGreaterThan(10);
    expect(titles.map((t) => t.split('.')[0])).toEqual(ROMAN.slice(0, titles.length));
  });

  it('is dated, and links to the Privacy Policy', () => {
    const { container } = render(<Terms />);
    expect(container.textContent).toContain('Last updated: ' + termsDateText());
    expect(container.querySelector('a[href="/privacy-policy"]')).toBeTruthy();
  });
});

describe('the main idea of the Terms of Use', () => {
  const clauses = () => {
    const { container } = render(<Terms />);
    const first = [...container.querySelectorAll('h3')].find((h) => (h.textContent ?? "").startsWith('I.'));
    return [...(first?.parentElement?.querySelectorAll('li') ?? [])].map((li) => (li.textContent ?? "").replace(/\s+/g, ' ').trim());
  };

  it('says whose the data, the requests and the risk are', () => {
    const said = clauses();
    expect(said).toHaveLength(11);
    for (const words of [
      'which gives it without warranty',
      'are the User’s own data',
      'it is the User’s own action',
      'is not the User’s agent, intermediary or custodian',
    ]) {
      if (!said.some((clause) => clause.includes(words))) throw new Error(`no clause says "${words}"`);
    }
  });

  it('ends with the clause about later changes', () => {
    expect(clauses().pop()).toContain('agrees to these Terms of Use and to their later changes');
  });
});

// (CoinGecko's API terms ask for it in the terms of whatever shows its prices)
it('the Terms of Use say whose the prices are: not Cold-Wallet\'s', () => {
  const { container } = render(<Terms />);
  const section = [...container.querySelectorAll('h3')].find((h) => (h.textContent ?? "").startsWith('VII.'))?.parentElement;
  const said = [...(section?.querySelectorAll('li') ?? [])].map((li) => (li.textContent ?? "").replace(/\s+/g, ' ').trim());
  const prices = said.filter((clause) => /\bprices\b/i.test(clause));
  // the one clause about them: none counts them among what belongs to Cold-Wallet
  expect(prices).toHaveLength(1);
  expect(prices[0]).toContain('belong to the Third-Party Services they are taken from, not to Cold-Wallet');
  expect(prices[0]).toContain('The CoinGecko API is the property of CoinGecko');
  expect(prices[0]).toContain('CoinGecko is not responsible or liable');
  expect(section?.querySelector('a[href="https://creativecommons.org/licenses/by-nc-sa/4.0/"]')?.textContent).toBe('CC BY-NC-SA 4.0');
});

// (the same terms ask for this too)
it('the Terms of Use say who answers for offering the CoinGecko API, within the limits of the sections that set them', () => {
  const { container } = render(<Terms />);
  const headings = [...container.querySelectorAll('h3')];
  const section = headings.find((h) => (h.textContent ?? "").startsWith('V.'))?.parentElement;
  const said = [...(section?.querySelectorAll('li') ?? [])].map((li) => (li.textContent ?? "").replace(/\s+/g, ' ').trim());
  const clause = said.find((c) => c.includes('CoinGecko'));
  expect(clause).toContain('Cold-Wallet, and not CoinGecko, takes full responsibility for offering the CoinGecko API');
  expect(clause).toContain('all disclosures, disclaimers and warnings about it');
  expect(clause).toContain('Sections V and XIV apply to this responsibility too.');
  // the sections it names are still those
  expect(headings.map((h) => h.textContent)).toContain('V. OUR RIGHTS, RESPONSIBILITIES AND WARRANTIES');
  expect(headings.map((h) => h.textContent)).toContain('XIV. LIMITATION OF LIABILITY');
});

describe('Privacy Policy', () => {
  it('names every exchange asked through the proxy, and those asked directly', () => {
    const { container } = render(<PrivacyPolicy />);
    const through = paragraph(container, 'Asked through the proxy:');
    Object.keys(PROXY_HOSTS).forEach((exchange) => expect(through).toContain(exchangeTitle(exchange)));
    expect(through).toContain('Binance, for everything of the account but its futures');
    const directly = paragraph(container, 'Asked directly from your browser:');
    DIRECT.forEach((exchange) => expect(directly).toContain(exchangeTitle(exchange)));
  });

  it('names whoever is asked for the prices of stocks, and what each learns', () => {
    const { container } = render(<PrivacyPolicy />);
    const stocks = paragraph(container, 'The same goes for stocks and funds.');
    ['CoinGecko', 'Binance', 'Gate'].forEach((source) => expect(stocks).toContain(source + ' '));
    expect(stocks).toContain('they receive nothing about which');
  });

  it('names the exchanges whose pass-phrase the proxy receives', () => {
    const { container } = render(<PrivacyPolicy />);
    const receives = paragraph(container, 'What the proxy receives:');
    expect(PASS_PHRASE_SENT.size).toBeGreaterThan(0);
    PASS_PHRASE_SENT.forEach((exchange) => expect(receives).toContain(exchangeTitle(exchange)));
    expect(receives).toContain('Your secret key is never sent to the proxy');
  });

  it('is dated', () => {
    const { container } = render(<PrivacyPolicy />);
    expect(container.textContent).toContain('Version from: ' + termsDateText());
  });
});

it.each([['Terms of Use', Terms], ['Privacy Policy', PrivacyPolicy]])('%s: the page scrolls, which the dashboard keeps it from', (_, Page) => {
  expect(getComputedStyle(document.body).overflow).toBe('hidden');
  const root = document.body.appendChild(document.createElement('div'));
  root.className = 'root';
  render(<Page />, { container: root });
  expect(getComputedStyle(document.body).overflow).toBe('auto');
});
