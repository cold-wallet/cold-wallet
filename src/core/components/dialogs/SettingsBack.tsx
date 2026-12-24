// components/dialogs/SettingsBack.tsx — the Back button at the head of a Settings screen.
import React from 'react';
import useBackCloses from '../../utils/useBackCloses';

/** (Back, a phone's gesture or the browser's, goes where it does) */
export default function Back({ onClick }: { onClick: () => void }) {
  useBackCloses(onClick);
  return (
    <button type="button" className="backbtn" onClick={onClick}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"><path d="M15 6l-6 6 6 6" /></svg>
      Back
    </button>
  );
}
