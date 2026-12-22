import './index.css';

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { page } from "../../utils/page";
import { APP } from "../../utils/routes";
import useInterval from "../../utils/useInterval";
import AssetDTO from "../../domain/AssetDTO";
import type Props from "../Props";
import type { ViewProps } from "../Props";
import type { EditDialogProps } from "../dialogs/EditDialog";
import type { ConfirmDeleteProps } from "../dialogs/ConfirmDelete";
import type { SettingsAppProps } from "../dialogs/settingsNav";
import type { LoadingViewProps } from "../dashboard/LoadingView";
import type { MetaMaskScanProgress } from "../../integrations/metamask/useMetaMaskLoader";

import EditDialog from "../dialogs/EditDialog";
import ConfirmDelete from "../dialogs/ConfirmDelete";
import SettingsDialog from "../dialogs/SettingsDialog";
import type { SettingsStart } from "../dialogs/settingsNav";
import LoadingView from "../dashboard/LoadingView";
import ChartModal from "../dashboard/ChartModal";
import FitText from "../dashboard/FitText";
import DonutChart from "../dashboard/DonutChart";
import useLingeringHover, { pointAt } from "../dashboard/useLingeringHover";
import TreemapChart from "../dashboard/TreemapChart";
import { changeTexts, type NotLoaded, type TreemapChange } from "../dashboard/changeText";
import useHeadFit from "../dashboard/useHeadFit";
import ChangePeriods from "../dashboard/ChangePeriods";
import HistoryChart from "../dashboard/HistoryChart";
import HistoryKinds from "../dashboard/HistoryKinds";
import { ChoiceGhost } from "../dashboard/ChoiceMenu";
import { KIND_CHOICES, periodChoices } from "../dashboard/viewChoices";
import HoldingRow from "../dashboard/HoldingRow";
import AmountText from "../dashboard/AmountText";
import PendingValue from "../dashboard/PendingValue";
import RollingNumber from "../dashboard/RollingNumber";
import KpiLegend from "../dashboard/KpiLegend";
import { useKpiLabels } from "../dashboard/useKpiLabels";
import RefreshButton from "../dashboard/RefreshButton";
import TotalChange from "../dashboard/TotalChange";
import { CHANGE_WAIT_MS, compactSum, HISTORY_WAIT_MS, historyReaches, type HoldingChange, holdingChanges, isChangePeriod, shownChange, totalChanges } from "../../history/totalChange";
import { historyPointsDrawn, historySeries, isHistoryKind } from "../../history/historySeries";
import usePointsDue from "../../history/usePointsDue";
import { assetView, balancesComing, headerView, sourceView } from "../../refresh/describe";
import { type RefreshStore, useRefreshStatus } from "../../refresh/useRefreshTracker";
import type { RefreshStatus } from "../../refresh/refreshState";
import { AMOUNT_MASK, amountDisplay, shareText } from "../../ui/format";
import { makeMoney, USD } from "../../ui/money";
import { MoneyContext } from "../dashboard/useMoney";
import CurrencyDialog from "../dialogs/CurrencyDialog";
import ConfirmPointDelete from "../dialogs/ConfirmPointDelete";
import { pointTime } from "../dashboard/historyAxis";
import type { CurrencyPick } from "../../domain/currencyKind";
import { assetSym, currencyFullName, historySource, holdingRowName, holdingTitle, isOwnGroup, pastHoldingTitle, shortAddress, ADDRESS_MARK, MANUAL_SOURCE, METAMASK_SOURCE } from "../../ui/visual";
import { groupSources } from "../../ui/groups";
import { sourceNames } from "../../ui/sourceNames";
import { anySwitchedOn } from "../../integrations/integrationKeys";
import { trackedAddresses, walletAddresses } from "../../integrations/metamask/walletAddresses";
import { addressSourceKey, isAddressSource, METAMASK } from "../../refresh/scopeKeys";
import { CoinChip, SourceMark } from "../dashboard/AssetIcon";
import { termsDateText } from "../../domain/termsDate";
import {
    assetSlices,
    chartData,
    barSegments,
    changeSegs,
    classNet,
    classSlices,
    heldClasses,
    isPriced,
    searchNames,
    sidebarGroups,
    sourceBreakdown,
    totalUsd,
    withOthers,
    valueAssets,
    type Valued,
} from "../../ui/portfolio";

/** The window open over the dashboard: one at a time. `n` tells each opening apart, so a window opened again
 *  starts as new (nothing typed in it before is there). */
type DashboardWindow = { n: number } & (
    | { kind: 'add' }
    | { kind: 'edit', asset: AssetDTO }
    | { kind: 'delete', asset: AssetDTO }
    | { kind: 'settings', start: SettingsStart }
);
type WindowOpening = DashboardWindow extends infer W ? W extends DashboardWindow ? Omit<W, 'n'> : never : never;

/** What the dashboard reads of the app, with what the windows over it do. Not the start screen's. */
export type DashboardProps = ViewProps
    & Pick<Props,
        | 'userData' | 'userDataHolder' | 'anyAssetExist' | 'isDemoMode' | 'lockWallet' | 'walletNotStored'
        | 'termsChanged' | 'acknowledgeTerms'
        | 'allAssets' | 'refresh' | 'metaMaskSettingsEnabled'
        | 'loaded' | 'syncing' | 'pricesStale' | 'priceService' | 'pricePending' | 'coinGeckoCurrencies'>
    & LoadingViewProps & EditDialogProps & ConfirmDeleteProps & SettingsAppProps;

export default function AssetsDashboard({ props, addFirst = false, onAddShown }: {
    props: DashboardProps,
    /** opens with Add asset (a wallet just created); `onAddShown` once it is open */
    addFirst?: boolean,
    onAddShown?: () => void,
}) {
    // (kept here: the dashboard goes when the wallet locks or another takes its place, and what was open with it)
    const [open, setOpen] = useState<DashboardWindow | null>(null);
    const openings = useRef(0);
    const show = (w: WindowOpening) => setOpen({ ...w, n: ++openings.current } as DashboardWindow);
    const closeWindow = () => setOpen(null);
    useEffect(() => {
        if (!addFirst) return;
        show({ kind: 'add' });
        onAddShown?.();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [addFirst]);
    const [q, setQ] = useState("");
    const query = q.trim(); // (an address pasted with a space after it)
    const [hot, setHotNow] = useState<string | null>(null);
    // the charts and the legend share the focus: leaving one for the other keeps it (useLingeringHover)
    const setHot = useLingeringHover(setHotNow);
    const [activeId, setActiveId] = useState<string | null>(null);
    /** the source group whose "+N not counted" is explained under its header */
    const [noteFor, setNoteFor] = useState<string | null>(null);
    const [breakdownOpen, setBreakdownOpen] = useState(false);
    const [currencyOpen, setCurrencyOpen] = useState(false);
    // the total card and the Fiat / Crypto cards: where each one's label goes (see useKpiLabels)
    const totalCard = useRef<HTMLDivElement>(null);
    const fiatCard = useRef<HTMLDivElement>(null);
    const cryptoCard = useRef<HTMLDivElement>(null);
    const labels = useKpiLabels(totalCard, [fiatCard, cryptoCard]);
    const savedView = props.firstPageChartView === 'change' || props.firstPageChartView === 'tree' || props.firstPageChartView === 'history'
        ? props.firstPageChartView : 'donut';

    // every holding: manual + each connected integration (collected in ColdWallet)
    const allAssets: AssetDTO[] = props.allAssets;

    // Hide sub-cent MetaMask dust unless the user turned it off in Settings → Addresses (default ON).
    const hideMmDust = props.userData.settings.metaMask?.hideSmallAssets !== false;
    // the sources on now: a balance typed in is listed in the one it was put in (see AssetDTO.group)
    const onNow = useMemo(() => new Map(groupSources(props.userData.settings, allAssets).map((s) => [s.key, s] as const)),
        [props.userData.settings, allAssets]);
    const valued = useMemo(() => valueAssets(allAssets, props.priceService, hideMmDust, props.pricePending, onNow),
        // pricePending is a new function each render; what it answers changes with these
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [allAssets, props.priceService, hideMmDust, props.syncing, props.pricePending, onNow]);
    const total = useMemo(() => totalUsd(valued), [valued]); // true net incl. negatives — headline Total only
    // Proportion visuals (donut/treemap/legend, Fiat/Crypto cards, By source) can't draw a negative
    // slice, so they run on positives only; percentages are taken against the positive sum (0–100%).
    // The negative asset still shows in the sidebar list and counts toward the headline Total above.
    const chartValued = useMemo(() => valued.filter((h) => h.usd > 0), [valued]);
    const chartTotal = useMemo(() => totalUsd(chartValued), [chartValued]);
    const classes = useMemo(() => classSlices(chartValued, chartTotal), [chartValued, chartTotal]);
    const slices = useMemo(() => assetSlices(chartValued, chartTotal), [chartValued, chartTotal]);
    const coins = props.coinGeckoCurrencies;
    // the currency's full name ("Bitcoin"), which a row shows for a holding named only by its code
    const fullNameOf = useCallback((h: Valued) => currencyFullName(h.code, h.kind, coins), [coins]);
    // (each holding called in the charts as its row in the list is: "Spot · Bitcoin", "Ether")
    const chart = useMemo(() => chartData(chartValued, slices, classes, chartTotal, (h) => holdingRowName(h.asset, h.code, fullNameOf(h)), fullNameOf),
        [chartValued, slices, classes, chartTotal, fullNameOf]);
    // Every holding, the small balances hidden from the rest too: for the search, and for what the total has
    // changed by. (There a balance gone since is a loss, one come since a gain, one still loading is as it was:
    // a token worth $300 then and a fraction of a cent now has lost $300; one with no price now is left out of
    // both sides, not counted as sold, see totalsOf.)
    const allValued = useMemo(() => valueAssets(allAssets, props.priceService, false, props.pricePending, onNow),
    // (what they answer changes with `valued`)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [valued]);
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
    // for: an address just added, MetaMask just connected, or any as a click on refresh asked
    const found = new Set([...valued.map((h) => h.source.key), ...groups.map((g) => g.k)]);
    const awaited = [
        { ...METAMASK_SOURCE, address: '' },
        ...trackedAddresses(props.userData.settings).map((a) =>
            ({ key: addressSourceKey(a.address), label: a.name || shortAddress(a.address), icon: null, ...ADDRESS_MARK, address: a.address })),
    ].flatMap((source) => {
        const progress = found.has(source.key) ? null : props.refresh.awaitedScanOf?.(source.key);
        return progress && [source.label, source.address].some((text) => text.toLowerCase().includes(query.toLowerCase())) ? [{ ...source, progress }] : [];
    });
    // (what some address holds isn't known yet: its tokens were never looked for, or can't be shown yet)
    const unread = walletAddresses(props.userData.settings).some((a) => props.refresh.addressRead?.(a) === false);
    const sources = useMemo(() => sourceBreakdown(chartValued, chartTotal), [chartValued, chartTotal]);

    const sourceCount = new Set(valued.map((h) => h.source.key)).size;
    // Cash / Manual is a source of holdings, not a connection
    const connectedCount = new Set(valued.filter((h) => !h.manual).map((h) => h.source.key)).size;
    // Nothing held yet: the overview offers ways to start instead of charts of nothing. A source
    // that is switched on may still be syncing, so the header keeps its refresh button then.
    const empty = !props.anyAssetExist;
    const anySourceOn = anySwitchedOn(props.userData.settings) || props.metaMaskSettingsEnabled
        || walletAddresses(props.userData.settings).length > 0;
    const loadingCount = valued.filter((h) => h.pending).length;
    const noPriceCount = valued.filter((h) => !h.priced && !h.pending).length;
    const notCounted = loadingCount + noPriceCount;
    const nothingPriced = valued.length > 0 && notCounted === valued.length;
    const holdings = (n: number) => `${n} holding${n === 1 ? '' : 's'}`;
    const maxLeaf = Math.max(...chart.leafSegs.map((l) => l.usd), 1);
    // The treemap's tile of the small holdings of a type (withOthers), by each of them: pointed at, it lights
    // them all in the list; one of them pointed at in the list lights it.
    const inOthers = useMemo(() => new Map(withOthers(chart.leafSegs)
        .flatMap((s) => ((s.members as (typeof s)[] | undefined) ?? []).map((m) => [m.key, s.key] as const))), [chart.leafSegs]);
    const hidden = props.hideAmounts;
    // every sum in the currency picked for them (USD until there is a rate for it)
    const picked = props.totalCurrency ?? USD;
    const money = useMemo(() => makeMoney(picked, props.priceService), [picked, props.priceService]);
    const totalStr = hidden ? AMOUNT_MASK : money.fmt(total);
    // How much the total has changed since a day, a week… ago (see totalChange), in the currency shown. Not
    // while amounts are hidden; dots in its place as the wallet first loads (the total is still moving), for
    // a few seconds at most, see below.
    const unit = money.currency.kind === 'fiat' && money.currency.code === USD.code ? 1 : props.priceService.usdOf(money.currency.code, money.currency.kind);
    // (each in its source in the history: an address's own, MetaMask's too, see historySource)
    const nowHeld = useMemo(() => allValued.map((h) => ({ id: h.id, source: historySource(h.asset), usd: h.usd, priced: h.priced })), [allValued]);
    // (counted again once a point recorded a moment ahead of this device's clock has come, see usePointsDue)
    const pointsDue = usePointsDue(props.totalHistory);
    const changes = useMemo(() => totalChanges(props.totalHistory, nowHeld, money.currency, unit, Date.now()),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [props.totalHistory, nowHeld, unit, money.currency, pointsDue]);
    // What the tooltips call a source (one that failed to load, or is left out of a change or of a point of
    // the history): as the list does, dust and all; also one that holds nothing now (connected, empty).
    const ofMetaMask = (props.refresh.scopesOf?.(METAMASK) ?? []).join(' ');
    const names = useMemo(() => sourceNames(ofMetaMask.split(' '),
        // (one without a name by its address as it is written: a Tron or TON one's key is in lower case)
        new Map(trackedAddresses(props.userData.settings).map((a) => [addressSourceKey(a.address), a.name || shortAddress(a.address)] as const)),
        allAssets), [ofMetaMask, props.userData.settings, allAssets]);
    // The change view only where there is a change to show: not without history a day old, nor in a currency
    // the history has no rate for. The treemap in its place then, the choice kept for when there is. While the
    // history is still being read, dots in its place, for a while at most (it may not be read at all: no
    // storage, or one saved by a newer version); each time it is read again (another wallet's), as long.
    const [historyWaited, setHistoryWaited] = useState(false);
    useEffect(() => {
        if (props.totalHistory !== null) {
            setHistoryWaited(false);
            return;
        }
        if (historyWaited) return;
        const t = setTimeout(() => setHistoryWaited(true), HISTORY_WAIT_MS);
        return () => clearTimeout(t);
    }, [props.totalHistory, historyWaited]);
    const historyComing = props.totalHistory === null && !historyWaited;
    // (until each source has answered, its balances in and the prices come; not while one that has loaded
    // is loaded again, every minute: its balances stay on screen)
    const coming = balancesComing(useRefreshStatus(props.refresh.store));
    const updating = props.syncing || loadingCount > 0 || coming;
    // Dots only while the wallet first loads, for a few seconds at most: then the change as it stands, still
    // moving as the rest comes in (a slow or blocked price source can keep the sync going for a minute). None
    // after that: a token the MetaMask search finds waits a moment for its price, which would bring them back
    // at each one.
    const [settled, setSettled] = useState(!updating);
    useEffect(() => {
        if (settled) return;
        if (!updating) { setSettled(true); return; }
        const t = setTimeout(() => setSettled(true), CHANGE_WAIT_MS);
        return () => clearTimeout(t);
    }, [updating, settled]);
    const changePending = updating && !settled;
    // (nor while the wallet first loads, where the history reaches a day with a rate for the currency shown:
    // there may be nothing to compare until the prices come, see totalChanges)
    const changeOffered = changes.length > 0 || savedView === 'change'
        && (historyComing || (changePending && historyReaches(props.totalHistory, Date.now(), money.currency)));
    // The History view only where there are 2 points of the history to draw a line between, in the currency
    // shown (now aside); the choice kept for when there are. While the history is read, as it was chosen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const historyDrawn = useMemo(() => historyPointsDrawn(props.totalHistory, Date.now(), money.currency), [props.totalHistory, money.currency, pointsDue]);
    const historyOffered = historyDrawn >= 2 || (savedView === 'history' && historyComing);
    const view = (savedView === 'change' && !changeOffered) || (savedView === 'history' && !historyOffered) ? 'tree' : savedView;
    const change = hidden || empty || nothingPriced
        ? null : shownChange(changes, isChangePeriod(props.changePeriod) ? props.changePeriod : '24h');
    // Allocation's change view: each holding's part in the change of the total over its own period (the
    // nearest there is history for, as for the total), the tiles colored by it. Its %, without the sums,
    // while amounts are hidden. (Counted in the other views too: the expanded view can be turned to it.)
    const inChange = view === 'change';
    const allocChange = shownChange(changes, isChangePeriod(props.allocationPeriod) ? props.allocationPeriod : '24h');
    const allocSegs = useMemo(() => (allocChange && props.totalHistory
        ? changeSegs(chart.leafSegs, holdingChanges(allocChange.point, props.totalHistory, nowHeld, money.currency, unit),
            new Set(nowHeld.filter((h) => allocChange.without.includes(h.source)).map((h) => h.id)))
        : chart.leafSegs), [allocChange, props.totalHistory, chart.leafSegs, nowHeld, money.currency, unit]);
    const over = allocChange?.rung.label;
    const treemapChange = useMemo<TreemapChange | undefined>(() => (over === undefined ? undefined : {
        // (cents where the sum is small: "+$0.42", not "+$0")
        fmt: (c) => money.fmt(c * unit, { cents: Math.abs(c) < 10 }),
        over,
    }), [over, money, unit]);
    // Allocation's History view: the worth over the whole history, in the currency shown, as the total or in
    // layers (see historySeries). (Counted for the expanded view too, which can be turned to it.)
    const historyKind = isHistoryKind(props.historyKind) ? props.historyKind : 'total';
    const inHistory = view === 'history';
    // the History view's total line is the worth of them all: no holding of it to point at, so no list beside it
    const totalOnly = inHistory && historyKind === 'total';
    const series = useMemo(() => (inHistory || breakdownOpen ? historySeries(props.totalHistory, allValued.map((h) => ({
        id: h.id, code: h.code, kind: h.kind, usd: h.usd, priced: h.priced, source: historySource(h.asset),
    })), money.currency, unit, Date.now(), historyKind) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [inHistory, breakdownOpen, props.totalHistory, allValued, money.currency, unit, historyKind, pointsDue]);
    // a layer as the donut has it: its color, its name, the layer a holding (a row of the list) is in
    const segOf = useMemo(() => new Map([...chart.typeSegs, ...chart.curSegs, ...chart.leafSegs].map((s) => [s.key, s])), [chart]);
    // (a holding is called what it is and where, whichever it is: in the charts, hidden, without a price, or not
    // held any more, as the history recorded it)
    const heldById = useMemo(() => new Map(allValued.map((h) => [h.id, h])), [allValued]);
    const addressNames = useMemo(() => new Map(trackedAddresses(props.userData.settings).map((a) => [a.address, a.name])), [props.userData.settings]);
    const historyChart = useMemo(() => ({
        colorOf: (key: string) => segOf.get(key)?.color ?? 'var(--line-2)',
        nameOf: (key: string) => {
            const seg = segOf.get(key), layer = series?.layers.find((l) => l.key === key);
            if (key.startsWith('hold:')) {
                const id = key.slice('hold:'.length);
                const held = heldById.get(id), was = props.totalHistory?.balances.get(id);
                if (held) return holdingTitle(held.asset, held.code, fullNameOf(held));
                return was ? pastHoldingTitle(id, was, addressNames, ofMetaMask.split(' '), currencyFullName(was.currency, was.kind, coins))
                    : layer?.label ?? '';
            }
            return seg?.label ?? layer?.label ?? '';
        },
        layerOf: (holding: string) => {
            const leaf = segOf.get(holding);
            if (!leaf || !holding.startsWith('hold:')) return undefined;
            return historyKind === 'currency' ? 'cur:' + leaf.cur : historyKind === 'type' ? 'type:' + leaf.kind : holding;
        },
        // (a sum then, in the currency shown, said as the dashboard says sums: back in dollars at today's rate)
        fmt: (value: number, short?: boolean) => (short ? compactSum(money.fmt(value * unit, { cents: false }), 1000) : money.fmt(value * unit)),
        sourceNames: names.ofSources,
        // (a point of the history deleted from its tip: asked first, see ConfirmPointDelete)
        onDelete: props.deleteHistoryPoint ? (at: number, total: string) => setPointToDelete({ at, total }) : undefined,
    }), [segOf, series, historyKind, money, unit, names, heldById, addressNames, ofMetaMask, props.totalHistory, props.deleteHistoryPoint, fullNameOf, coins]);
    const [pointToDelete, setPointToDelete] = useState<{ at: number; total: string } | null>(null);
    const allocHead = useRef<HTMLDivElement>(null);
    // (the views sized beside the widest of the views' own choices offered: ChoiceGhost, see useHeadFit)
    const choiceLabels = [...(changeOffered ? periodChoices(changes, allocChange).map((c) => c.label) : []),
        ...(historyOffered ? KIND_CHOICES.map((c) => c.label) : [])];
    // (each period says the span it is over, which grows with the history: "3w" turns into "30d", wider)
    const headLayout = useHeadFit(allocHead, [view, choiceLabels.join(), changeOffered, historyOffered, changes.length > 0, chart.leafSegs.length > 0]);
    // nothing to draw (no holding has a price yet): nothing to expand either
    const expand = chart.leafSegs.length > 0 && (
        <button key="expand" className="expandbtn" onClick={() => setBreakdownOpen(true)} title="Full breakdown" aria-label="Expand">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" /></svg>
        </button>
    );
    const beside = change !== null && labels.change !== 'below';
    // the wallet's own currencies, the most worth first, offered on top of the choice
    const heldCurrencies = useMemo(() => {
        const worth = new Map<string, { pick: CurrencyPick; usd: number }>();
        valued.forEach((h) => {
            const k = h.kind + ':' + h.code;
            const w = worth.get(k) ?? { pick: { code: h.code, kind: h.kind }, usd: 0 };
            w.usd += h.usd;
            worth.set(k, w);
        });
        return [...worth.values()].sort((a, b) => b.usd - a.usd).map((w) => w.pick);
    }, [valued]);
    // The classes the portfolio holds: a holding worth something, or one whose price isn't known yet
    // (a debt alone, such as a card spent into its credit line, is counted in the sums only). With one
    // class, its card would repeat the total: the Fiat / Crypto cards give way and the total card
    // shows what that class is made of instead of a 100% split.
    const held = heldClasses(classes, valued);
    // per class: its holdings, how many have no price, whether one is on its way
    const classState = (key: string) => {
        const inClass = valued.filter((h) => h.kind === key);
        const notCounted = inClass.filter((h) => !h.priced).length;
        return { notCounted, nothingPriced: notCounted > 0 && notCounted === inClass.length, pending: inClass.some((h) => h.pending) };
    };
    const single = held.length === 1 ? held[0] : null;
    const shareIn = (c: { usd: number }) => (a: { key: string; label: string; usd: number; color: string }) =>
        ({ key: a.key, label: a.label, share: c.usd ? a.usd / c.usd * 100 : 0, color: a.color });

    // a holding's own refresh button, for sources that can load part of an account
    function refreshOf(asset: AssetDTO) {
        const scope = props.refresh.assetScope(asset);
        if (!scope) return undefined;
        return {
            store: props.refresh.store,
            view: (status: RefreshStatus, now: number) => assetView(status, scope, now),
            onClick: () => props.refresh.refreshAsset(asset),
        };
    }

    const openAdd = () => show({ kind: 'add' });
    const openSettings = (start: SettingsStart = null) => show({ kind: 'settings', start });
    const openImport = () => openSettings('import');
    const editAsset = (asset: AssetDTO) => show({ kind: 'edit', asset });
    const deleteAsset = (asset: AssetDTO) => show({ kind: 'delete', asset });

    return (
        <MoneyContext.Provider value={money}>
        <div className="app">
            {!props.loaded && <LoadingView props={props} />}
            {currencyOpen && (
                // (marked: the one the sums are shown in, USD while the one picked has no rate yet)
                <CurrencyDialog current={money.currency} held={heldCurrencies}
                                hasRate={(c) => isPriced(c.code, props.priceService, c.kind)}
                                onPick={(c) => { props.setTotalCurrency(c); setCurrencyOpen(false); }}
                                onClose={() => setCurrencyOpen(false)} />
            )}
            {/* CRUD dialogs (new look, real mechanics); settings restyled in a later phase */}
            {open?.kind === 'add' || open?.kind === 'edit'
                ? <EditDialog key={open.n} props={props} editing={open.kind === 'edit' ? open.asset : null}
                              onClose={closeWindow} onSettings={openSettings} />
                : null}
            {open?.kind === 'delete' ? <ConfirmDelete key={open.n} props={props} asset={open.asset} onClose={closeWindow} /> : null}
            {open?.kind === 'settings' ? <SettingsDialog key={open.n} props={props} start={open.start} onClose={closeWindow} /> : null}
            {breakdownOpen ? (
                <ChartModal
                    total={chartTotal}
                    hidden={hidden}
                    // (the choice, not the view it gives way to here: the expanded view shows what it can of it;
                    // chosen there, it is the dashboard's, kept)
                    chart={savedView}
                    onView={(v) => props.setFirstPageChartView(v === 'donut' ? 'pie' : v)}
                    classes={classes}
                    typeSegs={chart.typeSegs}
                    curSegs={chart.curSegs}
                    leafSegs={chart.leafSegs}
                    changeSegs={treemapChange ? allocSegs : undefined}
                    change={treemapChange}
                    periods={{ changes, shown: allocChange, onChoose: props.setAllocationPeriod }}
                    history={historyOffered ? { series, kind: historyKind, onKind: props.setHistoryKind, ...historyChart } : undefined}
                    of={notCounted ? chart.leafSegs.length + notCounted : undefined}
                    onClose={() => setBreakdownOpen(false)}
                />
            ) : null}
            {pointToDelete && props.deleteHistoryPoint ? (
                <ConfirmPointDelete when={pointTime(pointToDelete.at, Date.now())} total={pointToDelete.total}
                                    onDelete={() => (props.deleteHistoryPoint as (at: number) => Promise<void>)(pointToDelete.at)}
                                    onClose={() => setPointToDelete(null)} />
            ) : null}

            {/* ===== Sidebar ===== */}
            <aside className="side">
                <div className="side__head">
                    <div className={'brand' + (props.isDemoMode ? ' brand--demo' + (props.userDataHolder.pinCodeEncrypted ? ' brand--lock' : '') : '')}>
                        <div className="brand__mark brand__mark--logo">
                            <img src="/favicon.svg" alt="" />
                        </div>
                        <div className="brand__text">
                            <div className="brand__name">Cold Wallet</div>
                            <div className="brand__sub">{props.isDemoMode ? 'Demo mode' : 'Portfolio'}</div>
                        </div>
                        <div className="brand__spacer" />
                        {props.isDemoMode && (
                            // in words: an icon here reads as signing out, and a phone shows no tooltip
                            <button className="iconbtn exitdemo" onClick={() => page.go(APP)} aria-label="Exit demo">
                                Exit<span className="exitdemo__what">&nbsp;demo</span>
                            </button>
                        )}
                        {/* nothing to refresh until something is held or a source is on */}
                        {(!empty || anySourceOn) && (
                            <RefreshButton
                                className="iconbtn refresh"
                                label="Refresh all"
                                store={props.refresh.store}
                                view={(status, now) => headerView(status, now, names.ofScope)}
                                onClick={props.refresh.refreshAll}
                            />
                        )}
                        {props.userDataHolder.pinCodeEncrypted && (
                            <button className="iconbtn" title="Lock" onClick={props.lockWallet}>
                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="4" y="10" width="16" height="11" rx="2" />
                                    <path d="M8 10V7a4 4 0 0 1 8 0v3" />
                                </svg>
                            </button>
                        )}
                        <button className="iconbtn" title={hidden ? 'Show amounts' : 'Hide amounts'} onClick={props.toggleHideAmounts}>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                {hidden
                                    ? <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM1 1l22 22" />
                                    : <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z" />}
                                <circle cx="12" cy="12" r="3" />
                            </svg>
                        </button>
                        <button className="iconbtn" title="Settings" onClick={() => openSettings()}>
                            <svg viewBox="0 0 24 24" fill="currentColor" fillRule="evenodd" clipRule="evenodd"><path d="M19.43 12.98c.04-.32.07-.65.07-.98s-.03-.66-.07-.98l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14.13 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.5.5 0 0 0-.61.22l-2 3.46a.5.5 0 0 0 .12.64l2.11 1.65c-.04.32-.07.66-.07.98s.03.66.07.98l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46c.14.24.42.32.61.22l2.49-1c.52.39 1.08.73 1.69.98l.38 2.65c.04.24.25.42.49.42h4c.24 0 .45-.18.49-.42l.38-2.65c.61-.25 1.17-.59 1.69-.98l2.49 1c.19.1.47.02.61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z" /></svg>
                        </button>
                    </div>
                    {/* The total, with the Fiat / Crypto split under it. On a wide screen it stands level with
                        the Fiat and Crypto cards (same top, same height); on a phone the three go together. */}
                    <div className="kpi-total">
                        <div ref={totalCard} data-max="32" className={'kpi kpi--total' + (labels.total === 'stack' ? ' kpi--stack' : '')}>
                            <div className={'kpi__top' + (beside ? ' kpi__top--delta' : '')}>
                                {/* nothing priced yet: not "$0.00", which reads as an empty wallet */}
                                {nothingPriced
                                    ? <div className="kpi__val num">{loadingCount ? <PendingValue /> : '—'}</div>
                                    : <button type="button" className="kpi__cur" title="Show amounts in another currency"
                                              aria-label={`Total ${hidden ? 'hidden' : totalStr}, shown in ${money.currency.code}: change the currency`}
                                              onClick={() => setCurrencyOpen(true)}>
                                        {/* (a coin's decimals aren't small change: none of them muted) */}
                                        <FitText className="kpi__val num" max={32} min={16}><RollingNumber text={totalStr} centsClass={money.currency.kind === 'fiat' ? 'cents' : undefined} /></FitText>
                                        <svg className="kpi__cur-caret" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
                                      </button>}
                                {/* the change takes the label's place beside the amount; the label stays above it (and is
                                    there, hidden, beside: measured for where it would go, see useKpiLabels) */}
                                <span className={'kpi__lbl' + (beside && labels.total !== 'stack' ? ' kpi__lbl--off' : '')} data-full="Total balance" data-short="Total">{labels.total === 'short' ? 'Total' : 'Total balance'}</span>
                                {change && beside && <TotalChange changes={changes} shown={change} pending={changePending} onChoose={props.setChangePeriod}
                                                        short={labels.change === 'short'} fmt={(c) => money.fmt(c * unit)} sourceNames={names.ofSources} />}
                            </div>
                            {/* (no room beside the total without shrinking it below the others: a line under it) */}
                            {change && !beside && <TotalChange line changes={changes} shown={change} pending={changePending} onChoose={props.setChangePeriod}
                                                               fmt={(c) => money.fmt(c * unit)} sourceNames={names.ofSources} />}
                            {/* an empty portfolio: the amount alone (an empty bar would read as loading) */}
                            {empty ? null : single ? (<>
                                <div className={'kpi__bar' + (single.usd > 0 ? '' : ' kpi__bar--empty')}>
                                    {barSegments(slices.filter((a) => a.kind === single.key)).map((a) => <span key={a.key} title={a.label} style={{ flex: a.usd, background: a.color }} />)}
                                </div>
                                {single.usd > 0
                                    ? <KpiLegend items={slices.filter((a) => a.kind === single.key).map(shareIn(single))} />
                                    : <div className="kpi__leg">{'\u00A0'}</div>}
                            </>) : (<>
                                <div className={'kpi__bar' + (chartTotal > 0 ? '' : ' kpi__bar--empty')}>
                                    {classes.filter((c) => c.usd > 0).map((c) => <span key={c.key} title={`${c.label} ${c.pct.toFixed(2)}%`} style={{ flex: c.usd, background: c.color }} />)}
                                </div>
                                <div className="kpi__leg kpi__leg--split">
                                    {/* "● Fiat 71%" at the left end, "Crypto 29% ●" at the right */}
                                    {chartTotal > 0 && classes.map((c, i) => {
                                        const dot = <i className="dot" style={{ background: c.color }} />;
                                        // a class whose prices are all still to come has no share yet, not 0%
                                        const st = classState(c.key);
                                        const share = st.nothingPriced ? (st.pending ? <PendingValue /> : '—') : shareText(c.pct);
                                        return <span key={c.key} className="kpi__item">{i === 0 && dot}<span className="kpi__name">{c.label}</span> <b>{share}</b>{i > 0 && dot}</span>;
                                    })}
                                </div>
                            </>)}
                        </div>
                        {props.pricesStale && (
                            <div className="total__delta total__delta--warn" title="A price source hasn't answered: some values may use prices saved earlier">
                                may be outdated
                            </div>
                        )}
                        {notCounted > 0 && (
                            <div className="total__note" role="status">
                                {!noPriceCount
                                    ? `${holdings(loadingCount)} not counted yet: price loading`
                                    : !loadingCount
                                        ? `${holdings(noPriceCount)} not counted: no price`
                                        : `${holdings(notCounted)} not counted: ${loadingCount} price loading, ${noPriceCount} no price`}
                            </div>
                        )}
                    </div>
                </div>

                {!empty && <div className="searchrow">
                    <div className="search">
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
                        <input ref={searchField} placeholder="Search assets or sources" value={q} onChange={(e) => setQ(e.target.value)}
                               // (an address is looked for here too: not for the browser's spellcheck)
                               autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} />
                    </div>
                    <button className="addbtn" onClick={openAdd}>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="M12 5v14M5 12h14" /></svg>
                        Add
                    </button>
                </div>}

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
                                        store={props.refresh.store}
                                        // (an address by its name; the others as the refresh tooltips call them: "Kraken")
                                        view={(status, now) => sourceView(status, g.k, now, props.refresh.scopesOf?.(g.k), isAddressSource(g.k) ? g.label : undefined, names.ofPart)}
                                        onClick={() => props.refresh.refreshSource(g.k)}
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
                                const scan = props.refresh.scanOf?.(g.k);
                                return scan ? <ScanLine label="Searching tokens" progress={scan} retryAt={props.refresh.tokenListRetryAt} /> : null;
                            })()}
                            {g.items.map((h) => (
                                <HoldingRow
                                    key={h.id}
                                    h={h}
                                    hidden={hidden}
                                    active={activeId === h.id}
                                    onSelect={(id) => setActiveId((cur) => (cur === id ? null : id))}
                                    onEdit={() => editAsset(h.asset)}
                                    onDelete={() => deleteAsset(h.asset)}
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
                            <ScanLine label="Searching tokens" progress={a.progress} retryAt={props.refresh.tokenListRetryAt} />
                        </div>
                    ))}
                    {smallFound > 0 && (
                        <div className="list__small">
                            {smallFound} balance{smallFound === 1 ? '' : 's'} hidden
                            {/* (it goes once pressed: the keyboard goes on from the search, see `detail`; a tap
                                would only bring a phone's keyboard up) */}
                            <button type="button" onClick={(e) => { setSmallShown(true); if (e.detail === 0) searchField.current?.focus(); }}>Show</button>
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
                </div>
            </aside>

            {/* ===== Overview ===== */}
            <main className="main">
                {(props.walletNotStored || props.termsChanged) && <div className="main__notes">
                    {props.walletNotStored && (
                        <p className="pin-changed not-stored" role="alert">
                            This browser couldn&apos;t save the wallet (its storage may be full), so it won&apos;t be here once this page
                            is closed. Export a backup now.{' '}
                            <button className="pin-changed__link" onClick={() => openSettings('export')}>Export backup</button>
                        </p>
                    )}
                    {/* said once: closing it keeps the date of these texts in the wallet (see termsDate). The links open
                        in a tab of their own: this one's wallet stays open */}
                    {props.termsChanged && (
                        <p className="pin-changed terms-note" role="note">
                            The <a className="pin-changed__link" href="/terms" target="_blank" rel="noopener">Terms of Use</a> and
                            the <a className="pin-changed__link" href="/privacy-policy" target="_blank" rel="noopener">Privacy Policy</a> changed
                            on {termsDateText()}. Using Cold Wallet from now on means you accept them.{' '}
                            <button className="pin-changed__link" onClick={props.acknowledgeTerms}>Got it</button>
                        </p>
                    )}
                </div>}
                <div className="main__head">
                    <div className="main__title">
                        Overview {!empty && <span>· {valued.length} holding{valued.length === 1 ? '' : 's'}<span className="main__across"> across </span><span className="main__dot"> · </span>{sourceCount} source{sourceCount === 1 ? '' : 's'}</span>}
                    </div>
                </div>

                {empty ? (
                    <StartPanel sourcesOn={anySourceOn} searching={awaited.some((a) => !a.progress.waiting) || (unread && !!props.refresh.metaMaskScan)} unread={unread} store={props.refresh.store} onAdd={openAdd} onConnect={() => openSettings()} onImport={openImport} />
                ) : (<>
                {!single && <div className="cards">
                    {classes.map((c) => {
                        const { notCounted: classNotCounted, nothingPriced: classNothingPriced, pending: classPending } = classState(c.key);
                        const parts = slices.filter((a) => a.kind === c.key);
                        // its share of the portfolio is on the total card; here, what the card is made of
                        const legend = parts.map(shareIn(c));
                        // a debt counts in the card's sum, as in the total (the bar shows what is held)
                        const net = classNet(valued, c.key);
                        // what the card has to say ("2 not counted", "no price"): in its legend line, or (where the
                        // screen is too short for that line, see design.css) after its label
                        const note = classNothingPriced ? (classPending ? 'price loading' : 'no price')
                            : classNotCounted > 0 ? `${classNotCounted} not counted` : undefined;
                        const noteTitle = `${holdings(classNotCounted)} not counted: ${classPending ? 'price loading' : 'no price'}`;
                        return (
                        <div ref={c.key === 'fiat' ? fiatCard : cryptoCard} data-max="26" key={c.key}
                             className={'statcard kpi' + (labels.cards === 'stack' ? ' kpi--stack' : '')}>
                            <div className="kpi__top">
                                {classNothingPriced
                                    ? <div className="kpi__val num">{classPending ? <PendingValue /> : '—'}</div>
                                    : <FitText className="kpi__val num" max={26} min={13}><RollingNumber text={money.mask(net, hidden)} /></FitText>}
                                <span className="kpi__lbl" data-full={c.label}>{c.label}{note && <span className="kpi__lbl-note" title={classNothingPriced ? undefined : noteTitle}> · {note}</span>}</span>
                            </div>
                            <div className={'kpi__bar' + (parts.length ? '' : ' kpi__bar--empty')}>
                                {barSegments(parts).map((a) => (
                                    <span key={a.key} title={a.label} style={{ flex: a.usd, background: a.color }} />
                                ))}
                            </div>
                            {classNothingPriced || !parts.length
                                ? <div className={'kpi__leg' + (classNothingPriced ? ' kpi__leg--note' : '')}>{note ?? '\u00A0'}</div>
                                // holdings of this class left out of its sum (no price yet) say so at the end
                                : <KpiLegend items={legend} note={note} noteTitle={noteTitle} />}
                        </div>
                        );
                    })}
                </div>}

                {/* .allocation: the place the panel stays in while it is sticky (a phone on its side) */}
                <div className="allocation"><div className="panel-lg">
                    <div className="panel-lg__head" ref={allocHead}>
                        {/* (one list, each part by its key: Expand moved as the head's layout changes, not made
                            anew, so the focus on it, or to come back to it from the expanded view, stays) */}
                        {[<div key="title" className="panel-lg__title">Allocation</div>,
                        /* Expand where it is read in the order it is seen: at the top of a column, beside the choice
                           on the first of two lines, after the views on one (see useHeadFit) */
                        headLayout === 'column' && expand,
                        /* the view's own choice: the heatmap's period (those there is no history for yet can't be
                           chosen), what the History view draws */
                        view === 'change' && changes.length > 0 && (
                            <ChangePeriods key="periods" changes={changes} shown={allocChange} onChoose={props.setAllocationPeriod} />
                        ),
                        inHistory && <HistoryKinds key="kinds" kind={historyKind} onChoose={props.setHistoryKind} />,
                        choiceLabels.length > 0 && <ChoiceGhost key="ghost" labels={choiceLabels} />,
                        headLayout === 'two' && expand,
                        <div key="views" className="seg seg--xs seg--views" role="group" aria-label="View">
                            {([['change', 'Heatmap', 'change'], ['tree', 'Treemap', 'tree'], ['donut', 'Donut', 'pie'], ['history', 'History', 'history']] as const)
                                .filter(([k]) => (k !== 'change' || changeOffered) && (k !== 'history' || historyOffered)).map(([k, label, saved]) => (
                                <button key={k} className={view === k ? 'on' : ''} aria-pressed={view === k}
                                    title={k === 'change' ? 'The change of each holding' : k === 'history' ? 'The worth over time' : undefined}
                                    onClick={() => props.setFirstPageChartView(saved)}>
                                    {label}
                                </button>
                            ))}
                        </div>,
                        headLayout === 'row' && expand]}
                    </div>
                    {chart.leafSegs.length === 0 && notCounted > 0 ? (
                        /* holdings, but none priced yet: not an empty "$0" chart */
                        <div className="chart-pending" role="status">
                            {loadingCount ? <><PendingValue /><span>Prices loading</span></> : <span>No prices for these holdings</span>}
                        </div>
                    ) : (view === 'change' && !allocChange) || (inHistory && props.totalHistory === null && historyComing) ? (
                        /* the history still being read */
                        <div className="chart-pending" role="status" aria-label="History loading"><PendingValue /></div>
                    ) : (
                    <div className={'chartwrap' + (totalOnly ? ' chartwrap--solo' : '')}>
                        {inHistory && series
                            ? <HistoryChart series={series} kind={historyKind} hidden={hidden} hot={hot} setHot={setHot} now={series.times[series.times.length - 1] ?? Date.now()} {...historyChart} />
                            : view !== 'donut'
                            ? <TreemapChart classes={classes} leafSegs={inChange ? allocSegs : chart.leafSegs} hot={hot} setHot={setHot} hidden={hidden}
                                            change={inChange ? treemapChange : undefined} />
                            : <DonutChart typeSegs={chart.typeSegs} curSegs={chart.curSegs} leafSegs={chart.leafSegs} total={chartTotal} hot={hot} setHot={setHot} count={chart.leafSegs.length} of={notCounted ? chart.leafSegs.length + notCounted : undefined} hidden={hidden} />}
                        {!totalOnly && <div className="legend legend--holdings">
                            {[...(inChange ? allocSegs : chart.leafSegs)].sort((a, b) => b.usd - a.usd).map((l) => {
                                const amt = amountDisplay(l.amount as string, l.scale as number, l.unitUsd as number | undefined);
                                return (
                                    <div
                                        key={l.id as string}
                                        className={'legend__item' + (hot === l.key || (hot !== null && inOthers.get(l.key) === hot) ? ' hot' : '')}
                                        {...pointAt(setHot, l.key)}
                                    >
                                        <span className="legend__fill" style={{ width: (l.usd / maxLeaf) * 100 + '%', background: l.color }} />
                                        <CoinChip className="legend__chip" code={l.code as string || ''} kind={l.kind as 'fiat' | 'crypto'} color={l.color} text={Array.from(assetSym(l.code as string || '')).slice(0, 3).join('')} />
                                        <span className="legend__amt num">
                                            {/* as the list draws it: shortened, scientific or "<0.01" by the same rules */}
                                            <AmountText amt={amt} code={l.code as string} hidden={hidden} />
                                        </span>
                                        <span className="legend__usd num"><RollingNumber text={money.mask(l.usd, hidden, { cents: false })} /></span>
                                        <span className="legend__sub">{l.fullName as string} <small>· {l.srcLabel as string}</small></span>
                                        <span className="legend__pct num">{inChange && treemapChange ? changeTexts(l.delta as HoldingChange | undefined, treemapChange, hidden, l.notLoaded as NotLoaded | undefined).share : l.pct.toFixed(2) + '%'}</span>
                                    </div>
                                );
                            })}
                        </div>}
                    </div>
                    )}
                </div></div>

                <div className="toprow toprow--single">
                    <div className="panel-lg">
                        <div className="panel-lg__head">
                            <div className="panel-lg__title">By source</div>
                            <div className="panel-lg__hint">{connectedCount} connected</div>
                        </div>
                        {sources.map((s) => (
                            <div className="mini" key={s.key}>
                                <SourceMark className="group__chip" icon={s.icon} mark={s.mark} tint={s.tint} style={{ marginRight: 2 }} />
                                <span className="mini__name" title={s.label}>{s.label}</span>
                                <span className="mini__bar"><i style={{ width: s.pct + '%', background: 'var(--accent)' }} /></span>
                                <span className="mini__val num">
                                    <span className="mini__usd"><RollingNumber text={money.mask(s.usd, hidden, { cents: false })} /></span>
                                    <span className="mini__pct">{s.pct.toFixed(1)}%</span>
                                </span>
                            </div>
                        ))}
                    </div>
                </div>
                </>)}
            </main>
        </div>
        </MoneyContext.Provider>
    );
}

/** The overview of an empty portfolio: the ways to add what you hold, as on the start screen. */
function StartPanel({ sourcesOn, searching, unread, store, onAdd, onConnect, onImport }: {
    /** a source is switched on */
    sourcesOn: boolean;
    /** the tokens of an address are being looked for: for the first time, or asked for by a click on refresh
     *  (not while there is no list of tokens to look for yet: its line says so) */
    searching: boolean;
    /** what an address holds isn't known yet */
    unread: boolean;
    /** what is loading right now: a switched-on source may still be bringing its balances */
    store: RefreshStore;
    onAdd: () => void;
    onConnect: () => void;
    onImport: () => void;
}) {
    const loading = headerView(useRefreshStatus(store), Date.now()).spinning;
    const [title, sub] = !sourcesOn
        ? ['Start your portfolio', 'Add what you hold: by hand, from an exchange or wallet, or from a backup.']
        : searching
            ? ['Looking for tokens…', 'What the address holds will show up here as it is found, the popular tokens first. You can also add what you hold another way.']
        : loading
            ? ['Syncing your sources…', 'Balances from your connected sources are on their way. You can also add what you hold another way.']
            : unread
            ? ['Not checked yet', 'What is on an address of yours isn’t known yet: it will show up here once its tokens are looked for. You can also add what you hold another way.']
            : ['No balances yet', 'Your connected sources report no balances. Add what you hold another way, or check them in Settings.'];
    return (
        <div className="panel-lg startpanel">
            <div className="startpanel__title">{title}</div>
            <p className="startpanel__sub">{sub}</p>
            <div className="startpanel__grid">
                <button className="optbtn" onClick={onAdd}>
                    <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></svg></span>
                    <span>Add an asset<small>Enter an amount by hand</small></span>
                </button>
                <button className="optbtn" onClick={onConnect}>
                    <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" /></svg></span>
                    <span>Connect a source<small>Binance, OKX, MetaMask and more</small></span>
                </button>
                <button className="optbtn" onClick={onImport}>
                    <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12M8 11l4 4 4-4M4 21h16" /></svg></span>
                    <span>Import a backup<small>Paste a backup token</small></span>
                </button>
            </div>
        </div>
    );
}

/** The token search can't begin: the list of tokens to look for isn't here. Says when it is asked for again
 *  (the time left counts down; the request goes with the next check, up to half a minute after it). */
function WaitingLine({ retryAt }: { retryAt?: number | null }) {
    const [, setNow] = useState(0);
    useInterval(() => setNow(Date.now()), retryAt ? 15_000 : null);
    // CoinGecko didn't give the list: so said till it comes, while it is asked again too
    const [failed, setFailed] = useState(false);
    if (retryAt && !failed) setFailed(true);
    // whole minutes left, rounded down: never later than said
    const minutes = retryAt ? Math.floor((retryAt - Date.now()) / 60_000) : 0;
    const reason = 'CoinGecko didn’t give the list of tokens to look for.';
    const when = !retryAt ? 'Asking again now…' : `Asking again ${minutes >= 1 ? `in ${minutes} min` : 'in under a minute'}.`;
    const text = failed ? `${reason} ${when}` : 'Getting the list of tokens to look for…';
    // a screen reader says the reason once, when it happens: not the list being got, nor each minute counted
    return (
        <div className="scanline scanline--waiting" title={text}>
            <span className="scanline__txt">
                {!failed && text}
                <span role="status">{failed ? reason : ''}</span>
                {failed && ` ${when}`}
            </span>
        </div>
    );
}

/** A Tron or TON address read for the first time: on its way, or why it couldn't be and when it is asked again
 *  (the time left counts down). */
function ReadingLine({ reading }: { reading: NonNullable<MetaMaskScanProgress['reading']> }) {
    const [, setNow] = useState(0);
    useInterval(() => setNow(Date.now()), reading.failed ? 15_000 : null);
    const seconds = reading.retryAt ? Math.max(0, Math.ceil((reading.retryAt - Date.now()) / 1000)) : 0;
    const when = seconds >= 60 ? `Asking again in ${Math.floor(seconds / 60)} min.` : 'Asking again in under a minute.';
    const reason = reading.failed ? reading.failed.replace(/\.?$/, '.') : '';
    const text = reading.failed ? `${reason} ${when}` : `Reading its ${reading.network} balances…`;
    // (a screen reader says the reason once, when it happens: not each minute counted)
    return (
        <div className="scanline scanline--waiting" title={text}>
            <span className="scanline__txt">
                {!reading.failed && text}
                <span role="status">{reason}</span>
                {reading.failed && ` ${when}`}
            </span>
        </div>
    );
}

/** A long background job with a known size (the MetaMask token search): a thin bar and a count. */
function ScanLine({ label, progress, retryAt }: { label: string; progress: MetaMaskScanProgress; retryAt?: number | null }) {
    if (progress.reading) return <ReadingLine reading={progress.reading} />;
    // nothing can be searched yet: the list of tokens isn't here (only the chains' own coins are read meanwhile,
    // see readFirst)
    if (progress.waiting) return <WaitingLine retryAt={retryAt} />;
    const pct = progress.total ? Math.min(100, (progress.done / progress.total) * 100) : 0;
    const text = `${label} · ${progress.done.toLocaleString('en-US')} / ${progress.total.toLocaleString('en-US')}`;
    return (
        <div className="scanline" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={progress.total}
             aria-valuenow={progress.done} title={text}>
            <span className="scanline__bar"><i style={{ width: pct + '%' }} /></span>
            <span className="scanline__txt">{label} {Math.floor(pct)}%</span>
        </div>
    );
}
