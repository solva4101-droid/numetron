import { describe, expect, it } from 'vitest';
import { formatClock, formatPercent, formatSeconds } from '../src/lib/format';

describe('format helpers', () => {
  it('aman untuk NaN/Infinity/negatif', () => {
    expect(formatSeconds(NaN)).toBe('0,0');
    expect(formatSeconds(Infinity)).toBe('0,0');
    expect(formatSeconds(-100)).toBe('0,0');
    expect(formatPercent(NaN)).toBe('0%');
    expect(formatPercent(2)).toBe('100%');
    expect(formatClock(NaN)).toBe('00:00');
    expect(formatClock(-1)).toBe('00:00');
  });
});
