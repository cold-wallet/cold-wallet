import './index.css';
import React, { useEffect, useRef, useState } from 'react';
import Slideshow from './Slideshow';
import Integrations from './Integrations';
import { APP } from '../../utils/routes';

// ---- outbound links & token facts (wired per the design handoff) ----
const CONTRACT = '0xa9995a928EbFa3030B86Ab62e85007e1AB7eb208';
const CONTRACT_SHORT = '0xa999…eb208';
const CONTRACT_BNB = '0x4DF4AC4a87C75D8697363E35E372b9ab5B2fe676';
const CONTRACT_BNB_SHORT = '0x4DF4…fe676';
const SUSHI = 'https://www.sushi.com/ethereum/swap?token0=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48&token1=0xa9995a928EbFa3030B86Ab62e85007e1AB7eb208';
const PANCAKE = `https://pancakeswap.finance/swap?chain=bsc&inputCurrency=0x55d398326f99059fF775485246999027B3197955&outputCurrency=${CONTRACT_BNB}`;
const CMC_DEX = 'https://dex.coinmarketcap.com/token/ethereum/0xa9995a928ebfa3030b86ab62e85007e1ab7eb208/';
const CMC_DEX_BNB = `https://dex.coinmarketcap.com/token/bsc/${CONTRACT_BNB.toLowerCase()}/`;
const GITHUB = 'https://github.com/cold-wallet/cold-wallet';
const X = 'https://x.com/offColdWallet';
const THREADS = 'https://www.threads.com/@thecoldwalletapp';
const INSTAGRAM = 'https://www.instagram.com/thecoldwalletapp/';
const WHITEPAPER = '/whitepaper.pdf';
const DEMO = '/demo';
const TERMS = '/terms';
const PRIVACY = '/privacy-policy';

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;

// ---- icons ----
const IconArrowRight = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14" /><path d="M13 6l6 6-6 6" /></svg>
);
const IconCheck = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);
const IconPlay = () => (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
);
const IconLock = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="4" y="11" width="16" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
);
const IconCopy = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
);
const IconGithub = () => (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2C6.48 2 2 6.58 2 12.25c0 4.53 2.87 8.37 6.84 9.73.5.1.68-.22.68-.49l-.01-1.9c-2.78.62-3.37-1.2-3.37-1.2-.46-1.17-1.11-1.48-1.11-1.48-.91-.64.07-.62.07-.62 1 .07 1.53 1.06 1.53 1.06.9 1.56 2.36 1.11 2.94.85.09-.67.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.05 0-1.12.39-2.03 1.03-2.74-.1-.26-.45-1.3.1-2.71 0 0 .84-.27 2.75 1.05a9.3 9.3 0 0 1 5 0c1.91-1.32 2.75-1.05 2.75-1.05.55 1.41.2 2.45.1 2.71.64.71 1.03 1.62 1.03 2.74 0 3.92-2.34 4.78-4.57 5.04.36.32.68.94.68 1.9l-.01 2.82c0 .27.18.59.69.49A10.26 10.26 0 0 0 22 12.25C22 6.58 17.52 2 12 2Z" /></svg>
);
const IconX = () => (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2H21.5l-7.5 8.57L23 22h-6.594l-5.165-6.753L5.34 22H2.08l8.02-9.166L1.5 2h6.76l4.668 6.17L18.244 2Zm-1.16 18h1.83L7.01 3.9H5.06l12.024 16.1Z" /></svg>
);
const IconThreads = () => (
    <svg viewBox="0 0 24 24" fill="currentColor"><path d="M12.186 24h-.007c-3.581-.024-6.334-1.205-8.184-3.509C2.35 18.44 1.5 15.586 1.472 12.01v-.017c.03-3.579.879-6.43 2.525-8.482C5.845 1.205 8.6.024 12.18 0h.014c2.746.02 5.043.725 6.826 2.098 1.677 1.29 2.858 3.13 3.509 5.467l-2.04.569c-1.104-3.96-3.898-5.984-8.304-6.015-2.91.022-5.11.936-6.54 2.717C4.307 6.504 3.616 8.914 3.589 12c.027 3.086.718 5.496 2.057 7.164 1.43 1.783 3.631 2.698 6.54 2.717 2.623-.02 4.358-.631 5.8-2.045 1.647-1.613 1.618-3.593 1.09-4.798-.31-.71-.873-1.3-1.634-1.75-.192 1.352-.622 2.446-1.284 3.272-.886 1.102-2.14 1.704-3.73 1.79-1.202.065-2.361-.218-3.259-.801-1.063-.689-1.685-1.74-1.752-2.964-.065-1.19.408-2.285 1.33-3.082.88-.76 2.119-1.207 3.583-1.291a13.853 13.853 0 0 1 3.02.142c-.126-.742-.375-1.332-.75-1.757-.513-.586-1.308-.883-2.359-.89h-.029c-.844 0-1.992.232-2.721 1.32L7.734 7.847c.98-1.454 2.568-2.256 4.478-2.256h.044c3.194.02 5.097 1.975 5.287 5.388.108.046.216.094.321.142 1.49.7 2.58 1.761 3.154 3.07.797 1.82.871 4.79-1.548 7.158-1.85 1.81-4.094 2.628-7.277 2.65Zm1.003-11.69c-.242 0-.487.007-.739.021-1.836.103-2.98.946-2.916 2.143.067 1.256 1.452 1.839 2.784 1.767 1.224-.065 2.818-.543 3.086-3.71a10.5 10.5 0 0 0-2.215-.221z" /></svg>
);
const IconInstagram = () => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="2.5" y="2.5" width="19" height="19" rx="5.5" /><circle cx="12" cy="12" r="4.4" /><circle cx="17.4" cy="6.6" r="1.3" fill="currentColor" stroke="none" /></svg>
);

// ---- copy-to-clipboard contract button (flashes accent on success) ----
function CopyButton({ address = CONTRACT, label = 'Copy contract address' }: { address?: string; label?: string }) {
    const [ok, setOk] = useState(false);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    function copy() {
        navigator.clipboard?.writeText(address).catch(() => { /* clipboard unavailable */ });
        setOk(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setOk(false), 1400);
    }
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
    return (
        <button className={'copy' + (ok ? ' ok' : '')} onClick={copy}
                title={label} aria-label={label}>
            <IconCopy />
        </button>
    );
}

/** where CWT is bought and its price is watched: a row for each network (what is bought is said on the button,
 *  or "Ethereum: Buy…" reads as if it were Ethereum) */
const MARKETS = [
    { network: 'Ethereum', dex: 'SushiSwap', buy: SUSHI, chart: CMC_DEX },
    { network: 'BNB Chain', dex: 'PancakeSwap', buy: PANCAKE, chart: CMC_DEX_BNB },
];

function Markets() {
    return (
        <div className="markets">
            {MARKETS.map(({ network, dex, buy, chart }) => (
                <div className="market" role="group" aria-label={'CWT on ' + network} key={network}>
                    <span className="market__net">{network}</span>
                    <a className="btn btn--p" href={buy} {...ext}>Buy CWT on {dex}</a>
                    <a className="btn" href={chart} {...ext} title={`CWT's price on ${network}, on CoinMarketCap`}>Price chart</a>
                </div>
            ))}
        </div>
    );
}

/** said on the first screen: what the app can't do and never asks for */
const SAFE = [
    { title: 'It only reads.', text: "It can't send, swap or spend." },
    { title: 'No seed phrase, ever.', text: 'A public address is enough.' },
    { title: 'Nothing to sign.', text: 'No transactions, no approvals.' },
    { title: 'It holds no coins.', text: 'They stay where they are.' },
];

const QUESTIONS = [
    {
        q: 'Is Cold Wallet a hardware or an offline wallet?',
        a: 'No. It is a dashboard that shows what you own. Your coins stay on your exchanges and in your own wallets, and your money stays in your bank. Cold Wallet never holds any of it.',
    },
    {
        q: "Does it need my seed phrase or my wallet's private keys?",
        a: "No, never. To show a wallet's balance, its public address is enough. If anyone asks for your seed phrase in our name, it's a scam.",
    },
    {
        q: 'What can it do with my API keys?',
        a: 'Only read your balances. The app sends no request that trades or withdraws. Create the key as read-only, and the exchange itself will refuse anything else. Your keys are kept encrypted on your device.',
    },
    {
        q: 'Will it ask me to sign or approve something?',
        a: 'No. If you connect MetaMask, it only reads your addresses and their balances. It never asks for a signature, a transaction or a token approval.',
    },
    {
        q: 'Do I need CWT to use it?',
        a: 'No. The app is free, and everything it does today works without the token.',
    },
    {
        q: 'Has it been audited?',
        a: 'Not by an independent firm. All the code is on GitHub, so anyone can check what it does. You can also start with the demo: it needs no keys and no wallet.',
    },
];

type Feature = { n: string; title: string; body: string; icon: React.ReactNode; link?: { href: string; text: string } };
const FEATURES: Feature[] = [
    {
        n: '01', title: 'Anonymous by design',
        body: "No account, no email, no KYC. We never see your balances or your history, so we can't leak them or hand them over.",
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2 4 6v6c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6z" /><path d="m9 12 2 2 4-4" /></svg>,
    },
    {
        n: '02', title: 'Every asset, one view',
        body: 'Fiat and crypto across banks, exchanges, wallets and cash, unified into one readable balance.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18" /><path d="M8 15h3" /></svg>,
    },
    {
        n: '03', title: 'See where it all sits',
        body: 'Live allocation in donut, bars and treemap. Spot your concentration and exposure across assets and sources at a glance.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a9 9 0 1 0 9 9h-9z" /><path d="M12 3v9l6.5-6.5" /></svg>,
    },
    {
        n: '04', title: 'Your data stays yours',
        body: 'It is kept on your device, encrypted. Export an encrypted backup, restore it anywhere, and lock the app behind a PIN.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>,
    },
    {
        n: '05', title: 'Live market sync',
        body: 'Prices update live, so every holding, chart and percentage stays current without a manual refresh.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 12h4l3 8 4-16 3 8h4" /></svg>,
    },
    {
        n: '06', title: 'Connect what you use',
        body: 'MetaMask, Binance, OKX, Monobank or manual entries. Connect a source and its balances join the rest of your portfolio.',
        link: { href: '#integrations', text: 'See all integrations' },
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 7H6a3 3 0 0 0 0 6h3" /><path d="M15 7h3a3 3 0 0 1 0 6h-3" /><path d="M8 10h8" /></svg>,
    },
];

type Util = { title: string; body: string; icon: React.ReactNode };
const TRUST: Util[] = [
    {
        title: 'Reads, never moves',
        body: "Integrations only pull balances. Cold Wallet can't send, swap, or spend your funds.",
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" /></svg>,
    },
    {
        title: 'Read-only API keys',
        body: 'Connect exchanges with read-only API keys, so the app sees your balances and nothing else.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /><path d="M12 15v2" /></svg>,
    },
    {
        title: 'Encrypted on your device',
        body: "Your data stays local and encrypted at rest. Lose the laptop and your portfolio still can't be read.",
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /><circle cx="12" cy="15.5" r="1.4" /></svg>,
    },
    {
        title: 'Open source',
        body: 'Every line is public on GitHub. Audit it, fork it, or run your own copy.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m8 6-6 6 6 6" /><path d="m16 6 6 6-6 6" /></svg>,
    },
];

const CWT_UTILS: Util[] = [
    {
        title: 'Pay for Pro in CWT',
        body: 'Once Pro launches, paying for it in CWT costs much less than the regular price.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m12 2 2.4 6.9H21l-5.3 4 2 6.8L12 16l-5.7 3.7 2-6.8L3 8.9h6.6z" /></svg>,
    },
    {
        title: 'Or hold CWT to unlock Pro',
        body: 'Keep the required amount of CWT in a connected wallet and Pro features unlock without a payment. The app only reads the balance.',
        icon: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>,
    },
];

function UtilRow({ title, body, icon }: Util) {
    return (
        <div className="util">
            <div className="util__ico">{icon}</div>
            <div><b>{title}</b><span>{body}</span></div>
        </div>
    );
}

export default function Landing() {
    const rootRef = useRef<HTMLDivElement>(null);

    // Reveal-on-scroll, disabled under prefers-reduced-motion (CSS already shows final state there).
    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const els = Array.from(root.querySelectorAll('.reveal'));
        const io = new IntersectionObserver((entries) => {
            entries.forEach((e) => {
                if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
            });
        }, { threshold: 0.12, rootMargin: '0px 0px -8% 0px' });
        els.forEach((el) => io.observe(el));
        return () => io.disconnect();
    }, []);

    return (
        <div className="landing" ref={rootRef}>
            {/* ===== NAV ===== */}
            <header className="nav">
                <div className="wrap nav__in">
                    <a className="brand" href="#top">
                        <img className="brand__mark" src="/favicon.svg" alt="Cold Wallet" />
                        <span className="brand__name">Cold Wallet</span>
                    </a>
                    <nav className="nav__links">
                        <a href="#why">Why Cold Wallet</a>
                        <a href="#security">Security</a>
                        <a href="#questions">Questions</a>
                        <a href="#cwt">CWT Token</a>
                        <a href={WHITEPAPER} {...ext}>Whitepaper</a>
                    </nav>
                    <div className="nav__cta">
                        <a className="btn btn--sm btn--p" href={APP}>Open the app</a>
                    </div>
                </div>
            </header>

            <span id="top" />

            {/* ===== HERO ===== */}
            <section className="hero">
                <div className="wrap hero__grid">
                    <div className="hero__copy">
                        <p className="eyebrow"><span className="dot">●</span> Free · Open source · Read-only</p>
                        <h1>All your money.<br /><span className="g">One cold,<br />private view.</span></h1>
                        <p className="hero__sub">A free dashboard for everything you own: fiat and crypto from your banks, exchanges, wallets and cash on one screen. No sign-up, no email.</p>
                        <ul className="hero__safe">
                            {SAFE.map(({ title, text }) => <li key={title}><IconCheck /><span><b>{title}</b> {text}</span></li>)}
                        </ul>
                    </div>

                    {/* The demo CTA lives on the pictures themselves (button + the whole window links to /demo). */}
                    <div className="shot reveal">
                        <div className="shot__glow" />
                        <Slideshow href={DEMO} bar={
                            <div className="window__bar">
                                <div className="window__dots"><i /><i /><i /></div>
                                <span className="window__url"><IconLock /> cold-wallet.app</span>
                            </div>
                        }>
                            <a className="btn btn--sm btn--p shot__try" href={DEMO}><IconPlay /> Try the demo</a>
                        </Slideshow>
                    </div>
                </div>

                {/* token meta strip */}
                <div className="strip reveal">
                    <div className="wrap"><div className="strip__in">
                        <div className="stat stat--wide">
                            <div className="stat__k">Networks</div>
                            <div className="stat__v">Ethereum <span className="chainbadge">ERC-20</span></div>
                            <div className="stat__v">BNB Chain <span className="chainbadge chainbadge--bnb">BEP-20</span></div>
                        </div>
                        <div className="stat">
                            <div className="stat__k">Token</div>
                            <div className="stat__v">CWT <span className="num" style={{ color: 'var(--ink-3)', fontSize: 14 }}>· Cold Wallet</span></div>
                        </div>
                        <div className="stat">
                            <div className="stat__k">Trading pairs</div>
                            <div className="stat__v">CWT <span className="num" style={{ color: 'var(--ink-3)' }}>/</span> USDC</div>
                            <div className="stat__v">CWT <span className="num" style={{ color: 'var(--ink-3)' }}>/</span> USDT</div>
                        </div>
                        <div className="stat stat--wide">
                            <div className="stat__k">Contracts</div>
                            <div className="stat__v">
                                <span className="addr"><span className="chainbadge">ETH</span><code>{CONTRACT_SHORT}</code>
                                    <CopyButton label="Copy the contract's address on Ethereum" /></span>
                            </div>
                            <div className="stat__v">
                                <span className="addr"><span className="chainbadge chainbadge--bnb">BNB</span><code>{CONTRACT_BNB_SHORT}</code>
                                    <CopyButton address={CONTRACT_BNB} label="Copy the contract's address on BNB Chain" /></span>
                            </div>
                        </div>
                    </div></div>
                </div>
            </section>

            <Integrations />

            {/* ===== READ-ONLY / TRUST ===== */}
            <section className="band band--alt" id="security">
                <div className="wrap trust__grid">
                    <div className="trust__head reveal">
                        <p className="eyebrow"><span className="dot">●</span> Read-only by design</p>
                        <h2>It runs on your device.<br /><span className="g">There's nothing<br />to steal.</span></h2>
                        <p>Cold Wallet is a non-custodial dashboard. There's no backend and nowhere for your data to be sent. It only reads your balances through the integrations you connect, straight from your bank, exchanges and wallets. It never asks for your seed phrase or private keys.</p>
                        <a className="btn" href={GITHUB} {...ext}><IconGithub /> View source on GitHub</a>
                    </div>
                    <div className="trust__list reveal">
                        {TRUST.map((u) => <UtilRow key={u.title} {...u} />)}
                    </div>
                </div>
            </section>

            {/* ===== QUESTIONS ===== */}
            <section className="band" id="questions">
                <div className="wrap">
                    <div className="sec-head reveal">
                        <p className="eyebrow"><span className="dot">●</span> Questions</p>
                        <h2>Good to ask before you connect anything</h2>
                    </div>
                    <dl className="qa">
                        {QUESTIONS.map(({ q, a }) => <div className="qa__item reveal" key={q}><dt>{q}</dt><dd>{a}</dd></div>)}
                    </dl>
                </div>
            </section>

            {/* ===== WHY ===== */}
            <section className="band band--alt" id="why">
                <div className="wrap">
                    <div className="sec-head reveal">
                        <p className="eyebrow"><span className="dot">●</span> Why Cold Wallet</p>
                        <h2>Your wealth, watched by you and nobody else</h2>
                        <p>Most trackers ask for your email and your logins, then keep a copy of everything you own. Cold Wallet asks for neither and keeps your data on your device. It shows your whole financial picture on one screen.</p>
                    </div>

                    <div className="features">
                        {FEATURES.map((f) => (
                            <div className="feat reveal" key={f.n}>
                                <div className="feat__ico">{f.icon}</div>
                                <span className="feat__num">{f.n}</span>
                                <h3>{f.title}</h3>
                                <p>{f.body}</p>
                                {f.link && <a className="feat__link" href={f.link.href}>{f.link.text} <IconArrowRight /></a>}
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ===== CWT UTILITY ===== */}
            <section className="band cwt" id="cwt">
                <div className="wrap cwt__grid">
                    <div className="cwt__copy reveal">
                        <p className="eyebrow"><span className="dot">●</span> The CWT utility token</p>
                        <h2 className="cwt__title">What CWT unlocks in the wallet</h2>
                        <p className="cwt__intro">CWT is the utility token of Cold Wallet, on Ethereum and BNB Chain. A LayerZero bridge links the two networks, so the total supply is the same 1,000,000,000 CWT. It trades on-chain on SushiSwap and PancakeSwap.</p>
                        <p className="cwt__intro">Next on the roadmap is Cold Wallet Pro, a paid plan with more features: your wallet in sync across all your devices, balances that keep updating while you're offline, advanced charts, unlimited sources and priority market sync. CWT is how you'll get it cheaper or without paying at all.</p>

                        <div className="util-list">
                            {CWT_UTILS.map((u) => <UtilRow key={u.title} {...u} />)}
                        </div>
                    </div>

                    <aside className="tokencard reveal">
                        <div className="tokencard__top">
                            <img className="tokencard__mark" src="/cold-wallet.svg" alt="CWT" />
                            <div>
                                <div className="tokencard__name">Cold Wallet Token</div>
                                <div className="tokencard__sym">$CWT</div>
                            </div>
                        </div>
                        <div className="tokencard__rows">
                            <div className="trow"><span className="trow__k">Networks</span><span className="trow__v">Ethereum · BNB Chain</span></div>
                            <div className="trow"><span className="trow__k">Symbol</span><span className="trow__v num">CWT</span></div>
                            <div className="trow"><span className="trow__k">Total supply</span><span className="trow__v num">1,000,000,000</span></div>
                            <div className="trow"><span className="trow__k">Trade on</span><span className="trow__v">SushiSwap · PancakeSwap</span></div>
                            <div className="trow"><span className="trow__k">On Ethereum</span><span className="trow__v">
                                <span className="addr"><code className="num" style={{ fontSize: 13 }}>{CONTRACT_SHORT}</code>
                                    <CopyButton label="Copy the contract's address on Ethereum" /></span>
                            </span></div>
                            <div className="trow"><span className="trow__k">On BNB Chain</span><span className="trow__v">
                                <span className="addr"><code className="num" style={{ fontSize: 13 }}>{CONTRACT_BNB_SHORT}</code>
                                    <CopyButton address={CONTRACT_BNB} label="Copy the contract's address on BNB Chain" /></span>
                            </span></div>
                        </div>
                        <Markets />
                        <p className="tokencard__note">Always verify the contract address and its network before trading. CWT involves risk. The whitepaper explains it.</p>
                    </aside>
                </div>
            </section>

            {/* ===== FINAL CTA ===== */}
            <section className="finalcta">
                <div className="finalcta__glow" />
                <div className="wrap finalcta__in reveal">
                    <p className="eyebrow"><span className="dot">●</span> Free and private</p>
                    <h2>See all of it in one place</h2>
                    <p>Open the dashboard in your browser or on your phone. There's nothing to download and no account to create. When Pro launches, CWT gets you in for less.</p>
                    <div className="finalcta__cta">
                        <a className="btn btn--p" href={DEMO}><IconPlay /> Try the demo</a>
                        <a className="btn" href={APP}>Open the app</a>
                    </div>
                </div>
            </section>

            {/* ===== FOOTER ===== */}
            <footer className="site">
                <div className="wrap">
                    <div className="foot__grid">
                        <div className="foot__brand">
                            <a className="brand" href="#top">
                                <img className="brand__mark" src="/favicon.svg" alt="Cold Wallet" />
                                <span className="brand__name">Cold Wallet</span>
                            </a>
                            <p className="foot__blurb">The free, read-only portfolio dashboard for everything you own.</p>
                            <div className="socials" style={{ marginTop: 18 }}>
                                <a href={X} {...ext} aria-label="X"><IconX /></a>
                                <a href={THREADS} {...ext} aria-label="Threads"><IconThreads /></a>
                                <a href={INSTAGRAM} {...ext} aria-label="Instagram"><IconInstagram /></a>
                                <a href={GITHUB} {...ext} aria-label="GitHub"><IconGithub /></a>
                            </div>
                        </div>
                        <div className="foot__col">
                            <h4>Product</h4>
                            <a href={DEMO}>Try the demo</a>
                            <a href="#why">Why Cold Wallet</a>
                            <a href="#security">Security</a>
                            <a href="#questions">Questions</a>
                            <a href={GITHUB} {...ext}>Open source · GitHub</a>
                        </div>
                        <div className="foot__col">
                            <h4>CWT Token</h4>
                            <a href="#cwt">Token utility</a>
                            <a href={WHITEPAPER} {...ext}>Whitepaper</a>
                        </div>
                        <div className="foot__col">
                            <h4>Legal</h4>
                            <a href={TERMS}>Terms of Use</a>
                            <a href={PRIVACY}>Privacy Policy</a>
                        </div>
                    </div>

                    <div className="foot__bottom">
                        <div className="foot__copy">© 2026 Cold Wallet. All rights reserved.</div>
                        <div className="foot__legal">
                            <a href={TERMS}>Terms of Use</a>
                            <a href={PRIVACY}>Privacy Policy</a>
                        </div>
                    </div>

                    <p className="disclaimer">CWT is a utility token intended for use within the Cold Wallet app. Nothing on this page is financial advice or an offer to sell securities. Digital assets are volatile and carry risk. Always confirm the official contract address before transacting and read the whitepaper in full.</p>
                </div>
            </footer>
        </div>
    );
}
