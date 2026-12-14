// @vitest-environment node
export {};
const { gunzipSync } = process.getBuiltinModule('node:zlib');
const { randomBytes } = process.getBuiltinModule('node:crypto');

const event = (asked: object, headers: Record<string, string> = {}, base64 = false) => {
  const body = JSON.stringify(asked);
  return {
    headers: { origin: 'https://b.test', 'user-agent': 'Browser/1', 'accept-encoding': 'gzip, br', ...headers },
    requestContext: { http: { method: 'POST', sourceIp: '1.1.1.1' } },
    body: base64 ? Buffer.from(body).toString('base64') : body, isBase64Encoded: base64,
  };
};
const ASKED = { url: 'https://api.kraken.com/0/public/Assets', method: 'GET', headers: {} };

it('the Lambda answers the pages it is set up for, big answers compressed', async () => {
  vi.stubEnv('ORIGINS', 'https://a.test, https://b.test');
  const big = JSON.stringify({ markets: 'ключ '.repeat(1_000) });
  const asked = vi.fn(async () => new Response(big, { headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', asked);
  vi.resetModules();
  const { handler } = await import('./lambda');

  for (const base64 of [false, true]) {
    const answer = await handler(event(ASKED, {}, base64));
    expect(answer).toMatchObject({ statusCode: 200, isBase64Encoded: true, headers: { 'content-encoding': 'gzip', 'access-control-allow-origin': 'https://b.test' } });
    expect(gunzipSync(Buffer.from(answer.body, 'base64')).toString()).toBe(big);
  }
  const plain = await handler(event(ASKED, { 'accept-encoding': 'identity' }));
  expect(plain.headers).not.toHaveProperty('content-encoding');
  expect(Buffer.from(plain.body, 'base64').toString()).toBe(big);

  // (more than a Lambda may answer with, even compressed)
  asked.mockResolvedValueOnce(new Response(new Uint8Array(randomBytes(5_000_000))));
  const huge = await handler(event(ASKED));
  expect([huge.statusCode, huge.body]).toEqual([502, '{"error":"the answer is too long"}']);
  expect(huge.headers).toHaveProperty('access-control-allow-origin', 'https://b.test');
  expect(huge.headers).not.toHaveProperty('x-exchange-status');

  asked.mockClear();
  expect((await handler(event(ASKED, { origin: 'https://c.test' }))).statusCode).toBe(403);
  expect(asked).not.toHaveBeenCalled();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
