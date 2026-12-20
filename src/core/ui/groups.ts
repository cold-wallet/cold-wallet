// ui/groups.ts — the groups a balance typed in can be listed in (see AssetDTO.group): the sources on now, and
// the groups of the user's own that have a balance in them.
import AssetDTO from '../domain/AssetDTO';
import type { UserSettings } from '../domain/UserData';
import { switchedOn } from '../integrations/integrationKeys';
import { trackedAddresses } from '../integrations/metamask/walletAddresses';
import { addressSource, assetSource, integrationSource, isManual, isOwnGroup, METAMASK_SOURCE, OWN_GROUP, ownGroupSource, type SourceMeta } from './visual';

/** The sources on now, each once: the integrations switched on, MetaMask while it is, the addresses on the list
 *  (those that hold nothing now too), then any other a balance comes from (the demo's, which has no settings
 *  for them). */
export function groupSources(settings: UserSettings | null | undefined, metaMaskOn: boolean, assets: AssetDTO[]): SourceMeta[] {
  const on = [
    ...(settings ? switchedOn(settings).map(integrationSource) : []),
    ...(metaMaskOn ? [METAMASK_SOURCE] : []),
    ...trackedAddresses(settings).map((a) => addressSource(a.address, a.name)),
    ...assets.filter((a) => !isManual(a)).map((a) => assetSource(a)),
  ];
  return on.filter((s, i) => on.findIndex((x) => x.key === s.key) === i);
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
