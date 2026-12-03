import { lockReasonBeforeUpdate, newerVersion, reloadInto } from './update';
import { page } from './page';

const html = (js: string, css = 'index-a.css') => `<!DOCTYPE html><html><head>
  <script async src="https://example.com/x.js"></script><link rel="icon" href="/favicon.ico"/>
  <script type="module" crossorigin src="/assets/${js}"></script><link rel="modulepreload" href="/assets/vendor-1.js">
  <link rel="stylesheet" crossorigin href="/assets/${css}"></head><body></body></html>`;
const answers = (body: string, ok = true) => vi.stubGlobal('fetch', vi.fn(async () => ({ ok, status: ok ? 200 : 503, text: async () => body })));
const HERE = '/assets/index-a.css /assets/index-a.js';

beforeEach(() => sessionStorage.clear());
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('newerVersion', () => {
  it('tells another version by the files the page is made of', async () => {
    answers(html('index-a.js'));
    expect(await newerVersion(HERE)).toBeNull();
    expect(fetch).toHaveBeenCalledWith('/', expect.objectContaining({ cache: 'no-store' }));
    answers(html('index-b.js'));
    expect(await newerVersion(HERE)).toBe('/assets/index-a.css /assets/index-b.js');
    answers(html('index-a.js', 'index-b.css'));
    expect(await newerVersion(HERE)).toBe('/assets/index-a.js /assets/index-b.css');
  });

  it('takes nothing else for one: a page that is not the app, an error, a dev server', async () => {
    answers('<html><body>Sign in to the Wi-Fi</body></html>');
    expect(await newerVersion(HERE)).toBeNull();
    answers(html('index-b.js'), false);
    await expect(newerVersion(HERE)).rejects.toThrow('503');
    answers(html('index-b.js'));
    expect(await newerVersion('')).toBeNull();
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe('reloadInto', () => {
  it('reloads once for a version, and not back to one it came from', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    expect(reloadInto('b', null, 'a')).toBe(true);
    // the reload brought the old version again
    expect(reloadInto('b', null, 'a')).toBe(false);
    // or the new one, and the site now answers with the old
    expect(reloadInto('a', null, 'b')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadInto('c', null, 'b')).toBe(true); // the next release
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('never reloads when this tab cannot remember it', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full'); });
    expect(reloadInto('b', 'idle', 'a')).toBe(false);
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => undefined);
    expect(reloadInto('b', 'idle', 'a')).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });

  it('carries why the wallet was locked over the reload, once', () => {
    vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    reloadInto('b', 'idle', 'a');
    expect(lockReasonBeforeUpdate()).toBe('idle');
    expect(lockReasonBeforeUpdate()).toBeNull();
    sessionStorage.setItem('lockedBeforeUpdate', 'something else');
    expect(lockReasonBeforeUpdate()).toBeNull();
  });
});
