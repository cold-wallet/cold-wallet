import PLATFORM_CHAINID from './core/integrations/coingecko/platforms';
import { NATIVE_COINS } from './core/integrations/metamask/nativeCoins';
import { NODES, wagmiConfig } from './wagmiConfig';

describe('the nodes the networks are read from', () => {
  const searched = [...new Set([...Object.values(PLATFORM_CHAINID), ...Object.keys(NATIVE_COINS).map(Number)])].sort((a, b) => a - b);

  it('every network searched for tokens has two, and no others are asked', () => {
    expect(Object.keys(NODES).map(Number).sort((a, b) => a - b)).toEqual(searched);
    searched.forEach((id) => {
      expect(new Set(NODES[id].map((u) => new URL(u).host)).size).toBe(2);
      const { transport } = wagmiConfig().getClient({ chainId: id });
      const urls = (transport as unknown as { transports: { value?: { url?: string } }[] }).transports.map((t) => t.value?.url);
      expect(urls).toEqual(NODES[id]);
    });
  });
});
