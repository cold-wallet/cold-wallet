// utils/cameraTestKit.ts — a camera for tests: what it sees is a picture with a QR in it, drawn as a camera would give
// it, and read by the real reader.
import encodeQR from 'qr';

/** a picture of `text` as a QR (none: of nothing), 4 pixels a square */
function picture(text: string | null): ImageData {
  const code = text === null ? [] : encodeQR(text, 'raw', { border: 4 });
  const size = Math.max(code.length * 4, 120);
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (code[y >> 2]?.[x >> 2]) data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3);
  }
  return { data, width: size, height: size, colorSpace: 'srgb' } as ImageData;
}

export interface TestCamera {
  /** what it sees now */
  shows: (text: string | null) => void;
  getUserMedia: ReturnType<typeof vi.fn<unknown[], Promise<unknown>>>;
  /** how many are on */
  on: () => number;
  /** the last one goes off by itself (unplugged) */
  unplug: () => void;
  /** the browser now says of the permission */
  permission: (state: PermissionState) => void;
}

/** @param refusals the errors asking for it ends with, one each time, before it goes on
 *  @param facing which way it looks, as the browser says */
export function putCamera({ refusals = [] as string[], facing = undefined as string | undefined, cameras = 1, state = 'prompt' as PermissionState } = {}): TestCamera {
  let seen = picture(null);
  const tracks: { stop: () => void; onended: (() => void) | null; live: boolean; getSettings: () => object }[] = [];
  const left = [...refusals];
  const getUserMedia = vi.fn<unknown[], Promise<unknown>>(async () => {
    const no = left.shift();
    if (no) throw Object.assign(new Error(no), { name: no });
    const track = { live: true, onended: null as (() => void) | null, stop() { this.live = false; }, getSettings: () => ({ facingMode: facing }) };
    tracks.push(track);
    return { getTracks: () => [track], getVideoTracks: () => [track] };
  });
  const allowed = Object.assign(new EventTarget(), { state });
  // (its own: it is read off the browser's own object only)
  const { userAgent } = navigator;
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator, { userAgent: { value: userAgent } }), {
    mediaDevices: Object.assign(new EventTarget(), {
      getUserMedia, enumerateDevices: async () => Array.from({ length: cameras }, () => ({ kind: 'videoinput' })),
    }),
    permissions: { query: async () => allowed },
  }));
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4);
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', { configurable: true, writable: true, value: null });
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockImplementation(() => seen.width);
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockImplementation(() => seen.height);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => undefined, getImageData: () => seen } as never);
  return {
    shows: (text) => { seen = picture(text); }, getUserMedia,
    on: () => tracks.filter((t) => t.live).length,
    unplug: () => { const t = tracks[tracks.length - 1]; t.live = false; t.onended?.(); },
    permission: (now) => { allowed.state = now; allowed.dispatchEvent(new Event('change')); },
  };
}
