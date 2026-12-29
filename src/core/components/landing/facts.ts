// landing/facts.ts — what the landing says of the app and of CWT, kept apart from how it looks: the text files for
// agents (see forAgents.tsx) say the same.
export const CONTRACT = '0xa9995a928EbFa3030B86Ab62e85007e1AB7eb208';
export const CONTRACT_BNB = '0x4DF4AC4a87C75D8697363E35E372b9ab5B2fe676';
export const SUSHI = 'https://www.sushi.com/ethereum/swap?token0=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48&token1=0xa9995a928EbFa3030B86Ab62e85007e1AB7eb208';
export const PANCAKE = `https://pancakeswap.finance/swap?chain=bsc&inputCurrency=0x55d398326f99059fF775485246999027B3197955&outputCurrency=${CONTRACT_BNB}`;
export const CMC_DEX = 'https://dex.coinmarketcap.com/token/ethereum/0xa9995a928ebfa3030b86ab62e85007e1ab7eb208/';
export const CMC_DEX_BNB = `https://dex.coinmarketcap.com/token/bsc/${CONTRACT_BNB.toLowerCase()}/`;
export const GITHUB = 'https://github.com/cold-wallet/cold-wallet';
export const X = 'https://x.com/offColdWallet';
export const THREADS = 'https://www.threads.com/@thecoldwalletapp';
export const INSTAGRAM = 'https://www.instagram.com/thecoldwalletapp/';
export const TELEGRAM = 'https://t.me/theColdWalletApp';

/** said on the first screen: what the app can't do and never asks for */
export const SAFE = [
    { title: 'It only reads.', text: "It can't send, swap or spend." },
    { title: 'No seed phrase, ever.', text: 'A public address is enough.' },
    { title: 'Nothing to sign.', text: 'No transactions, no approvals.' },
    { title: 'It holds no coins.', text: 'They stay where they are.' },
];

export const QUESTIONS = [
    {
        q: 'What can I track with it?',
        a: 'World currencies, from the dollar to the hryvnia, the coins listed on CoinGecko, stocks and funds. Balances on exchanges, in crypto wallets and in monobank update by themselves. Cash, other banks, stocks and funds you type in: say what and how much, and the app finds the price. Where it finds none, it says so.',
    },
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
        a: 'No. If you connect MetaMask or another wallet in your browser, it only reads your addresses and their balances. It never asks for a signature, a transaction or a token approval.',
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
