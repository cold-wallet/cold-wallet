import { axisLabels, drawnPoints, leastShown, pointTime, timeTicks, valueTicks } from './historyAxis';
import { usdMoney } from '../../ui/money';
import { compactSum } from '../../history/totalChange';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;
// (in the device's time, as the axis is)
const at = (y: number, m: number, d: number, h = 0) => new Date(y, m, d, h).getTime();

describe('the time axis', () => {
  it('says hours over a day, the day at midnight', () => {
    const ticks = timeTicks(at(2026, 11, 9, 13), at(2026, 11, 10, 13), 6);
    expect(ticks.map((t) => t.label)).toEqual(['18:00', '10 Dec', '06:00', '12:00']);
  });

  it('says days over a month, from Mondays where a step is a week', () => {
    expect(timeTicks(at(2026, 10, 10), at(2026, 11, 10), 6).map((t) => t.label)).toEqual(['16 Nov', '23 Nov', '30 Nov', '7 Dec']);
    expect(timeTicks(at(2026, 11, 1), at(2026, 11, 8), 8).map((t) => t.label)).toEqual(
      ['1 Dec', '2 Dec', '3 Dec', '4 Dec', '5 Dec', '6 Dec', '7 Dec', '8 Dec']);
  });

  it('says months over a year, January as its year', () => {
    expect(timeTicks(at(2026, 0, 10), at(2026, 11, 10), 5).map((t) => t.label)).toEqual(['Apr', 'Jul', 'Oct']);
    expect(timeTicks(at(2025, 9, 10), at(2026, 3, 10), 6).map((t) => t.label)).toEqual(['Nov', 'Dec', '2026', 'Feb', 'Mar', 'Apr']);
  });

  it('says years over years', () => {
    expect(timeTicks(at(2019, 5, 1), at(2026, 11, 10), 5).map((t) => t.label)).toEqual(['2020', '2022', '2024', '2026']);
  });

  it('is empty without a span', () => {
    expect(timeTicks(5, 5, 4)).toEqual([]);
  });
});

describe('a point\'s time', () => {
  it('has its hour in the last month, the day alone before', () => {
    const now = at(2026, 11, 10, 12);
    expect(pointTime(at(2026, 11, 9, 14), now)).toBe('9 Dec 2026, 14:00');
    expect(pointTime(at(2026, 5, 9, 14), now)).toBe('9 Jun 2026');
  });
});

describe('the value axis', () => {
  it('has round steps covering the range', () => {
    expect(valueTicks(0, 47_000)).toEqual([0, 20_000, 40_000, 60_000]);
    expect(valueTicks(21_300, 46_800)).toEqual([20_000, 30_000, 40_000, 50_000]);
    expect(valueTicks(0, 1)).toEqual([0, 0.25, 0.5, 0.75, 1]);
  });

  it('opens a flat range around it', () => {
    const t = valueTicks(100, 100);
    expect(t[0]).toBeLessThanOrEqual(99);
    expect(t[t.length - 1]).toBeGreaterThanOrEqual(101);
    expect(valueTicks(0, 0).length).toBeGreaterThan(1);
  });
});

describe('the points drawn', () => {
  it('are a few per stretch of pixels, the first and the last always', () => {
    const times = Array.from({ length: 10_000 }, (_, i) => i * HOUR);
    const kept = drawnPoints(times, times.map((_, i) => Math.sin(i * 7)), 200);
    expect(kept[0]).toBe(0);
    expect(kept[kept.length - 1]).toBe(9999);
    expect(kept.length).toBeLessThanOrEqual(402);
    expect(kept).toEqual([...new Set(kept)].sort((a, b) => a - b));
    expect(drawnPoints([0, DAY], [1, 2], 200)).toEqual([0, 1]);
  });

  it('keep a point right before another one: the line goes through it, not past it', () => {
    // (the last two points and now within two pixels, the total fallen between them)
    const times = [0, 50, 99.2, 99.6, 100].map((t) => t * HOUR);
    expect(drawnPoints(times, [300, 250, 240, 100, 90], 200)).toEqual([0, 1, 2, 3, 4]);
  });

  it('leave none out beside the line: each is between the lowest and the highest drawn in its stretch', () => {
    const times = Array.from({ length: 3000 }, (_, i) => i * HOUR);
    const values = times.map((_, i) => Math.sin(i * 7) * 100 + (i % 97 === 0 ? 500 : 0));
    const kept = drawnPoints(times, values, 200);
    const stretch = (i: number) => Math.floor(i / 2999 * 100);
    for (let i = 1; i < 2999; i++) {
      const drawn = kept.filter((k) => k > 0 && k < 2999 && stretch(k) === stretch(i)).map((k) => values[k]);
      expect(values[i]).toBeGreaterThanOrEqual(Math.min(...drawn));
      expect(values[i]).toBeLessThanOrEqual(Math.max(...drawn));
    }
  });
});

describe('the value axis', () => {
  // as the dashboard says them: shortened from $1,000
  const fmt = (v: number, short?: boolean) => (short ? compactSum(usdMoney.fmt(v, { cents: false }), 1000) : usdMoney.fmt(v));

  it('says sums shortened where they differ so', () => {
    expect(axisLabels([60_000, 65_000, 70_000], fmt)).toEqual(['$60K', '$65K', '$70K']);
  });

  it('says them in full where shortened they would be alike: a history that moved by a few dollars', () => {
    expect(axisLabels(valueTicks(66_791, 66_808), fmt)).toEqual(['$66,790', '$66,795', '$66,800', '$66,805', '$66,810']);
    // with the cents where the steps need them
    expect(axisLabels([66_795, 66_797.5, 66_800], fmt)).toEqual(['$66,795.00', '$66,797.50', '$66,800.00']);
  });

  it('says them in full where shortened one would say another sum: $66,250 is not "$66.3K"', () => {
    expect(axisLabels(valueTicks(66_000, 66_950), fmt)).toEqual(['$66,000', '$66,250', '$66,500', '$66,750', '$67,000']);
    expect(axisLabels(valueTicks(1_200_000, 1_950_000), fmt)).toEqual(['$1.2M', '$1.4M', '$1.6M', '$1.8M', '$2M']);
  });

  it('has no lines nearer than a sum is shown in: a stablecoin that moved in its fifth decimal', () => {
    const lo = 500 * 1.000123, hi = 500 * 1.000124;
    const ticks = valueTicks(lo, hi, 4, leastShown(fmt(hi)));
    expect(axisLabels(ticks, fmt)).toEqual(['$500.06', '$500.07']);
    // each a whole number of cents: not 2.5 of them
    expect(valueTicks(500, 500.09, 4, 0.01).map((v) => Math.round(v * 100))).toEqual([50000, 50005, 50010]);
  });

  it('knows the smallest step a sum is shown in from how it is said', () => {
    expect([leastShown('$500.06'), leastShown('¥66,796'), leastShown('₿0.12345678'), leastShown('-€1,000.5')]).toEqual([0.01, 1, 1e-8, 0.1]);
  });
});
