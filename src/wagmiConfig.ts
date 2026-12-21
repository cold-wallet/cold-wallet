import { createConfig, fallback, http, injected } from '@wagmi/core';
import { metaMaskChains } from './core/integrations/metamask/MetaMaskChains';

// The public nodes each network searched for tokens is read from, the first one that answers. All of them
// answer a page in a browser (CORS) and take a whole search at its pace, as checked on 21.12.2026. Every one
// receives the wallet's addresses: the Privacy Policy names who runs them, so a node added here is added
// there. (viem's own choice for a network isn't used: it changes with viem's versions.)
export const NODES: Readonly<Record<number, readonly string[]>> = {
  1: ['https://ethereum-rpc.publicnode.com', 'https://cloudflare-eth.com'],                         // Ethereum
  10: ['https://optimism-rpc.publicnode.com', 'https://mainnet.optimism.io'],                       // Optimism
  25: ['https://cronos-evm-rpc.publicnode.com', 'https://evm.cronos.org'],                          // Cronos
  56: ['https://bsc-rpc.publicnode.com', 'https://bsc-dataseed.bnbchain.org'],                      // BNB Smart Chain
  100: ['https://gnosis-rpc.publicnode.com', 'https://rpc.gnosischain.com'],                        // Gnosis
  130: ['https://unichain-rpc.publicnode.com', 'https://mainnet.unichain.org'],                     // Unichain
  137: ['https://polygon-bor-rpc.publicnode.com', 'https://rpc-mainnet.matic.quiknode.pro'],        // Polygon
  250: ['https://rpcapi.fantom.network', 'https://fantom.drpc.org'],                                // Fantom
  8453: ['https://base-rpc.publicnode.com', 'https://mainnet.base.org'],                            // Base
  42161: ['https://arbitrum-one-rpc.publicnode.com', 'https://arb1.arbitrum.io/rpc'],               // Arbitrum One
  42220: ['https://celo-rpc.publicnode.com', 'https://forno.celo.org'],                             // Celo
  43114: ['https://avalanche-c-chain-rpc.publicnode.com', 'https://api.avax.network/ext/bc/C/rpc'], // Avalanche C-Chain
};

// Made on first use, by a token search (never in the demo): making it looks for the browser's wallet
// extensions and keeps wagmi's state in localStorage, which a page that doesn't read the chain (the
// demo) has no business doing.
let made: ReturnType<typeof makeConfig> | null = null;
export const wagmiConfig = () => (made ??= makeConfig());

const makeConfig = () => createConfig({
  chains: metaMaskChains,
  connectors: [injected()],
  transports: Object.fromEntries(
    metaMaskChains.map((chain) => {
      const urls = NODES[chain.id];
      // (the other networks viem knows are never read)
      return [chain.id, urls ? fallback(urls.map((u) => http(u))) : http()];
    })
  ),
});
