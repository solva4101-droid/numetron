import { describe, expect, it } from 'vitest';
import type { AttemptDraft, PersonalBest, QuestionAttempt, SessionRun } from '../src/types';
import { BASE_CONFIG, PRESETS, buildPresetConfig, makeConfig } from '../src/engine/config';
import { meanOf, medianOf, clamp01, digitLength } from '../src/engine/math';
import {
  OUTLIER_FACTOR,
  SPEED_PB_MIN_ACCURACY,
  applyOutlierCap,
  buildDigitBaselines,
  buildSessionRecord,
  checkPersonalBest,
  computeSessionMetrics,
  computeSpeedPerMinute,
  getPersonalBest,
  makeSessionId,
} from '../src/engine/statsCalculator';

function draft(p: Partial<AttemptDraft> & { correctAnswer: number }): AttemptDraft {
  return {
    questionText: `${p.correctAnswer} × 1`,
    userAnswer: p.correctAnswer,
    isCorrect: true,
    thinkingTimeMs: 1000,
    typingTimeMs: 500,
    totalTimeMs: 1500,
    backspaceCount: 0,
    tags: [],
    ...p,
  };
}

function withOutlier(a: AttemptDraft, isOutlier: boolean): QuestionAttempt {
  return { ...a, isOutlier };
}

// ---------------------------------------------------------------------------
// Utilitas matematika
// ---------------------------------------------------------------------------
describe('math: median, mean, clamp, digitLength', () => {
  it('medianOf: ganjil, genap, tidak terurut, kosong, dan tidak memutasi input', () => {
    expect(medianOf([])).toBe(0);
    expect(medianOf([5])).toBe(5);
    expect(medianOf([3, 1, 2])).toBe(2);
    expect(medianOf([10, 2, 8, 4])).toBe(6);
    expect(medianOf([1, 2, 100, 101, 10000])).toBe(100);
    const input = [9, 1, 5, 3];
    medianOf(input);
    expect(input).toEqual([9, 1, 5, 3]);
  });

  it('meanOf & clamp01 & digitLength', () => {
    expect(meanOf([])).toBe(0);
    expect(meanOf([2, 4, 6])).toBe(4);
    expect(clamp01(1.4)).toBe(1);
    expect(clamp01(-0.2)).toBe(0);
    expect(clamp01(Number.NaN)).toBe(0);
    expect(digitLength(0)).toBe(1);
    expect(digitLength(-123)).toBe(3);
    expect(digitLength(7.9)).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// Outlier cap
// ---------------------------------------------------------------------------
describe('statsCalculator: outlier cap (> 3× median)', () => {
  it('menandai soal > 3× median dan tidak menandai yang tepat 3×', () => {
    const attempts = [
      draft({ correctAnswer: 1, totalTimeMs: 1000 }),
      draft({ correctAnswer: 2, totalTimeMs: 1000 }),
      draft({ correctAnswer: 3, totalTimeMs: 3000 }), // tepat 3× median → bukan outlier
      draft({ correctAnswer: 4, totalTimeMs: 1000 }),
      draft({ correctAnswer: 5, totalTimeMs: 1000 }),
    ];
    const res = applyOutlierCap(attempts);
    expect(res.medianMs).toBe(1000);
    expect(res.outlierCount).toBe(0);
    expect(res.attempts.every((a) => a.isOutlier === false)).toBe(true);

    const res2 = applyOutlierCap([
      ...attempts,
      draft({ correctAnswer: 6, totalTimeMs: 3001 }), // median tetap 1000 → > 3000 → outlier
    ]);
    expect(res2.outlierCount).toBe(1);
    expect(res2.attempts[5].isOutlier).toBe(true);
    expect(res2.attempts[2].isOutlier).toBe(false);
  });

  it('median dihitung dari seluruh soal termasuk outlier', () => {
    const attempts = [1000, 1000, 1000, 1000, 1000, 1000, 50_000].map((t, i) =>
      draft({ correctAnswer: i + 1, totalTimeMs: t }),
    );
    const res = applyOutlierCap(attempts);
    expect(res.medianMs).toBe(1000);
    expect(res.outlierCount).toBe(1);
    expect(res.attempts[6].isOutlier).toBe(true);
    expect(OUTLIER_FACTOR).toBe(3);
  });

  it('faktor kustom dapat diatur', () => {
    const attempts = [1000, 1000, 1000, 1000, 2500].map((t, i) =>
      draft({ correctAnswer: i + 1, totalTimeMs: t }),
    );
    const res = applyOutlierCap(attempts, 2);
    expect(res.medianMs).toBe(1000);
    expect(res.outlierCount).toBe(1);
    expect(res.attempts[4].isOutlier).toBe(true);
  });

  it('array kosong & semua nol tidak menghasilkan outlier', () => {
    expect(applyOutlierCap([])).toEqual({ attempts: [], medianMs: 0, outlierCount: 0 });
    const zeros = [0, 0, 0].map((t, i) => draft({ correctAnswer: i + 1, totalTimeMs: t }));
    const res = applyOutlierCap(zeros);
    expect(res.outlierCount).toBe(0);
    expect(res.attempts.every((a) => a.isOutlier === false)).toBe(true);
  });

  it('tidak memutasi input & mempertahankan seluruh field attempt', () => {
    const input = [
      draft({ correctAnswer: 7, totalTimeMs: 9000 }),
      draft({ correctAnswer: 8, totalTimeMs: 1000 }),
      draft({ correctAnswer: 9, totalTimeMs: 1000 }),
    ];
    const snapshot = JSON.stringify(input);
    const res = applyOutlierCap(input);
    expect(JSON.stringify(input)).toBe(snapshot);
    expect(res.attempts[0]).toMatchObject({
      correctAnswer: 7,
      totalTimeMs: 9000,
      thinkingTimeMs: 1000,
      typingTimeMs: 500,
      isOutlier: true,
    });
    expect(res.attempts[1].isOutlier).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Normalisasi panjang digit
// ---------------------------------------------------------------------------
describe('statsCalculator: baseline per panjang digit jawaban', () => {
  it('mengelompokkan berdasarkan |jawaban benar| dan mengabaikan outlier', () => {
    const attempts: QuestionAttempt[] = [
      withOutlier(draft({ correctAnswer: 5, thinkingTimeMs: 100 }), false),
      withOutlier(draft({ correctAnswer: 8, thinkingTimeMs: 120 }), false),
      withOutlier(draft({ correctAnswer: -3, thinkingTimeMs: 200 }), false),
      withOutlier(draft({ correctAnswer: 42, thinkingTimeMs: 300 }), false),
      withOutlier(draft({ correctAnswer: 17, thinkingTimeMs: 320 }), false),
      withOutlier(draft({ correctAnswer: 99, thinkingTimeMs: 5000 }), true), // outlier → diabaikan
      withOutlier(draft({ correctAnswer: -123, thinkingTimeMs: 900 }), false),
    ];
    const base = buildDigitBaselines(attempts);
    expect(base['1']).toEqual({ count: 3, medianMs: 120 });
    expect(base['2']).toEqual({ count: 2, medianMs: 310 });
    expect(base['3']).toEqual({ count: 1, medianMs: 900 });
  });

  it('array kosong / semua outlier → objek kosong', () => {
    expect(buildDigitBaselines([])).toEqual({});
    expect(
      buildDigitBaselines([withOutlier(draft({ correctAnswer: 9, thinkingTimeMs: 500 }), true)]),
    ).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// Metrik sesi
// ---------------------------------------------------------------------------
describe('statsCalculator: computeSpeedPerMinute & computeSessionMetrics', () => {
  it('kecepatan soal per menit', () => {
    expect(computeSpeedPerMinute(20, 60_000)).toBe(20);
    expect(computeSpeedPerMinute(30, 90_000)).toBe(20);
    expect(computeSpeedPerMinute(5, 30_000)).toBe(10);
    expect(computeSpeedPerMinute(0, 60_000)).toBe(0);
    expect(computeSpeedPerMinute(10, 0)).toBe(0);
    expect(computeSpeedPerMinute(10, -5)).toBe(0);
  });

  it('median dari semua soal; rata-rata & thinking mean mengecualikan outlier', () => {
    const attempts: QuestionAttempt[] = [
      withOutlier(draft({ correctAnswer: 1, isCorrect: true, thinkingTimeMs: 400, typingTimeMs: 600, totalTimeMs: 1000 }), false),
      withOutlier(
        draft({ correctAnswer: 2, isCorrect: false, userAnswer: 0, thinkingTimeMs: 800, typingTimeMs: 1200, totalTimeMs: 2000 }),
        false,
      ),
      withOutlier(draft({ correctAnswer: 3, isCorrect: true, thinkingTimeMs: 500, typingTimeMs: 1000, totalTimeMs: 1500 }), false),
      withOutlier(draft({ correctAnswer: 4, isCorrect: true, thinkingTimeMs: 300, typingTimeMs: 900, totalTimeMs: 1200 }), false),
      withOutlier(
        draft({ correctAnswer: 5, isCorrect: true, thinkingTimeMs: 2000, typingTimeMs: 18_000, totalTimeMs: 20_000 }),
        true, // distraksi
      ),
    ];
    const m = computeSessionMetrics(attempts, 30_000);
    expect(m.totalQuestions).toBe(5);
    expect(m.correctCount).toBe(4);
    expect(m.wrongCount).toBe(1);
    expect(m.accuracy).toBeCloseTo(0.8, 10);
    expect(m.outlierCount).toBe(1);
    // Median total: [1000, 2000, 1500, 1200, 20000] → 1500
    expect(m.medianTimeMs).toBe(1500);
    // Rata-rata tanpa outlier: (1000 + 2000 + 1500 + 1200) / 4 = 1425 (dengan outlier 5140)
    expect(m.avgTimeMs).toBe(1425);
    // Median thinking semua: [400, 800, 500, 300, 2000] → 500
    expect(m.medianThinkingMs).toBe(500);
    // Rata-rata thinking tanpa outlier: (400 + 800 + 500 + 300) / 4 = 500
    expect(m.avgThinkingMs).toBe(500);
    // Median typing semua: [600, 1200, 1000, 900, 18000] → 1000
    expect(m.medianTypingMs).toBe(1000);
    expect(m.totalTimeMs).toBe(30_000);
    expect(m.speedPerMinute).toBe(10);
  });

  it('jika semua sampel outlier, rata-rata kembali memakai semua sampel', () => {
    const attempts: QuestionAttempt[] = [
      withOutlier(draft({ correctAnswer: 1, totalTimeMs: 1000, thinkingTimeMs: 400 }), true),
      withOutlier(draft({ correctAnswer: 2, totalTimeMs: 3000, thinkingTimeMs: 600 }), true),
    ];
    const m = computeSessionMetrics(attempts, 4000);
    expect(m.avgTimeMs).toBe(2000);
    expect(m.avgThinkingMs).toBe(500);
    expect(m.medianTimeMs).toBe(2000);
  });

  it('sesi kosong menghasilkan metrik nol yang aman', () => {
    const m = computeSessionMetrics([], 0);
    expect(m).toEqual({
      totalQuestions: 0,
      correctCount: 0,
      wrongCount: 0,
      accuracy: 0,
      medianTimeMs: 0,
      avgTimeMs: 0,
      medianThinkingMs: 0,
      avgThinkingMs: 0,
      medianTypingMs: 0,
      totalTimeMs: 0,
      outlierCount: 0,
      speedPerMinute: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// Personal Best
// ---------------------------------------------------------------------------
describe('statsCalculator: Personal Best per configHash', () => {
  const base: PersonalBest = {
    configHash: 'cabc12345',
    bestAccuracy: 0.9,
    bestMedianTimeMs: 3000,
    achievedAt: 1000,
    sessionId: 's_old',
  };

  it('sesi pertama menjadi rekor awal (first record)', () => {
    const res = checkPersonalBest(
      { accuracy: 0.8, medianTimeMs: 4200 },
      undefined,
      'cabc12345',
      { sessionId: 's_new', achievedAt: 5000 },
    );
    expect(res.isFirstRecord).toBe(true);
    expect(res.isPersonalBest).toBe(true);
    expect(res.isSpeedPb).toBe(true);
    expect(res.isAccuracyPb).toBe(true);
    expect(res.best).toEqual({
      configHash: 'cabc12345',
      bestAccuracy: 0.8,
      bestMedianTimeMs: 4200,
      achievedAt: 5000,
      sessionId: 's_new',
    });
  });

  it('tidak pecah rekor → best lama dipertahankan', () => {
    const res = checkPersonalBest({ accuracy: 0.85, medianTimeMs: 3500 }, base, base.configHash, {
      sessionId: 's_new',
      achievedAt: 5000,
    });
    expect(res.isFirstRecord).toBe(false);
    expect(res.isPersonalBest).toBe(false);
    expect(res.isSpeedPb).toBe(false);
    expect(res.isAccuracyPb).toBe(false);
    expect(res.best).toBe(base);
  });

  it('rekor akurasi saja: median waktu lama tidak ditimpa', () => {
    const res = checkPersonalBest({ accuracy: 0.95, medianTimeMs: 3600 }, base, base.configHash, {
      sessionId: 's_new',
      achievedAt: 5000,
    });
    expect(res.isAccuracyPb).toBe(true);
    expect(res.isSpeedPb).toBe(false);
    expect(res.isPersonalBest).toBe(true);
    expect(res.best.bestAccuracy).toBe(0.95);
    expect(res.best.bestMedianTimeMs).toBe(3000);
    expect(res.best.achievedAt).toBe(5000);
    expect(res.best.sessionId).toBe('s_new');
  });

  it('rekor kecepatan saja dengan akurasi setara', () => {
    const prev: PersonalBest = { ...base, bestAccuracy: 0.95, bestMedianTimeMs: 3000 };
    const res = checkPersonalBest({ accuracy: 0.95, medianTimeMs: 2500 }, prev, prev.configHash, {
      sessionId: 's_new',
      achievedAt: 5000,
    });
    expect(res.isSpeedPb).toBe(true);
    expect(res.isAccuracyPb).toBe(false);
    expect(res.isPersonalBest).toBe(true);
    expect(res.best.bestAccuracy).toBe(0.95);
    expect(res.best.bestMedianTimeMs).toBe(2500);
  });

  it('rekor ganda: lebih cepat dan lebih akurat', () => {
    const res = checkPersonalBest({ accuracy: 1, medianTimeMs: 2000 }, base, base.configHash, {
      sessionId: 's_new',
      achievedAt: 5000,
    });
    expect(res.isAccuracyPb).toBe(true);
    expect(res.isSpeedPb).toBe(true);
    expect(res.best.bestAccuracy).toBe(1);
    expect(res.best.bestMedianTimeMs).toBe(2000);
  });

  it('kecepatan ditolak bila akurasi < 80%', () => {
    const prev: PersonalBest = { ...base, bestAccuracy: 0.6 };
    const res = checkPersonalBest({ accuracy: 0.75, medianTimeMs: 2000 }, prev, prev.configHash);
    expect(SPEED_PB_MIN_ACCURACY).toBe(0.8);
    expect(res.isAccuracyPb).toBe(true);
    expect(res.isSpeedPb).toBe(false);
    expect(res.best.bestAccuracy).toBe(0.75);
    expect(res.best.bestMedianTimeMs).toBe(3000);
  });

  it('kecepatan ditolak bila akurasi turun > 10 poin dari rekor akurasi', () => {
    const prev: PersonalBest = { ...base, bestAccuracy: 0.95, bestMedianTimeMs: 3000 };
    const rejected = checkPersonalBest({ accuracy: 0.84, medianTimeMs: 1800 }, prev, prev.configHash);
    expect(rejected.isPersonalBest).toBe(false);
    expect(rejected.isSpeedPb).toBe(false);
    expect(rejected.best).toBe(prev);

    // Tepat 10 poin (0.85 = 0.95 − 0.10) masih boleh, asal ≥ 80%.
    const allowed = checkPersonalBest({ accuracy: 0.85, medianTimeMs: 1800 }, prev, prev.configHash);
    expect(allowed.isSpeedPb).toBe(true);
    expect(allowed.isAccuracyPb).toBe(false);
    expect(allowed.best.bestMedianTimeMs).toBe(1800);
  });

  it('waktu sama bukan rekor (strict <) dan median 0 tidak dianggap rekor', () => {
    const prev: PersonalBest = { ...base, bestAccuracy: 0.95, bestMedianTimeMs: 3000 };
    expect(checkPersonalBest({ accuracy: 0.95, medianTimeMs: 3000 }, prev, prev.configHash).isPersonalBest).toBe(false);
    expect(checkPersonalBest({ accuracy: 1, medianTimeMs: 0 }, prev, prev.configHash).isSpeedPb).toBe(false);
  });

  it('rekor lama dengan median 0 (data rusak) bisa dikalahkan waktu positif', () => {
    const prev: PersonalBest = { ...base, bestAccuracy: 0.9, bestMedianTimeMs: 0 };
    const res = checkPersonalBest({ accuracy: 0.9, medianTimeMs: 5000 }, prev, prev.configHash);
    expect(res.isSpeedPb).toBe(true);
    expect(res.best.bestMedianTimeMs).toBe(5000);
  });

  it('getPersonalBest mengambil rekor berdasarkan configHash', () => {
    const map: Record<string, PersonalBest> = { [base.configHash]: base };
    expect(getPersonalBest(map, base.configHash)).toBe(base);
    expect(getPersonalBest(map, 'clain')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Rekaman sesi
// ---------------------------------------------------------------------------
describe('statsCalculator: makeSessionId & buildSessionRecord', () => {
  it('makeSessionId deterministik dengan sumber acak yang diinjeksi', () => {
    const a = makeSessionId(1_700_000_000_000, () => 0.5);
    const b = makeSessionId(1_700_000_000_000, () => 0.5);
    const c = makeSessionId(1_700_000_000_000, () => 0.25);
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toMatch(/^s_[0-9a-z]+_[0-9a-z]+$/);
  });

  it('buildSessionRecord memetakan metrik & flag ke SessionRecord', () => {
    const cfg = makeConfig({ ...BASE_CONFIG, operations: ['add', 'mul'], totalQuestions: 3, feedbackMode: 'exam' });
    const attempts: QuestionAttempt[] = [
      withOutlier(draft({ correctAnswer: 5, totalTimeMs: 1000, thinkingTimeMs: 400 }), false),
      withOutlier(draft({ correctAnswer: 7, totalTimeMs: 3000, isCorrect: false, userAnswer: 6, thinkingTimeMs: 900 }), false),
      withOutlier(draft({ correctAnswer: 9, totalTimeMs: 1200, thinkingTimeMs: 500 }), false),
    ];
    const metrics = computeSessionMetrics(attempts, 6000);
    const run: SessionRun = {
      config: cfg,
      attempts: attempts.map(({ isOutlier: _o, ...rest }) => rest),
      totalTimeMs: 6000,
      startedAt: 1000,
      finishedAt: 7000,
    };
    const rec = buildSessionRecord(run, attempts, metrics, { id: 's_test', isPersonalBest: true });
    expect(rec.id).toBe('s_test');
    expect(rec.configHash).toBe(cfg.configHash);
    expect(rec.config).toBe(cfg);
    expect(rec.timestamp).toBe(7000);
    expect(rec.accuracy).toBeCloseTo(2 / 3, 10);
    expect(rec.correctCount).toBe(2);
    expect(rec.totalQuestions).toBe(3);
    expect(rec.medianTimeMs).toBe(1200);
    expect(rec.avgTimeMs).toBe(1733);
    expect(rec.medianThinkingMs).toBe(500);
    expect(rec.totalTimeMs).toBe(6000);
    expect(rec.isPersonalBest).toBe(true);
    expect(rec.isDrill).toBeUndefined();
    expect(rec.isRolledUp).toBeUndefined();
    expect(rec.attempts).toHaveLength(3);
    expect(rec.attempts[1]).toMatchObject({ isCorrect: false, isOutlier: false, userAnswer: 6 });
    // Array attempts disalin (bukan referensi yang sama).
    expect(rec.attempts).not.toBe(attempts);
  });

  it('menandai isDrill untuk sesi drill tertarget', () => {
    const cfg = makeConfig({
      ...buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic')!),
      isWeaknessDrill: true,
      targetTags: ['factor:7'],
    });
    const attempts: QuestionAttempt[] = [withOutlier(draft({ correctAnswer: 21, totalTimeMs: 1000 }), false)];
    const metrics = computeSessionMetrics(attempts, 1000);
    const run: SessionRun = {
      config: cfg,
      attempts: [],
      totalTimeMs: 1000,
      startedAt: 0,
      finishedAt: 1000,
    };
    const rec = buildSessionRecord(run, attempts, metrics, { id: 's_drill', isPersonalBest: false });
    expect(rec.isDrill).toBe(true);
    expect(rec.isPersonalBest).toBe(false);
    expect(rec.config.isWeaknessDrill).toBe(true);
  });
});
