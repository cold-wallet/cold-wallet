// components/dialogs/partners.ts — the integrations Settings always lists, and what each is called and looks like.
import { exchangeTitle } from '../../integrations/ccxt/exchangeNames';

export const PARTNERS = [
  { key: 'binance', name: 'Binance', mark: 'B', tint: '#e0a82e' },
  { key: 'okx', name: 'OKX', mark: 'X', tint: '#c9ccd1' },
  { key: 'monobank', name: 'Monobank', mark: 'm', tint: '#b6bcc6' },
  { key: 'metamask', name: 'MetaMask', mark: 'M', tint: '#e2761b' },
];

/** An integration as Settings shows it: one of those above, or a ccxt exchange by its id. */
export const integrationLook = (key: string) => PARTNERS.find((p) => p.key === key)
  ?? { key, name: exchangeTitle(key), mark: (key[0] || 'C').toUpperCase(), tint: '#9aa7b8' };
