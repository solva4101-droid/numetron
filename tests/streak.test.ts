import { describe, expect, it } from 'vitest';
import { computeStreakSummary } from '../src/engine/streak';
import type { SessionRecord } from '../src/types';
import { mulConfig } from './helpers';

function rec(dayOffsetFromBase: number, base = Date.UTC(2026, 11, 17, 10, 0, 0)): SessionRecord {
  const ts = base + dayOffsetFromBase * 24 * 60 * 60 * 1000;
  return {
    id: `s-${ts}`,
    configHash: 'c1',
    config: mulConfig(10),
    timestamp: ts,
    accuracy: 1,
    correctCount: 10,
    totalQuestions: 10,
    medianTimeMs: 1000,
    avgTimeMs: 1000,
    medianThinkingMs: 800,
    totalTimeMs: 10000,
    isPersonalBest: false,
    attempts: [],
  };
}

describe('computeStreakSummary', () => {
  it('menghitung streak beruntun sampai hari ini dan hari aktif unik', () => {
    const now = Date.UTC(2026, 11, 17, 12, 0, 0); // Kamis
    const sessions = [rec(0, now), rec(-1, now), rec(-2, now), rec(-10, now)];
    const s = computeStreakSummary(sessions, now);
    expect(s.currentStreak).toBe(3);
    expect(s.totalActiveDays).toBe(4);
    // minggu Sen-Min yang berisi 2026-12-17: Sen 14..Min 20
    expect(s.week).toEqual([false, true, true, true, false, false, false]);
  });

  it('menganggap streak masih hidup jika hari ini belum latihan tapi kemarin aktif', () => {
    const now = Date.UTC(2026, 11, 17, 12, 0, 0);
    const sessions = [rec(-1, now), rec(-2, now)];
    const s = computeStreakSummary(sessions, now);
    expect(s.currentStreak).toBe(2);
  });

  it('streak nol bila jeda lebih dari sehari', () => {
    const now = Date.UTC(2026, 11, 17, 12, 0, 0);
    const sessions = [rec(-3, now), rec(-4, now)];
    const s = computeStreakSummary(sessions, now);
    expect(s.currentStreak).toBe(0);
    expect(s.totalActiveDays).toBe(2);
  });
});
