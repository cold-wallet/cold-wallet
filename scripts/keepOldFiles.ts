// scripts/keepOldFiles.ts — each version of the app brings files of its own, and the site has only those of its last
// build: a page left open, which loads some parts late, would ask for one that is gone. So a build for the site takes
// the files of the few versions before it along, from the site itself. Which they are is in versions.json there.
import path from 'node:path';
import type { Plugin } from 'vite';

// (asked of Node: in the tests an import gets the browser's stand-in)
const { existsSync, readdirSync, writeFileSync } = process.getBuiltinModule('node:fs');

export const VERSIONS = 'versions.json';
/** versions before this one whose files stay */
export const KEPT_VERSIONS = 3;
const TIMEOUT_MS = 30_000;

/** The site a build is for, by the branch Amplify builds; null for any other build. */
const SITES = new Map([['main', 'https://cold-wallet.app'], ['dev', 'https://dev.cold-wallet.app']]);
export const siteOf = (env: { AWS_BRANCH?: string }): string | null => SITES.get(env.AWS_BRANCH ?? '') ?? null;

/** a file's name, with no path in it; not a source map: a page doesn't ask for those */
const isFile = (name: unknown): name is string => typeof name === 'string' && /^\w[\w.-]*$/.test(name) && !name.endsWith('.map');

const get = async (ask: typeof fetch, url: string): Promise<Response> => {
  const reply = await ask(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!reply.ok) throw new Error(`answered ${reply.status}`);
  return reply;
};

/** The versions on the site, the newest first: the names of each one's files. */
async function versionsOn(site: string, ask: typeof fetch): Promise<string[][]> {
  const all: unknown = await (await get(ask, `${site}/${VERSIONS}`)).json();
  if (!Array.isArray(all)) throw new Error('is no list');
  return all.filter(Array.isArray).map((files: unknown[]) => files.filter(isFile)).filter((files) => files.length > 0);
}

/** Puts the earlier versions' files into the build in `dir`, and its list beside them. Nothing here stops a build: what
 *  can't be had is left out, and a page that asks for it is told of the new version (see utils/latePart). */
export async function keepOldFiles(dir: string, site: string | null, ask: typeof fetch, say: (text: string) => void): Promise<void> {
  const assets = path.join(dir, 'assets');
  const own = readdirSync(assets).filter(isFile).sort();
  let old: string[][] = [];
  if (site) {
    try {
      old = (await versionsOn(site, ask)).filter((files) => [...files].sort().join() !== own.join()).slice(0, KEPT_VERSIONS);
    } catch (e) {
      say(`the earlier versions' files are not kept: ${site}/${VERSIONS} ${(e as Error).message}`);
    }
    const missing = [...new Set(old.flat())].filter((name) => !existsSync(path.join(assets, name)));
    const taken = await Promise.all(missing.map(async (name) => {
      try {
        const reply = await get(ask, `${site}/assets/${name}`);
        // (a site may give its page for whatever it doesn't have)
        if (reply.headers.get('content-type')?.includes('text/html')) throw new Error('is a page');
        writeFileSync(path.join(assets, name), Buffer.from(await reply.arrayBuffer()));
        return true;
      } catch (e) {
        say(`not kept: ${name} ${(e as Error).message}`);
        return false;
      }
    }));
    say(`kept ${taken.filter(Boolean).length} files of ${old.length} earlier versions`);
  }
  const there = old.map((files) => files.filter((name) => existsSync(path.join(assets, name)))).filter((files) => files.length > 0);
  writeFileSync(path.join(dir, VERSIONS), JSON.stringify([own, ...there]));
}

export const oldFiles = (): Plugin => ({
  name: 'old-files',
  apply: 'build',
  // (once the build's own files are written)
  writeBundle: {
    order: 'post', sequential: true,
    handler: ({ dir }) => keepOldFiles(dir as string, siteOf(process.env as { AWS_BRANCH?: string }), fetch, (text) => console.log(`old files: ${text}`)),
  },
});
