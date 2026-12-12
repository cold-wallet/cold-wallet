// ui/sourceNames.ts — what the tooltips call a source: as the dashboard does, so that it can be found
// there. An address is a source of its own in the refresh status and in the history (see historySource);
// on the dashboard it is MetaMask's where MetaMask counts it, else its own.
import type AssetDTO from '../domain/AssetDTO';
import { ADDRESS_SOURCE, addressSourceKey, isAddressSource, METAMASK } from '../refresh/scopeKeys';
import { sourceLabelOf } from '../refresh/scopes';
import { shortAddress, sourceLabel } from './visual';

export interface SourceNames {
  /** the source a refresh scope belongs to ("MetaMask", "Kraken") */
  ofScope: (scope: string) => string;
  /** the sources of the history, each once; all of MetaMask's addresses together are "MetaMask" */
  ofSources: (keys: string[]) => string[];
}

/** @param metaMask the sources (addressSourceKey) of the addresses MetaMask counts here
 *  @param names what the user called the addresses, by their source
 *  @param assets every holding of the dashboard */
export function sourceNames(metaMask: string[], names: ReadonlyMap<string, string>, assets: AssetDTO[]): SourceNames {
  const given = new Set(metaMask.filter(isAddressSource));
  // (those that hold something: one that doesn't isn't mistaken for another)
  const holding = new Set(assets.flatMap((a) => (a.isMetaMaskAsset && a.address ? [addressSourceKey(a.address)] : [])));
  holding.forEach((key) => given.add(key));
  const name = (key: string, whole: boolean): string => {
    if (!isAddressSource(key)) return sourceLabel(key);
    if (!given.has(key)) return names.get(key) ?? sourceLabel(key);
    // which of MetaMask's it is, where it has several
    return sourceLabel(METAMASK) + (whole || holding.size < 2 ? '' : ' ' + shortAddress(key.slice(ADDRESS_SOURCE.length)));
  };
  return {
    ofScope: (scope) => {
      const source = scope.split('/')[0];
      return isAddressSource(source) ? name(source, false) : sourceLabelOf(scope);
    },
    ofSources: (keys) => {
      const whole = [...holding].every((key) => keys.includes(key));
      return [...new Set(keys.map((key) => name(key, whole)))];
    },
  };
}
