// components/AssetsDashboard/useHoldingSearch.ts — what the sidebar list shows: the holdings found by what is
// searched for, the hidden balances among them, and the sources whose tokens are still being looked for.
import { useEffect, useMemo, useRef, useState } from "react";
import { METAMASK_WALLET } from "../../domain/AssetDTO";
import type UserData from "../../domain/UserData";
import type Props from "../Props";
import type { RefreshControls } from "../Props";
import { addressSourceKey } from "../../refresh/scopeKeys";
import { trackedAddresses, walletAddresses } from "../../integrations/metamask/walletAddresses";
import type { MetaMaskScanProgress } from "../../integrations/metamask/useMetaMaskLoader";
import { searchNames, sidebarGroups, type Valued } from "../../ui/portfolio";
import { ADDRESS_MARK, shortAddress, walletSource, type SourceMeta } from "../../ui/visual";

/** a source whose tokens are being looked for, with nothing found yet */
export type AwaitedSource = SourceMeta & { address: string; progress: MetaMaskScanProgress };

export default function useHoldingSearch({ valued, allValued, coins, settings, refresh }: {
    /** the holdings the list shows (small balances hidden, as set) */
    valued: Valued[],
    /** every holding, the hidden ones too */
    allValued: Valued[],
    coins: Props['coinGeckoCurrencies'],
    settings: UserData['settings'],
    refresh: RefreshControls,
}) {
    const [q, setQ] = useState("");
    const query = q.trim(); // (an address pasted with a space after it)
    // What the list shows. A search finds the balances hidden from it too (small, or without a price), and
    // says so ("3 balances hidden · Show"): shown until the search is cleared, the setting as it is.
    const [smallShown, setSmallShown] = useState(false);
    const searchField = useRef<HTMLInputElement>(null);
    useEffect(() => { if (!query) setSmallShown(false); }, [query]);
    const [groups, smallFound] = useMemo(() => {
        const namesOf = (h: Valued) => searchNames(h, coins);
        const shown = new Set(valued.map((h) => h.id));
        const small = query ? allValued.filter((h) => !shown.has(h.id)) : [];
        return [sidebarGroups(smallShown ? [...valued, ...small] : valued, query, namesOf),
            smallShown ? 0 : sidebarGroups(small, query, namesOf).reduce((n, g) => n + g.items.length, 0)];
    }, [valued, allValued, smallShown, query, coins]);
    // Sources with nothing here (nor a hidden balance that the search has shown) whose tokens are being looked
    // for: an address just added, a wallet in the browser just connected, or any as a click on refresh asked
    const found = new Set([...valued.map((h) => h.source.key), ...groups.map((g) => g.k)]);
    const awaited: AwaitedSource[] = [
        ...(refresh.wallets ?? [METAMASK_WALLET]).map((wallet) => ({ ...walletSource(wallet), address: '' })),
        ...trackedAddresses(settings).map((a) =>
            ({ key: addressSourceKey(a.address), label: a.name || shortAddress(a.address), icon: null, ...ADDRESS_MARK, address: a.address })),
    ].flatMap((source) => {
        const progress = found.has(source.key) ? null : refresh.awaitedScanOf?.(source.key);
        return progress && [source.label, source.address].some((text) => text.toLowerCase().includes(query.toLowerCase())) ? [{ ...source, progress }] : [];
    });
    // (what some address holds isn't known yet: its tokens were never looked for, or can't be shown yet)
    const unread = walletAddresses(settings).some((a) => refresh.addressRead?.(a) === false);

    return { q, setQ, query, setSmallShown, searchField, groups, smallFound, awaited, unread };
}
