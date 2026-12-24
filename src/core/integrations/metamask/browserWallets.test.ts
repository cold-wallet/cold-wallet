// The wallets in the browser: how they are found (each announcing itself, or the only one there the old way), what of
// what they say of themselves is taken, and which are kept as connected.
import { announcedWallet, connectedWallets, findBrowserWallets, UNNAMED_WALLET, walletName, withWalletConnected, type FoundWallet } from './browserWallets';
import { UserSettings } from '../../domain/UserData';
import { METAMASK_WALLET } from '../../domain/AssetDTO';

const ICON = 'data:image/png;base64,AAAA';
const provider = (more: object = {}) => ({ request: async () => [], on: () => undefined, removeListener: () => undefined, ...more }) as unknown as EthereumProvider;
const say = (info: object | null, from: unknown = provider()) =>
  window.dispatchEvent(new CustomEvent('eip6963:announceProvider', { detail: { info, provider: from } }));
const rabby = { uuid: '1', name: 'Rabby', icon: ICON, rdns: 'io.rabby' };
const metaMask = { uuid: '2', name: 'MetaMask', icon: ICON, rdns: 'io.metamask' };

describe('what a wallet says of itself', () => {
  it('names it by its identifier; MetaMask, the extension or the app, is the one it always was', () => {
    expect(announcedWallet(rabby)).toEqual({ key: 'wallet:io.rabby', name: 'Rabby', icon: ICON });
    expect(announcedWallet(metaMask)).toBe(METAMASK_WALLET);
    expect(announcedWallet({ ...metaMask, rdns: 'io.metamask.mobile' })).toBe(METAMASK_WALLET);
    expect(announcedWallet({ ...rabby, rdns: ' IO.Rabby ' })?.key).toBe('wallet:io.rabby');
    // (another that calls itself so is another)
    expect(announcedWallet({ ...metaMask, rdns: 'com.other' })?.key).toBe('wallet:com.other');
  });

  it('is passed by when it can\'t be told from the others, or isn\'t what it should be', () => {
    for (const rdns of [undefined, '', 'rabby', 'io rabby', 'io.rabby/x', 'a.' + 'b'.repeat(200), 7]) expect(announcedWallet({ ...rabby, rdns })).toBeNull();
    expect(announcedWallet(null)).toBeNull();
    expect(announcedWallet('io.rabby')).toBeNull();
  });

  it('its icon is taken only as a picture inside its address; its name as one line that isn\'t too long', () => {
    for (const icon of ['https://x.io/i.png', 'data:text/html,<b>', 'javascript:alert(1)', 'data:image/png;base64,' + 'A'.repeat(300_000), 5])
      expect(announcedWallet({ ...rabby, icon })).toEqual({ key: 'wallet:io.rabby', name: 'Rabby' });
    expect(walletName('  My\n\u202e wallet\u0000 ')).toBe('My wallet');
    expect(walletName('x'.repeat(90))).toHaveLength(40);
    expect(announcedWallet({ ...rabby, name: ' ' })?.name).toBe('io.rabby');
  });
});

describe('finding the wallets', () => {
  let stop = (): void => undefined;
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { stop(); vi.useRealTimers(); vi.unstubAllGlobals(); });
  const find = () => {
    const told: FoundWallet[][] = [];
    const searched = vi.fn();
    stop = findBrowserWallets((w) => told.push(w), searched);
    return { searched, names: () => (told[told.length - 1] ?? []).map((f) => f.wallet.name), now: () => told[told.length - 1] ?? [], told };
  };
  const answering = (...infos: object[]) => {
    const from = infos.map((info) => [info, provider()] as const);
    const tell = () => from.forEach(([info, p]) => say(info, p));
    window.addEventListener('eip6963:requestProvider', tell);
    return () => window.removeEventListener('eip6963:requestProvider', tell);
  };

  it('asks them to announce themselves: each once, however many times it does; one that comes later too', async () => {
    const quiet = answering(rabby, metaMask);
    try {
      const f = find();
      expect(f.names()).toEqual(['Rabby', 'MetaMask']);
      await vi.advanceTimersByTimeAsync(0);
      expect(f.searched).toHaveBeenCalledTimes(1);
      window.dispatchEvent(new Event('eip6963:requestProvider')); // (another page script asks)
      expect(f.told).toHaveLength(2);
      say({ ...rabby, rdns: 'app.phantom', name: 'Phantom' });
      expect(f.names()).toEqual(['Rabby', 'MetaMask', 'Phantom']);
    } finally { quiet(); }
  });

  it('where one announced itself, window.ethereum is taken for none other', async () => {
    vi.stubGlobal('ethereum', provider({ isMetaMask: true }));
    const quiet = answering(rabby);
    try {
      const f = find();
      await vi.advanceTimersByTimeAsync(5000);
      expect(f.names()).toEqual(['Rabby']);
    } finally { quiet(); }
    // (nor where it did a moment after it was asked)
    stop();
    const later = find();
    await vi.advanceTimersByTimeAsync(100);
    say(rabby);
    await vi.advanceTimersByTimeAsync(5000);
    expect(later.names()).toEqual(['Rabby']);
    expect(later.searched).toHaveBeenCalledTimes(1);
  });

  it('one that announces nothing is found as window.ethereum: MetaMask, or a wallet without a name', async () => {
    for (const [isMetaMask, wallet] of [[true, METAMASK_WALLET], [undefined, UNNAMED_WALLET]] as const) {
      vi.stubGlobal('ethereum', provider({ isMetaMask }));
      const f = find();
      expect(f.told).toEqual([]);
      await vi.advanceTimersByTimeAsync(200);
      expect(f.now().map((w) => w.wallet)).toEqual([wallet]);
      expect(f.searched).toHaveBeenCalledTimes(1);
      // (announced after all: under its own name, in place of that)
      say(rabby);
      expect(f.names()).toEqual(['Rabby']);
      stop();
    }
  });

  it('one that an app adds once the page has started is waited for; none, it says so', async () => {
    vi.stubGlobal('ethereum', undefined);
    const f = find();
    await vi.advanceTimersByTimeAsync(1000);
    expect(f.searched).not.toHaveBeenCalled();
    vi.stubGlobal('ethereum', provider({ isMetaMask: true }));
    window.dispatchEvent(new Event('ethereum#initialized'));
    await vi.advanceTimersByTimeAsync(200);
    expect(f.names()).toEqual(['MetaMask']);
    stop();
    vi.stubGlobal('ethereum', undefined);
    const none = find();
    await vi.advanceTimersByTimeAsync(3000);
    expect(none.told).toEqual([]);
    expect(none.searched).toHaveBeenCalledTimes(1);
  });

  it('stopped, it takes nothing more', async () => {
    vi.stubGlobal('ethereum', provider());
    const f = find();
    stop();
    say(rabby);
    await vi.advanceTimersByTimeAsync(5000);
    expect(f.told).toEqual([]);
    expect(f.searched).not.toHaveBeenCalled();
  });

  it('what isn\'t a wallet\'s announcement does no harm', () => {
    const f = find();
    window.dispatchEvent(new Event('eip6963:announceProvider'));
    say(null);
    say(rabby, null);
    say(rabby, {});
    expect(f.told).toEqual([]);
  });
});

describe('the connected wallets', () => {
  const RABBY = { key: 'wallet:io.rabby', name: 'Rabby', icon: ICON };
  const settings = (over: object = {}) => Object.assign(new UserSettings(), over);

  it('are kept in the order they were connected, MetaMask of before that first', () => {
    const before = settings({ metaMask: { enabled: true, accounts: {}, hideSmallAssets: false } });
    const both = withWalletConnected(before, RABBY, true, 5);
    expect(connectedWallets(both).map((w) => w.name)).toEqual(['MetaMask', 'Rabby']);
    // (its icon isn't kept: it announces it each time)
    expect(both.browserWallets).toEqual({ 'wallet:io.rabby': { name: 'Rabby', since: 5 } });
    expect(both.metaMask).toBe(before.metaMask);
    const again = withWalletConnected(withWalletConnected(both, METAMASK_WALLET, false, 6), METAMASK_WALLET, true, 7);
    expect(connectedWallets(again).map((w) => w.name)).toEqual(['Rabby', 'MetaMask']);
    expect(again.metaMask).toEqual({ enabled: true, accounts: {}, hideSmallAssets: false, since: 7 });
  });

  it('one switched off is gone, the others stay', () => {
    const both = withWalletConnected(withWalletConnected(settings(), RABBY, true, 5), { key: 'wallet:app.phantom', name: 'Phantom' }, true, 6);
    expect(connectedWallets(withWalletConnected(both, RABBY, false, 7)).map((w) => w.name)).toEqual(['Phantom']);
  });

  it('what isn\'t a wallet\'s in an edited backup is passed by', () => {
    expect(connectedWallets(null)).toEqual([]);
    expect(connectedWallets(settings({ browserWallets: 'x' }))).toEqual([]);
    expect(connectedWallets(settings({ browserWallets: { metamask: { name: 'M' }, binance: { name: 'B' }, 'wallet:a.b': null, 'wallet:c.d': { name: 5, since: 'x' } } })))
      .toEqual([{ key: 'wallet:c.d', name: 'c.d' }]);
  });
});
