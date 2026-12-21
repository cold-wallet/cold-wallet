import { act, render, screen } from '@testing-library/react';
import Home from './Home';
import { HOLDER_KEY } from './core/services/UserDataService';

const landing = () => screen.queryAllByRole('link', { name: 'Open the app' });
const shownAgain = () => {
  const e = new Event('pageshow') as PageTransitionEvent;
  Object.defineProperty(e, 'persisted', { value: true });
  act(() => { window.dispatchEvent(e); });
};
const aWallet = () => localStorage.setItem(HOLDER_KEY, JSON.stringify({ id: 'a', pinCodeEncrypted: true, encryptedData: 'x' }));

describe('the main address', () => {
  // (a page here can't answer media queries: the landing asks for less motion and a phone's width)
  beforeEach(() => vi.stubGlobal('matchMedia', (media: string) => ({
    matches: media.includes('reduce'), media, addEventListener: () => undefined, removeEventListener: () => undefined,
  })));
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

  it('is the landing page where the device has no wallet, with the app at an address of its own', () => {
    render(<Home />);
    expect(landing().length).toBeGreaterThan(0);
    landing().forEach((a) => expect(a).toHaveAttribute('href', '/app'));
  });

  it('is the wallet where there is one', () => {
    aWallet();
    render(<Home />);
    expect(landing()).toHaveLength(0);
  });

  it('is the app where the storage can\'t be read: a wallet may be there', () => {
    const read = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => { throw new Error('denied'); })
      .mockImplementation(function (this: Storage, key: string) { return read.call(this, key); });
    render(<Home />);
    expect(landing()).toHaveLength(0);
  });

  it('gives way to a wallet made since, when the browser shows the landing as it was left', () => {
    render(<Home />);
    shownAgain(); // none yet
    expect(landing().length).toBeGreaterThan(0);
    aWallet();
    shownAgain();
    expect(landing()).toHaveLength(0);
  });
});
