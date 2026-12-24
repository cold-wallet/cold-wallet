// ui/groups.ts — the groups a balance typed in can be listed in (see AssetDTO.group): the exchanges and banks on
// now, and the groups of the user's own that have a balance in them. Never MetaMask's or an address's: they list
// only what they hold.
import AssetDTO from '../domain/AssetDTO';
import type { UserSettings } from '../domain/UserData';
import { switchedOn } from '../integrations/integrationKeys';
import { connectedWallets } from '../integrations/metamask/browserWallets';
import { trackedAddresses } from '../integrations/metamask/walletAddresses';
import { isAddressSource, isBrowserWallet } from '../refresh/scopeKeys';
import { addressSource, assetSource, integrationSource, isManual, isOwnGroup, METAMASK_SOURCE, OWN_GROUP, ownGroupSource, type SourceMeta } from './visual';

/** A wallet's in the browser (MetaMask's) and an address's: they list only what they hold, a balance typed in is never put in them. */
export const isWalletGroup = (key: string): boolean => isBrowserWallet(key) || isAddressSource(key);

/** The sources on now that a balance typed in can be put in, each once: the integrations switched on, then any
 *  other a balance comes from (the demo's, which has no settings for them); not MetaMask or the addresses. */
export function groupSources(settings: UserSettings | null | undefined, assets: AssetDTO[]): SourceMeta[] {
  const on = [
    ...(settings ? switchedOn(settings).map(integrationSource) : []),
    ...assets.filter((a) => !isManual(a)).map((a) => assetSource(a)),
  ].filter((s) => !isWalletGroup(s.key));
  return on.filter((s, i) => on.findIndex((x) => x.key === s.key) === i);
}

/** A name that is MetaMask's, another connected wallet's in the browser or an address's (its name, or the address itself): no group of the user's is
 *  called so, it would be taken for the wallet's. Compared as groupNamed compares. */
export function isWalletName(typed: string, settings: UserSettings | null | undefined): boolean {
  const name = typed.replace(/\s+/g, ' ').trim().toLowerCase();
  return [METAMASK_SOURCE.label, ...connectedWallets(settings).map((w) => w.name), ...trackedAddresses(settings).flatMap((a) => [a.address, addressSource(a.address, a.name).label])]
    .some((label) => label.toLowerCase() === name);
}

/** The groups of the user's own that have a balance in them, by name. */
export function ownGroups(assets: AssetDTO[]): SourceMeta[] {
  const keys = new Set(assets.filter(isManual).map((a) => a.group).filter(isOwnGroup));
  return [...keys].map(ownGroupSource).sort((a, b) => a.label.localeCompare(b.label));
}

/** Where a balance goes when the user names a new group `typed`: a group with that name, if there is one (one of
 *  theirs, a source, or Cash / Manual: undefined), else a new one of theirs. Names are compared without regard to
 *  case or to spaces at their ends or doubled. */
export function groupNamed(typed: string, sources: SourceMeta[], own: SourceMeta[], manualLabel: string): string | undefined {
  const name = typed.replace(/\s+/g, ' ').trim();
  const same = (label: string) => label.toLowerCase() === name.toLowerCase();
  if (same(manualLabel)) return undefined;
  return [...own, ...sources].find((s) => same(s.label))?.key ?? OWN_GROUP + name;
}
