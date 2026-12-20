import { describe, expect, it } from 'vitest';
import {
  formatClock,
  formatDistance,
  formatGameDate,
  formatMass,
  formatMissionTime,
  formatPercent,
  formatSpeed,
} from './format';

describe('readout formatting', () => {
  it('formats distances with a sensible unit and precision', () => {
    expect(formatDistance(0)).toBe('0.0 m');
    expect(formatDistance(12.44)).toBe('12.4 m');
    expect(formatDistance(850.6)).toBe('851 m');
    expect(formatDistance(12_345)).toBe('12.35 km');
    expect(formatDistance(1_234_560)).toBe('1,234.6 km');
    expect(formatDistance(11_500_000)).toBe('11,500 km');
    expect(formatDistance(-42)).toBe('-42.0 m');
    expect(formatDistance(4e15)).toBe('0.42 ly');
    expect(formatDistance(9.4607e13)).toBe('0.01 ly');
    expect(formatDistance(9e13)).toBe('90,000,000,000 km');
    expect(formatDistance(9.4607e16 * 2)).toBe('20.0 ly');
  });

  it('formats speeds, never showing a negative zero', () => {
    expect(formatSpeed(0)).toBe('0.0 m/s');
    expect(formatSpeed(-0.01)).toBe('0.0 m/s');
    expect(formatSpeed(186.24)).toBe('186.2 m/s');
    expect(formatSpeed(-12.5)).toBe('-12.5 m/s');
    expect(formatSpeed(2362.4)).toBe('2,362 m/s');
  });

  it('formats masses and percentages', () => {
    expect(formatMass(845.3)).toBe('845 kg');
    expect(formatMass(25_022.9)).toBe('25.02 t');
    expect(formatPercent(0.694)).toBe('69%');
    expect(formatPercent(1)).toBe('100%');
  });

  it('formats clocks and mission time', () => {
    expect(formatClock(0)).toBe('00:00:00');
    expect(formatClock(83.9)).toBe('00:01:23');
    expect(formatClock(450_007)).toBe('125:00:07');
    expect(formatClock(7_084_800)).toBe('328d 00:00:00');
    expect(formatClock(7_084_800 + 3_661)).toBe('328d 01:01:01');
    expect(formatClock(464 * 21_600 - 1)).toBe('463d 05:59:59');
    expect(formatClock(464 * 21_600)).toBe('1 y 0 d');
    expect(formatClock((12 * 464 + 140) * 21_600 + 999)).toBe('12 y 140 d');
    expect(formatMissionTime(null)).toBe('T− --:--:--');
    expect(formatMissionTime(61)).toBe('T+ 00:01:01');
  });

  it('formats the game date with a six-hour day starting at day 1', () => {
    expect(formatGameDate(0, 21_600)).toBe('Day 1  00:00:00');
    expect(formatGameDate(21_599, 21_600)).toBe('Day 1  05:59:59');
    expect(formatGameDate(21_600, 21_600)).toBe('Day 2  00:00:00');
    expect(formatGameDate(21_600 * 1500 + 3661, 21_600)).toBe('Day 1,501  01:01:01');
  });
});

import { testCatalog } from '../sim/testing/catalog';
import { GAME_DAY_S } from './format';

describe('the game day', () => {
  it('is the home world’s turn, as the date counts it', () => {
    const home = testCatalog().bodies['cradle']!;
    expect(GAME_DAY_S).toBe(home.rotationPeriodS);
  });
});

describe('formatSpan (the crew age)', () => {
  it('shows the two largest units, in game days (6 h) and years (464 days)', async () => {
    const { formatSpan, GAME_YEAR_DAYS } = await import('./format');
    expect(formatSpan(5)).toBe('5 s');
    expect(formatSpan(12 * 60 + 5)).toBe('12 min 5 s');
    expect(formatSpan(3 * 3600 + 12 * 60)).toBe('3 h 12 min');
    expect(formatSpan(41 * GAME_DAY_S + 3 * 3600)).toBe('41 d 3 h');
    expect(formatSpan((2 * GAME_YEAR_DAYS + 41) * GAME_DAY_S)).toBe('2 y 41 d');
    expect(formatSpan(-3)).toBe('0 s');
  });
});
