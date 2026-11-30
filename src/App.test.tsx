import { render, screen } from '@testing-library/react';
import { page } from './core/utils/page';
import App from './App';

test('renders application without crashing', () => {
  render(<App />);
  expect(screen.getByText('ColdWallet')).toBeInTheDocument();
});

describe('going back to a demo that was left', () => {
  afterEach(() => vi.restoreAllMocks());
  const shownAgain = (persisted: boolean) => {
    const e = new Event('pageshow') as PageTransitionEvent;
    Object.defineProperty(e, 'persisted', { value: persisted });
    window.dispatchEvent(e);
  };

  it('starts a new demo instead of showing the old one from the browser\'s cache', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    render(<App startInDemoMode />);
    shownAgain(false); // a normal first showing
    expect(reload).not.toHaveBeenCalled();
    shownAgain(true);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves the real wallet\'s page as it is', () => {
    const reload = vi.spyOn(page, 'reload').mockImplementation(() => undefined);
    render(<App />);
    shownAgain(true);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('the value older versions left in sessionStorage', () => {
  afterEach(() => sessionStorage.clear());

  it('goes when the real wallet\'s page opens', () => {
    sessionStorage.setItem('pinCode', '1234');
    render(<App />);
    expect(sessionStorage.getItem('pinCode')).toBeNull();
  });

  it('stays when the demo opens: the demo changes nothing outside its page', () => {
    sessionStorage.setItem('pinCode', '1234');
    render(<App startInDemoMode />);
    expect(sessionStorage.getItem('pinCode')).toBe('1234');
  });
});
