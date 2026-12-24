// components/dialogs/AddTile.tsx — "+ Add…" after the sources in a list of Settings: an exchange (see ExchangePicker), a
// wallet (see Wallets). Its plus is where they have their icons, its text where they have their names.
import React from 'react';

export default function AddTile({ name, how, view, onClick }: {
  name: string;
  how: string;
  /** the view of Settings it opens, for the keyboard to come back to (see SettingsDialog) */
  view?: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className="addtile" data-view={view} onClick={onClick}>
      <span className="addtile__plus"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></span>
      <span>{name}<small>{how}</small></span>
    </button>
  );
}
