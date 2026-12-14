// proxy/lambda.ts — the proxy as an AWS Lambda behind an HTTP API or a function URL (payload version 2.0).
// Built with `npm run build:proxy`. ORIGINS: the pages that may ask, by comma. Logs nothing.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { createProxy, STATUS_HEADER } from './handler';

interface LambdaRequest {
  headers: Record<string, string | undefined>;
  requestContext: { http: { method: string; sourceIp: string } };
  body?: string;
  isBase64Encoded?: boolean;
}

/** A Lambda's answer is at most 6 MB, as base64 in JSON. AWS fails a bigger one, and doesn't say why. */
const MAX_BASE64 = 6_000_000;

const compress = promisify(gzip);
const origins = new Set((process.env.ORIGINS ?? '').split(',').map((origin) => origin.trim()).filter(Boolean));
const proxy = createProxy({ allowed: (origin) => origins.has(origin) });

export async function handler(event: LambdaRequest) {
  const { status, headers, body } = await proxy({
    method: event.requestContext.http.method,
    ip: event.requestContext.http.sourceIp,
    origin: event.headers.origin,
    userAgent: event.headers['user-agent'],
    body: event.isBase64Encoded ? Buffer.from(event.body ?? '', 'base64').toString() : event.body ?? '',
  });
  // (lists of markets are up to 4.4 MB, and a tenth of it compressed)
  const small = body.length < 1024 || !/\bgzip\b/.test(event.headers['accept-encoding'] ?? '');
  const sent = (small ? body : await compress(body)).toString('base64');
  if (sent.length > MAX_BASE64) {
    const own: Record<string, string> = { ...headers, 'content-type': 'application/json' };
    delete own[STATUS_HEADER];
    return { statusCode: 502, headers: own, body: JSON.stringify({ error: 'the answer is too long' }) };
  }
  return {
    statusCode: status,
    headers: small ? headers : { ...headers, 'content-encoding': 'gzip' },
    body: sent,
    isBase64Encoded: true,
  };
}
