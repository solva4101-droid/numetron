import { describe, expect, it } from 'vitest';
import type { QuestionAttempt, SessionConfig } from '../src/types';
import { mulConfig } from './helpers';
import {
  DRILL_ACCURACY_NOISE,
  DRILL_TIME_NOISE_MS,
  classifyDrillProgress,
  computeDrillProgress,
  hasDrillBaseline,
} from '../src/engine/drillProgress';

function drillConfig(tags: string[] = ['factor:7', 'op:mul']): SessionConfig {
  const base = mulConfig(10);
  return {
    ...base,
    isWeaknessDrill: true,
    targetTags: tags,
    drill: {
      sourceConfigHash: base.configHash,
      sourceLabel: base.label,
      tags,
      before: { accuracy: 0.6, medianThinkingMs: 4100, sampleSize: 10 },
      createdAt: 1_700_000_000_000,
    },
  };
}

function attempt(over: Partial<QuestionAttempt> = {}): QuestionAttempt {
  return {
    questionText: '7x8',
    correctAnswer: 56,
    userAnswer: 56,
    isCorrect: true,
    thinkingTimeMs: 1200,
    typingTimeMs: 400,
    totalTimeMs: 1600,
    backspaceCount: 0,
    isOutlier: false,
    tags: ['op:mul', 'factor:7', 'factor:8'],
    ...over,
  };
}

describe('computeDrillProgress', () => {
  it('mengembalikan null untuk sesi non-drill', () => {
    expect(computeDrillProgress(mulConfig(10), [attempt()])).toBeNull();
  });

  it('mengembalikan null bila konfigurasi drill tidak punya metadata/tag', () => {
    const cfg = { ...drillConfig(), drill: undefined };
    expect(computeDrillProgress(cfg, [attempt()])).toBeNull();

    const noTags = drillConfig([]);
    expect(computeDrillProgress(noTags, [attempt()])).toBeNull();
  });

  it('mengembalikan null bila tidak ada attempt yang cocok dengan pola fokus', () => {
    const cfg = drillConfig(['factor:7']);
    const attempts = [
      attempt({ tags: ['op:add', 'has_carry:true'] }),
      attempt({ tags: ['op:mul', 'factor:8'] }),
    ];
    expect(computeDrillProgress(cfg, attempts)).toBeNull();
  });

  it('menghitung akurasi dan median setelah (tanpa outlier) dari attempt fokus', () => {
    const cfg = drillConfig(['factor:7', 'op:mul']);
    const attempts = [
      attempt({ thinkingTimeMs: 800 }),
      attempt({ thinkingTimeMs: 1200 }),
      attempt({ thinkingTimeMs: 4000 }),
      attempt({ thinkingTimeMs: 10_000, isCorrect: false, isOutlier: true }),
      // Tidak menyentuh pola fokus → diabaikan.
      attempt({
        thinkingTimeMs: 50_000,
        isCorrect: false,
        tags: ['op:add', 'has_carry:true'],
      }),
    ];
    const progress = computeDrillProgress(cfg, attempts);
    expect(progress).not.toBeNull();
    expect(progress).toEqual({
      tags: ['factor:7', 'op:mul'],
      beforeMedianMs: 4100,
      afterMedianMs: 1200,
      beforeAccuracy: 0.6,
      afterAccuracy: 0.75,
      sampleBefore: 10,
      sampleAfter: 4,
    });
  });

  it('menyertakan attempt yang cocok lewat targetTags dan menggabungkan tag unik', () => {
    const cfg = drillConfig(['factor:7']);
    cfg.targetTags = ['factor:7', 'op:mul'];
    const attempts = [
      attempt({ tags: ['factor:7'], thinkingTimeMs: 1000 }),
      attempt({ tags: ['op:mul'], thinkingTimeMs: 2000, isCorrect: false, userAnswer: 1 }),
    ];
    const progress = computeDrillProgress(cfg, attempts);
    expect(progress?.tags).toEqual(['factor:7', 'op:mul']);
    expect(progress?.sampleAfter).toBe(2);
    expect(progress?.afterAccuracy).toBe(0.5);
    expect(progress?.afterMedianMs).toBe(1500);
  });

  it('memakai seluruh attempt fokus bila semuanya outlier', () => {
    const cfg = drillConfig(['factor:7']);
    const attempts = [
      attempt({ thinkingTimeMs: 2000, isOutlier: true }),
      attempt({ thinkingTimeMs: 4000, isOutlier: true, isCorrect: false, userAnswer: 0 }),
    ];
    const progress = computeDrillProgress(cfg, attempts);
    expect(progress?.afterMedianMs).toBe(3000);
    expect(progress?.afterAccuracy).toBe(0.5);
  });

  it('membulatkan median & membatasi akurasi sebelum ke [0, 1]', () => {
    const cfg = drillConfig(['factor:7']);
    if (cfg.drill) {
      cfg.drill.before.accuracy = 1.7;
      cfg.drill.before.medianThinkingMs = -50;
      cfg.drill.before.sampleSize = -3;
    }
    const progress = computeDrillProgress(cfg, [attempt({ thinkingTimeMs: 1000 })]);
    expect(progress?.beforeAccuracy).toBe(1);
    expect(progress?.beforeMedianMs).toBe(0);
    expect(progress?.sampleBefore).toBe(0);
  });
});

describe('hasDrillBaseline', () => {
  const base = computeDrillProgress(drillConfig(['factor:7']), [attempt()])!;

  it('true bila sampel & median sebelum tersedia', () => {
    expect(hasDrillBaseline(base)).toBe(true);
  });

  it('false bila sampel sebelum 0 atau median sebelum 0', () => {
    expect(hasDrillBaseline({ ...base, sampleBefore: 0 })).toBe(false);
    expect(hasDrillBaseline({ ...base, beforeMedianMs: 0 })).toBe(false);
  });
});

describe('classifyDrillProgress', () => {
  const base = {
    tags: ['factor:7'],
    beforeMedianMs: 4100,
    afterMedianMs: 2800,
    beforeAccuracy: 0.6,
    afterAccuracy: 0.8,
    sampleBefore: 10,
    sampleAfter: 12,
  };

  it('improved bila lebih cepat tanpa akurasi turun', () => {
    expect(classifyDrillProgress({ ...base, afterAccuracy: 0.6 })).toBe('improved');
    expect(classifyDrillProgress(base)).toBe('improved');
  });

  it('improved bila akurasi naik tanpa melambat', () => {
    expect(classifyDrillProgress({ ...base, afterMedianMs: 4100 })).toBe('improved');
  });

  it('declined bila melambat dan/atau akurasi turun tanpa perbaikan lain', () => {
    expect(
      classifyDrillProgress({ ...base, afterMedianMs: 5000, afterAccuracy: 0.5 }),
    ).toBe('declined');
    expect(classifyDrillProgress({ ...base, afterMedianMs: 5000, afterAccuracy: 0.6 })).toBe(
      'declined',
    );
    expect(classifyDrillProgress({ ...base, afterMedianMs: 4100, afterAccuracy: 0.5 })).toBe(
      'declined',
    );
  });

  it('mixed bila satu metrik membaik dan yang lain memburuk', () => {
    expect(
      classifyDrillProgress({ ...base, afterMedianMs: 2500, afterAccuracy: 0.4 }),
    ).toBe('mixed');
    expect(
      classifyDrillProgress({ ...base, afterMedianMs: 5000, afterAccuracy: 0.9 }),
    ).toBe('mixed');
  });

  it('flat bila perubahan masih dalam ambang noise atau tanpa baseline', () => {
    expect(
      classifyDrillProgress({
        ...base,
        afterMedianMs: base.beforeMedianMs - (DRILL_TIME_NOISE_MS - 1),
        afterAccuracy: base.beforeAccuracy + DRILL_ACCURACY_NOISE / 2,
      }),
    ).toBe('flat');
    expect(
      classifyDrillProgress({ ...base, sampleBefore: 0, beforeMedianMs: 0 }),
    ).toBe('flat');
  });
});
