import { arrived, hasVersion, lockReasonBeforeUpdate, newerBuild, newerOnSite, openedNotReloaded, passkeyAskedBeforeUpdate, reloadedUnremembered, reloadInto } from './update';
import { page } from './page';

const html = (build: number | string | null, js: string, css = 'index-a.css') => `<!DOCTYPE html><html><head>
  ${build === null ? '' : `<meta name="build" content="${build}">`}
  <script async src="https://example.com/x.js"></script><link rel="icon" href="/favicon.ico"/>
  <script type="module" crossorigin src="/assets/${js}"></script><link rel="modulepreload" href="/assets/vendor-1.js">
  <link rel="stylesheet" crossorigin href="/assets/${css}"></head><body></body></html>`;
const HERE = { build: 100, files: ['/assets/index-a.css', '/assets/index-a.js', '/assets/vendor-1.js'] };

/** The site's answers: its start page, and whether each of its files can be had. */
function site(startPage: string, { ok = true, file = () => true }: { ok?: boolean; file?: (url: string) => boolean } = {}) {
  const asked = vi.fn(async (url: string) => {
    const there = url === '/' ? ok : file(url);
    return { ok: there, status: there ? 200 : 503, text: async () => startPage, blob: async () => new Blob() };
  });
  vi.stubGlobal('fetch', asked);
  return () => asked.mock.calls.map(([url]) => url);
}

beforeEach(() => { sessionStorage.clear(); window.name = ''; });
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('newerOnSite', () => {
  it('is said without loading its files, also when this tab was reloaded for it before', async () => {
    sessionStorage.setItem('updatedTo', '101');
    const asked = site(html(101, 'index-b.js'));
    expect(await newerOnSite(HERE)).toBe(101);
    expect(asked()).toEqual(['/']);
    expect(await newerBuild(HERE)).toBeNull();
  });

  it('isn\'t where the site has this version, or can\'t say', async () => {
    site(html(100, 'index-a.js'));
    expect(await newerOnSite(HERE)).toBeNull();
    site('<html><body>Sign in to the Wi-Fi</body></html>');
    expect(await newerOnSite(HERE)).toBeNull();
    site('', { ok: false });
    await expect(newerOnSite(HERE)).rejects.toThrow('503');
  });
});

describe('newerBuild', () => {
  it('is the one on the site when its number is higher, with its files loaded', async () => {
    const asked = site(html(101, 'index-b.js'));
    expect(await newerBuild(HERE)).toBe(101);
    expect(fetch).toHaveBeenCalledWith('/', expect.objectContaining({ cache: 'no-store' }));
    expect(asked()).toEqual(['/', '/assets/index-a.css', '/assets/index-b.js', '/assets/vendor-1.js']);
  });

  it('says there is one before its files are loaded, and nothing where there is none to reload into', async () => {
    const onFound = vi.fn();
    const asked = site(html(101, 'index-b.js'));
    onFound.mockImplementation(() => expect(asked()).toEqual(['/']));
    await newerBuild(HERE, onFound);
    expect(onFound).toHaveBeenCalledTimes(1);
    sessionStorage.setItem('updatedTo', '101');
    await newerBuild(HERE, onFound); // reloaded for it before
    site(html(100, 'index-a.js'));
    await newerBuild(HERE, onFound);
    expect(onFound).toHaveBeenCalledTimes(1);
  });

  it('is never an older one, the same one, or one with the same files', async () => {
    for (const there of [html(99, 'index-b.js'), html(100, 'index-b.js'), html(101, 'index-a.js')]) {
      const asked = site(there);
      expect(await newerBuild(HERE)).toBeNull();
      expect(asked()).toEqual(['/']);
    }
  });

  it('is there also when its files are those of an earlier build (a change taken back)', async () => {
    site(html(102, 'index-a.js'));
    expect(await newerBuild({ build: 101, files: ['/assets/index-a.css', '/assets/index-b.js', '/assets/vendor-1.js'] })).toBe(102);
  });

  it('takes nothing else for one: a page that is not the app, an odd number, an error, a dev server', async () => {
    for (const there of ['<html><body>Sign in to the Wi-Fi</body></html>', html(null, 'index-b.js'), html('new', 'index-b.js'), html('1e999', 'index-b.js'),
      '<meta name="build" content="101">']) {
      site(there);
      expect(await newerBuild(HERE)).toBeNull();
    }
    site(html(101, 'index-b.js'), { ok: false });
    await expect(newerBuild(HERE)).rejects.toThrow('503');
    const asked = site(html(101, 'index-b.js'));
    expect(await newerBuild({ build: 0, files: [] })).toBeNull();
    expect(asked()).toEqual([]);
  });

  it('is not there while one of its files can not be had', async () => {
    site(html(101, 'index-b.js'), { file: (url) => !url.includes('vendor') });
    await expect(newerBuild(HERE)).rejects.toThrow('503');
  });

  it('does not load its files again when this tab was reloaded for it before', async () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    reloadInto(101, null);
    const asked = site(html(101, 'index-b.js'));
    expect(await newerBuild(HERE)).toBeNull();
    expect(asked()).toEqual(['/']);
  });
});

describe('reloadInto', () => {
  it('reloads once for a build, then only for a higher one', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    expect(reloadInto(101, null)).not.toBeNull();
    expect(reloadInto(101, null)).toBeNull(); // the reload brought the old one again
    expect(reloadInto(100, null)).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadInto(102, null)).not.toBeNull(); // the next release
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads when this tab cannot remember it in either place', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    window.name = 'used by something else'; // left alone
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(reloadInto(101, 'idle')).toBeNull();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => undefined);
    expect(reloadInto(101, 'idle')).toBeNull();
    expect(reload).not.toHaveBeenCalled();
    expect(window.name).toBe('used by something else');
  });

  it('remembers it in the tab\'s name too: session storage lost over the reload, still not again', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    expect(reloadInto(101, 'idle', true)).not.toBeNull();
    sessionStorage.clear(); // an in-app browser that doesn't keep it over a reload
    expect(lockReasonBeforeUpdate()).toBe('idle');
    expect(passkeyAskedBeforeUpdate()).toBe(true);
    expect(reloadInto(101, null)).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('arrived on the version it was for: the tab\'s name forgets it (session storage keeps it); still older: kept', () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    reloadInto(101, null);
    arrived({ build: 100, files: [] }); // the reload brought the old one again
    expect(window.name).toContain('101');
    arrived({ build: 101, files: [] });
    expect(window.name).toBe('');
    expect(reloadInto(101, null)).toBeNull();
    window.name = 'used by something else';
    arrived({ build: 102, files: [] });
    expect(window.name).toBe('used by something else');
  });

  it('opened any other way than by a reload: what the tab\'s name says is not ours, and is forgotten', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    // the site open in this tab before, in an engine that keeps the name from one site to the next
    window.name = 'cold-wallet-update:' + JSON.stringify({ updatedTo: '101', lockedBeforeUpdate: 'device', passkeyAskedBeforeUpdate: '1' });
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'navigate' } as PerformanceNavigationTiming]);
    arrived({ build: 100, files: [] });
    expect(window.name).toBe('');
    expect(lockReasonBeforeUpdate()).toBeNull();
    expect(passkeyAskedBeforeUpdate()).toBe(false);
    expect(reloadInto(101, null)).not.toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
    window.name = 'used by something else'; // not ours: left alone
    arrived({ build: 100, files: [] });
    expect(window.name).toBe('used by something else');
  });

  it('a build in the tab\'s name later than now is not one this tab was reloaded for; session storage is believed', () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    const later = String(Math.floor(Date.now() / 1000) + 3600);
    window.name = 'cold-wallet-update:' + JSON.stringify({ updatedTo: later });
    expect(reloadInto(101, null)).not.toBeNull(); // not held back by it
    sessionStorage.setItem('updatedTo', later); // a clock behind the site's: kept by this site
    expect(reloadInto(102, null)).toBeNull();
  });

  it('remembers it with session storage off', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('off'); });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('off'); });
    expect(reloadInto(101, 'idle')).not.toBeNull();
    expect(reloadInto(101, 'idle')).toBeNull();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('tells a page reloaded with nothing remembered from one an update reloaded', () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'reload' } as PerformanceNavigationTiming]);
    expect(reloadedUnremembered()).toBe(true);
    reloadInto(101, null);
    expect(reloadedUnremembered()).toBe(false);
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type: 'navigate' } as PerformanceNavigationTiming]);
    sessionStorage.clear();
    window.name = '';
    expect(reloadedUnremembered()).toBe(false);
  });

  it('can be taken back while the site has not answered: as if it was never tried', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    const stop = vi.spyOn(page, 'stop').mockImplementation(() => undefined);
    reloadInto(101, null);
    const takeBack = reloadInto(102, 'idle');
    expect(stop).not.toHaveBeenCalled();
    takeBack?.();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(lockReasonBeforeUpdate()).toBeNull();
    expect(reloadInto(101, null)).toBeNull(); // tried before it
    expect(reloadInto(102, null)).not.toBeNull();
    expect(reload).toHaveBeenCalledTimes(3);
  });

  it('carries why the wallet was locked over the reload, once', () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    reloadInto(100, 'updated');
    expect(lockReasonBeforeUpdate()).toBe('updated');
    reloadInto(101, 'idle');
    expect(lockReasonBeforeUpdate()).toBe('idle');
    expect(lockReasonBeforeUpdate()).toBeNull();
    sessionStorage.setItem('lockedBeforeUpdate', 'something else');
    expect(lockReasonBeforeUpdate()).toBeNull();
  });

  it('carries that the passkey was asked for by itself over the reload, once; taken back, not', () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    vi.spyOn(page, 'stop').mockImplementation(() => undefined);
    reloadInto(101, 'idle');
    expect(passkeyAskedBeforeUpdate()).toBe(false);
    reloadInto(102, null, true);
    expect(passkeyAskedBeforeUpdate()).toBe(true);
    expect(passkeyAskedBeforeUpdate()).toBe(false);
    reloadInto(103, null, true)?.();
    expect(passkeyAskedBeforeUpdate()).toBe(false);
  });
});

it('tells a page opened from one reloaded; a page with no version (a dev server) has none to compare', () => {
  const entries = vi.spyOn(performance, 'getEntriesByType');
  entries.mockReturnValue([{ type: 'navigate' }] as unknown as PerformanceEntryList);
  expect(openedNotReloaded()).toBe(true);
  entries.mockReturnValue([{ type: 'back_forward' }] as unknown as PerformanceEntryList);
  expect(openedNotReloaded()).toBe(true);
  entries.mockReturnValue([{ type: 'reload' }] as unknown as PerformanceEntryList);
  expect(openedNotReloaded()).toBe(false);
  expect(hasVersion()).toBe(false);
});
