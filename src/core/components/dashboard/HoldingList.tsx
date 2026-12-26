// components/dashboard/HoldingList.tsx — the sidebar's list of holdings, by source: each group's sum and refresh,
// the token searches under way, the balances a search found among the hidden ones (see AssetsDashboard).
import React, { useState } from "react";
import AssetDTO from "../../domain/AssetDTO";
import type { RefreshControls } from "../Props";
import { assetView, sourceView } from "../../refresh/describe";
import type { RefreshStatus } from "../../refresh/refreshState";
import { isAddressSource, isBrowserWallet } from "../../refresh/scopeKeys";
import type { SidebarGroup, Valued } from "../../ui/portfolio";
import type { SourceNames } from "../../ui/sourceNames";
import { isOwnGroup, MANUAL_SOURCE } from "../../ui/visual";
import { SourceMark } from "./AssetIcon";
import HoldingRow from "./HoldingRow";
import PendingValue from "./PendingValue";
import PriceCredit from "./PriceCredit";
import RefreshButton from "./RefreshButton";
import RollingNumber from "./RollingNumber";
import ScanLine from "./ScanLine";
import { useMoney } from "./useMoney";
import { holdings } from "../../ui/format";
import type { AwaitedSource } from "../AssetsDashboard/useHoldingSearch";

export default function HoldingList({ groups, awaited, smallFound, empty, query, hidden, refresh, names, fullNameOf, onEdit, onDelete, onShowSmall }: {
    /** the holdings shown, by source (see sidebarGroups) */
    groups: SidebarGroup[];
    /** sources with nothing here yet whose tokens are being looked for */
    awaited: AwaitedSource[];
    /** how many hidden balances the search found */
    smallFound: number;
    /** nothing held yet */
    empty: boolean;
    /** what is searched for */
    query: string;
    /** amounts hidden */
    hidden: boolean;
    refresh: RefreshControls;
    /** what the tooltips call a source */
    names: SourceNames;
    fullNameOf: (h: Valued) => string | undefined;
    onEdit: (asset: AssetDTO) => void;
    onDelete: (asset: AssetDTO) => void;
    /** the hidden balances found are shown */
    onShowSmall: (e: React.MouseEvent<HTMLButtonElement>) => void;
}) {
    const money = useMoney();
    const [activeId, setActiveId] = useState<string | null>(null);
    /** the source group whose "+N not counted" is explained under its header */
    const [noteFor, setNoteFor] = useState<string | null>(null);

    // a holding's own refresh button, for sources that can load part of an account
    function refreshOf(asset: AssetDTO) {
        const scope = refresh.assetScope(asset);
        if (!scope) return undefined;
        return {
            store: refresh.store,
            view: (status: RefreshStatus, now: number) => assetView(status, scope, now),
            onClick: () => refresh.refreshAsset(asset),
        };
    }

    return (
        <div className="list">
            {groups.map((g) => (
                <div className="group" key={g.k}>
                    <div className="group__head">
                        <SourceMark className="group__chip" icon={g.icon} mark={g.mark} tint={g.tint} />
                        <span className="group__name" title={g.label}>{g.label}</span>
                        {/* next to the name, so the sums stay aligned with the amounts below */}
                        {/* (nothing to refresh in Cash / Manual, nor in a group of the user's own) */}
                        {g.k !== MANUAL_SOURCE.key && !isOwnGroup(g.k) && (
                            <RefreshButton
                                className="act act--sm refresh group__refresh"
                                label={'Refresh ' + g.label}
                                store={refresh.store}
                                // (an address or a wallet by its name; the others as the refresh tooltips call them: "Kraken")
                                view={(status, now) => sourceView(status, g.k, now, refresh.scopesOf?.(g.k), isAddressSource(g.k) || isBrowserWallet(g.k) ? g.label : undefined, names.ofPart)}
                                onClick={() => refresh.refreshSource(g.k)}
                            />
                        )}
                        <span className="group__sum num">
                            {g.unpriced === g.items.length
                                ? (g.pending ? <PendingValue /> : '—')
                                : <RollingNumber text={money.mask(g.sum, hidden, { cents: false })} />}
                            {g.unpriced > 0 && g.unpriced < g.items.length && (
                                // a tap says what "+3" means (a touch screen shows no tooltip)
                                <button type="button" className="group__more" aria-expanded={noteFor === g.k}
                                    title={`${holdings(g.unpriced)} not counted: ${g.pending ? 'price loading' : 'no price'}`}
                                    onClick={() => setNoteFor((k) => (k === g.k ? null : g.k))}>+{g.unpriced}</button>
                            )}
                        </span>
                    </div>
                    {noteFor === g.k && g.unpriced > 0 && g.unpriced < g.items.length && (
                        <div className="group__note">{holdings(g.unpriced)} not counted in the total: {g.pending ? 'price loading' : 'no price'}</div>
                    )}
                    {(() => {
                        // the search of the tokens of its addresses (MetaMask's, an address's own)
                        const scan = refresh.scanOf?.(g.k);
                        return scan ? <ScanLine label="Searching tokens" progress={scan} retryAt={refresh.tokenListRetryAt} /> : null;
                    })()}
                    {g.items.map((h) => (
                        <HoldingRow
                            key={h.id}
                            h={h}
                            hidden={hidden}
                            active={activeId === h.id}
                            onSelect={(id) => setActiveId((cur) => (cur === id ? null : id))}
                            onEdit={() => onEdit(h.asset)}
                            onDelete={() => onDelete(h.asset)}
                            fullName={fullNameOf(h)}
                            refresh={refreshOf(h.asset)}
                        />
                    ))}
                </div>
            ))}
            {awaited.map((a) => (
                <div className="group" key={a.key}>
                    <div className="group__head">
                        <SourceMark className="group__chip" icon={a.icon} mark={a.mark} tint={a.tint} />
                        <span className="group__name">{a.label}</span>
                    </div>
                    <ScanLine label="Searching tokens" progress={a.progress} retryAt={refresh.tokenListRetryAt} />
                </div>
            ))}
            {smallFound > 0 && (
                <div className="list__small">
                    {smallFound} balance{smallFound === 1 ? '' : 's'} hidden
                    {/* (it goes once pressed: the keyboard goes on from the search, see `detail`; a tap
                        would only bring a phone's keyboard up) */}
                    <button type="button" onClick={onShowSmall}>Show</button>
                </div>
            )}
            {groups.length === 0 && awaited.length === 0 && smallFound === 0 && (
                // an empty portfolio: the ways to start are in the overview, so this only says where
                // holdings will appear (and is left out where the overview sits right above it)
                <div className={'emptylist' + (empty ? ' emptylist--start' : '')}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z" /><path d="M9 12l2 2 4-4" /></svg>
                    <div className="emptylist__t">
                        {empty ? 'No holdings yet' : query ? `No holdings match “${query}”.` : 'Only hidden balances'}
                    </div>
                    {empty && <div className="emptylist__s">Your holdings will show up here.</div>}
                    {/* holdings exist, but all of them are addresses' hidden balances */}
                    {!empty && !query && <div className="emptylist__s">They are worth less than $0.01 or have no price. To see them, turn off “Hide small balances” in Settings, Addresses.</div>}
                </div>
            )}
            {!empty && <PriceCredit at="list" />}
        </div>
    );
}
