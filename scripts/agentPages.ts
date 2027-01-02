import { readFileSync } from 'fs';
import path from 'path';
import react from '@vitejs/plugin-react';
import { createServer, type Plugin } from 'vite';

/** what src/forAgents.tsx gives */
interface Pages {
  landingHtml(): string;
  structuredData(): object;
  textFiles(whitepaper: string): Record<string, string>;
}

const ROOT = '<div class="root" id="root"></div>';

/** Writes src/forAgents.tsx's pages into the build: the landing's markup and the structured data into index.html,
 *  the text files beside it. (Drawn by a Vite server of its own, which knows the app's imports.) */
export const agentPages = (): Plugin => {
  let pages: { landing: string; data: string; files: Record<string, string> };
  return {
    name: 'agent-pages',
    apply: 'build',
    async buildStart() {
      const root = path.resolve(__dirname, '..');
      const server = await createServer({
        root, configFile: false, appType: 'custom', logLevel: 'error', plugins: [react()],
        resolve: { alias: { '@': path.resolve(root, 'src') } },
        server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] },
      });
      try {
        const from = await server.ssrLoadModule('/src/forAgents.tsx') as Pages;
        pages = {
          landing: from.landingHtml(),
          // (a "<" could end the script it is in)
          data: JSON.stringify(from.structuredData()).replace(/</g, '\\u003c'),
          files: from.textFiles(readFileSync(path.resolve(root, 'docs/whitepaper.html'), 'utf8')),
        };
      } finally {
        await server.close();
      }
    },
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        if (!html.includes(ROOT)) throw new Error('index.html has no empty #root for the landing: see scripts/agentPages.ts');
        return {
          // (a function: "$" in a replacement text has a meaning)
          html: html.replace(ROOT, () => ROOT.replace('></', () => `>${pages.landing}</`)),
          tags: [{ tag: 'script', attrs: { type: 'application/ld+json' }, children: pages.data, injectTo: 'head' }],
        };
      },
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(pages.files)) this.emitFile({ type: 'asset', fileName, source });
    },
  };
};
