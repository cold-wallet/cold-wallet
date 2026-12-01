// The test setup (setupTests.ts) keeps every test off the network: see there why.
import axios from 'axios';

describe('tests have no network', () => {
  it('axios and fetch fail as if offline', async () => {
    await expect(axios.get('https://example.com/')).rejects.toMatchObject({ code: 'ERR_NETWORK' });
    await expect(fetch('https://example.com/')).rejects.toThrow('No network in tests');
  });

  it('XMLHttpRequest and WebSocket throw', () => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'https://example.com/');
    expect(() => xhr.send()).toThrow('No network in tests');
    expect(() => new WebSocket('wss://example.com/')).toThrow('No network in tests');
  });
});
