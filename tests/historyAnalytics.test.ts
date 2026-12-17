import { describe, expect, it } from 'vitest';
import type { PersonalBest, SessionRecord, WeaknessTagStats } from '../src/types';
import {
  buildTrendSeries,
  computeGlobalSummary,
  groupSessionsByConfig,
  topWeakTags,
} from '../src/engine/historyAnalytics';
import { syntheticRecord } from './helpers';

function session(p: Partial<SessionRecord> & { id: string; timestamp: number }): SessionRecord {
  return {
    ...syntheticRecord(0, p),
    ...p,
    accuracy: p.accuracy ?? 0.8,
    correctCount: p.correctCount ?? 16,
    totalQuestions: p.totalQuestions ?? 20,
  };
}

function tag(p: Partial<WeaknessTagStats> & { tag: string }): WeaknessTagStats {
  return {
    totalAttempts: 5,
    wrongCount: 1,
    outlierCount: 0,
    medianThinkingMs: 1000,
    baselineThinkingMs: 1000,
    recentThinkingMs: [1000],
    weaknessScore: 10,
    updatedAt: 1,
    ...p,
  };
}

describe('historyAnalytics: buildTrendSeries', () => {
  it('mengurutkan terlama → terbaru dan menghitung metrik turunan', () => {
    const sessions = [
      session({ id: 'b', timestamp: 2000, accuracy: 0.9, medianTimeMs: 2500, totalQuestions: 20, totalTimeMs: 80_000, isPersonalBest: true }),
      session({ id: 'a', timestamp: 1000, accuracy: 0.6, medianTimeMs: 4000, totalQuestions: 10, totalTimeMs: 60_000, isDrill: true }),
      session({ id: 'c', timestamp: 1000, accuracy: 0.5, medianTimeMs: 2000, totalQuestions: 10, totalTimeMs: 30_000 }),
    ];
    const series = buildTrendSeries(sessions);
    expect(series.map((p) => p.sessionId)).toEqual(['a', 'c', 'b']); // tie timestamp → id asc
    expect(series[0]).toMatchObject({
      accuracy: 0.6,
      accuracyPct: 60,
      medianTimeMs: 4000,
      speedSeconds: 4,
      speedPerMinute: 10, // 10 soal / 1 menit
      totalQuestions: 10,
      isPersonalBest: false,
      isDrill: true,
    });
    expect(series[1].accuracyPct).toBe(50);
    expect(series[1].speedPerMinute).toBe(20);
    expect(series[2]).toMatchObject({ accuracyPct: 90, speedSeconds: 2.5, isPersonalBest: true, isDrill: false });
    expect(series[2].speedPerMinute).toBe(15); // 20 / (80000/60000) = 15
  });

  it('memfilter per configHash dan menangani totalTimeMs 0', () => {
    const sessions = [
      session({ id: 'x1', configHash: 'cA', timestamp: 1000 }),
      session({ id: 'x2', configHash: 'cB', timestamp: 2000 }),
      session({ id: 'x3', configHash: 'cA', timestamp: 3000, totalTimeMs: 0 }),
    ];
    expect(buildTrendSeries(sessions, 'cA').map((p) => p.sessionId)).toEqual(['x1', 'x3']);
    expect(buildTrendSeries(sessions, 'cA')[1].speedPerMinute).toBe(0);
    expect(buildTrendSeries(sessions, 'tidak-ada')).toEqual([]);
    expect(buildTrendSeries([])).toEqual([]);
  });

  it('tidak memutasi array input', () => {
    const sessions = [session({ id: 'b', timestamp: 2000 }), session({ id: 'a', timestamp: 1000 })];
    const snapshot = sessions.map((s) => s.id);
    buildTrendSeries(sessions);
    expect(sessions.map((s) => s.id)).toEqual(snapshot);
  });
});

describe('historyAnalytics: computeGlobalSummary', () => {
  it('merangkum total sesi, soal, akurasi tertimbang, waktu, drill, PB, config, & rollup', () => {
    const sessions = [
      session({ id: '1', configHash: 'cA', timestamp: 1, correctCount: 18, totalQuestions: 20, totalTimeMs: 60_000, isPersonalBest: true }),
      session({ id: '2', configHash: 'cA', timestamp: 2, correctCount: 5, totalQuestions: 10, totalTimeMs: 30_000, isDrill: true }),
      session({ id: '3', configHash: 'cB', timestamp: 3, correctCount: 10, totalQuestions: 10, totalTimeMs: 25_000, isRolledUp: true, attempts: [] }),
      session({ id: '4', configHash: 'cC', timestamp: 4, correctCount: 4, totalQuestions: 5, totalTimeMs: 12_000, isPersonalBest: true, isDrill: true }),
    ];
    const summary = computeGlobalSummary(sessions);
    expect(summary.totalSessions).toBe(4);
    expect(summary.totalQuestions).toBe(45);
    expect(summary.totalCorrect).toBe(37);
    expect(summary.overallAccuracy).toBeCloseTo(37 / 45, 10);
    expect(summary.totalPracticeMs).toBe(127_000);
    expect(summary.drillSessions).toBe(2);
    expect(summary.pbSessions).toBe(2);
    expect(summary.activeConfigs).toBe(3);
    expect(summary.detailedSessions).toBe(3);
    expect(summary.rolledUpSessions).toBe(1);
  });

  it('array kosong menghasilkan ringkasan nol yang aman', () => {
    expect(computeGlobalSummary([])).toEqual({
      totalSessions: 0,
      totalQuestions: 0,
      totalCorrect: 0,
      overallAccuracy: 0,
      totalPracticeMs: 0,
      drillSessions: 0,
      pbSessions: 0,
      activeConfigs: 0,
      detailedSessions: 0,
      rolledUpSessions: 0,
    });
  });
});

describe('historyAnalytics: groupSessionsByConfig', () => {
  const bestA: PersonalBest = {
    configHash: 'cA',
    bestAccuracy: 0.9,
    bestMedianTimeMs: 1800,
    achievedAt: 500,
    sessionId: 'a1',
  };

  it('mengelompokkan per configHash, mengurutkan grup & sesi, memilih label non-drill', () => {
    const drillConfigSource = session({
      id: 'a2',
      configHash: 'cA',
      timestamp: 400,
      config: { ...syntheticRecord(0).config, configHash: 'cA', label: 'Perkuat: Faktor 7', isWeaknessDrill: true },
      isDrill: true,
    });
    const sessions = [
      session({ id: 'a1', configHash: 'cA', timestamp: 300, config: { ...syntheticRecord(0).config, configHash: 'cA', label: 'Perkalian Dasar' } }),
      drillConfigSource,
      session({ id: 'b1', configHash: 'cB', timestamp: 500, config: { ...syntheticRecord(0).config, configHash: 'cB', label: 'Kuadrat 1–20' } }),
      session({ id: 'a3', configHash: 'cA', timestamp: 200, config: { ...syntheticRecord(0).config, configHash: 'cA', label: 'Perkalian Dasar' } }),
    ];
    const groups = groupSessionsByConfig(sessions, { cA: bestA });
    expect(groups.map((g) => g.configHash)).toEqual(['cB', 'cA']);

    const gA = groups[1];
    expect(gA.label).toBe('Perkalian Dasar');
    expect(gA.config.isWeaknessDrill).toBeUndefined();
    expect(gA.sessions.map((s) => s.id)).toEqual(['a2', 'a1', 'a3']);
    expect(gA.lastAt).toBe(400);
    expect(gA.best).toBe(bestA);
    expect(gA.drillCount).toBe(1);

    const gB = groups[0];
    expect(gB.label).toBe('Kuadrat 1–20');
    expect(gB.best).toBeNull();
    expect(gB.drillCount).toBe(0);
  });

  it('grup yang hanya berisi sesi drill memakai label drill & array kosong aman', () => {
    const drillOnly = session({
      id: 'd1',
      configHash: 'cD',
      timestamp: 900,
      config: { ...syntheticRecord(0).config, configHash: 'cD', label: 'Perkuat: Faktor 3', isWeaknessDrill: true },
      isDrill: true,
    });
    const groups = groupSessionsByConfig([drillOnly], {});
    expect(groups).toHaveLength(1);
    expect(groups[0].label).toBe('Perkuat: Faktor 3');
    expect(groups[0].drillCount).toBe(1);
    expect(groups[0].sessions).toHaveLength(1);
    expect(groupSessionsByConfig([], {})).toEqual([]);
  });
});

describe('historyAnalytics: topWeakTags', () => {
  it('mengambil pola berskor > 0, terurut menurun, dan menghormati limit', () => {
    const stats = [
      tag({ tag: 'op:add', weaknessScore: 20 }),
      tag({ tag: 'factor:7', weaknessScore: 55 }),
      tag({ tag: 'op:mul', weaknessScore: 0 }),
      tag({ tag: 'square:11-20', weaknessScore: 35 }),
      tag({ tag: 'factor:3', weaknessScore: 5 }),
      tag({ tag: 'pow:e2', weaknessScore: 45 }),
    ];
    expect(topWeakTags(stats, 3).map((s) => s.tag)).toEqual(['factor:7', 'pow:e2', 'square:11-20']);
    expect(topWeakTags(stats, 10).map((s) => s.tag)).toEqual([
      'factor:7',
      'pow:e2',
      'square:11-20',
      'op:add',
      'factor:3',
    ]);
    expect(topWeakTags(stats, 5).every((s) => s.weaknessScore > 0)).toBe(true);
    expect(topWeakTags([], 5)).toEqual([]);
    expect(topWeakTags([tag({ tag: 'op:mul', weaknessScore: 0 })], 5)).toEqual([]);
  });
});
