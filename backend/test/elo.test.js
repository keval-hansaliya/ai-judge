import { describe, it, expect } from 'vitest';
import { calculateElo } from '../src/services/elo.service.js';

describe('calculateElo', () => {
  it('moves equal ratings by K/2 on a decisive result', () => {
    expect(calculateElo(1000, 1000, 'A')).toEqual({ newRatingA: 1016, newRatingB: 984 });
    expect(calculateElo(1000, 1000, 'B')).toEqual({ newRatingA: 984, newRatingB: 1016 });
  });

  it('leaves equal ratings unchanged on a tie', () => {
    expect(calculateElo(1000, 1000, 'TIE')).toEqual({ newRatingA: 1000, newRatingB: 1000 });
  });

  it('rewards an upset more than an expected win', () => {
    const upset = calculateElo(900, 1100, 'A').newRatingA - 900;
    const expected = calculateElo(1100, 900, 'A').newRatingA - 1100;
    expect(upset).toBeGreaterThan(expected);
  });

  it('is roughly zero-sum', () => {
    const { newRatingA, newRatingB } = calculateElo(1234, 987, 'B');
    expect(Math.abs(newRatingA + newRatingB - (1234 + 987))).toBeLessThanOrEqual(1);
  });
});
