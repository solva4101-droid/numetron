import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DETAILED_SESSION_LIMIT, NumetronDatabase } from '../src/db/db';
import { planRollup, rollupSessions, summarizeSession } from '../src/db/rollup';
import { syntheticRecord } from './helpers';

let db: NumetronDatabase;
let counter = 0;

beforeEach(() => {
  counter += 1;
  db = new NumetronDatabase(`numetron-rollup-test-${Date.now()}-${counter}`);
});

afterEach(async () => {
  await db.delete();
});

describe('auto-rollup (murni)', () => {
  it('tidak ada yang diringkas bila sesi ≤ batas', () => {
    const sessions = Array.from({ length: 100 }, (_, i) => syntheticRecord(i));
    const plan = planRollup(sessions);
    expect(plan.totalSessions).toBe(100);
    expect(plan.updates).toEqual([]);
    expect(plan.detailedTotal).toBe(100);
    expect(plan.rolledUpTotal).toBe(0);
    expect(DETAILED_SESSION_LIMIT).toBe(100);
  });

  it('105 sesi → 5 tertua diringkas; ringkasan metrik dipertahankan, attempts dikosongkan', () => {
    const sessions = Array.from({ length: 105 }, (_, i) =>
      syntheticRecord(i, { timestamp: i * 1000 }),
    );
    const plan = planRollup(sessions);
    expect(plan.totalSessions).toBe(105);
    expect(plan.detailedTotal).toBe(100);
    expect(plan.rolledUpTotal).toBe(5);
    expect(plan.updates).toHaveLength(5);
    const ids = plan.updates.map((s) => s.id).sort();
    expect(ids).toEqual(sessions.slice(0, 5).map((s) => s.id).sort());

    for (const u of plan.updates) {
      expect(u.isRolledUp).toBe(true);
      expect(u.attempts).toEqual([]);
      // Ringkasan metrik tetap untuk grafik tren.
      expect(u.accuracy).toBe(0.8);
      expect(u.correctCount).toBe(16);
      expect(u.totalQuestions).toBe(20);
      expect(u.medianTimeMs).toBe(1800);
      expect(u.avgTimeMs).toBe(2000);
      expect(u.totalTimeMs).toBe(40_000);
      expect(u.configHash).toBe('csynthetic1');
      expect(u.timestamp).toBeGreaterThanOrEqual(0);
    }
  });

  it('idempoten: sesi yang sudah rolled-up tidak dijadwalkan ulang', () => {
    const sessions = Array.from({ length: 105 }, (_, i) => syntheticRecord(i));
    const first = planRollup(sessions);
    const byId = new Map(first.updates.map((u) => [u.id, u]));
    const after = sessions.map((s) => byId.get(s.id) ?? s);
    const second = planRollup(after);
    expect(second.updates).toEqual([]);
    expect(second.rolledUpTotal).toBe(5);
    expect(second.detailedTotal).toBe(100);
    expect(second.totalSessions).toBe(105);
  });

  it('tie-break timestamp sama: id lebih besar dianggap lebih baru & dipertahankan', () => {
    const sessions = [
      syntheticRecord(1, { id: 's_a', timestamp: 5000 }),
      syntheticRecord(2, { id: 's_c', timestamp: 5000 }),
      syntheticRecord(3, { id: 's_b', timestamp: 5000 }),
    ];
    const plan = planRollup(sessions, 1);
    // s_c (id terbesar) dipertahankan; s_b & s_a diringkas (terbaru lebih dulu).
    expect(plan.updates.map((u) => u.id)).toEqual(['s_b', 's_a']);
    expect(plan.detailedTotal).toBe(1);
    expect(plan.rolledUpTotal).toBe(2);
  });

  it('menghormati keepDetailed kustom, termasuk 0', () => {
    const sessions = Array.from({ length: 4 }, (_, i) => syntheticRecord(i));
    expect(planRollup(sessions, 2).updates.map((u) => u.id)).toEqual([
      's_syn_0001',
      's_syn_0000',
    ]);
    const none = planRollup(sessions, 0);
    expect(none.updates).toHaveLength(4);
    expect(none.detailedTotal).toBe(0);
    expect(none.rolledUpTotal).toBe(4);
  });

  it('tidak memutasi array / objek input dan summarizeSession tidak mengubah aslinya', () => {
    const sessions = Array.from({ length: 3 }, (_, i) => syntheticRecord(i));
    const snapshot = JSON.stringify(sessions);
    planRollup(sessions, 1);
    expect(JSON.stringify(sessions)).toBe(snapshot);

    const original = syntheticRecord(9);
    const summary = summarizeSession(original);
    expect(summary.isRolledUp).toBe(true);
    expect(summary.attempts).toEqual([]);
    expect(original.isRolledUp).toBeUndefined();
    expect(original.attempts).toHaveLength(1);
  });

  it('menghitung sesi rolled-up yang sudah ada di dalam batas terbaru dengan benar', () => {
    const sessions = [
      syntheticRecord(3),
      syntheticRecord(2, { isRolledUp: true, attempts: [] }),
      syntheticRecord(1, { isRolledUp: true, attempts: [] }),
    ];
    const plan = planRollup(sessions, 2);
    // 2 terbaru dipertahankan; yang tertua sudah rolled-up → tidak ada update.
    expect(plan.updates).toEqual([]);
    expect(plan.detailedTotal).toBe(1);
    expect(plan.rolledUpTotal).toBe(2);
  });
});

describe('rollupSessions (integrasi IndexedDB via fake-indexeddb)', () => {
  it('mengosongkan attempts sesi lama di database, menyisakan 100 terbaru', async () => {
    const sessions = Array.from({ length: 103 }, (_, i) =>
      syntheticRecord(i, { timestamp: 1_000_000 + i * 1000 }),
    );
    await db.sessions.bulkPut(sessions);

    const plan = await rollupSessions(db);
    expect(plan.updates).toHaveLength(3);

    const stored = await db.sessions.toArray();
    expect(stored).toHaveLength(103);
    const rolled = stored.filter((s) => s.isRolledUp);
    expect(rolled).toHaveLength(3);
    for (const r of rolled) {
      expect(r.attempts).toEqual([]);
      expect(r.medianTimeMs).toBe(1800);
    }
    const detailed = stored.filter((s) => !s.isRolledUp);
    expect(detailed).toHaveLength(100);
    expect(detailed.every((s) => s.attempts.length === 1)).toBe(true);
    const rolledIds = rolled.map((r) => r.id).sort();
    expect(rolledIds).toEqual(
      sessions
        .slice(0, 3)
        .map((s) => s.id)
        .sort(),
    );

    const again = await rollupSessions(db);
    expect(again.updates).toEqual([]);
    expect(again.rolledUpTotal).toBe(3);
    expect(again.detailedTotal).toBe(100);
  });

  it('batas kustom saat dipanggil langsung', async () => {
    await db.sessions.bulkPut(Array.from({ length: 6 }, (_, i) => syntheticRecord(i)));
    const plan = await rollupSessions(db, 2);
    expect(plan.updates).toHaveLength(4);
    expect(plan.detailedTotal).toBe(2);
    const detailed = (await db.sessions.toArray()).filter((s) => !s.isRolledUp);
    expect(detailed.map((s) => s.id).sort()).toEqual(['s_syn_0004', 's_syn_0005']);
  });
});
