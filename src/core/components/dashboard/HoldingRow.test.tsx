import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import HoldingRow from './HoldingRow';
import AssetDTO, { AssetType } from '../../domain/AssetDTO';
import type { Valued } from '../../ui/portfolio';

function row(priced: boolean, pending: boolean) {
  const asset = new AssetDTO('a1', 'EUR', '10', 'Savings', 2, AssetType.fiat);
  const h = {
    asset, id: 'a1', code: 'EUR', kind: 'fiat', usd: priced ? 11.5 : 0, priced, pending,
    source: { key: 'manual', label: 'Manual', mark: 'M', tint: '#999', icon: null },
    manual: true, color: '#999', sym: '€', scale: 2, unitUsd: 0,
  } as unknown as Valued;
  render(<HoldingRow h={h} hidden={false} active={false} onSelect={() => {}} onEdit={() => {}} onDelete={() => {}} />);
}

describe('HoldingRow USD line', () => {
  it('shows the USD value when the price is known', () => {
    row(true, false);
    expect(screen.getByText('$11.50')).toBeTruthy();
  });
  it('shows a loading indicator instead of $0.00 while a price may still arrive', () => {
    row(false, true);
    expect(screen.getByRole('img', { name: 'Price loading' })).toBeTruthy();
    expect(screen.queryByText('$0.00')).toBeNull();
  });
  it('says there is no price when none is coming', () => {
    row(false, false);
    expect(screen.getByText('no price')).toBeTruthy();
    expect(screen.queryByRole('img', { name: 'Price loading' })).toBeNull();
  });
});

function tapped(manual: boolean) {
  const asset = new AssetDTO('a1', 'BTC', '1', 'BTC Earnings', 8, AssetType.crypto);
  const h = {
    asset, id: 'a1', code: 'BTC', kind: 'crypto', usd: 90000, priced: true, pending: false,
    source: manual
      ? { key: 'manual', label: 'Manual', mark: 'M', tint: '#999', icon: null }
      : { key: 'binance', label: 'Binance', mark: 'B', tint: '#e0a82e', icon: null },
    manual, color: '#f7931a', sym: 'B', scale: 8, unitUsd: 90000,
  } as unknown as Valued;
  const on = { select: vi.fn(), edit: vi.fn(), del: vi.fn() };
  const { container } = render(<HoldingRow h={h} hidden={false} active onSelect={on.select} onEdit={on.edit} onDelete={on.del} />);
  // the strip under the row, not the hover buttons a wider screen shows
  const el = container.querySelector('.row__more') as HTMLElement;
  return { on, el, strip: within(el) };
}

describe('HoldingRow tapped (its actions, for phones)', () => {
  it('offers Edit and Delete for a holding added by hand', () => {
    const { on, strip } = tapped(true);
    fireEvent.click(strip.getByRole('button', { name: 'Edit' }));
    fireEvent.click(strip.getByRole('button', { name: 'Delete' }));
    expect(on.edit).toHaveBeenCalledTimes(1);
    expect(on.del).toHaveBeenCalledTimes(1);
    expect(on.select).not.toHaveBeenCalled(); // a button does not close the row under it
  });
  it('says where a synced holding comes from', () => {
    const { strip } = tapped(false);
    expect(strip.getByText('Synced from Binance, updates automatically')).toBeTruthy();
    expect(strip.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
  it("marks a synced holding's strip, which a wide screen shows too (it has no buttons to hover)", () => {
    expect(tapped(false).el.classList.contains('row__more--synced')).toBe(true);
    expect(tapped(true).el.classList.contains('row__more--synced')).toBe(false);
  });
});

describe('HoldingRow from the keyboard', () => {
  it('opens its actions with Enter or Space, so they can be reached without a mouse', () => {
    const asset = new AssetDTO('a1', 'EUR', '10', 'Savings', 2, AssetType.fiat);
    const h = {
      asset, id: 'a1', code: 'EUR', kind: 'fiat', usd: 11.5, priced: true, pending: false,
      source: { key: 'manual', label: 'Manual', mark: 'M', tint: '#999', icon: null },
      manual: true, color: '#999', sym: '€', scale: 2, unitUsd: 0,
    } as unknown as Valued;
    const onSelect = vi.fn();
    const { container } = render(<HoldingRow h={h} hidden={false} active={false} onSelect={onSelect} onEdit={vi.fn()} onDelete={vi.fn()} />);
    const row = container.querySelector('.row') as HTMLElement;
    expect(row.tabIndex).toBe(0);
    fireEvent.keyDown(row, { key: 'Enter' });
    fireEvent.keyDown(row, { key: ' ' });
    expect(onSelect).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(screen.getByTitle('Edit'), { key: 'Enter' }); // a button inside acts for itself
    expect(onSelect).toHaveBeenCalledTimes(2);
  });
});

const IDLE = {}; // one status object: a store must hand out the same one while nothing changes

describe('HoldingRow name and buttons', () => {
  function shown(name: string, opts: { manual?: boolean; fullName?: string; refresh?: boolean } = {}) {
    const manual = opts.manual ?? true;
    const asset = new AssetDTO('a1', 'UAH', '10', name, 2, AssetType.fiat);
    const h = {
      asset, id: 'a1', code: 'UAH', kind: 'fiat', usd: 0.25, priced: true, pending: false,
      source: manual
        ? { key: 'manual', label: 'Manual', mark: 'M', tint: '#999', icon: null }
        : { key: 'monobank', label: 'Monobank', mark: 'm', tint: '#999', icon: null },
      manual, color: '#999', sym: '₴', scale: 2, unitUsd: 0.025,
    } as unknown as Valued;
    const refresh = opts.refresh
      ? { store: { current: () => IDLE, subscribe: () => () => undefined }, view: () => ({ spinning: false, tone: 'idle' }), onClick: vi.fn() }
      : undefined;
    const { container } = render(
      <HoldingRow h={h} hidden={false} active={false} onSelect={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()}
        fullName={opts.fullName} refresh={refresh as never} />,
    );
    return container;
  }

  it('shows the name without the currency, which the amount carries, with no tooltip saying it again', () => {
    const c = shown('UAH fop');
    expect(c.querySelector('.row__name')?.textContent).toBe('fop');
    expect(c.querySelectorAll('[title]:not(button)')).toHaveLength(0); // (its Edit and Delete buttons keep theirs)
    expect(c.querySelector('.row__usd')?.textContent).toContain('UAH');
    expect(c.querySelector('.tag')).toBeNull(); // no fiat/crypto label: the icon tells
  });
  it('keeps the ticker out of the part that gives way on a short line: the number ends in "…" first', () => {
    const usd = shown('UAH fop').querySelector('.row__usd') as HTMLElement;
    expect(usd.querySelector('.amt-num')?.textContent).toBe('10');
    expect(usd.querySelector('.amt-code')?.textContent).toBe('UAH');
    expect(usd.querySelector('.amt-num .amt-code')).toBeNull();
  });
  it("shows the currency's full name for a holding named only by its code", () => {
    expect(shown('UAH', { fullName: 'Ukrainian hryvnia' }).querySelector('.row__name')?.textContent).toBe('Ukrainian hryvnia');
  });
  it('puts the buttons in the name column, not by the amounts', () => {
    const c = shown('UAH fop');
    expect(c.querySelector('.row__main .row__actions [title="Edit"]')).toBeTruthy();
    expect(c.querySelector('.row__end .row__actions')).toBeNull();
  });
  it('gives a synced holding no buttons on hover, other than its refresh when it has one', () => {
    expect(shown('UAH fop', { manual: false }).querySelector('.row__actions')).toBeNull();
    const c = shown('UAH fop', { manual: false, refresh: true });
    expect(within(c.querySelector('.row__actions') as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.title))
      .toEqual(['Refresh UAH']);
    expect(c.querySelector('[title^="Synced from"]')).toBeNull(); // no lock that can't be used
  });
});

describe('HoldingRow of a balance read from an address', () => {
  const A = '0x00000000000000000000000000000000000000aa';
  function onAddress(fullName?: string, chainId: number | undefined = 1, code = 'XAUT') {
    const asset = Object.assign(new AssetDTO(`metamask ${code} Ethereum ${A}`, code, '1.05', `${code} Ethereum ${A}`, 8, AssetType.crypto),
      { address: A, addressName: 'main', chainId });
    const h = {
      asset, id: asset.id, code, kind: 'crypto', usd: 3877, priced: true, pending: false,
      source: { key: `address:${A}`, label: 'main', mark: '◇', tint: '#8fa0c2', icon: null },
      manual: false, color: '#999', sym: 'X', scale: 8, unitUsd: 3690,
    } as unknown as Valued;
    const { container } = render(<HoldingRow h={h} hidden={false} active onSelect={vi.fn()} onEdit={vi.fn()} onDelete={vi.fn()} fullName={fullName} />);
    return container;
  }

  it('is named by its coin, not by the network it is on, which is the badge on its icon', () => {
    const el = onAddress('Tether Gold');
    expect(el.querySelector('.row__name')?.textContent).toBe('Tether Gold');
    const badge = el.querySelector('.coin__src') as HTMLElement;
    expect(badge.title).toBe('Ethereum');
    expect(screen.getByRole('img', { name: 'on Ethereum' })).toBe(badge); // (read out by a screen reader)
    expect(badge.querySelector('img')?.getAttribute('src')).toMatch(/asset-icons\/network\/ethereum\.svg$/);
    expect(el.querySelector('.row__synced')?.textContent).toBe('Synced from main on Ethereum, updates automatically');
  });

  it('a network with no mark bundled has its initial', () => {
    const el = onAddress('Tether Gold', 59144);
    const badge = el.querySelector('.coin__src') as HTMLElement;
    expect([badge.title, badge.textContent, badge.getAttribute('aria-label')]).toEqual(['Linea Mainnet', 'L', 'on Linea Mainnet']);
  });

  it('by its code while the coin\'s name isn\'t known; a network not known leaves the source\'s badge', () => {
    const el = onAddress(undefined, 987654321);
    expect(el.querySelector('.row__name')?.textContent).toBe('XAUT');
    const badge = el.querySelector('.coin__src') as HTMLElement;
    // (the source's: its group's header names it, so neither a tooltip nor a name read out)
    expect([badge.title, badge.getAttribute('aria-label')]).toEqual(['', null]);
    expect(el.querySelector('.row__synced')?.textContent).toBe('Synced from main, updates automatically');
  });
});
