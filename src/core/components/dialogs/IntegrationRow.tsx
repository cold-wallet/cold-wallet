// components/dialogs/IntegrationRow.tsx — a source in the list of Settings: an exchange or a bank, a wallet in the
// browser (see SettingsDialog, BrowserWallets).
import React from "react";
import type { SourceMeta } from "../../ui/visual";
import { SourceMark } from "../dashboard/AssetIcon";

export default function IntegrationRow({ source, on, asking, status, error, onFlip, onOpen }: {
  source: Pick<SourceMeta, 'key' | 'mark' | 'tint' | 'icon'> & { name: string };
  on: boolean;
  /** it is asked, to go on once it answers */
  asking: boolean;
  status: string;
  /** why it didn't go on, or its balances stopped coming */
  error?: string | false | null;
  /** its switch; none where one tap isn't enough to switch it on */
  onFlip?: () => void;
  onOpen: () => void;
}) {
  return (
    <div className={"intg cfg" + (on ? " on" : "")} onClick={onOpen}>
      <SourceMark className="intg__chip" icon={source.icon} mark={source.mark} tint={source.tint} />
      <div className="intg__main">
        {/* (a button for the keyboard: pressed, it opens what a click on the row does) */}
        <button type="button" className="intg__name" data-view={source.key}>{source.name}</button>
        <div className={"intg__status" + (on && !error ? " live" : "")}>
          {error ? <span style={{ color: 'var(--danger)' }}>{error}</span>
            : <>{on && !asking && <span className="ldot" />}{status}</>}
        </div>
      </div>
      {onFlip && (
        <button className={"switch" + (on || asking ? " on" : "")} title={asking ? 'Cancel' : on ? 'Disconnect' : 'Connect'}
                onClick={(e) => { e.stopPropagation(); onFlip(); }} />
      )}
      <span className="intg__chev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M9 6l6 6-6 6" /></svg></span>
    </div>
  );
}
