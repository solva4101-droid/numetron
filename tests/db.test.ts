import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DETAILED_SESSION_LIMIT, NumetronDatabase } from '../src/db/db';
import {
  clearAllData,
  exportBackup,
  getPersonalBests,
  getSessionsByConfig,
  getSettings,
  getStorageInfo,
  getAllSessions,
  importBackup,
  loadSnapshot,
  manualRollup,
  saveSessionResult,
  saveSettings,
} from '../src/db/repo';
import { buildRun, simulateAnalysis, syntheticRecord, type SimState } from './helpers';

let db: NumetronDatabase;
let counter = 0;

beforeEach(() => {
  counter += 1;
  db = new NumetronDatabase(`numetron-db-test-${Date.now()}-${counter}`);
});

afterEach(async () => {
  await db.delete();
});

// ---------------------------------------------------------------------------
// saveSessionResult
// ---------------------------------------------------------------------------
describe('repo: saveSessionResult', () => {
  it('sesi pertama: menulis record, tagStats, PB, sel heatmap, & snapshot', async () => {
    const run = buildRun({ finishedAt: 10_000_000 });
    const state: SimState = { tagStats: [], bests: {} };
    const { analysis, pb, id } = simulateAnalysis(run, state);
    const outcome = await saveSessionResult(
      { run, analysis, pb, id, timestamp: run.finishedAt },
      db,
    );

    expect(outcome.record.id).toBe(id);
    expect(outcome.record.isPersonalBest).toBe(true);
    expect(outcome.record.attempts).toHaveLength(5);
    expect(outcome.rollup.updates).toHaveLength(0);

    const snap = outcome.snapshot;
    expect(snap.sessions).toHaveLength(1);
    expect(snap.sessions[0].id).toBe(id);
    expect(snap.bests[run.config.configHash]).toEqual(pb.best);

    const mul = snap.tagStats.find((s) => s.tag === 'op:mul')!;
    expect(mul.totalAttempts).toBe(5);
    expect(snap.tagStats.length).toBe(analysis.updatedTagStats.length);

    expect(snap.mulCells.length).toBeGreaterThan(0);
    for (const cell of snap.mulCells) {
      expect(cell.a).toBeGreaterThanOrEqual(1);
      expect(cell.b).toBeLessThanOrEqual(10);
      expect(cell.a).toBeLessThanOrEqual(cell.b);
      expect(cell.key).toBe(`${cell.a}x${cell.b}`);
    }
    expect(snap.mulCells.reduce((sum, c) => sum + c.totalAttempts, 0)).toBe(5);

    // Data benar-benar tersimpan di tabel.
    expect(await db.sessions.count()).toBe(1);
    expect(await db.tagStats.count()).toBe(snap.tagStats.length);
    expect(await db.personalBests.count()).toBe(1);
  });

  it('sesi kedua: mengakumulasi tagStats lintas sesi & memperbarui PB', async () => {
    let state: SimState = { tagStats: [], bests: {} };
    const run1 = buildRun({ finishedAt: 10_000_000, baseThinkingMs: 2000, wrongEvery: 4, seed: 1 });
    const s1 = simulateAnalysis(run1, state);
    const out1 = await saveSessionResult({ run: run1, analysis: s1.analysis, pb: s1.pb, id: s1.id }, db);
    expect(out1.record.isPersonalBest).toBe(true);
    state = s1.nextState;

    const run2 = buildRun({ finishedAt: 10_010_000, baseThinkingMs: 800, wrongEvery: 0, seed: 2 });
    const s2 = simulateAnalysis(run2, state);
    const out2 = await saveSessionResult({ run: run2, analysis: s2.analysis, pb: s2.pb, id: s2.id }, db);

    expect(out2.snapshot.sessions).toHaveLength(2);
    expect(out2.snapshot.sessions[0].id).toBe(s2.id); // terbaru lebih dulu
    expect(out2.snapshot.sessions[1].id).toBe(s1.id);

    const mul = out2.snapshot.tagStats.find((s) => s.tag === 'op:mul')!;
    expect(mul.totalAttempts).toBe(10);
    expect(mul.updatedAt).toBe(run2.finishedAt);

    const best = out2.snapshot.bests[run2.config.configHash];
    expect(best).toEqual(s2.pb.best);
    expect(best.bestAccuracy).toBe(1);
    expect(best.achievedAt).toBe(run2.finishedAt);
    expect(best.sessionId).toBe(s2.id);
    expect(best.bestMedianTimeMs).toBe(out2.record.medianTimeMs);
    expect(s2.pb.isPersonalBest).toBe(true);

    // Kedua sesi memakai configHash yang sama.
    expect(run1.config.configHash).toBe(run2.config.configHash);
    expect(await getSessionsByConfig(run2.config.configHash, db)).toHaveLength(2);
  });

  it('auto-rollup saat menyimpan: 101 sesi lama + 1 baru → 2 tertua diringkas', async () => {
    const old = Array.from({ length: 101 }, (_, i) =>
      syntheticRecord(i, { timestamp: 1_000_000 + i * 1000 }),
    );
    await db.sessions.bulkPut(old);

    const run = buildRun({ finishedAt: 9_000_000, seed: 5 });
    const state: SimState = { tagStats: [], bests: {} };
    const s = simulateAnalysis(run, state);
    const outcome = await saveSessionResult({ run, analysis: s.analysis, pb: s.pb, id: s.id }, db);

    expect(outcome.rollup.updates).toHaveLength(2);
    expect(outcome.snapshot.sessions).toHaveLength(102);

    const all = await db.sessions.toArray();
    expect(all).toHaveLength(102);
    const rolled = all.filter((x) => x.isRolledUp);
    expect(rolled).toHaveLength(2);
    expect(rolled.map((x) => x.id).sort()).toEqual([old[0].id, old[1].id].sort());
    for (const r of rolled) {
      expect(r.attempts).toEqual([]);
      expect(r.accuracy).toBe(0.8);
      expect(r.medianTimeMs).toBe(1800);
      expect(r.totalTimeMs).toBe(40_000);
      expect(r.configHash).toBe('csynthetic1');
    }
    const detailed = all.filter((x) => !x.isRolledUp);
    expect(detailed).toHaveLength(100);
    expect(detailed.every((x) => x.attempts.length > 0)).toBe(true);
    expect(outcome.snapshot.sessions.filter((x) => x.isRolledUp)).toHaveLength(2);
    expect(DETAILED_SESSION_LIMIT).toBe(100);
  });
});

// ---------------------------------------------------------------------------
// manualRollup, settings, clear
// ---------------------------------------------------------------------------
describe('repo: manualRollup, settings, clearAllData', () => {
  it('manualRollup menyisakan 100 sesi terbaru berdetail penuh & idempoten', async () => {
    await db.sessions.bulkPut(Array.from({ length: 103 }, (_, i) => syntheticRecord(i)));
    const plan = await manualRollup(db);
    expect(plan.updates).toHaveLength(3);
    expect(plan.detailedTotal).toBe(100);
    expect(plan.rolledUpTotal).toBe(3);
    const second = await manualRollup(db);
    expect(second.updates).toEqual([]);
    // keepDetailed kustom
    const custom = await manualRollup(db, 10);
    expect(custom.updates).toHaveLength(90);
    expect(custom.detailedTotal).toBe(10);
  });

  it('pengaturan default, simpan sebagian, dan kembali default setelah clearAllData', async () => {
    expect(await getSettings(db)).toEqual({
      theme: 'system',
      hapticsEnabled: true,
      soundEnabled: true,
      autoUpdateCheck: true,
      arenaLayoutSlot: 1,
      arenaLayouts: {
        1: { submitPosition: 'top', keypadSize: 'xl' },
        2: { submitPosition: 'top', keypadSize: 'xl' },
      },
    });
    const saved = await saveSettings({ hapticsEnabled: false, theme: 'dark' }, db);
    expect(saved).toMatchObject({ hapticsEnabled: false, theme: 'dark', autoUpdateCheck: true });
    expect(await getSettings(db)).toMatchObject({ hapticsEnabled: false, theme: 'dark' });

    await db.sessions.bulkPut([syntheticRecord(1)]);
    await clearAllData(db);
    const snap = await loadSnapshot(db);
    expect(snap.sessions).toEqual([]);
    expect(snap.tagStats).toEqual([]);
    expect(snap.bests).toEqual({});
    expect(snap.mulCells).toEqual([]);
    expect((await getSettings(db)).hapticsEnabled).toBe(true);
    expect((await getSettings(db)).theme).toBe('system');
  });
});

// ---------------------------------------------------------------------------
// Export / Import
// ---------------------------------------------------------------------------
describe('repo: exportBackup & importBackup', () => {
  async function seedTwoSessions(): Promise<{ state: SimState; lastId: string }> {
    let state: SimState = { tagStats: [], bests: {} };
    const run1 = buildRun({ finishedAt: 10_000_000, baseThinkingMs: 1800, wrongEvery: 5, seed: 11 });
    const s1 = simulateAnalysis(run1, state);
    await saveSessionResult({ run: run1, analysis: s1.analysis, pb: s1.pb, id: s1.id }, db);
    state = s1.nextState;

    const run2 = buildRun({ finishedAt: 10_020_000, baseThinkingMs: 900, wrongEvery: 0, seed: 12 });
    const s2 = simulateAnalysis(run2, state);
    await saveSessionResult({ run: run2, analysis: s2.analysis, pb: s2.pb, id: s2.id }, db);
    state = s2.nextState;
    return { state, lastId: s2.id };
  }

  it('roundtrip: ekspor → hapus semua → impor memulihkan sesi, tagStats, PB, heatmap, settings', async () => {
    const { lastId } = await seedTwoSessions();
    await saveSettings({ hapticsEnabled: false, theme: 'dark' }, db);

    const backup = await exportBackup(db, 1_234_567);
    expect(backup.app).toBe('numetron');
    expect(backup.schemaVersion).toBe(1);
    expect(backup.exportedAt).toBe(1_234_567);
    expect(backup.sessions).toHaveLength(2);
    expect(backup.sessions[0].id).toBe(lastId);
    expect(backup.tagStats.length).toBeGreaterThan(0);
    expect(backup.personalBests).toHaveLength(1);
    expect(backup.mulCells.length).toBeGreaterThan(0);
    expect(backup.settings).toMatchObject({ hapticsEnabled: false, theme: 'dark' });

    const json = JSON.stringify(backup);
    const before = await loadSnapshot(db);
    const beforeSettings = await getSettings(db);

    await clearAllData(db);
    expect((await loadSnapshot(db)).sessions).toHaveLength(0);
    expect((await getSettings(db)).hapticsEnabled).toBe(true);

    const summary = await importBackup(json, db);
    expect(summary.sessions).toBe(2);
    expect(summary.tagStats).toBe(backup.tagStats.length);
    expect(summary.personalBests).toBe(1);
    expect(summary.mulCells).toBe(backup.mulCells.length);
    expect(summary.rolledUp).toBe(0);

    const after = await loadSnapshot(db);
    expect(after.sessions.map((s) => s.id)).toEqual(before.sessions.map((s) => s.id));
    expect(after.sessions[0].attempts).toHaveLength(5);
    expect(after.tagStats).toHaveLength(before.tagStats.length);
    expect(after.bests).toEqual(before.bests);
    expect(after.mulCells).toHaveLength(before.mulCells.length);
    expect(await getSettings(db)).toEqual(beforeSettings);
    expect(await getPersonalBests(db)).toEqual(before.bests);
    expect((await getAllSessions(db)).map((s) => s.id)).toEqual(before.sessions.map((s) => s.id));
  });

  it('impor mengganti data yang ada dan menerapkan auto-rollup pada file besar', async () => {
    await db.sessions.bulkPut([syntheticRecord(500, { id: 's_existing' })]);
    const sessions = Array.from({ length: 104 }, (_, i) =>
      syntheticRecord(i, { timestamp: 5_000_000 + i * 1000 }),
    );
    const backup = {
      app: 'numetron',
      schemaVersion: 1,
      exportedAt: 1,
      sessions,
      tagStats: [],
      personalBests: [],
      mulCells: [],
    };
    const summary = await importBackup(backup, db);
    expect(summary.sessions).toBe(104);
    expect(summary.rolledUp).toBe(4);

    const snap = await loadSnapshot(db);
    expect(snap.sessions).toHaveLength(104);
    expect(snap.sessions.some((s) => s.id === 's_existing')).toBe(false);
    expect(snap.sessions.filter((s) => s.isRolledUp)).toHaveLength(4);
    const rolled = snap.sessions.filter((s) => s.isRolledUp);
    expect(rolled.map((s) => s.id).sort()).toEqual(
      sessions
        .slice(0, 4)
        .map((s) => s.id)
        .sort(),
    );
  });

  it('file tidak valid ditolak tanpa menghapus data yang sudah ada', async () => {
    await db.sessions.bulkPut([syntheticRecord(1, { id: 's_keep' })]);
    await expect(importBackup('{rusak', db)).rejects.toThrow('File cadangan tidak bisa dibaca.');
    await expect(
      importBackup({ app: 'lain', schemaVersion: 1, sessions: [], tagStats: [] }, db),
    ).rejects.toThrow('bukan cadangan Numetron');
    await expect(
      importBackup({ app: 'numetron', schemaVersion: 99, sessions: [], tagStats: [] }, db),
    ).rejects.toThrow('lebih baru');
    expect(await db.sessions.count()).toBe(1);
    expect((await db.sessions.get('s_keep'))?.id).toBe('s_keep');
  });
});

// ---------------------------------------------------------------------------
// Monitor storage
// ---------------------------------------------------------------------------
describe('repo: getStorageInfo', () => {
  it('menghitung sesi detail vs diringkas, soal, tag, PB, sel, dan ukuran data', async () => {
    const run = buildRun({ finishedAt: 20_000_000, seed: 9 });
    const state: SimState = { tagStats: [], bests: {} };
    const s = simulateAnalysis(run, state);
    await saveSessionResult({ run, analysis: s.analysis, pb: s.pb, id: s.id }, db);
    await db.sessions.put(
      syntheticRecord(1, {
        id: 's_old_rolled',
        timestamp: 1_000_000,
        isRolledUp: true,
        attempts: [],
        totalQuestions: 20,
      }),
    );

    const info = await getStorageInfo(db);
    expect(info.totalSessions).toBe(2);
    expect(info.detailedSessions).toBe(1);
    expect(info.rolledUpSessions).toBe(1);
    expect(info.totalQuestions).toBe(25);
    expect(info.tagStats).toBe(s.analysis.updatedTagStats.length);
    expect(info.personalBests).toBe(1);
    expect(info.mulCells).toBeGreaterThan(0);
    expect(info.dataBytes).toBeGreaterThan(0);
    expect(info.originUsageBytes).toBeGreaterThanOrEqual(0);
    expect(info.quotaBytes).toBeGreaterThanOrEqual(0);
  });

  it('database kosong tetap menghasilkan info aman', async () => {
    const info = await getStorageInfo(db);
    expect(info).toEqual({
      originUsageBytes: 0,
      quotaBytes: 0,
      dataBytes: expect.any(Number),
      totalSessions: 0,
      detailedSessions: 0,
      rolledUpSessions: 0,
      totalQuestions: 0,
      tagStats: 0,
      personalBests: 0,
      mulCells: 0,
    });
    expect(info.dataBytes).toBeGreaterThan(0); // metadata backup tetap ada
  });
});
