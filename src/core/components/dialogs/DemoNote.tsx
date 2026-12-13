import React from 'react';

/** In the demo, under an integration's settings: what it shows, and the way to connect one's own. */
export default function DemoNote({ children, onConnect }: { children: React.ReactNode; onConnect: () => void }) {
  return (
    <p className="pin-changed demo-note" role="note">
      {children}{' '}
      <button className="pin-changed__link" onClick={onConnect}>Connect your own</button>
    </p>
  );
}
