import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { configDefaults } from 'vitest/config';
import { ccxtCommonJsInDev, ccxtForBrowser } from './scripts/ccxtForBrowser';
import { localProxy } from './proxy/local';
import { agentPages } from './scripts/agentPages';
import { previewMonobank } from './scripts/previewMonobank';
import { oldFiles } from './scripts/keepOldFiles';

/** The number of this build, in the start page: each build has a higher one than those before it (the
 *  time it was made, in seconds). A page left open compares it with the site's (see core/utils/update). */
const buildNumber = (): Plugin => ({
  name: 'build-number',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { name: 'build', content: String(Math.floor(Date.now() / 1000)) }, injectTo: 'head' },
  ],
});

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    buildNumber(),
    agentPages(),
    ccxtForBrowser(),
    ccxtCommonJsInDev(),
    localProxy(),
    previewMonobank(),
    oldFiles(),
    nodePolyfills({
      // Whether to polyfill `node:` protocol imports.
      protocolImports: true,
      // Whether to polyfill `node:` protocol imports in all files, or only in files that explicitly import from 'node:*'
      globals: {
        Buffer: true,
        global: true,
        process: true,
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  define: {
    'process.env': {},
    global: 'globalThis',
  },
  optimizeDeps: {
    exclude: ['ccxt', 'protobufjs', '@protobufjs/inquire', 'vm-browserify'],
    esbuildOptions: {
      define: {
        global: 'globalThis',
      },
    },
  },
  server: {
    port: 3000,
    open: true,
  },
  build: {
    outDir: 'build',
    sourcemap: true,
    rollupOptions: {
      // NOTE: ccxt / protobufjs must NOT be externalized for a browser build — there is
      // no importmap or CDN to resolve bare specifiers at runtime, so externalizing them
      // makes the entry chunk throw "Failed to resolve module specifier 'ccxt'" before
      // React mounts (blank page). They are bundled instead.
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          wagmi: ['viem', '@wagmi/core'],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    css: true,
    // other sessions' git worktrees live under .claude/ with their own copies of the tests
    exclude: [...configDefaults.exclude, '.claude/**', 'build/**'],
  },
});
