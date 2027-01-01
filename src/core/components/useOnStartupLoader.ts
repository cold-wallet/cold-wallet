// useOnStartupLoader — when the market-data screen may give way to the dashboard, and how fresh the
// prices are. Prices come from Binance and OKX, plus CoinGecko for coins the exchanges don't list;
// the stocks' from sources of their own (see integrations/stocks);
// fiat is priced by exchange rates (CoinGecko's, Monobank's where it has none). The full-screen "Syncing market data" view is only for a
// dashboard that opens with holdings it can't price yet (a first launch, an import): prices saved
// on an earlier visit price holdings at once and are refreshed quietly, and the screen never stays
// longer than SYNC_SCREEN_MAX, so a slow, rate-limited or blocked source can't lock anyone out of
// their wallet. Once the dashboard has been shown the screen doesn't come back (not for the first
// asset added either); holdings without a price show that one is loading.
// `syncing`: not every source has answered yet, with its prices or with failures in a row (an exchange
// that turns the device's address away is not waited for: see
// integrations/answeredAtStart), for at most
// SYNC_GIVE_UP after the dashboard opened. `waited`: SYNC_GIVE_UP has passed since then: a value still
// resting on a price saved on an earlier visit may be said to be outdated.
import {useEffect, useState} from "react";

export const SYNC_SCREEN_MAX = 8_000;
export const SYNC_GIVE_UP = 60_000;

/** (each exchange's prices and market list: an answer came on this visit, or failures before one (see
 *  integrations/answeredAtStart), or the list was saved) */
export interface MarketSources {
    binancePricesAnswered: boolean,
    binanceCurrenciesAnswered: boolean,
    okxPricesAnswered: boolean,
    okxCurrenciesAnswered: boolean,
    /** every fiat holding is priced by rates that are fresh by its own source: CoinGecko's that came on this
     *  visit or are still young, Monobank's that came on this visit (see fiatRateSource); with no fiat but
     *  USD, some rates came on this visit */
    fiatRatesFresh: boolean,
    /** some holding has no price yet */
    pricesMissing: boolean,
    /** some stock or fund held has no price yet, and its first may come any moment (they come apart from the others, a
     *  little later: the total would jump just after it was shown) */
    stockPricesComing: boolean,
    /** the dashboard is what the app shows (unlocked or demo, no PIN to set first) */
    dashboardOpen: boolean,
}

export default function useOnStartupLoader(s: MarketSources) {
    const synced = s.binancePricesAnswered && s.binanceCurrenciesAnswered
        && s.okxPricesAnswered && s.okxCurrenciesAnswered
        && s.fiatRatesFresh;
    const waiting = s.dashboardOpen && ((s.pricesMissing && !synced) || s.stockPricesComing);

    // the dashboard has been shown: the screen is done for good
    const [shown, setShown] = useState(false);
    useEffect(() => {
        if (shown || !s.dashboardOpen) return;
        if (!waiting) { setShown(true); return; }
        const t = setTimeout(() => setShown(true), SYNC_SCREEN_MAX);
        return () => clearTimeout(t);
    }, [shown, s.dashboardOpen, waiting]);

    const [gaveUp, setGaveUp] = useState(false);
    useEffect(() => {
        if (!s.dashboardOpen || gaveUp) return;
        const t = setTimeout(() => setGaveUp(true), SYNC_GIVE_UP);
        return () => clearTimeout(t);
    }, [s.dashboardOpen, gaveUp]);

    return {
        loaded: shown || !waiting,
        syncing: !synced && !gaveUp,
        waited: gaveUp,
    }
}
