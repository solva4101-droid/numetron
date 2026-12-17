import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { parseBackup } from '../src/db/backup';
import { getSettings, importBackup, renameSession, saveSessionResult, deleteSessions, loadSnapshot, saveSettings } from '../src/db/repo';
import { NumetronDatabase } from '../src/db/db';
import { buildRun } from './helpers';
import { analyzeSession } from '../src/engine/weaknessAnalyzer';
import { checkPersonalBest } from '../src/engine/statsCalculator';
import { DEFAULT_ARENA_LAYOUT } from '../src/types';
import { extendTimeBuffer, generateSession } from '../src/engine/questionGenerator';
import { makeConfig } from '../src/engine/config';
import { mulberry32 } from '../src/engine/rng';
import { resolveApkUrl } from '../src/engine/updateManager';

function makeDb() {
  return new NumetronDatabase(`test-${Date.now()}-${Math.random()}`);
}

describe('audit pass3: backup hardening', () => {
  it('membatasi jumlah sesi besar dan menjaga nilai angka tetap aman', () => {
    const huge = {
      app: 'numetron',
      schemaVersion: 1,
      sessions: Array.from({ length: 6000 }, (_, i) => ({ id: 's' + i, configHash: 'h', timestamp: i, attempts: [] })),
      tagStats: [{ tag: 'op:mul', totalAttempts: 0, wrongCount: 999999, outlierCount: 5, medianThinkingMs: Infinity, recentThinkingMs: [-1, Infinity, 5], weaknessScore: 999, updatedAt: -1 }],
      personalBests: [],
      mulCells: [],
    };
    const parsed = parseBackup(huge);
    expect(parsed.sessions.length).toBe(5000);
    expect(parsed.tagStats[0].wrongCount).toBe(0);
    expect(parsed.tagStats[0].outlierCount).toBe(0);
    expect(parsed.tagStats[0].weaknessScore).toBe(100);
    expect(parsed.tagStats[0].recentThinkingMs).toEqual([5]);
  });

  it('mempertahankan customName sesi saat import dan membersihkan kontrol karakter', () => {
    const raw = {
      app: 'numetron',
      schemaVersion: 1,
      sessions: [{ id: 'a1', configHash: 'h1', timestamp: 1000, customName: '  Latihan\tPagi  ', config: { label: 'Sesi' }, attempts: [] }],
      tagStats: [],
      personalBests: [],
      mulCells: [],
    };
    const parsed = parseBackup(raw);
    expect(parsed.sessions[0].customName).toBe('Latihan Pagi');

    const db = makeDb();
    return importBackup(raw, db).then(async () => {
      const snap = await loadSnapshot(db);
      expect(snap.sessions[0].customName).toBe('Latihan Pagi');
      await db.delete();
    });
  });
});

describe('audit pass3: default arena layout', () => {
  it('default layout baru adalah atas dan ekstra besar', async () => {
    const db = makeDb();
    const settings = await getSettings(db);
    expect(settings.arenaLayouts[1]).toEqual(DEFAULT_ARENA_LAYOUT);
    expect(settings.arenaLayouts[1]).toEqual({ submitPosition: 'top', keypadSize: 'xl' });
    await db.delete();
  });
});

describe('audit pass3: delete/rename consistency', () => {
  it('rename kosong menjadi undefined dan delete semua sesi membersihkan turunan', async () => {
    const db = makeDb();
    const run = buildRun({ count: 5, seed: 2, finishedAt: 2000 });
    const analysis = analyzeSession(run, [], 2000);
    const pb = checkPersonalBest({ accuracy: analysis.metrics.accuracy, medianTimeMs: analysis.metrics.medianTimeMs }, null, run.config.configHash, { sessionId: 's2', achievedAt: 2000 });
    await saveSessionResult({ run, analysis, pb, id: 's2', timestamp: 2000 }, db);

    await renameSession('s2', '   ', db);
    const renamed = await db.sessions.get('s2');
    expect(renamed?.customName).toBeUndefined();

    const snap = await deleteSessions(['s2'], db);
    expect(snap.sessions).toHaveLength(0);
    expect(Object.keys(snap.bests)).toHaveLength(0);
    expect(snap.tagStats).toHaveLength(0);
    expect(snap.mulCells).toHaveLength(0);
    await db.delete();
  });
});


describe('audit pass3: update URL hardening', () => {
  it('menolak URL APK non-HTTPS', () => {
    expect(resolveApkUrl('http://example.com/latest.json')).toBe('');
    expect(resolveApkUrl('https://github.com/a/b/releases/latest/download/latest.json')).toContain('https://');
  });
});


describe('audit pass3: generator/time buffer edge cases', () => {
  it('pick satu angka tidak macet dan tetap menghasilkan buffer mode waktu', () => {
    const cfg = makeConfig({
      label: 'Fokus 7',
      operations: ['mul'],
      numberMode: 'pick',
      pickedNumbers: { mulLeft: [7], mulRight: [7] },
      gameMode: 'time',
      durationSeconds: 60,
      totalQuestions: 999,
    });
    const initial = generateSession(cfg, mulberry32(1), 30);
    expect(initial.length).toBe(30);
    const extraQs = extendTimeBuffer(cfg, initial, 20, mulberry32(2));
    expect(extraQs.length).toBe(20);
    expect(extraQs.every((q) => q.text === '7 × 7')).toBe(true);
  });

  it('rename sesi memotong nama sangat panjang dan menolak spasi saja', async () => {
    const db = makeDb();
    const run = buildRun({ count: 3, seed: 3, finishedAt: 3000 });
    const analysis = analyzeSession(run, [], 3000);
    const pb = checkPersonalBest({ accuracy: analysis.metrics.accuracy, medianTimeMs: analysis.metrics.medianTimeMs }, null, run.config.configHash, { sessionId: 's3', achievedAt: 3000 });
    await saveSessionResult({ run, analysis, pb, id: 's3', timestamp: 3000 }, db);
    await renameSession('s3', '   ', db);
    expect((await db.sessions.get('s3'))?.customName).toBeUndefined();
    await renameSession('s3', 'X'.repeat(200), db);
    const name = (await db.sessions.get('s3'))?.customName ?? '';
    expect(name.length).toBeLessThanOrEqual(40);
    await db.delete();
  });
});
