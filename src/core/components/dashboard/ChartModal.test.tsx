import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import ChartModal from './ChartModal';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import { assetSlices, chartData, classSlices, type Valued } from '../../ui/portfolio';

const holding = (id: string, code: string, amount: string, usd: number, source: string): Valued => ({
  asset: new AssetDTO(id, code, amount, `${code} ${source}`, 2, AssetType.fiat),
  id, code, kind: 'fiat', usd, manual: false, color: '#2a5', sym: '$', scale: 2, unitUsd: usd / Number(amount),
  priced: true, pending: false,
  source: { key: source.toLowerCase(), label: source, mark: '', tint: '', icon: null } as unknown as Valued['source'],
});

// two holdings of one currency: the treemap draws each as its own tile
const valued = [holding('a', 'USD', '700', 700, 'Cash'), holding('b', 'USD', '300', 300, 'Bank')];
const total = 1000;
const classes = classSlices(valued, total);
const leafSegs = chartData(valued, assetSlices(valued, total), classes, total).leafSegs;

const open = () => render(
  <ChartModal valued={valued} total={total} colorMap={{}} classColor={{ fiat: '#2a5', crypto: '#5a2' }}
              classes={classes} leafSegs={leafSegs} chart="tree" hidden={false} onClose={vi.fn()} />,
);

describe('ChartModal treemap', () => {
  it('draws a tile per holding, not per currency', () => {
    const { container } = open();
    expect(container.querySelectorAll('.fs-tm .tm-cell:not(.tm-probe)')).toHaveLength(2);
  });

  it('lists the hovered holding, and the whole portfolio again once the pointer leaves the treemap', () => {
    const { container } = open();
    expect(screen.getByText('Total portfolio')).toBeTruthy();
    const bank = container.querySelector('.fs-tm [title*="Bank"]') as HTMLElement;
    fireEvent.mouseEnter(bank);
    expect(screen.queryByText('Total portfolio')).toBeNull();
    expect(screen.getByText('USD Bank')).toBeTruthy();
    expect(screen.queryByText('USD Cash')).toBeNull();
    // moving on from a tile keeps it listed; leaving the treemap clears it
    fireEvent.mouseLeave(bank);
    expect(screen.getByText('USD Bank')).toBeTruthy();
    fireEvent.mouseLeave(container.querySelector('.fs-tm') as HTMLElement);
    expect(screen.getByText('Total portfolio')).toBeTruthy();
  });
});
