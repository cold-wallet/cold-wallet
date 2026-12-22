// components/dashboard/ScanLine.tsx — a line under a source while its tokens are looked for: how far the search
// has come, the list of tokens it waits for, or an address read for the first time (see useMetaMaskLoader).
import React, { useState } from "react";
import useInterval from "../../utils/useInterval";
import type { MetaMaskScanProgress } from "../../integrations/metamask/useMetaMaskLoader";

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
export default function ScanLine({ label, progress, retryAt }: { label: string; progress: MetaMaskScanProgress; retryAt?: number | null }) {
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
