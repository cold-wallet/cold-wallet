// utils/useWalletWays.ts — how a wallet's address gets here (see AddressForm), said where adding one is offered: what
// is quickest on this device first, and no scanning where there is nothing to scan with.
import { useEffect, useState } from 'react';
import { hasCamera, isTouch, knowsCameras } from './qrCamera';

/** Whether there is a camera here; null: not known yet. */
export function useHasCamera(): boolean | null {
  const [camera, setCamera] = useState<boolean | null>(() => (knowsCameras() ? null : false));
  useEffect(() => {
    if (!knowsCameras()) return;
    let here = true;
    void hasCamera().then((has) => { if (here) setCamera(has); });
    return () => { here = false; };
  }, []);
  return camera;
}

/** "Scan its QR or paste its address", and as short as "By its QR or address". */
export default function useWalletWays(): { long: string; short: string } {
  const camera = useHasCamera();
  // (not known yet, for a moment: most have one, and the text doesn't change then)
  if (camera === false) return { long: 'Paste its address', short: 'By its address' };
  return isTouch() ? { long: 'Paste its address or scan its QR', short: 'By its address or QR' }
    : { long: 'Scan its QR or paste its address', short: 'By its QR or address' };
}
