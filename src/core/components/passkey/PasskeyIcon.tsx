import React from 'react';

/** The passkey mark above a dialog's title. */
export const PasskeyMark = () => <span className="pin-dialog__chip"><PasskeyIcon /></span>;

/** A key with a toothed blade: the passkey mark. Not a face or a fingerprint: a site isn't told which of
 *  them (or a screen lock) the device asks for, nor is a passkey tied to one. */
export const PasskeyIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
    {/* drawn lying, from the centre of its ring, then turned up */}
    <g transform="translate(7.3 16.7) rotate(-45)">
      <circle r="4.3" />
      <path fill="currentColor" strokeWidth="0.8" d="M4.3-1.3H16.2L19.2 1.2 16.9 3.7 14.9 1.3 12.6 4.2 10.4 1.3 8.2 4.2 6.2 1.3H4.3Z" />
    </g>
  </svg>
);
