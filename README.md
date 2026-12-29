# Cold Wallet

Decentralized, anonymous and free open-source financial dashboard running entirely on your device.

It is a read-only dashboard, not a wallet that holds your coins. It never asks for a seed phrase or a wallet's private keys, and never asks you to sign or approve a transaction. To report a security problem, see [SECURITY.md](SECURITY.md).

[Buy on SushiSwap](https://www.sushi.com/ethereum/swap?token0=0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48&token1=0xa9995a928EbFa3030B86Ab62e85007e1AB7eb208)  
[Watch CWT trading on CoinMarketCap DEX](https://dex.coinmarketcap.com/token/ethereum/0xa9995a928ebfa3030b86ab62e85007e1ab7eb208/)  
[Whitepaper](public/whitepaper.pdf)

The app is at [cold-wallet.app/app](https://cold-wallet.app/app). To look around first, open the [demo](https://cold-wallet.app/demo).

## What it does

- Shows everything you hold on one screen: crypto, ordinary money, stocks and funds, with the total in the currency you choose.
- Reads balances by itself, once you connect them:
  - **Exchanges:** Binance, OKX and about 70 others, such as Bybit, Kraken, Coinbase, KuCoin and WhiteBIT.
  - **Blockchain addresses:** Ethereum and other EVM networks, Bitcoin, Litecoin, Solana, Tron and TON. A Bitcoin or Litecoin wallet can be added by its public key.
  - **MetaMask, Rabby** and other wallet extensions of your browser, and **monobank**.
- Counts stocks and funds: you type in which and how many, and their prices update by themselves.
- Lets you type in anything else by hand, in groups of your own.
- Draws your portfolio as a donut, a treemap or a heatmap, and shows how your balance changed over time.

## Your data

- There is no account and no sign-up. The app runs in your browser.
- Your wallet is kept only on your device, encrypted with your PIN, pass-phrase or passkey. You can make an encrypted backup to restore it elsewhere.
- The app only reads. It sends no request that trades, withdraws or moves anything, and read-only API keys are all it needs.
- Some exchanges don't answer a web page, so requests to them go through our proxy on AWS. It passes on requests already signed on your device, without the secret key they were signed with, and stores nothing. To be safe, give the app read-only API keys: nothing can be traded or withdrawn with them.
- Visits to the site are counted with Google Analytics, which gets no balances, keys or addresses.

The [Privacy Policy](https://cold-wallet.app/privacy-policy) has the details.

## Run it yourself

You need Node.js 22.

```bash
npm ci
npm run dev
```

The app opens at [localhost:3000](http://localhost:3000), with the proxy running beside it.

| Command | What it does |
| --- | --- |
| `npm run test:ci` | runs all tests |
| `npm run typecheck` | checks the types |
| `npm run build` | builds the site into `build` |
| `npm run preview` | serves `build` at [localhost:4173](http://localhost:4173); monobank isn't asked, its rates are made up |
| `npm run preview:monobank` | the same, asking monobank itself |

## CWT Token

- On Ethereum: [0xa9995a928EbFa3030B86Ab62e85007e1AB7eb208](https://etherscan.io/token/0xa9995a928EbFa3030B86Ab62e85007e1AB7eb208)
- On BNB Chain: [0x4DF4AC4a87C75D8697363E35E372b9ab5B2fe676](https://bscscan.com/token/0x4DF4AC4a87C75D8697363E35E372b9ab5B2fe676)
- Total supply: 1,000,000,000 CWT on both networks together. The tokens on BNB Chain stand for the same number locked in a [LayerZero bridge](https://etherscan.io/address/0xe4f463645d3cae3e16fd409c9657797d7efa33e4) on Ethereum.
- Utility token of Cold Wallet. Paid features, once there are any, will be cheaper with it.

## Roadmap

What has been done so far:

- **May 2020 – May 2023:** the proof of concept, begun on May 3, 2020 and still open at [cold-wallet.github.io](https://cold-wallet.github.io) ([its code](https://github.com/cold-wallet/cold-wallet.github.io)). Balances typed in by hand and kept in the browser, the total across currencies, pie and treemap charts, charts of the history, monobank and, later, Binance.
- **July – October 2023:** Cold Wallet written anew, at [cold-wallet.app](https://cold-wallet.app) from July 2023. Balances typed in by hand, monobank, Binance, OKX and MetaMask, more exchanges through CCXT, prices from CoinGecko, pie and treemap charts, a wallet encrypted with a PIN, import and export.
- **February – June 2025:** the total of the portfolio, and the demo.
- **August 2025:** the CWT token was launched on Ethereum on August 18 and brought to BNB Chain on August 26. Faster and steadier MetaMask balances, the landing page and the whitepaper.
- **June 2026:** the redesign: a new dashboard and a new landing page.
- **November 2026:** security. A PIN for every wallet, auto-lock, an optional pass-phrase, unlocking with a passkey, balances saved encrypted on the device.
- **December 2026:**
  - Balance history: the change of the total over a period, the heatmap, the history chart, the total in a currency of your choice.
  - About 60 more exchanges through our own proxy, with their funding, futures, margin, earning and staking accounts where they can be read.
  - Blockchain addresses without MetaMask: EVM networks, Tron, TON, Bitcoin, Litecoin and Solana.
  - Rabby and other wallet extensions beside MetaMask.
  - Stocks and funds, with their prices.
  - Backup tokens several times shorter, groups of your own, and updated Terms of Use and Privacy Policy.

## Terms and Privacy

[Terms of Use](https://cold-wallet.app/terms) | [Privacy Policy](https://cold-wallet.app/privacy-policy)

## License

[GNU General Public License, version 3](LICENSE)
