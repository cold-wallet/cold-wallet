// ui/sourceNames.ts — what the tooltips call a source: as the dashboard does, so that it can be found
// there. An address is a source of its own in the refresh status and in the history (see historySource);
// on the dashboard it is a browser wallet's (MetaMask's) where that counts it, else its own.
import { walletOf, type BrowserWallet, default as AssetDTO } from '../domain/AssetDTO';
import { ADDRESS_SOURCE, addressSourceKey, isAddressSource } from '../refresh/scopeKeys';
import { scopeLabel, sourceLabelOf } from '../refresh/scopes';
import { shortAddress, sourceLabel } from './visual';

export interface SourceNames {
  /** the source a refresh scope belongs to ("MetaMask", "Kraken") */
  ofScope: (scope: string) => string;
  /** a part of a source, in the tooltip of that source's own button ("USDC on Polygon"); which of MetaMask's
   *  addresses it is of, where several hold something, by the name it was given or itself ("Main · USDC on
   *  Polygon", "0x1234…abcd · USDC on Polygon") */
  ofPart: (scope: string) => string;
  /** the sources of the history, each once; all of MetaMask's addresses together are "MetaMask" */
  ofSources: (keys: string[]) => string[];
}

/** @param wallets the wallet in the browser each address it counts here is under, by the address's source
 *   (addressSourceKey)
 *  @param names what the user called the addresses, by their source
 *  @param assets every holding of the dashboard */
export function sourceNames(wallets: ReadonlyMap<string, BrowserWallet>, names: ReadonlyMap<string, string>, assets: AssetDTO[]): SourceNames {
  const given = new Map(wallets);
  // (those that hold something, by wallet: one that doesn't isn't mistaken for another)
  const holding = new Map<string, Set<string>>();
  assets.forEach((a) => {
    const wallet = walletOf(a);
    if (!wallet || !a.address) return;
    const key = addressSourceKey(a.address);
    given.set(key, wallet);
    holding.set(wallet.key, (holding.get(wallet.key) ?? new Set()).add(key));
  });
  /** the addresses of the wallet `key` is under that hold something */
  const besides = (key: string) => [...holding.get(given.get(key)?.key ?? '') ?? []];
  const addressName = (key: string) => names.get(key) ?? shortAddress(key.slice(ADDRESS_SOURCE.length));
  // (`plain`: there is no need to say which of the wallet's addresses it is)
  const name = (key: string, plain: boolean): string => {
    if (!isAddressSource(key)) return sourceLabel(key);
    const wallet = given.get(key);
    if (!wallet) return names.get(key) ?? sourceLabel(key);
    return wallet.name + (plain ? '' : ' ' + addressName(key));
  };
  return {
    ofScope: (scope) => {
      const source = scope.split('/')[0];
      return isAddressSource(source) ? name(source, besides(source).length < 2) : sourceLabelOf(scope);
    },
    ofPart: (scope) => {
      const source = scope.split('/')[0];
      return (besides(source).length > 1 ? addressName(source) + ' · ' : '') + scopeLabel(scope);
    },
    ofSources: (keys) => {
      // (one that holds nothing missing alone isn't all of its wallet: what the others hold is there)
      const whole = (key: string) => besides(key).every((k) => keys.includes(k));
      return [...new Set(keys.map((key) => name(key, whole(key))))];
    },
  };
}
