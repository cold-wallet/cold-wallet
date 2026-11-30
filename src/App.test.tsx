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
