// components/dialogs/ExchangePicker.tsx — "+ Add exchange integration" in Settings: a search over the exchanges
// ccxt supports (see SettingsDialog).
import React, { useContext, useEffect, useRef, useState } from "react";
import type { SettingsProps } from "./settingsNav";
import ccxtConnector from "../../integrations/ccxt/ccxtConnector";
import { ccxtName } from "../../integrations/ccxt/ccxtNames";
import { exchangeMatches, exchangeTitle } from "../../integrations/ccxt/exchangeNames";
import AddTile from "./AddTile";
import AskRealWallet from "./AskRealWallet";
import useBackCloses from "../../utils/useBackCloses";
import { isOldVersion } from "../../utils/latePart";
/** Whether its id or its name starts with what was typed. */
const startsWith = (exchange: string, typed: string) =>
  [exchange, exchangeTitle(exchange)].some((s) => s.toLowerCase().startsWith(typed));

/** "+ Add exchange integration": opens a search over the exchanges ccxt supports. */
export default function ExchangePicker({ props, taken }: { props: SettingsProps; taken: string[] }) {
  const askReal = useContext(AskRealWallet);
  // The ccxt library is tens of MB; loading it just to list exchange names would block the app.
  // The list loads only when the picker is opened.
  const [open, setOpen] = useState(false);
  const [exchanges, setExchanges] = useState<string[] | null>(null);
  const [failed, setFailed] = useState<'not-loaded' | 'old-version' | null>(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(0);
  const requested = useRef(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);

  function show() {
    if (props.demoPage) { askReal('another exchange'); return; }
    setOpen(true);
    setQ('');
    setActive(0);
    if (requested.current) return;
    requested.current = true;
    setFailed(null); // a new try after a failed one
    ccxtConnector.getExchangesAsync()
      .then((all) => setExchanges(all))
      .catch((e: unknown) => { setFailed(isOldVersion(e) ? 'old-version' : 'not-loaded'); requested.current = false; });
  }
  const hide = () => setOpen(false);
  // Back closes the list, as Escape does, not the Settings window it is in
  useBackCloses(open && hide);

  const query = q.trim().toLowerCase();
  const matches = (exchanges || [])
    .filter((e) => !taken.some((name) => ccxtName(name) === e) && (!query || exchangeMatches(e, query)))
    // names starting with what was typed come first
    .sort((a, b) => Number(!startsWith(a, query)) - Number(!startsWith(b, query)));

  function choose(exchange: string) {
    hide();
    props.setIntegrationWindowNameSelected(exchange);
  }

  useEffect(() => { setActive(0); }, [query, exchanges]);
  // keep the highlighted exchange in view while moving with the arrow keys
  useEffect(() => {
    const el = list.current?.children[active] as HTMLElement | undefined;
    el?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  function onKey(e: React.KeyboardEvent) {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.max(0, Math.min(i + 1, matches.length - 1))); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (matches[active]) choose(matches[active]); }
    else if (e.key === 'Escape') { e.stopPropagation(); hide(); }
  }

  if (!open) {
    return (
      <AddTile name="Add exchange integration" how="With its read-only API key" onClick={show} />
    );
  }
  return (
    <div className="xpick" ref={box}
         onBlur={(e) => { if (!box.current?.contains(e.relatedTarget as Node | null)) hide(); }}>
      <div className="asset-search xpick__search">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="M21 21l-4-4" /></svg>
        <input autoFocus placeholder="Search exchanges…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
               role="combobox" aria-expanded="true" aria-controls="xpick-list" aria-label="Search exchanges"
               aria-activedescendant={matches[active] ? `xpick-${matches[active]}` : undefined} />
      </div>
      <ul className="xpick__list" id="xpick-list" role="listbox" ref={list}>
        {failed ? <li className="xpick__note">{failed === 'old-version' ? 'The app has a new version, needed to add an exchange. Update it on the dashboard.'
          : 'Couldn’t load the list of exchanges. Close and try again.'}</li>
          : exchanges === null ? <li className="xpick__note">Loading exchanges…</li>
          : matches.length === 0 ? <li className="xpick__note">No exchanges match “{q}”.</li>
          : matches.map((e, i) => (
            <li key={e} id={`xpick-${e}`} role="option" aria-selected={i === active}
                className={'xpick__opt' + (i === active ? ' is-active' : '')}
                // picked on press, not on click: the search field keeps its focus, so on a phone the list
                // can't close (on blur) before the tap lands
                onMouseDown={(ev) => { ev.preventDefault(); if (ev.button === 0) choose(e); }}
                // a mouseover, not a mouseenter: React leaves that out where the pointer comes from something it
                // hasn't seen it leave (see pointAt), as a list that has just appeared under it
                onMouseOver={() => setActive(i)}>
              {exchangeTitle(e)}
            </li>
          ))}
      </ul>
    </div>
  );
}
