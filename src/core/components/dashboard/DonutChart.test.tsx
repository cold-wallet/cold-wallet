import React from 'react';
import { render, screen } from '@testing-library/react';
import DonutChart from './DonutChart';

function donut(count: number, of?: number) {
  render(<DonutChart typeSegs={[]} curSegs={[]} leafSegs={[]} total={100} hot={null} setHot={vi.fn()} count={count} of={of} hidden={false} />);
}

describe('DonutChart centre', () => {
  it('counts the holdings in the total', () => {
    donut(31, 31);
    expect(screen.getByText('31 holdings')).toBeTruthy();
  });
  it('says how many of all the holdings are counted while some have no price', () => {
    donut(31, 34);
    expect(screen.getByText('31 of 34 holdings')).toBeTruthy();
  });
});
