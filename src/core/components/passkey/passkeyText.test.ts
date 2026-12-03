import { newPasskeyText, otherPasskeyPlaces, passkeyBrowsers, passkeyHint, passkeyWays } from './passkeyText';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';
const LINUX = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';
const CHROMEBOOK = 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36';

const APPLE = 'and keeps the passkey in its password manager (for example iCloud Keychain or Google Password Manager). It works only on this site.';
const OTHER = 'and keeps the passkey in its password manager (for example Google Password Manager). It works only on this site.';
const ANY = 'Your browser keeps the passkey in a password manager (for example Google Password Manager), on a phone or on a security key. It works only on this site.';

describe('what a passkey is used with, by the kind of device', () => {
  afterEach(() => { vi.restoreAllMocks(); Reflect.deleteProperty(window.navigator, 'maxTouchPoints'); });
  it.each([
    ['iPhone', IPHONE, 5, ' (Face ID, Touch ID)', 'Face ID, Touch ID, your passcode or a security key', `Your device asks for Face ID, Touch ID or your passcode, ${APPLE}`, 'Safari or Chrome'],
    ['iPad, which says it is a Mac', MAC, 5, ' (Face ID, Touch ID)', 'Face ID, Touch ID, your passcode or a security key', `Your device asks for Face ID, Touch ID or your passcode, ${APPLE}`, 'Safari or Chrome'],
    ['Mac', MAC, 0, ' (Touch ID)', 'Touch ID, your Mac’s password, a phone or a security key', `Your device asks for Touch ID or your Mac’s password, ${APPLE}`, 'Safari or Chrome'],
    ['Android', ANDROID, 5, ' (fingerprint, face)', 'your fingerprint, face, screen lock or a security key', `Your device asks for your fingerprint, face or screen lock, ${OTHER}`, 'Chrome'],
    ['Windows', WINDOWS, 0, ' (Windows Hello)', 'Windows Hello, a phone or a security key', `Your device asks for Windows Hello, ${OTHER}`, 'Chrome'],
    ['Linux', LINUX, 0, '', 'your password manager, a phone or a security key', ANY, 'Chrome'],
    ['Chromebook', CHROMEBOOK, 0, '', 'your password manager, a phone or a security key', ANY, 'Chrome'],
  ])('%s', (_name, userAgent, touchPoints, hint, ways, made, browsers) => {
    vi.spyOn(window.navigator, 'userAgent', 'get').mockReturnValue(userAgent);
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: touchPoints, configurable: true });
    expect(passkeyHint()).toBe(hint);
    expect(passkeyWays()).toBe(ways);
    expect(newPasskeyText()).toBe(made);
    expect(passkeyBrowsers()).toBe(browsers);
    // a phone beside a computer, not beside a phone or a tablet
    expect(otherPasskeyPlaces()).toBe(touchPoints ? 'a security key or another password manager' : 'a security key, a phone or another password manager');
  });
});
