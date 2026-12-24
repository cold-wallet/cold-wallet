// components/dashboard/StartPanel.tsx — the overview of an empty portfolio (see AssetsDashboard).
import React from "react";
import { headerView } from "../../refresh/describe";
import { type RefreshStore, useRefreshStatus } from "../../refresh/useRefreshTracker";
import useWalletWays from "../../utils/useWalletWays";
import { AddressesIcon } from "../dialogs/AddressesSettings";

/** The overview of an empty portfolio: the ways to add what you hold, as on the start screen. */
export default function StartPanel({ sourcesOn, searching, unread, store, onAdd, onConnect, onAddWallet, onImport }: {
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
    /** a wallet by its address */
    onAddWallet: () => void;
    onImport: () => void;
}) {
    const { short: byIts } = useWalletWays();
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
                <button className="optbtn" onClick={onConnect}>
                    <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 17H7A5 5 0 0 1 7 7h2M15 7h2a5 5 0 0 1 0 10h-2M8 12h8" /></svg></span>
                    <span>Connect a source<small>Binance, MetaMask and more</small></span>
                </button>
                <button className="optbtn" onClick={onAddWallet}>
                    <span className="optbtn__chip"><AddressesIcon /></span>
                    <span>Add a wallet<small>{byIts}</small></span>
                </button>
                <button className="optbtn" onClick={onAdd}>
                    <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M12 5v14M5 12h14" /></svg></span>
                    <span>Add an asset<small>Enter an amount by hand</small></span>
                </button>
                <button className="optbtn" onClick={onImport}>
                    <span className="optbtn__chip"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12M8 11l4 4 4-4M4 21h16" /></svg></span>
                    <span>Import a backup<small>Paste a backup token</small></span>
                </button>
            </div>
        </div>
    );
}
