// @vitest-environment node
// The test setup runs in the node environment too (it has no XMLHttpRequest there).
describe('tests in the node environment', () => {
  it('run, and have no network either', async () => {
    await expect(fetch('https://example.com/')).rejects.toThrow('No network in tests');
    expect(() => new WebSocket('wss://example.com/')).toThrow('No network in tests');
  });
});
