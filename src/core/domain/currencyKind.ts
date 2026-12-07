// domain/currencyKind.ts — a holding is fiat or crypto by its type, not by its ticker: a coin may have a
// fiat's code for a ticker (ALL, BOB). Only where there is no holding (a currency in a list, a rate)
// does the code decide, by the ISO 4217 list.
import AssetDTO, { AssetType } from './AssetDTO';
import fiatCurrencies from '../fiatCurrencies';

export type CurrencyKind = 'fiat' | 'crypto';

export const kindOf = (a: AssetDTO): CurrencyKind => (a.type === AssetType.fiat ? 'fiat' : 'crypto');

export const typeOf = (kind: CurrencyKind): AssetType => (kind === 'fiat' ? AssetType.fiat : AssetType.crypto);

/** the code is a fiat currency's (ISO 4217) */
export const isFiatCode = (code: string): boolean => !!code && !!fiatCurrencies.getByStringCode(code.toUpperCase());

/** what the code alone says */
export const kindByCode = (code: string): CurrencyKind => (isFiatCode(code) ? 'fiat' : 'crypto');
