import React from 'react';

/** The passkey mark above a dialog's title. */
export const PasskeyMark = () => <span className="pin-dialog__chip"><PasskeyIcon /></span>;

/** A face in a frame: the passkey mark (Face ID, a fingerprint, a security key all use it). */
export const PasskeyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
    <path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M9 9v1M15 9v1M12 9v3.5h-1M9.5 15.5a3.5 3.5 0 0 0 5 0" />
  </svg>
);
