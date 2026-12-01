// @vitest-environment node
// The test setup runs in the node environment too (it has no XMLHttpRequest there, and before
// Node 22 no WebSocket either: CI runs the Node of .nvmrc).
describe('tests in the node environment', () => {
  it('run, and have no network either', async () => {
    await expect(fetch('https://example.com/')).rejects.toThrow('No network in tests');
    if (typeof WebSocket !== 'undefined') {
      expect(() => new WebSocket('wss://example.com/')).toThrow('No network in tests');
    }
  });
});
