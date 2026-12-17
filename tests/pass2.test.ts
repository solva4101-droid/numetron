import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { compareWithPrevious } from '../src/engine/historyAnalytics';
import { makeConfig } from '../src/engine/config';
import { generateQuestion, generateSession } from '../src/engine/questionGenerator';
import { mulberry32 } from '../src/engine/rng';
import { DEFAULT_SETTINGS } from '../src/db/backup';
import { getSettings, saveSettings } from '../src/db/repo';
import { NumetronDatabase } from '../src/db/db';

function makeDb() {
  return new NumetronDatabase(`test-${Date.now()}-${Math.random()}`);
}

describe('perbandingan sesi sebelumnya', () => {
  it('mode soal: lebih cepat', () => {
    const msg = compareWithPrevious(
      { accuracy: 1, medianTimeMs: 1500, correctCount: 10, gameMode: 'questions' },
      { accuracy: 1, medianTimeMs: 2000, correctCount: 10 },
    );
    expect(msg).toContain('Lebih cepat');
    expect(msg).toContain('detik');
  });

  it('mode soal: lebih lambat', () => {
    const msg = compareWithPrevious(
      { accuracy: 1, medianTimeMs: 2500, correctCount: 10, gameMode: 'questions' },
      { accuracy: 1, medianTimeMs: 2000, correctCount: 10 },
    );
    expect(msg).toContain('Lebih lambat');
  });

  it('mode waktu: lebih banyak benar', () => {
    const msg = compareWithPrevious(
      { accuracy: 0.8, medianTimeMs: 1500, correctCount: 18, gameMode: 'time' },
      { accuracy: 0.8, medianTimeMs: 1500, correctCount: 15 },
    );
    expect(msg).toContain('+3 soal benar');
  });

  it('tanpa sesi sebelumnya mengembalikan null', () => {
    expect(compareWithPrevious({ accuracy: 1, medianTimeMs: 1, correctCount: 1, gameMode: 'questions' }, null)).toBeNull();
  });
});

describe('mode dengan waktu - buffer soal', () => {
  it('bisa menambah soal baru tanpa duplikat beruntun saat buffer diperpanjang', () => {
    const cfg = makeConfig({
      label: 'Kilat 1 Menit',
      operations: ['mul'],
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      opsPerQuestion: 1,
      totalQuestions: 999,
      allowNegative: false,
      feedbackMode: 'instant',
      gameMode: 'time',
      durationSeconds: 60,
      numberMode: 'range',
    });
    const rng = mulberry32(7);
    const initial = generateSession(cfg, rng, 30);
    const extended = [...initial];
    const recent = new Set(extended.slice(-30).map((q) => q.signature));
    let guard = 0;
    while (extended.length < 60 && guard < 2000) {
      guard++;
      const cand = generateQuestion(cfg, rng);
      if (recent.has(cand.signature)) continue;
      recent.add(cand.signature);
      extended.push(cand);
      if (recent.size > 40) {
        const keep = extended.slice(-30).map((q) => q.signature);
        recent.clear();
        keep.forEach((s) => recent.add(s));
      }
    }
    expect(extended.length).toBe(60);
    for (let i = 1; i < extended.length; i++) {
      expect(extended[i].signature).not.toBe(extended[i - 1].signature);
    }
  });
});

describe('profil tata letak arena', () => {
  it('reset dan pindah profil Pengaturan 1 / Pengaturan 2', async () => {
    const db = makeDb();
    const before = await getSettings(db);
    expect(before.arenaLayoutSlot).toBe(1);

    const changed = await saveSettings({
      arenaLayoutSlot: 2,
      arenaLayouts: {
        1: { submitPosition: 'bottom', keypadSize: 'xl' },
        2: { submitPosition: 'top', keypadSize: 'normal' },
      },
    }, db);
    expect(changed.arenaLayoutSlot).toBe(2);
    expect(changed.arenaLayouts[2].submitPosition).toBe('top');
    expect(changed.arenaLayouts[1].keypadSize).toBe('xl');

    const backToOne = await saveSettings({ arenaLayoutSlot: 1 }, db);
    expect(backToOne.arenaLayoutSlot).toBe(1);
    expect(backToOne.arenaLayouts[2].submitPosition).toBe('top');

    const reset = await saveSettings({
      arenaLayouts: {
        ...backToOne.arenaLayouts,
        1: { ...DEFAULT_SETTINGS.arenaLayouts[1] },
      },
    }, db);
    expect(reset.arenaLayouts[1]).toEqual(DEFAULT_SETTINGS.arenaLayouts[1]);
    expect(reset.arenaLayouts[2].submitPosition).toBe('top');
    await db.delete();
  });
});
