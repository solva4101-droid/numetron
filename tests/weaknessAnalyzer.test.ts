import { describe, expect, it } from 'vitest';
import type {
  AttemptDraft,
  QuestionAttempt,
  SessionRun,
  WeaknessTagStats,
} from '../src/types';
import { BASE_CONFIG, PRESETS, buildPresetConfig, makeConfig } from '../src/engine/config';
import { buildDigitBaselines } from '../src/engine/statsCalculator';
import {
  RECENT_WINDOW,
  analyzeSession,
  buildDigitBaselines as reExportedBaselines,
  computeWeaknessScore,
  drillSplit,
  isDrillableTag,
  isScoredTag,
  mergeStatLists,
  mergeTagStats,
  pickDiagnosisQuestions,
  rankWeakTags,
  selectFocusTags,
  tagSpecificity,
  tagSupportedByConfig,
} from '../src/engine/weaknessAnalyzer';

function qa(p: Partial<QuestionAttempt> & { correctAnswer: number }): QuestionAttempt {
  return {
    questionText: `${p.correctAnswer} × 1`,
    userAnswer: p.correctAnswer,
    isCorrect: true,
    thinkingTimeMs: 1000,
    typingTimeMs: 500,
    totalTimeMs: 1500,
    backspaceCount: 0,
    isOutlier: false,
    tags: [],
    ...p,
  };
}

function stat(p: Partial<WeaknessTagStats> & { tag: string }): WeaknessTagStats {
  return {
    totalAttempts: 4,
    wrongCount: 0,
    outlierCount: 0,
    medianThinkingMs: 1000,
    baselineThinkingMs: 1000,
    recentThinkingMs: [1000],
    weaknessScore: 10,
    updatedAt: 1,
    ...p,
  };
}

// ---------------------------------------------------------------------------
// Tag & relevansi
// ---------------------------------------------------------------------------
describe('weaknessAnalyzer: klasifikasi tag', () => {
  it('isScoredTag: metadata ans:* & multi:* tidak dinilai', () => {
    expect(isScoredTag('ans:2d')).toBe(false);
    expect(isScoredTag('multi:true')).toBe(false);
    expect(isScoredTag('multi:3')).toBe(false);
    expect(isScoredTag('')).toBe(false);
    expect(isScoredTag('op:mul')).toBe(true);
    expect(isScoredTag('factor:7')).toBe(true);
    expect(isScoredTag('has_carry:true')).toBe(true);
    expect(isScoredTag('square:11-20')).toBe(true);
  });

  it('isDrillableTag: hanya op, factor 1–12, square/cube bucket, pow:eN', () => {
    for (const op of ['add', 'mul', 'pow', 'sub', 'div']) {
      expect(isDrillableTag(`op:${op}`)).toBe(true);
    }
    expect(isDrillableTag('factor:1')).toBe(true);
    expect(isDrillableTag('factor:12')).toBe(true);
    expect(isDrillableTag('factor:13')).toBe(false);
    expect(isDrillableTag('factor:0')).toBe(false);
    expect(isDrillableTag('factor:abc')).toBe(false);
    expect(isDrillableTag('factor:7.5')).toBe(false);
    expect(isDrillableTag('square:11-20')).toBe(true);
    expect(isDrillableTag('cube:1-10')).toBe(true);
    expect(isDrillableTag('cube:11-20')).toBe(true);
    expect(isDrillableTag('pow:e2')).toBe(true);
    expect(isDrillableTag('pow:e10')).toBe(true);
    expect(isDrillableTag('pow:e')).toBe(false);
    expect(isDrillableTag('pow:e2.5')).toBe(false);
    expect(isDrillableTag('pow:high')).toBe(false);
    expect(isDrillableTag('digits:2+2')).toBe(false);
    expect(isDrillableTag('has_carry:true')).toBe(false);
    expect(isDrillableTag('has_borrow:false')).toBe(false);
    expect(isDrillableTag('negative:true')).toBe(false);
    expect(isDrillableTag('ans:2d')).toBe(false);
  });

  it('tagSpecificity: faktor > kuadrat/kubik > op > pow > lainnya', () => {
    expect(tagSpecificity('factor:7')).toBeGreaterThan(tagSpecificity('square:1-10'));
    expect(tagSpecificity('cube:1-10')).toBe(tagSpecificity('square:11-20'));
    expect(tagSpecificity('square:1-10')).toBeGreaterThan(tagSpecificity('op:mul'));
    expect(tagSpecificity('op:mul')).toBeGreaterThan(tagSpecificity('pow:e2'));
    expect(tagSpecificity('pow:e2')).toBeGreaterThan(tagSpecificity('has_carry:true'));
  });
});

// ---------------------------------------------------------------------------
// Skor kelemahan
// ---------------------------------------------------------------------------
describe('weaknessAnalyzer: computeWeaknessScore', () => {
  it('0 sampel → 0', () => {
    expect(computeWeaknessScore({ totalAttempts: 0, wrongCount: 0, medianThinkingMs: 5000, baselineThinkingMs: 1000 })).toBe(0);
  });

  it('rasio 1× tanpa kesalahan → 0', () => {
    expect(computeWeaknessScore({ totalAttempts: 10, wrongCount: 0, medianThinkingMs: 1000, baselineThinkingMs: 1000 })).toBe(0);
    expect(computeWeaknessScore({ totalAttempts: 10, wrongCount: 0, medianThinkingMs: 600, baselineThinkingMs: 1000 })).toBe(0);
  });

  it('kelambatan 2× tanpa salah: 65% × slowness 0,5 × kepercayaan', () => {
    // n=10 → conf 10/13; raw = 0.65 × 0.5 = 0.325 → 100 × 0.325 × 10/13 = 25.0
    expect(computeWeaknessScore({ totalAttempts: 10, wrongCount: 0, medianThinkingMs: 2000, baselineThinkingMs: 1000 })).toBe(25);
  });

  it('kelambatan ≥ 3× di-clamp ke slowness 1', () => {
    const at3 = computeWeaknessScore({ totalAttempts: 10, wrongCount: 0, medianThinkingMs: 3000, baselineThinkingMs: 1000 });
    const at5 = computeWeaknessScore({ totalAttempts: 10, wrongCount: 0, medianThinkingMs: 5000, baselineThinkingMs: 1000 });
    expect(at3).toBe(50);
    expect(at5).toBe(50);
  });

  it('hanya kesalahan: 35% × rasio salah × kepercayaan', () => {
    // n=4, salah 2 → raw 0.175; conf 4/7 → 100 × 0.175 × 4/7 = 10.0
    expect(computeWeaknessScore({ totalAttempts: 4, wrongCount: 2, medianThinkingMs: 1000, baselineThinkingMs: 1000 })).toBe(10);
  });

  it('kepercayaan sampel kecil menahan vonis', () => {
    // n=1, salah 1 → 100 × 0.35 × 1/4 = 8.75 → 8.8
    expect(computeWeaknessScore({ totalAttempts: 1, wrongCount: 1, medianThinkingMs: 1000, baselineThinkingMs: 1000 })).toBe(8.8);
  });

  it('baseline 0 dianggap tidak ada kelambatan', () => {
    expect(computeWeaknessScore({ totalAttempts: 8, wrongCount: 0, medianThinkingMs: 4000, baselineThinkingMs: 0 })).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// mergeTagStats
// ---------------------------------------------------------------------------
describe('weaknessAnalyzer: mergeTagStats inkremental', () => {
  const attempts: QuestionAttempt[] = [
    qa({ correctAnswer: 21, tags: ['op:mul', 'factor:7', 'ans:2d', 'multi:true'], thinkingTimeMs: 1000 }),
    qa({ correctAnswer: 28, tags: ['op:mul', 'factor:7', 'ans:2d'], thinkingTimeMs: 2000, isCorrect: false, userAnswer: 27 }),
    qa({ correctAnswer: 35, tags: ['op:mul', 'factor:7'], thinkingTimeMs: 30_000, isOutlier: true }),
    qa({ correctAnswer: 7, tags: ['op:mul', 'digits:1x1'], thinkingTimeMs: 1000 }),
  ];
  const baselines = buildDigitBaselines(attempts);

  it('baseline digit dihitung tanpa outlier', () => {
    expect(reExportedBaselines).toBe(buildDigitBaselines);
    expect(baselines['2']).toEqual({ count: 2, medianMs: 1500 });
    expect(baselines['1']).toEqual({ count: 1, medianMs: 1000 });
  });

  it('sesi pertama: agregasi per tag, outlier dikecualikan dari sampel thinking', () => {
    const updated = mergeTagStats([], attempts, baselines, 12345);
    const byTag = new Map(updated.map((s) => [s.tag, s]));
    expect(byTag.has('ans:2d')).toBe(false);
    expect(byTag.has('multi:true')).toBe(false);
    expect(byTag.size).toBe(3);

    const mul = byTag.get('op:mul')!;
    expect(mul.totalAttempts).toBe(4);
    expect(mul.wrongCount).toBe(1);
    expect(mul.outlierCount).toBe(1);
    expect(mul.recentThinkingMs).toEqual([1000, 2000, 1000]); // 30000 outlier tidak masuk
    expect(mul.medianThinkingMs).toBe(1000);
    // baseline tiap sampel non-outlier: 2-digit 1500, 2-digit 1500, 2-digit 1500, 1-digit 1000 → median 1500
    expect(mul.baselineThinkingMs).toBe(1500);
    // rasio 1000/1500 < 1 → slowness 0; salah 1/4 → raw 0.0875; conf 4/7 → 5.0
    expect(mul.weaknessScore).toBe(5);
    expect(mul.updatedAt).toBe(12345);

    const factor7 = byTag.get('factor:7')!;
    expect(factor7.totalAttempts).toBe(3);
    expect(factor7.wrongCount).toBe(1);
    expect(factor7.outlierCount).toBe(1);
    expect(factor7.recentThinkingMs).toEqual([1000, 2000]);
    expect(factor7.medianThinkingMs).toBe(1500);
    expect(factor7.baselineThinkingMs).toBe(1500);
    // slowness 0; salah 1/3 → raw 0.11667; conf 3/6 = 0.5 → 5.8
    expect(factor7.weaknessScore).toBe(5.8);

    const digits = byTag.get('digits:1x1')!;
    expect(digits.totalAttempts).toBe(1);
    expect(digits.medianThinkingMs).toBe(1000);
    expect(digits.baselineThinkingMs).toBe(1000);
    expect(digits.weaknessScore).toBe(0);
  });

  it('menggabungkan dengan statistik historis (akumulasi + baseline rata-rata)', () => {
    const prev = stat({
      tag: 'factor:7',
      totalAttempts: 4,
      wrongCount: 2,
      outlierCount: 1,
      medianThinkingMs: 2000,
      baselineThinkingMs: 1000,
      recentThinkingMs: [1000, 2000, 3000, 4000],
      weaknessScore: 30,
      updatedAt: 1,
    });
    const newAttempts: QuestionAttempt[] = [
      qa({ correctAnswer: 21, tags: ['factor:7'], thinkingTimeMs: 5000 }),
    ];
    const newBaselines = buildDigitBaselines(newAttempts); // 2 digit → 5000
    const updated = mergeTagStats([prev], newAttempts, newBaselines, 999);
    expect(updated).toHaveLength(1);
    const m = updated[0];
    expect(m.tag).toBe('factor:7');
    expect(m.totalAttempts).toBe(5);
    expect(m.wrongCount).toBe(2);
    expect(m.outlierCount).toBe(1);
    expect(m.recentThinkingMs).toEqual([1000, 2000, 3000, 4000, 5000]);
    expect(m.medianThinkingMs).toBe(3000);
    // baseline = rata-rata(1000, baseline baru 5000) = 3000
    expect(m.baselineThinkingMs).toBe(3000);
    // slowness 0 (rasio 1×) → hanya salah 2/5: raw 0.14; conf 5/8 → 8.75 → 8.8
    expect(m.weaknessScore).toBe(8.8);
    expect(m.updatedAt).toBe(999);
  });

  it('outlier saja: menambah total & outlier, tetapi sampel thinking/baseline tetap', () => {
    const prev = stat({
      tag: 'factor:8',
      totalAttempts: 2,
      wrongCount: 0,
      outlierCount: 0,
      recentThinkingMs: [1000, 1200],
      medianThinkingMs: 1100,
      baselineThinkingMs: 1100,
    });
    const outAttempts: QuestionAttempt[] = [
      qa({ correctAnswer: 64, tags: ['factor:8'], thinkingTimeMs: 90_000, totalTimeMs: 95_000, isOutlier: true }),
    ];
    const updated = mergeTagStats([prev], outAttempts, buildDigitBaselines(outAttempts), 50);
    expect(updated[0].totalAttempts).toBe(3);
    expect(updated[0].outlierCount).toBe(1);
    expect(updated[0].wrongCount).toBe(0);
    expect(updated[0].recentThinkingMs).toEqual([1000, 1200]);
    expect(updated[0].medianThinkingMs).toBe(1100);
    expect(updated[0].baselineThinkingMs).toBe(1100);
  });

  it('window recent dibatasi 20 sampel terbaru', () => {
    const prevSamples = Array.from({ length: 15 }, (_, i) => (i + 1) * 100); // 100..1500
    const prev = stat({ tag: 'op:add', recentThinkingMs: prevSamples, medianThinkingMs: 800, baselineThinkingMs: 500 });
    const newAttempts: QuestionAttempt[] = Array.from({ length: 10 }, (_, i) =>
      qa({ correctAnswer: 12, tags: ['op:add'], thinkingTimeMs: 5000 + i * 1000 }),
    );
    const updated = mergeTagStats([prev], newAttempts, buildDigitBaselines([...attempts, ...newAttempts]), 77);
    const add = updated.find((s) => s.tag === 'op:add')!;
    expect(add.recentThinkingMs).toHaveLength(RECENT_WINDOW);
    // 15 lama + 10 baru = 25 → buang 5 pertama → 600..1500 (10) lalu 5000..13000 (10)
    expect(add.recentThinkingMs[0]).toBe(600);
    expect(add.recentThinkingMs[9]).toBe(1500);
    expect(add.recentThinkingMs[10]).toBe(5000);
    expect(add.recentThinkingMs[19]).toBe(14000);
    expect(add.medianThinkingMs).toBe(Math.round((1500 + 5000) / 2));
    expect(add.totalAttempts).toBe(prev.totalAttempts + 10);
  });

  it('tidak memutasi input lama maupun attempts', () => {
    const prev = stat({ tag: 'factor:7', recentThinkingMs: [1000], totalAttempts: 1 });
    const prevSnapshot = JSON.stringify(prev);
    const attSnapshot = JSON.stringify(attempts);
    mergeTagStats([prev], attempts, baselines, 42);
    expect(JSON.stringify(prev)).toBe(prevSnapshot);
    expect(JSON.stringify(attempts)).toBe(attSnapshot);
  });

  it('mergeStatLists: entri baru menimpa yang lama berdasarkan tag', () => {
    const a = stat({ tag: 'op:mul', totalAttempts: 1, updatedAt: 1 });
    const b = stat({ tag: 'op:add', totalAttempts: 2, updatedAt: 1 });
    const aNew = stat({ tag: 'op:mul', totalAttempts: 5, updatedAt: 2 });
    const merged = mergeStatLists([a, b], [aNew]);
    expect(merged).toHaveLength(2);
    expect(merged.find((s) => s.tag === 'op:mul')).toBe(aNew);
    expect(merged.find((s) => s.tag === 'op:add')).toBe(b);
  });
});

// ---------------------------------------------------------------------------
// Ranking & fokus drill
// ---------------------------------------------------------------------------
describe('weaknessAnalyzer: rankWeakTags & selectFocusTags', () => {
  it('rankWeakTags: urut skor menurun, tie-breaker salah → median → tag', () => {
    const stats = [
      stat({ tag: 'op:add', weaknessScore: 20 }),
      stat({ tag: 'op:mul', weaknessScore: 50, wrongCount: 1 }),
      stat({ tag: 'factor:7', weaknessScore: 50, wrongCount: 3 }),
      stat({ tag: 'factor:9', weaknessScore: 50, wrongCount: 1, medianThinkingMs: 2000 }),
      stat({ tag: 'factor:8', weaknessScore: 50, wrongCount: 1, medianThinkingMs: 2500 }),
      stat({ tag: 'ans:2d', weaknessScore: 99 }),
    ];
    const ranked = rankWeakTags(stats, { limit: 3 });
    expect(ranked.map((s) => s.tag)).toEqual(['factor:7', 'factor:8', 'factor:9']);
    const all = rankWeakTags(stats, { limit: 10 });
    expect(all.map((s) => s.tag)).toEqual(['factor:7', 'factor:8', 'factor:9', 'op:mul', 'op:add']);
    expect(rankWeakTags(stats, { limit: 10, minSamples: 10 })).toEqual([]);
    // minSamples memfilter berdasarkan totalAttempts (default 4 di helper stat)
    const fewSamples = stats.concat(stat({ tag: 'op:sub', weaknessScore: 90, totalAttempts: 1 }));
    expect(rankWeakTags(fewSamples, { minSamples: 3 }).map((s) => s.tag)).not.toContain('op:sub');
  });

  it('selectFocusTags: mengutamakan bobot skor × kekhususan, melewati non-drillable & skor 0', () => {
    const stats = [
      stat({ tag: 'op:add', weaknessScore: 30 }),
      stat({ tag: 'has_carry:true', weaknessScore: 80 }),
      stat({ tag: 'digits:2+2', weaknessScore: 70 }),
      stat({ tag: 'factor:7', weaknessScore: 15 }),
      stat({ tag: 'pow:e2', weaknessScore: 5 }),
    ];
    // bobot: factor:7 20.25, op:add 24.0, pow:e2 3.75 → op:add lalu factor:7
    expect(selectFocusTags(stats, 2)).toEqual(['op:add', 'factor:7']);
    expect(selectFocusTags(stats, 1)).toEqual(['op:add']);
    expect(selectFocusTags([stat({ tag: 'op:mul', weaknessScore: 0 })])).toEqual([]);
    expect(selectFocusTags([])).toEqual([]);
  });

  it('selectFocusTags: factor menutupi op:mul/op:div; square menutupi op:pow & pow:eN', () => {
    const factorOnly = [
      stat({ tag: 'factor:7', weaknessScore: 40 }),
      stat({ tag: 'op:mul', weaknessScore: 60 }),
      stat({ tag: 'op:add', weaknessScore: 5 }),
    ];
    // factor:7 54 vs op:mul 48 → factor menang; op:mul dilewati karena tercakup; op:add ikut.
    expect(selectFocusTags(factorOnly, 3)).toEqual(['factor:7', 'op:add']);

    const factorDiv = [stat({ tag: 'factor:6', weaknessScore: 30 }), stat({ tag: 'op:div', weaknessScore: 25 })];
    // factor:6 40.5 vs op:div 20 → factor menang, op:div tercakup.
    expect(selectFocusTags(factorDiv, 2)).toEqual(['factor:6']);

    const powOnly = [
      stat({ tag: 'op:pow', weaknessScore: 30 }), // 24
      stat({ tag: 'square:11-20', weaknessScore: 20 }), // 25
      stat({ tag: 'pow:e2', weaknessScore: 10 }), // 7.5
    ];
    // square menang tipis → op:pow & pow:e2 tercakup semuanya.
    expect(selectFocusTags(powOnly, 3)).toEqual(['square:11-20']);
  });

  it('selectFocusTags: seri bobot diputus secara alfabetis & menghormati count', () => {
    const stats = [
      stat({ tag: 'factor:9', weaknessScore: 10 }),
      stat({ tag: 'factor:2', weaknessScore: 10 }),
      stat({ tag: 'op:add', weaknessScore: 10 }),
    ];
    // factor:2 & factor:9 = 13.5; op:add = 8 → factor:2 lalu factor:9
    expect(selectFocusTags(stats, 2)).toEqual(['factor:2', 'factor:9']);
  });

  it('tagSupportedByConfig: mencocokkan tag dengan operasi & rentang konfigurasi', () => {
    const mulCfg = buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic')!);
    expect(tagSupportedByConfig('op:mul', mulCfg)).toBe(true);
    expect(tagSupportedByConfig('op:add', mulCfg)).toBe(false);
    expect(tagSupportedByConfig('factor:7', mulCfg)).toBe(true);
    expect(tagSupportedByConfig('square:1-10', mulCfg)).toBe(false);
    expect(tagSupportedByConfig('pow:e2', mulCfg)).toBe(false);

    const mixed = makeConfig({
      ...BASE_CONFIG,
      operations: ['add', 'mul', 'pow'],
      addRange: { min: 10, max: 99 },
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      powBaseRange: { min: 1, max: 20 },
      powExpRange: { min: 2, max: 2 },
      totalQuestions: 20,
      gameMode: 'questions',
    }); // add 10-99, mul 1-10, pow 1-20 ^2
    expect(tagSupportedByConfig('op:add', mixed)).toBe(true);
    expect(tagSupportedByConfig('op:sub', mixed)).toBe(false);
    expect(tagSupportedByConfig('factor:11', mixed)).toBe(true); // operasi mul ada
    expect(tagSupportedByConfig('square:1-10', mixed)).toBe(true);
    expect(tagSupportedByConfig('square:11-20', mixed)).toBe(true);
    expect(tagSupportedByConfig('square:21-30', mixed)).toBe(false); // basis di luar 1–20
    expect(tagSupportedByConfig('cube:1-10', mixed)).toBe(false); // eksponen 3 tidak dikonfigurasi
    expect(tagSupportedByConfig('pow:e2', mixed)).toBe(true);
    expect(tagSupportedByConfig('pow:e3', mixed)).toBe(false);

    const highPow = makeConfig({
      ...BASE_CONFIG,
      operations: ['pow'],
      powBaseRange: { min: 2, max: 5 },
      powExpRange: { min: 2, max: 10 },
    });
    expect(tagSupportedByConfig('pow:e7', highPow)).toBe(true);
    expect(tagSupportedByConfig('pow:e10', highPow)).toBe(true);
    expect(tagSupportedByConfig('pow:e11', highPow)).toBe(false);
    expect(tagSupportedByConfig('pow:e1', highPow)).toBe(false);
    expect(tagSupportedByConfig('square:1-10', highPow)).toBe(true); // irisan 2–5
    expect(tagSupportedByConfig('cube:1-10', highPow)).toBe(true);
    expect(tagSupportedByConfig('square:11-20', highPow)).toBe(false);
    expect(tagSupportedByConfig('cube:11-20', highPow)).toBe(false); // basis 11–12 di luar 2–5

    const cubeOnly = makeConfig({
      ...BASE_CONFIG,
      operations: ['pow'],
      powBaseRange: { min: 1, max: 12 },
      powExpRange: { min: 3, max: 3 },
    });
    expect(tagSupportedByConfig('cube:1-10', cubeOnly)).toBe(true);
    expect(tagSupportedByConfig('cube:11-20', cubeOnly)).toBe(true);
    expect(tagSupportedByConfig('pow:e2', cubeOnly)).toBe(false);
    expect(tagSupportedByConfig('pow:e3', cubeOnly)).toBe(true);
    expect(tagSupportedByConfig('tidak-dikenal', mixed)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Diagnosis soal
// ---------------------------------------------------------------------------
describe('weaknessAnalyzer: pickDiagnosisQuestions', () => {
  it('mengutamakan soal salah (terlama dulu), lalu soal benar paling lambat non-outlier', () => {
    const attempts: QuestionAttempt[] = [
      qa({ correctAnswer: 1, thinkingTimeMs: 100, totalTimeMs: 1000, isCorrect: true }),
      qa({ correctAnswer: 2, thinkingTimeMs: 100, totalTimeMs: 2000, isCorrect: false, userAnswer: 0 }),
      qa({ correctAnswer: 3, thinkingTimeMs: 100, totalTimeMs: 3000, isCorrect: false, userAnswer: 0 }),
      qa({ correctAnswer: 4, thinkingTimeMs: 100, totalTimeMs: 9000, isCorrect: true, isOutlier: true }),
      qa({ correctAnswer: 5, thinkingTimeMs: 100, totalTimeMs: 7000, isCorrect: true }),
      qa({ correctAnswer: 6, thinkingTimeMs: 100, totalTimeMs: 5000, isCorrect: true }),
      qa({ correctAnswer: 7, thinkingTimeMs: 100, totalTimeMs: 6000, isCorrect: true }),
    ];
    const picked = pickDiagnosisQuestions(attempts, 5);
    expect(picked).toHaveLength(5);
    expect(picked.slice(0, 2).map((p) => [p.label, p.attempt.correctAnswer])).toEqual([
      ['wrong', 3],
      ['wrong', 2],
    ]);
    expect(picked.slice(2).map((p) => [p.label, p.attempt.correctAnswer])).toEqual([
      ['slow', 5],
      ['slow', 7],
      ['slow', 6],
    ]);
    // Outlier (correctAnswer 4) tidak pernah dianggap "lambat".
    expect(picked.some((p) => p.attempt.correctAnswer === 4)).toBe(false);
  });

  it('limit dihormati, array kosong aman, dan salah outlier tetap masuk', () => {
    expect(pickDiagnosisQuestions([], 5)).toEqual([]);
    const many: QuestionAttempt[] = Array.from({ length: 12 }, (_, i) =>
      qa({ correctAnswer: i + 1, totalTimeMs: (i + 1) * 1000, isCorrect: i % 2 === 0 }),
    );
    const picked = pickDiagnosisQuestions(many, 3);
    expect(picked).toHaveLength(3);
    expect(picked.every((p) => p.label === 'wrong')).toBe(true);
    expect(picked.map((p) => p.attempt.totalTimeMs)).toEqual([12000, 10000, 8000]);

    const wrongOutlier = qa({ correctAnswer: 9, isCorrect: false, userAnswer: 8, isOutlier: true, totalTimeMs: 50_000 });
    const res = pickDiagnosisQuestions([wrongOutlier, qa({ correctAnswer: 3, totalTimeMs: 1000 })], 5);
    expect(res[0].attempt).toBe(wrongOutlier);
    expect(res[0].label).toBe('wrong');
  });
});

// ---------------------------------------------------------------------------
// Integrasi: analyzeSession
// ---------------------------------------------------------------------------
describe('weaknessAnalyzer: analyzeSession (integrasi)', () => {
  const TAGS = {
    q1: ['op:mul', 'factor:7', 'factor:3', 'digits:1x1', 'has_carry:false', 'ans:2d'],
    q2: ['op:mul', 'factor:7', 'factor:4', 'digits:1x1', 'has_carry:false', 'ans:2d'],
    q3: ['op:mul', 'factor:7', 'factor:5', 'digits:1x1', 'has_carry:false', 'ans:2d'],
    q4: ['op:mul', 'factor:2', 'factor:3', 'digits:1x1', 'has_carry:false', 'ans:1d'],
    q5: ['op:mul', 'factor:2', 'factor:4', 'digits:1x1', 'has_carry:false', 'ans:1d'],
    q6: ['op:mul', 'factor:3', 'digits:1x1', 'has_carry:false', 'ans:1d'],
    q7: ['op:mul', 'factor:4', 'digits:1x1', 'has_carry:false', 'ans:2d'],
    q8: ['op:mul', 'factor:5', 'digits:1x1', 'has_carry:true', 'ans:2d'],
    q9: ['op:mul', 'factor:6', 'digits:1x1', 'has_carry:true', 'ans:2d'],
    q10: ['op:mul', 'factor:8', 'digits:1x1', 'has_carry:true', 'ans:2d'],
  };

  function buildRun(): SessionRun {
    const mk = (
      questionText: string,
      correctAnswer: number,
      userAnswer: number,
      thinkingTimeMs: number,
      typingTimeMs: number,
      tags: string[],
    ): AttemptDraft => ({
      questionText,
      correctAnswer,
      userAnswer,
      isCorrect: userAnswer === correctAnswer,
      thinkingTimeMs,
      typingTimeMs,
      totalTimeMs: thinkingTimeMs + typingTimeMs,
      backspaceCount: 0,
      tags,
    });
    const drafts: AttemptDraft[] = [
      mk('7 × 3', 21, 21, 2500, 1500, TAGS.q1),
      mk('7 × 4', 28, 27, 2500, 2000, TAGS.q2),
      mk('7 × 5', 35, 35, 2200, 1800, TAGS.q3),
      mk('2 × 3', 6, 6, 500, 500, TAGS.q4),
      mk('2 × 4', 8, 8, 600, 500, TAGS.q5),
      mk('3 × 3', 9, 9, 700, 600, TAGS.q6),
      mk('4 × 4', 16, 16, 800, 700, TAGS.q7),
      mk('5 × 5', 25, 25, 900, 800, TAGS.q8),
      mk('6 × 6', 36, 36, 1000, 800, TAGS.q9),
      mk('8 × 8', 64, 64, 60_000, 5000, TAGS.q10),
    ];
    const cfg = buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic')!);
    return {
      config: cfg,
      attempts: drafts,
      totalTimeMs: 85_900,
      startedAt: 1_000_000,
      finishedAt: 1_085_900,
    };
  }

  it('metrik, outlier, baseline digit, dan diagnosis terhitung konsisten', () => {
    const run = buildRun();
    const res = analyzeSession(run, [], 555);

    expect(res.attempts).toHaveLength(10);
    expect(res.attempts[9].isOutlier).toBe(true);
    expect(res.attempts.slice(0, 9).every((a) => a.isOutlier === false)).toBe(true);

    // Metrik
    expect(res.metrics.totalQuestions).toBe(10);
    expect(res.metrics.correctCount).toBe(9);
    expect(res.metrics.wrongCount).toBe(1);
    expect(res.metrics.accuracy).toBeCloseTo(0.9, 10);
    expect(res.metrics.medianTimeMs).toBe(1750);
    expect(res.metrics.avgTimeMs).toBe(2322); // 20900 / 9 tanpa outlier
    expect(res.metrics.medianThinkingMs).toBe(950);
    expect(res.metrics.avgThinkingMs).toBe(1300); // 11700 / 9
    expect(res.metrics.medianTypingMs).toBe(800);
    expect(res.metrics.outlierCount).toBe(1);
    expect(res.metrics.totalTimeMs).toBe(85_900);
    expect(res.metrics.speedPerMinute).toBe(6.98);

    // Baseline digit
    expect(res.digitBaselines).toEqual({
      '1': { count: 3, medianMs: 600 },
      '2': { count: 6, medianMs: 1600 },
    });

    // Weakness tag stats (hanya tag yang muncul, metadata tidak dinilai)
    const byTag = new Map(res.updatedTagStats.map((s) => [s.tag, s]));
    expect(byTag.has('ans:2d')).toBe(false);
    const f7 = byTag.get('factor:7')!;
    expect(f7.totalAttempts).toBe(3);
    expect(f7.wrongCount).toBe(1);
    expect(f7.outlierCount).toBe(0);
    expect(f7.recentThinkingMs).toEqual([2500, 2500, 2200]);
    expect(f7.medianThinkingMs).toBe(2500);
    expect(f7.baselineThinkingMs).toBe(1600);
    expect(f7.weaknessScore).toBe(15);
    expect(f7.updatedAt).toBe(555);

    const f4 = byTag.get('factor:4')!;
    expect(f4.totalAttempts).toBe(3);
    expect(f4.wrongCount).toBe(1);
    expect(f4.recentThinkingMs).toEqual([2500, 600, 800]);
    expect(f4.medianThinkingMs).toBe(800);
    expect(f4.baselineThinkingMs).toBe(1600);
    expect(f4.weaknessScore).toBe(5.8);

    const f8 = byTag.get('factor:8')!;
    expect(f8.totalAttempts).toBe(1);
    expect(f8.outlierCount).toBe(1);
    expect(f8.recentThinkingMs).toEqual([]);
    expect(f8.medianThinkingMs).toBe(0);
    expect(f8.weaknessScore).toBe(0);

    const mul = byTag.get('op:mul')!;
    expect(mul.totalAttempts).toBe(10);
    expect(mul.outlierCount).toBe(1);
    expect(mul.recentThinkingMs).toHaveLength(9);
    expect(mul.weaknessScore).toBe(2.7);

    // Ranking pola terlemah
    expect(res.weakTags.map((s) => s.tag).slice(0, 5)).toEqual([
      'factor:7',
      'factor:4',
      'has_carry:false',
      'digits:1x1',
      'op:mul',
    ]);
    expect(res.weakTags[0].weaknessScore).toBe(15);
    expect(res.weakTags[1].weaknessScore).toBe(5.8);
    expect(res.weakTags[2].weaknessScore).toBe(3.5);

    // Fokus drill: hanya tag drillable & kompatibel dengan konfigurasi (mul 1–10)
    expect(res.focusTags).toEqual(['factor:7', 'factor:4']);

    // Diagnosis: 1 salah + 4 benar terlambat non-outlier (q10 outlier tidak masuk)
    expect(res.diagnosisQuestions).toHaveLength(5);
    expect(res.diagnosisQuestions.map((d) => [d.label, d.attempt.questionText])).toEqual([
      ['wrong', '7 × 4'],
      ['slow', '7 × 3'],
      ['slow', '7 × 5'],
      ['slow', '6 × 6'],
      ['slow', '5 × 5'],
    ]);
  });

  it('memasukkan statistik historis ke ranking, skor, dan fokus', () => {
    const run = buildRun();
    const history: WeaknessTagStats[] = [
      stat({
        tag: 'factor:7',
        totalAttempts: 10,
        wrongCount: 2,
        outlierCount: 0,
        medianThinkingMs: 4000,
        baselineThinkingMs: 1600,
        recentThinkingMs: Array.from({ length: 10 }, () => 4000),
        weaknessScore: 40,
        updatedAt: 1,
      }),
      stat({
        tag: 'op:add',
        totalAttempts: 30,
        wrongCount: 10,
        medianThinkingMs: 5000,
        baselineThinkingMs: 2000,
        recentThinkingMs: Array.from({ length: 10 }, () => 5000),
        weaknessScore: 70,
        updatedAt: 1,
      }),
    ];
    const res = analyzeSession(run, history, 777);

    const f7 = res.updatedTagStats.find((s) => s.tag === 'factor:7')!;
    expect(f7.totalAttempts).toBe(13);
    expect(f7.wrongCount).toBe(3);
    expect(f7.recentThinkingMs).toHaveLength(13);
    expect(f7.medianThinkingMs).toBe(4000);
    expect(f7.baselineThinkingMs).toBe(1600); // rata-rata(1600, 1600)
    expect(f7.weaknessScore).toBe(46.2);

    // op:add dari histori tetap ada di weakTags (tidak tertimpa sesi ini),
    // tetapi TIDAK boleh jadi fokus drill karena konfigurasi sumber hanya perkalian.
    expect(res.weakTags.some((s) => s.tag === 'op:add')).toBe(true);
    expect(res.focusTags).not.toContain('op:add');
    expect(res.focusTags).toEqual(['factor:7', 'factor:4']);

    // updatedTagStats hanya berisi tag yang muncul di sesi ini
    expect(res.updatedTagStats.some((s) => s.tag === 'op:add')).toBe(false);
  });

  it('sesi sempurna & cepat tidak punya pola lemah maupun fokus drill', () => {
    const cfg = makeConfig({ ...BASE_CONFIG, operations: ['mul'], totalQuestions: 4 });
    const drafts: AttemptDraft[] = [1, 2, 3, 4].map((i) => ({
      questionText: `${i} × 2`,
      correctAnswer: i * 2,
      userAnswer: i * 2,
      isCorrect: true,
      thinkingTimeMs: 800,
      typingTimeMs: 400,
      totalTimeMs: 1200,
      backspaceCount: 0,
      tags: ['op:mul', `factor:${i}`, 'factor:2', 'digits:1x1', 'ans:1d'],
    }));
    const run: SessionRun = { config: cfg, attempts: drafts, totalTimeMs: 4800, startedAt: 0, finishedAt: 4800 };
    const res = analyzeSession(run, [], 1);
    expect(res.metrics.accuracy).toBe(1);
    expect(res.metrics.outlierCount).toBe(0);
    expect(res.weakTags).toHaveLength(5);
    expect(res.weakTags.every((s) => s.weaknessScore === 0)).toBe(true);
    expect(res.focusTags).toEqual([]);
    // Semua benar → diagnosis berisi soal "slow" (tetap ditampilkan sebagai sorotan).
    expect(res.diagnosisQuestions).toHaveLength(4);
    expect(res.diagnosisQuestions.every((d) => d.label === 'slow')).toBe(true);
  });
});

describe('weaknessAnalyzer: drillSplit 70/30', () => {
  it('membagi jumlah soal fokus & acak', () => {
    expect(drillSplit(20)).toEqual({ focused: 14, random: 6 });
    expect(drillSplit(10)).toEqual({ focused: 7, random: 3 });
    expect(drillSplit(30)).toEqual({ focused: 21, random: 9 });
    expect(drillSplit(1)).toEqual({ focused: 1, random: 0 });
    expect(drillSplit(3)).toEqual({ focused: 2, random: 1 });
    expect(drillSplit(20, 0.5)).toEqual({ focused: 10, random: 10 });
    expect(drillSplit(2, 0.95)).toEqual({ focused: 2, random: 0 });
  });
});
