// ui/sourceNames.ts — what the tooltips call a source: as the dashboard does, so that it can be found
// there. An address is a source of its own in the refresh status and in the history (see historySource);
// on the dashboard it is MetaMask's where MetaMask counts it, else its own.
import type AssetDTO from '../domain/AssetDTO';
import { ADDRESS_SOURCE, addressSourceKey, isAddressSource, METAMASK } from '../refresh/scopeKeys';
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

/** @param metaMask the sources (addressSourceKey) of the addresses MetaMask counts here
 *  @param names what the user called the addresses, by their source
 *  @param assets every holding of the dashboard */
export function sourceNames(metaMask: string[], names: ReadonlyMap<string, string>, assets: AssetDTO[]): SourceNames {
  const given = new Set(metaMask.filter(isAddressSource));
  // (those that hold something: one that doesn't isn't mistaken for another)
  const holding = new Set(assets.flatMap((a) => (a.isMetaMaskAsset && a.address ? [addressSourceKey(a.address)] : [])));
  holding.forEach((key) => given.add(key));
  const addressName = (key: string) => names.get(key) ?? shortAddress(key.slice(ADDRESS_SOURCE.length));
  // (`plain`: there is no need to say which of MetaMask's addresses it is)
  const name = (key: string, plain: boolean): string => {
    if (!isAddressSource(key)) return sourceLabel(key);
    if (!given.has(key)) return names.get(key) ?? sourceLabel(key);
    return sourceLabel(METAMASK) + (plain ? '' : ' ' + addressName(key));
  };
  return {
    ofScope: (scope) => {
      const source = scope.split('/')[0];
      return isAddressSource(source) ? name(source, holding.size < 2) : sourceLabelOf(scope);
    },
    ofPart: (scope) => {
      const source = scope.split('/')[0];
      return (holding.size > 1 && given.has(source) ? addressName(source) + ' · ' : '') + scopeLabel(scope);
    },
    ofSources: (keys) => {
      // (one that holds nothing missing alone isn't all of MetaMask: what the others hold is there)
      const whole = [...holding].every((key) => keys.includes(key));
      return [...new Set(keys.map((key) => name(key, whole)))];
    },
  };
}
