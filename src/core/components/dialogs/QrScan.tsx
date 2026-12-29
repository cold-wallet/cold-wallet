// components/dialogs/QrScan.tsx — an address read off a QR with the camera, in place of the address's form (see
// AddressForm). What was read goes back to the form, to be looked at before it is added.
import React, { useEffect, useRef, useState } from 'react';
import { addressProblem, detectAddress } from '../../utils/detectAddress';
import { type CameraProblem, isTouch, readQrCodes } from '../../utils/qrCamera';
import Back from './SettingsBack';

const PROBLEMS: Record<CameraProblem, { title: string; text: string }> = {
  denied: { title: 'The camera isn’t allowed for this site', text: 'Allow it in the browser’s settings for this site: the app will notice and go on. Or paste the address.' },
  none: { title: 'No camera found', text: 'Connect one, and the app will go on. Or paste the address.' },
  busy: { title: 'The camera is in use elsewhere', text: 'Close the app that is using it, and this one will go on. Or paste the address.' },
  'old-version': { title: 'The app has a new version', text: 'This one can’t scan any more. Update it on the dashboard, or paste the address.' },
  failed: { title: 'The camera didn’t start', text: 'Paste the address instead.' },
};

/** What to say of a QR that is no address to track. */
function notAddress(text: string): string {
  const found = detectAddress(text);
  if (found.kind === 'wrong' && found.why === 'payment') return 'This QR asks for a payment. Open Receive without an amount.';
  if (found.kind === 'wrong' && (found.why === 'unknown' || found.why === 'name')) return 'This QR isn’t an address. Open Receive in your wallet and show the one there.';
  return addressProblem(found) ?? '';
}

interface QrScanProps {
  /** an address was read (as it is kept, without what a QR may have around it) */
  onRead: (address: string) => void;
  /** to be pasted instead */
  onPaste: () => void;
  onBack: () => void;
}

export default function QrScan({ onRead, onPaste, onBack }: QrScanProps) {
  const video = useRef<HTMLVideoElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState<'starting' | 'on' | 'mirrored' | CameraProblem>('starting');
  /** what is said of the QR in sight */
  const [said, setSaid] = useState('');
  const read = useRef(onRead);
  read.current = onRead;

  useEffect(() => {
    if (!video.current) return;
    return readQrCodes(video.current, {
      on: (mirrored) => setCamera(mirrored ? 'mirrored' : 'on'),
      read: (text) => {
        const found = detectAddress(text);
        if ('address' in found) read.current(found.address);
        else setSaid(notAddress(text));
      },
      problem: setCamera,
    });
  }, []);
  // (the button that opened it is gone with the form)
  useEffect(() => { head.current?.querySelector('button')?.focus({ preventScroll: true }); }, []);

  const problem = camera in PROBLEMS ? PROBLEMS[camera as CameraProblem] : null;
  return (
    <div>
      <div className="cfg-head" ref={head}>
        <Back onClick={onBack} />
        <div className="cfg-title"><b>Scan QR</b></div>
      </div>
      {problem ? (
        <div className="qr-off" role="alert">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M3 7h4l2-2h6l2 2h4v12H3zM3 3l18 18" /><circle cx="12" cy="13" r="3.5" /></svg>
          <b>{problem.title}</b>
          <p>{problem.text}</p>
          <button type="button" className="btn" onClick={onPaste}>Paste the address</button>
        </div>
      ) : (
        <p className="data-desc">{isTouch() ? 'Point the camera at the QR of the address: on another screen, or on a hardware wallet.'
          : 'Open Receive in your wallet’s app and show its QR to the camera, about 20 cm (8 in) away.'}</p>
      )}
      {/* (there while the camera is off too: it goes on in it once it may) */}
      <div className={'qr-view' + (camera === 'mirrored' ? ' is-mirrored' : '')} hidden={!!problem}>
        <video ref={video} playsInline muted aria-label="What the camera sees" />
        <span className="qr-view__frame" aria-hidden="true"><i /><i /><i /><i /></span>
      </div>
      {!problem && <>
        <p className="qr-said" role="status">{said}</p>
        <div className="cfg-note cfg-note--first">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></svg>
          <span>The picture stays on this device: it isn’t saved or sent.</span>
        </div>
      </>}
    </div>
  );
}
