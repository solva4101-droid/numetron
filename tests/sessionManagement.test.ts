import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { buildRun } from './helpers';
import { NumetronDatabase } from '../src/db/db';
import { getSettings, saveSettings, saveSessionResult, renameSession, deleteSession } from '../src/db/repo';
import { analyzeSession } from '../src/engine/weaknessAnalyzer';
import { checkPersonalBest } from '../src/engine/statsCalculator';
import { DEFAULT_SETTINGS } from '../src/db/backup';

function makeDb() {
  return new NumetronDatabase(`test-${Date.now()}-${Math.random()}`);
}

describe('session management', () => {
  it('rename, delete, dan resync statistik', async () => {
    const db = makeDb();
    const run = buildRun({ count: 5, seed: 1, finishedAt: 1000 });
    const analysis = analyzeSession(run, [], 1000);
    const pb = checkPersonalBest({ accuracy: analysis.metrics.accuracy, medianTimeMs: analysis.metrics.medianTimeMs }, null, run.config.configHash, { sessionId: 's1', achievedAt: 1000 });
    await saveSessionResult({ run, analysis, pb, id: 's1', timestamp: 1000 }, db);

    await renameSession('s1', 'Latihan Pagi', db);
    const afterRename = await db.sessions.get('s1');
    expect(afterRename?.customName).toBe('Latihan Pagi');

    const snap = await deleteSession('s1', db);
    expect(snap.sessions.find((s) => s.id === 's1')).toBeUndefined();
    expect(snap.bests[run.config.configHash]).toBeUndefined();
    // setelah satu-satunya sesi dihapus, statistik turunan harus kosong
    expect(snap.tagStats.length).toBe(0);
    expect(snap.mulCells.length).toBe(0);
    await db.delete();
  });

  it('menyimpan dan reset profil tata letak arena', async () => {
    const db = makeDb();
    const before = await getSettings(db);
    expect(before.arenaLayouts[1].submitPosition).toBe('top');
    expect(before.arenaLayouts[1].keypadSize).toBe('xl');

    const next = await saveSettings({
      arenaLayoutSlot: 2,
      arenaLayouts: {
        1: { submitPosition: 'bottom', keypadSize: 'xl' },
        2: { submitPosition: 'top', keypadSize: 'normal' },
      },
      soundEnabled: false,
    }, db);
    expect(next.arenaLayoutSlot).toBe(2);
    expect(next.arenaLayouts[2].submitPosition).toBe('top');
    expect(next.soundEnabled).toBe(false);

    const reset = await saveSettings({
      arenaLayouts: DEFAULT_SETTINGS.arenaLayouts,
      arenaLayoutSlot: DEFAULT_SETTINGS.arenaLayoutSlot,
    }, db);
    expect(reset.arenaLayouts[1]).toEqual(DEFAULT_SETTINGS.arenaLayouts[1]);
    await db.delete();
  });
});
