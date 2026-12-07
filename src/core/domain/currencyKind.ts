// domain/currencyKind.ts — a holding is fiat or crypto by its type, not by its ticker: a coin may have a
// fiat's code for a ticker (ALL, BOB). Only where there is no holding (a currency in a list, a rate)
// does the code decide, by the ISO 4217 list.
import AssetDTO, { AssetType } from './AssetDTO';
import fiatCurrencies from '../fiatCurrencies';

export type CurrencyKind = 'fiat' | 'crypto';

/** a currency together with what it is: a code alone can be both */
export interface CurrencyPick { code: string; kind: CurrencyKind }

export const kindOf = (a: AssetDTO): CurrencyKind => (a.type === AssetType.fiat ? 'fiat' : 'crypto');

export const typeOf = (kind: CurrencyKind): AssetType => (kind === 'fiat' ? AssetType.fiat : AssetType.crypto);

/** the code is a fiat currency's (ISO 4217) */
export const isFiatCode = (code: string): boolean => !!code && !!fiatCurrencies.getByStringCode(code.toUpperCase());

/** what the code alone says */
export const kindByCode = (code: string): CurrencyKind => (isFiatCode(code) ? 'fiat' : 'crypto');

/** The type of an exchange's balance where the exchange doesn't say: OKX never does, Binance for a coin
 *  missing from its coin list (or while that can't be loaded), ccxt for many exchanges. One there with
 *  a fiat's code is money the account holds (EUR), not a coin of that ticker. The one place a holding's
 *  type is taken from its code; it's kept with the holding from then on. */
export const exchangeAssetType = (code: string): AssetType => typeOf(kindByCode(code));
