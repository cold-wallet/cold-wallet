// proxy/local.ts — the proxy in Vite's own server (`npm run dev`, `npm run preview`), so that working on the app
// needs nothing in AWS. It runs on this computer: an exchange that turns its address away answers only in AWS.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { createProxy } from './handler';
import { LOCAL_PATH } from './localPath';

async function read(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString();
}

export function localProxy(): Plugin {
  const serve = (server: { middlewares: Connect.Server }) => {
    const proxy = createProxy({ allowed: () => true });
    server.middlewares.use(LOCAL_PATH, async (request: IncomingMessage, response: ServerResponse) => {
      const { origin, host } = request.headers;
      const answer = await proxy({
        method: request.method ?? '',
        // only the page this server gives
        origin: origin && URL.canParse(origin) && new URL(origin).host === host ? origin : undefined,
        userAgent: request.headers['user-agent'],
        ip: request.socket.remoteAddress ?? '',
        body: await read(request),
      });
      response.writeHead(answer.status, answer.headers).end(answer.body);
    });
  };
  return { name: 'exchange-proxy', configureServer: serve, configurePreviewServer: serve };
}
