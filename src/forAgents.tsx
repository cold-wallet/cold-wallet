// What the build writes for those who don't run scripts (AI agents, search engines, a browser with scripts off):
// the landing's own markup, put into index.html, and text files. See scripts/agentPages.ts. Nothing here is
// said to them only: it is what the pages say to everybody.
import React from 'react';
import { renderToStaticMarkup, renderToString } from 'react-dom/server';
import Landing from './core/components/landing';
import Terms from './core/components/legal/Terms';
import PrivacyPolicy from './core/components/legal/PrivacyPolicy';
import { exchangeTitle } from './core/integrations/ccxt/exchangeNames';
import { networkOf } from './core/ui/assetIcons';
import { EVM, EXCHANGES, KNOWN, OTHERS } from './core/components/landing/sources';
import { CMC_DEX, CMC_DEX_BNB, CONTRACT, CONTRACT_BNB, GITHUB, INSTAGRAM, PANCAKE, QUESTIONS, SAFE, SUSHI, TELEGRAM, THREADS, X } from './core/components/landing/facts';

export const SITE = 'https://cold-wallet.app';

const ABOUT = 'Free, open-source, read-only dashboard for fiat, crypto, stocks and funds. It shows what you hold on exchanges, in wallets, '
    + 'in banks and in cash on one screen. It runs in the browser and needs no sign-up.';

/** The landing as the browser gets it, before any script has run (index.tsx takes it over). */
export const landingHtml = () => renderToString(<Landing/>);

/** A page's words, without its markup. */
export const textOf = (html: string) => html
    .replace(/<!--.*?-->|<(style|head|script|svg)\b.*?<\/\1>/gs, '')
    .replace(/\s+/g, ' ')
    .replace(/<a\b[^>]*?href="([^"]*)"[^>]*>(.*?)<\/a>/g, (_, href: string, text: string) => {
        const to = href.replace(/^mailto:/, '');
        return text === to || 'https://' + text === to ? text : `${text} (${to.replace(/^\//, SITE + '/')})`;
    })
    .replace(/<h1\b[^>]*>/g, '\n\n# ').replace(/<h2\b[^>]*>/g, '\n\n## ').replace(/<h[3-6]\b[^>]*>/g, '\n\n### ')
    .replace(/<\/th>/g, ': ').replace(/<(li|tr)\b[^>]*>/g, '\n- ').replace(/<br\s*\/?>/g, '\n')
    .replace(/<\/?(p|div|ul|ol|table|address|header|section|h\d)\b[^>]*>/g, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n-\s+/g, '\n- ').replace(/\n{3,}/g, '\n\n').replace(/ {2,}/g, ' ')
    .trim() + '\n';

const llms = () => `# Cold Wallet

> ${ABOUT}

What it can't do and never asks for:

${SAFE.map(({ title, text }) => `- ${title} ${text}`).join('\n')}

## Questions

${QUESTIONS.map(({ q, a }) => `### ${q}\n\n${a}`).join('\n\n')}

### Where is my data kept?

On your device only, encrypted. There are no accounts. The app asks the exchanges, the bank and the public nodes of blockchains for your balances itself. Exchanges that don't answer a web page are asked through our proxy. It passes on requests already signed on your device, without the secret key they were signed with, and stores nothing. To be safe, give the app read-only API keys: nothing can be traded or withdrawn with them. Visits to the site are counted with Google Analytics, which gets no balances, keys or addresses.

## What it reads

- ${EXCHANGES.length} exchanges: ${[...KNOWN.map(exchangeTitle), ...OTHERS].join(', ')}.
- Wallets by their public address: ${EVM.map((id) => networkOf(id)?.name).join(', ')}, Bitcoin, Litecoin, Solana, Tron and TON. That works for hardware wallets such as Ledger and Trezor too.
- Wallets in the browser: MetaMask, Rabby and other extensions can be connected.
- Banks: monobank. Balances in other banks, cash and deposits are typed in by hand.
- Stocks and funds: which and how many are typed in by hand, their prices update by themselves and may be a little delayed.
- Prices: of world currencies, of the coins listed on CoinGecko, of stocks and funds. What has no price is shown without one and isn't counted.

## The CWT token

CWT is a utility token of the project. The app doesn't need it. A paid plan, Cold Wallet Pro, is planned and isn't out yet, and may never come: CWT is meant to make it cheaper, or to unlock it. CWT gives no share, vote or income. Its price can fall, even to nothing, and it may be hard to sell. The whitepaper lists the risks.

- Ethereum: \`${CONTRACT}\`, [SushiSwap](${SUSHI}), [price](${CMC_DEX})
- BNB Chain: \`${CONTRACT_BNB}\`, [PancakeSwap](${PANCAKE}), [price](${CMC_DEX_BNB})

## Pages

- [Landing page](${SITE}/): what Cold Wallet is
- [Demo](${SITE}/demo): the app with sample data; it needs no keys and no wallet, and it needs JavaScript
- [The app](${SITE}/app): it needs JavaScript
- [Privacy Policy](${SITE}/privacy-policy.txt): as text
- [Terms of Use](${SITE}/terms.txt): as text
- [Whitepaper](${SITE}/whitepaper.txt): about CWT, as text ([PDF](${SITE}/whitepaper.pdf))
- [Source code](${GITHUB}): GPL-3.0

## Contact

- info@cold-wallet.app
- [X](${X}), [Threads](${THREADS}), [Instagram](${INSTAGRAM}), [Telegram](${TELEGRAM})
`;

/** The text files, by their names. `whitepaper`: the page the PDF is made from (docs/whitepaper.html). */
export const textFiles = (whitepaper: string): Record<string, string> => ({
    'llms.txt': llms(),
    'terms.txt': textOf(renderToStaticMarkup(<Terms/>)),
    'privacy-policy.txt': textOf(renderToStaticMarkup(<PrivacyPolicy/>)),
    'whitepaper.txt': textOf(whitepaper),
    // (a list of addresses is a sitemap too; the host answers for a .xml with the start page)
    'sitemap.txt': ['/', '/demo', '/terms', '/privacy-policy', '/whitepaper.pdf', '/llms.txt'].map((p) => SITE + p + '\n').join(''),
});

/** The same for search engines, in their own words (schema.org). */
export const structuredData = () => ({
    '@context': 'https://schema.org',
    '@graph': [
        {
            '@type': 'WebApplication', name: 'Cold Wallet', url: SITE + '/', description: ABOUT,
            applicationCategory: 'FinanceApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript',
            isAccessibleForFree: true, offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' },
            license: 'https://www.gnu.org/licenses/gpl-3.0.html', image: SITE + '/link-preview.png',
            sameAs: [GITHUB, X, THREADS, INSTAGRAM, TELEGRAM],
        },
        {
            '@type': 'FAQPage',
            mainEntity: QUESTIONS.map(({ q, a }) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
        },
    ],
});
