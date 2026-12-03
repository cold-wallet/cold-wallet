import { lockReasonBeforeUpdate, newerBuild, reloadInto } from './update';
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

beforeEach(() => sessionStorage.clear());
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('newerBuild', () => {
  it('is the one on the site when its number is higher, with its files loaded', async () => {
    const asked = site(html(101, 'index-b.js'));
    expect(await newerBuild(HERE)).toBe(101);
    expect(fetch).toHaveBeenCalledWith('/', expect.objectContaining({ cache: 'no-store' }));
    expect(asked()).toEqual(['/', '/assets/index-a.css', '/assets/index-b.js', '/assets/vendor-1.js']);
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
    expect(reloadInto(101, null)).toBe(true);
    expect(reloadInto(101, null)).toBe(false); // the reload brought the old one again
    expect(reloadInto(100, null)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadInto(102, null)).toBe(true); // the next release
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads when this tab cannot remember it', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(reloadInto(101, 'idle')).toBe(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => undefined);
    expect(reloadInto(101, 'idle')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('carries why the wallet was locked over the reload, once', () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    reloadInto(101, 'idle');
    expect(lockReasonBeforeUpdate()).toBe('idle');
    expect(lockReasonBeforeUpdate()).toBeNull();
    sessionStorage.setItem('lockedBeforeUpdate', 'something else');
    expect(lockReasonBeforeUpdate()).toBeNull();
  });
});
