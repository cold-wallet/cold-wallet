// components/dashboard/PriceCredit.tsx — whose prices the sums are counted with. Binance gives its market data under
// CC BY-NC-SA 4.0 (named, with the licence, and what is changed: shown in the user's currency), CoinGecko asks for
// "Powered by CoinGecko" near the data.
import React from 'react';

const BINANCE_TERMS = 'https://bin.bnbstatic.com/static/cms/cg08ou2ak0tn7mcplvfg/file/357e770240217327e18cb0709bffb5012253c00efaa7b52eb96add4d2fdb99c9.pdf';
const LICENCE = 'https://creativecommons.org/licenses/by-nc-sa/4.0/';
const COINGECKO = 'https://www.coingecko.com/en/api';

/** (a tab of its own: this one's wallet stays open) */
const Out = ({ href, children }: { href: string; children: string }) => <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;

/** `at`: the end of the sidebar's list (a wide screen), or of the page (a narrow one): the CSS shows one of the two. */
export default function PriceCredit({ at }: { at: 'list' | 'page' }) {
    return (
        <p className={'pricecredit pricecredit--' + at}>
            Prices: <Out href={BINANCE_TERMS}>Binance</Out> (<Out href={LICENCE}>CC BY-NC-SA 4.0</Out>), shown in your currency.{' '}
            <span className="pricecredit__by">Powered by <Out href={COINGECKO}>CoinGecko</Out>.</span>
        </p>
    );
}
