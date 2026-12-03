import { deviceUnlock, newPasskeyText, passkeyWays } from './passkeyText';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';

describe('what a passkey is used with, by the kind of device', () => {
  afterEach(() => vi.restoreAllMocks());
  it.each([
    ['iPhone', IPHONE, 'Face ID, Touch ID', 'Face ID or Touch ID', 'Face ID, Touch ID or a security key'],
    ['Mac', MAC, 'Touch ID', 'Touch ID or your Mac’s password', 'Touch ID, your Mac’s password or a security key'],
    ['Android', ANDROID, 'fingerprint, face', 'your fingerprint, face or screen lock', 'your fingerprint, face, screen lock or a security key'],
    ['Windows', WINDOWS, 'Windows Hello', 'Windows Hello', 'Windows Hello or a security key'],
    ['another', LINUX, 'fingerprint, face', 'your fingerprint, face or screen lock', 'your fingerprint, face, screen lock or a security key'],
  ])('%s', (_name, userAgent, short, ways, withKey) => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    expect(deviceUnlock()).toEqual({ short, ways });
    expect(passkeyWays()).toBe(withKey);
    expect(newPasskeyText()).toMatch(new RegExp(`^Your device asks for ${ways}, and keeps the passkey in its password manager`));
  });
});
