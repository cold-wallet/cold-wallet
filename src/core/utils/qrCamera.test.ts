// Reading QR codes with the camera: what it reads, and that the camera is on only while it is wanted and in sight.
import { hasCamera, readQrCodes } from './qrCamera';
import { putCamera } from './cameraTestKit';
import { OldVersionError } from './latePart';

const late = vi.hoisted(() => ({ fails: null as Error | null }));
vi.mock('./latePart', async (original) => ({
  ...await original<object>(),
  latePart: (load: () => Promise<unknown>) => (late.fails ? Promise.reject(late.fails) : load()),
}));

const EVM = '0xc02aaa39b223fe8d0a0e5c4f27ead9083c756cc2';
const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
let stop = (): void => undefined;
const sight = (hidden: boolean) => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden);
  document.dispatchEvent(new Event('visibilitychange'));
};
afterEach(() => { stop(); vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function scan() {
  const tell = { on: vi.fn(), read: vi.fn(), problem: vi.fn() };
  const video = document.createElement('video');
  stop = readQrCodes(video, tell);
  return { ...tell, video };
}

describe('a device\'s camera', () => {
  it('is there where the browser lists one, and nothing is asked to tell', async () => {
    const camera = putCamera();
    expect(await hasCamera()).toBe(true);
    expect(camera.getUserMedia).not.toHaveBeenCalled();
    putCamera({ cameras: 0 });
    expect(await hasCamera()).toBe(false);
    vi.stubGlobal('navigator', {}); // (a page not served over https, some apps' own browsers)
    expect(await hasCamera()).toBe(false);
  });
});

describe('reading a QR', () => {
  it('gives its text once it is in sight, and the camera is off once it is stopped', async () => {
    const camera = putCamera();
    const s = scan();
    await vi.waitFor(() => expect(s.on).toHaveBeenCalled());
    expect(camera.getUserMedia.mock.calls[0][0]).toMatchObject({ audio: false, video: { facingMode: { ideal: 'environment' } } });
    await wait(150);
    expect(s.read).not.toHaveBeenCalled();
    camera.shows(`ethereum:${EVM}`);
    await vi.waitFor(() => expect(s.read).toHaveBeenCalledWith(`ethereum:${EVM}`));
    stop();
    expect(camera.on()).toBe(0);
    expect(s.video.srcObject).toBeNull();
    s.read.mockClear();
    await wait(300);
    expect(s.read).not.toHaveBeenCalled();
  });

  it('shows a camera that looks at the user as a mirror, one that looks away as it is', async () => {
    for (const [facing, mirrored] of [['user', true], ['environment', false], [undefined, true]] as const) {
      putCamera({ facing });
      const s = scan();
      await vi.waitFor(() => expect(s.on).toHaveBeenCalledWith(mirrored));
      stop();
    }
  });

  it('stopped while the browser is still asking, leaves no camera on', async () => {
    const camera = putCamera();
    let give = (): void => undefined;
    const real = camera.getUserMedia.getMockImplementation()!;
    camera.getUserMedia.mockImplementation(async () => { await new Promise<void>((r) => { give = r; }); return real(); });
    const s = scan();
    await vi.waitFor(() => expect(camera.getUserMedia).toHaveBeenCalled());
    stop();
    give();
    await wait(20);
    expect(camera.on()).toBe(0);
    expect(s.on).not.toHaveBeenCalled();
  });

  it('is off while the page is out of sight, and on again once it is back', async () => {
    const camera = putCamera();
    const s = scan();
    await vi.waitFor(() => expect(s.on).toHaveBeenCalledTimes(1));
    sight(true);
    expect(camera.on()).toBe(0);
    sight(false);
    await vi.waitFor(() => expect(s.on).toHaveBeenCalledTimes(2));
    expect(camera.on()).toBe(1);
  });
});

describe('a camera that can\'t be had', () => {
  it('is told why', async () => {
    for (const [error, why] of [['NotAllowedError', 'denied'], ['NotFoundError', 'none'], ['NotReadableError', 'busy'], ['TypeError', 'failed']]) {
      putCamera({ refusals: [error] });
      const s = scan();
      await vi.waitFor(() => expect(s.problem).toHaveBeenCalledWith(why));
      stop();
    }
  });

  it('isn\'t blamed where what reads a QR is no longer on the site: the app has a new version', async () => {
    const camera = putCamera({});
    late.fails = new OldVersionError();
    const s = scan();
    await vi.waitFor(() => expect(s.problem).toHaveBeenCalledWith('old-version'));
    late.fails = null;
    expect(camera.on()).toBe(0);
  });

  it('turned down, isn\'t asked for again until the browser says it is allowed', async () => {
    const camera = putCamera({ refusals: ['NotAllowedError'] });
    const s = scan();
    await vi.waitFor(() => expect(s.problem).toHaveBeenCalled());
    sight(true);
    sight(false);
    navigator.mediaDevices.dispatchEvent(new Event('devicechange'));
    await wait(20);
    expect(camera.getUserMedia).toHaveBeenCalledTimes(1);
    camera.permission('denied');
    await wait(20);
    expect(camera.getUserMedia).toHaveBeenCalledTimes(1);
    camera.permission('granted');
    await vi.waitFor(() => expect(s.on).toHaveBeenCalled());
    // (allowed since, the refusal is over: away from the page and back, it is on again)
    camera.permission('prompt');
    sight(true);
    sight(false);
    await vi.waitFor(() => expect(s.on).toHaveBeenCalledTimes(2));
  });

  it('in use elsewhere or missing, is on once that is over, also where the browser asks for it each time (the permission stays "prompt")', async () => {
    const over = {
      NotReadableError: () => { sight(true); sight(false); }, // (the user goes to the app that has it, and comes back)
      NotFoundError: () => navigator.mediaDevices.dispatchEvent(new Event('devicechange')),
    };
    for (const [error, then] of Object.entries(over)) {
      putCamera({ refusals: [error], state: 'prompt' });
      const s = scan();
      await vi.waitFor(() => expect(s.problem).toHaveBeenCalled());
      await wait(20);
      then();
      await vi.waitFor(() => expect(s.on).toHaveBeenCalled(), { timeout: 500 });
      stop();
    }
  });

  it('in use elsewhere, or unplugged, is asked for again after a while', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    const camera = putCamera({ refusals: ['NotReadableError'] });
    const s = scan();
    await vi.waitFor(() => expect(s.problem).toHaveBeenCalledWith('busy'));
    await vi.advanceTimersByTimeAsync(3000);
    await vi.waitFor(() => expect(s.on).toHaveBeenCalledTimes(1));
    camera.unplug();
    expect(s.problem).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3000);
    await vi.waitFor(() => expect(s.on).toHaveBeenCalledTimes(2));
  });
});
