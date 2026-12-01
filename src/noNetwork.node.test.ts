// @vitest-environment node
// The test setup runs in the node environment too. There is no XMLHttpRequest there, and a global
// WebSocket only from Node 22.4 on, so that check runs only where Node has one.
describe('tests in the node environment', () => {
  it('run, and have no network either', async () => {
    await expect(fetch('https://example.com/')).rejects.toThrow('No network in tests');
    if (typeof WebSocket !== 'undefined') {
      expect(() => new WebSocket('wss://example.com/')).toThrow('No network in tests');
    }
  });
});
