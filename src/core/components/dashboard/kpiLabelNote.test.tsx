import React from 'react';
import { render } from '@testing-library/react';
import { useKpiLabels } from './useKpiLabels';
import textWidth from './textWidth';

// (what is measured, not how wide: a test DOM has no fonts)
vi.mock('./textWidth', () => ({ default: vi.fn((_el: HTMLElement, text: string) => text.length) }));

function Cards({ noteShown, note = ' · 1 not counted' }: { noteShown: boolean; note?: string | null }) {
  const total = React.useRef<HTMLDivElement>(null);
  const fiat = React.useRef<HTMLDivElement>(null);
  const crypto = React.useRef<HTMLDivElement>(null);
  useKpiLabels(total, [fiat, crypto]);
  return (<>
    <div ref={total} className="kpi"><div className="kpi__val">$10</div><span className="kpi__lbl" data-full="Total balance">Total balance</span></div>
    <div ref={fiat} className="kpi"><div className="kpi__val">$4</div><span className="kpi__lbl" data-full="Fiat">Fiat</span></div>
    <div ref={crypto} className="kpi"><div className="kpi__val">$6</div>
      <span className="kpi__lbl" data-full="Crypto">Crypto{note && <span className="kpi__lbl-note" style={noteShown ? undefined : { display: 'none' }}>{note}</span>}</span></div>
  </>);
}

describe('useKpiLabels, what a card has to say after its label', () => {
  beforeEach(() => { vi.mocked(textWidth).mockClear(); });
  const measured = () => vi.mocked(textWidth).mock.calls.map(([, text]) => text);

  it('counts in the label\'s width where the screen shows it there: never beside the amount at the cost of its size', () => {
    render(<Cards noteShown />);
    expect(measured()).toContain('Crypto · 1 not counted');
  });

  it('is measured again when it comes or changes, the amounts the same (a holding with no price is left out of them)', () => {
    const { rerender } = render(<Cards noteShown note={null} />);
    expect(measured()).not.toContain('Crypto · 1 not counted');
    rerender(<Cards noteShown />);
    expect(measured()).toContain('Crypto · 1 not counted');
    rerender(<Cards noteShown note=" · 12 not counted" />);
    expect(measured()).toContain('Crypto · 12 not counted');
  });

  it('counts for nothing where it is hidden', () => {
    render(<Cards noteShown={false} />);
    expect(measured()).toContain('Crypto');
    expect(measured()).not.toContain('Crypto · 1 not counted');
  });
});
