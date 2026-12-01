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
    // the panel is titled with the holding, and lists only it
    expect(container.querySelector('.fs-d-name')?.textContent).toBe('USD Bank');
    expect(container.querySelectorAll('.fs-d-row')).toHaveLength(1);
    expect(screen.queryByText('USD Cash')).toBeNull();
    // the pointer moving on to the next tile lists that one, never the whole portfolio in between
    const cash = container.querySelector('.fs-tm [title*="Cash"]') as HTMLElement;
    fireEvent.mouseOut(bank, { relatedTarget: cash });
    expect(container.querySelector('.fs-d-name')?.textContent).toBe('USD Cash');
    // leaving the treemap lists the whole portfolio again
    fireEvent.mouseOut(cash, { relatedTarget: document.body });
    expect(container.querySelector('.fs-d-name')?.textContent).toBe('Total portfolio');
  });
});
