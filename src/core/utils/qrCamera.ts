// utils/qrCamera.ts — reads QR codes with the device's camera. The picture is looked at here, on the device: it is
// neither kept nor sent. The camera is on only while it is asked for and the page is in sight.

import { latePart } from './latePart';

/** Why the camera isn't on: not allowed for this site; none on the device; in use by another app; anything else. */
export type CameraProblem = 'denied' | 'none' | 'busy' | 'old-version' | 'failed';

/** how often a picture is looked at */
const LOOK_MS = 120;
/** how often a camera another app is using is asked for again */
const BUSY_MS = 3000;

/** The browser can be asked about cameras at all (not on a page opened over http, nor in some apps' own browsers). */
export const knowsCameras = (): boolean => !!navigator.mediaDevices?.getUserMedia && !!navigator.mediaDevices.enumerateDevices;

/** The device has a camera a page may ask for. (Asks for no permission: what the browser says of its devices before
 *  one is given is enough to tell.) */
export async function hasCamera(): Promise<boolean> {
  if (!knowsCameras()) return false;
  try {
    return (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'videoinput');
  } catch {
    return false;
  }
}

/** Mouse or finger: a phone's camera looks away from the user, a laptop's at them. */
export const isTouch = (): boolean => window.matchMedia?.('(pointer: coarse)').matches ?? false;

function problemOf(e: unknown): CameraProblem {
  switch ((e as { name?: string } | null)?.name) {
    case 'NotAllowedError': case 'SecurityError': return 'denied';
    case 'NotFoundError': case 'OverconstrainedError': return 'none';
    case 'NotReadableError': case 'AbortError': return 'busy';
    // (what reads a QR is no longer on the site)
    case 'OldVersionError': return 'old-version';
    default: return 'failed';
  }
}

/** Whether the camera is allowed for this site, where the browser says so (null: it doesn't). */
async function permission(): Promise<PermissionStatus | null> {
  try {
    return await navigator.permissions.query({ name: 'camera' as PermissionName });
  } catch {
    return null;
  }
}

/**
 * Shows the camera in `video` and reads what QR it sees, until what this returns is called. Not allowed, missing or in
 * use elsewhere, it says so, and goes on by itself once that changes.
 */
export function readQrCodes(video: HTMLVideoElement, tell: {
  /** the camera is on; `mirrored`: it looks at the user, who expects to see themselves as in a mirror */
  on: (mirrored: boolean) => void;
  /** a QR was read (the same one again and again while it is in sight) */
  read: (text: string) => void;
  problem: (why: CameraProblem) => void;
}): () => void {
  let stopped = false;
  /** the start under way or the camera on: what comes of an earlier one is let go */
  let turn = 0;
  let working = false;
  /** the user said no to it: it isn't asked for again until the browser says it is allowed */
  let turnedDown = false;
  let stream: MediaStream | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const canvas = document.createElement('canvas');

  const letGo = (s: MediaStream) => s.getTracks().forEach((t) => { t.onended = null; t.stop(); });
  const off = () => {
    turn++;
    working = false;
    clearTimeout(timer);
    if (stream) letGo(stream);
    stream = null;
    video.srcObject = null;
  };
  const failed = (why: CameraProblem) => {
    off();
    turnedDown = why === 'denied';
    tell.problem(why);
    if (why === 'busy') timer = setTimeout(start, BUSY_MS);
  };

  async function start(): Promise<void> {
    if (stopped || working || document.hidden) return;
    off();
    const mine = turn;
    working = true;
    try {
      // (loaded only now: most never scan)
      const { default: decodeQR } = await latePart(() => import('qr/decode.js'));
      if (mine !== turn) return;
      const got = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      });
      // (closed while the browser was asking: the camera doesn't stay on)
      if (mine !== turn) { letGo(got); return; }
      stream = got;
      turnedDown = false;
      const [track] = got.getVideoTracks();
      track.onended = () => failed('busy'); // (taken away, or unplugged)
      video.srcObject = got;
      const facing = track.getSettings?.().facingMode;
      tell.on(facing ? facing === 'user' : !isTouch());
      // (a browser may keep it from playing on its own: there is nothing to look at then, and it plays with a tap)
      void video.play()?.catch(() => undefined);
      const look = () => {
        if (mine !== turn) return;
        const { videoWidth: width, videoHeight: height } = video;
        if (video.readyState >= 2 && width && height) {
          canvas.width = width;
          canvas.height = height;
          const at = canvas.getContext('2d', { willReadFrequently: true });
          at?.drawImage(video, 0, 0, width, height);
          let text: string | undefined;
          try { text = at ? decodeQR(at.getImageData(0, 0, width, height)) : undefined; } catch { /* none in this picture */ }
          if (text) tell.read(text);
        }
        if (mine === turn) timer = setTimeout(look, LOOK_MS);
      };
      look();
    } catch (e) {
      if (mine === turn) failed(problemOf(e));
    }
  }

  // Away from the page, the camera is off. Back on it, or with another camera connected, on again: not where it was
  // turned down, which would ask the user again and again; there only once the browser says it is allowed. (Allowed for
  // one time only, it never says so: what isn't a refusal isn't held back by that.)
  let allowed: PermissionStatus | null = null;
  const mayAsk = () => !turnedDown || !allowed || allowed.state === 'granted';
  const onSight = () => {
    if (document.hidden) off(); else if (mayAsk()) void start();
  };
  const onAllowed = () => { if (allowed?.state === 'granted') void start(); };
  const onDevices = () => { if (mayAsk()) void start(); };
  document.addEventListener('visibilitychange', onSight);
  navigator.mediaDevices.addEventListener?.('devicechange', onDevices);
  void permission().then((p) => {
    if (stopped) return;
    allowed = p;
    p?.addEventListener?.('change', onAllowed);
  });
  void start();

  return () => {
    stopped = true;
    off();
    document.removeEventListener('visibilitychange', onSight);
    navigator.mediaDevices.removeEventListener?.('devicechange', onDevices);
    allowed?.removeEventListener?.('change', onAllowed);
  };
}
