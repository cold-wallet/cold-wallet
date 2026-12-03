import React from 'react';

/** The keys of the keypad, as dots: the PIN mark (a padlock is the Lock button's). */
export const PinIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    {[4, 10, 16].map((y) => [5, 12, 19].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1.9" />))}
    <circle cx="12" cy="22" r="1.9" />
  </svg>
);
