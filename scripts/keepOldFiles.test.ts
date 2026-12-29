// @vitest-environment node
// A page left open goes on asking for the files of the version it was opened with: a build for the site takes the
// earlier versions' along.
import path from 'node:path';
import { vi } from 'vitest';
import { KEPT_VERSIONS, keepOldFiles, oldFiles, siteOf, VERSIONS } from './keepOldFiles';

// Node's own: an import gets the browser's stand-in, as in the app
const { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } = process.getBuiltinModule('node:fs');
const { tmpdir } = process.getBuiltinModule('node:os');

const dirs: string[] = [];
afterEach(() => { dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })); });
const SITE = 'https://example.com';

/** a build of these files (what is in them: their names) */
function build(...files: string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'keep-old-'));
  dirs.push(dir);
  mkdirSync(path.join(dir, 'assets'));
  files.forEach((f) => writeFileSync(path.join(dir, 'assets', f), `new ${f}`));
  return dir;
}
/** the site with these versions listed; every file is there, but for `gone` */
function site(versions: unknown, gone: string[] = []) {
  return vi.fn(async (url: string) => {
    if (url === `${SITE}/${VERSIONS}`) return versions === null ? new Response('<html>', { status: 404 }) : new Response(typeof versions === 'string' ? versions : JSON.stringify(versions));
    const name = url.split('/').pop() as string;
    if (gone.includes(name)) return new Response('<html>', { status: 404, headers: { 'content-type': 'text/html' } });
    return new Response(`old ${name}`, { headers: { 'content-type': 'text/javascript' } });
  });
}
const say = vi.fn();
const run = (dir: string, ask: ReturnType<typeof site>, from: string | null = SITE) => keepOldFiles(dir, from, ask as unknown as typeof fetch, say);
const inside = (dir: string) => readdirSync(path.join(dir, 'assets')).sort();
const listed = (dir: string) => JSON.parse(readFileSync(path.join(dir, VERSIONS), 'utf8')) as string[][];
beforeEach(() => { say.mockReset(); });

it('the files of the version on the site are taken along, those of this one stay as built', async () => {
  const dir = build('ccxt-2.js', 'ccxt-2.js.map', 'vendor-1.js');
  await run(dir, site([['ccxt-1.js', 'vendor-1.js']]));
  expect(inside(dir)).toEqual(['ccxt-1.js', 'ccxt-2.js', 'ccxt-2.js.map', 'vendor-1.js']);
  expect(readFileSync(path.join(dir, 'assets/ccxt-1.js'), 'utf8')).toBe('old ccxt-1.js');
  expect(readFileSync(path.join(dir, 'assets/vendor-1.js'), 'utf8')).toBe('new vendor-1.js');
  // (the maps aren't what a page asks for)
  expect(listed(dir)).toEqual([['ccxt-2.js', 'vendor-1.js'], ['ccxt-1.js', 'vendor-1.js']]);
});

it('only so many versions back, and a version built twice counts once', async () => {
  const old = Array.from({ length: KEPT_VERSIONS + 2 }, (_, i) => [`x-${90 - i}.js`]);
  const dir = build('x-91.js');
  await run(dir, site(old));
  expect(inside(dir)).toEqual(['x-91.js', ...old.slice(0, KEPT_VERSIONS).flat()].sort());
  expect(listed(dir)).toHaveLength(KEPT_VERSIONS + 1);
  const again = build('x-90.js');
  await run(again, site(old));
  expect(listed(again)).toEqual([['x-90.js'], ...old.slice(1, KEPT_VERSIONS + 1)]);
});

it('a file that can\'t be had is left out, the rest is taken', async () => {
  const dir = build('a-2.js');
  await run(dir, site([['a-1.js', 'b-1.js']], ['b-1.js']));
  expect(inside(dir)).toEqual(['a-1.js', 'a-2.js']);
  expect(listed(dir)).toEqual([['a-2.js'], ['a-1.js']]);
});

it('a page given in place of a file isn\'t taken for it', async () => {
  const dir = build('a-2.js');
  const ask = site([['a-1.js']]);
  ask.mockImplementation(async (url) => new Response(url.endsWith(VERSIONS) ? '[["a-1.js"]]' : '<html>', { headers: { 'content-type': url.endsWith(VERSIONS) ? 'application/json' : 'text/html' } }));
  await run(dir, ask);
  expect(inside(dir)).toEqual(['a-2.js']);
});

it('no list, an odd one, or a site that doesn\'t answer: the build goes on with its own files', async () => {
  for (const ask of [site(null), site('<html>'), site({ a: 1 }), site([1, 'x', [2]]), vi.fn(async () => { throw new Error('offline'); }) as unknown as ReturnType<typeof site>]) {
    const dir = build('a-2.js');
    await run(dir, ask);
    expect(inside(dir)).toEqual(['a-2.js']);
    expect(listed(dir)).toEqual([['a-2.js']]);
  }
});

it('nothing is written beside the files: a name with a path in it isn\'t one', async () => {
  const dir = build('a-2.js');
  const ask = site([['../../evil.js', '/etc/x.js', 'sub/x.js', '..', '.htaccess', 'a-2.js.map', 'ok-1.js']]);
  await run(dir, ask);
  expect(inside(dir)).toEqual(['a-2.js', 'ok-1.js']);
  expect(existsSync(path.join(dir, 'evil.js'))).toBe(false);
  expect(ask.mock.calls.map(([url]) => url)).toEqual([`${SITE}/${VERSIONS}`, `${SITE}/assets/ok-1.js`]);
});

it('only a build for one of the two sites asks it, each its own', async () => {
  expect(siteOf({ AWS_BRANCH: 'main' })).toBe('https://cold-wallet.app');
  expect(siteOf({ AWS_BRANCH: 'dev' })).toBe('https://dev.cold-wallet.app');
  for (const env of [{}, { AWS_BRANCH: 'feature' }, { AWS_BRANCH: 'constructor' }]) expect(siteOf(env)).toBeNull();
  const dir = build('a-2.js'), ask = site([['a-1.js']]);
  await run(dir, ask, null);
  expect(ask).not.toHaveBeenCalled();
  expect(listed(dir)).toEqual([['a-2.js']]);
});

it('a build that writes nothing is left alone', () => {
  // (only what is written gets here)
  expect(Object.keys(oldFiles()).filter((hook) => /Bundle$/.test(hook))).toEqual(['writeBundle']);
});
