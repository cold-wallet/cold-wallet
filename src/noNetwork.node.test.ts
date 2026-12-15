// @vitest-environment node
// The test setup runs in the node environment too. There is no XMLHttpRequest there, and a global
// WebSocket only from Node 22.4 on, so that check runs only where Node has one.
import axios from 'axios';
import { RestClient } from 'okx-api';

describe('tests in the node environment', () => {
  it('run, and have no network either', async () => {
    await expect(fetch('https://example.com/')).rejects.toThrow('No network in tests');
    if (typeof WebSocket !== 'undefined') {
      expect(() => new WebSocket('wss://example.com/')).toThrow('No network in tests');
    }
  });

  it("nor through axios, also the copy a library `require`s of its own (OKX's): XMLHttpRequest can't stop it here", async () => {
    await expect(axios.get('https://example.com/')).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    await expect(new RestClient().getSystemTime({})).rejects.toBe('No network in tests');
  });
});
