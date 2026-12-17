import type { DrillProgress, QuestionAttempt, SessionConfig } from '../types';
import { clamp01, medianOf } from './math';

/** Ambang noise agar perubahan kecil tidak dianggap membaik/memburuk. */
export const DRILL_TIME_NOISE_MS = 50;
export const DRILL_ACCURACY_NOISE = 0.005;

export type DrillVerdict = 'improved' | 'declined' | 'mixed' | 'flat';

/**
 * Menghitung perbandingan sebelum vs sesudah untuk sesi "Perkuat Bagian Ini".
 *
 * - `before` diambil dari snapshot `config.drill.before` yang disimpan saat drill dibuat.
 * - `after` dihitung dari attempt sesi drill yang menyentuh minimal satu tag fokus
 *   (`drill.tags` / `targetTags`). Median thinking time mengecualikan outlier; bila semua
 *   attempt outlier, median dihitung dari seluruh attempt yang cocok.
 *
 * Mengembalikan `null` bila bukan sesi drill, tidak ada tag fokus, atau tidak ada attempt
 * yang cocok dengan pola fokus.
 */
export function computeDrillProgress(
  config: SessionConfig,
  attempts: readonly QuestionAttempt[],
): DrillProgress | null {
  const drill = config.drill;
  if (!config.isWeaknessDrill || !drill) return null;

  const tags = Array.from(
    new Set(
      [...(drill.tags ?? []), ...(config.targetTags ?? [])]
        .map((t) => t.trim())
        .filter((t) => t.length > 0),
    ),
  );
  if (tags.length === 0) return null;

  const tagSet = new Set(tags);
  const matched = attempts.filter((attempt) => attempt.tags.some((t) => tagSet.has(t)));
  if (matched.length === 0) return null;

  const correct = matched.reduce((sum, attempt) => sum + (attempt.isCorrect ? 1 : 0), 0);
  const nonOutlierTimes = matched
    .filter((attempt) => !attempt.isOutlier)
    .map((attempt) => attempt.thinkingTimeMs);
  const allTimes = matched.map((attempt) => attempt.thinkingTimeMs);
  const medianTimes = nonOutlierTimes.length > 0 ? nonOutlierTimes : allTimes;

  return {
    tags,
    beforeMedianMs: Math.max(0, Math.round(drill.before.medianThinkingMs)),
    afterMedianMs: Math.max(0, Math.round(medianOf(medianTimes))),
    beforeAccuracy: clamp01(drill.before.accuracy),
    afterAccuracy: correct / matched.length,
    sampleBefore: Math.max(0, Math.round(drill.before.sampleSize)),
    sampleAfter: matched.length,
  };
}

/** True bila ada baseline sebelum yang cukup untuk dibandingkan. */
export function hasDrillBaseline(progress: DrillProgress): boolean {
  return progress.sampleBefore > 0 && progress.beforeMedianMs > 0;
}

/** Klasifikasikan hasil drill untuk copy indikator progres. */
export function classifyDrillProgress(progress: DrillProgress): DrillVerdict {
  if (!hasDrillBaseline(progress)) return 'flat';

  const timeImproved = progress.afterMedianMs <= progress.beforeMedianMs - DRILL_TIME_NOISE_MS;
  const timeWorse = progress.afterMedianMs >= progress.beforeMedianMs + DRILL_TIME_NOISE_MS;
  const accuracyImproved = progress.afterAccuracy >= progress.beforeAccuracy + DRILL_ACCURACY_NOISE;
  const accuracyWorse = progress.afterAccuracy <= progress.beforeAccuracy - DRILL_ACCURACY_NOISE;

  const improvedCount = Number(timeImproved) + Number(accuracyImproved);
  const worseCount = Number(timeWorse) + Number(accuracyWorse);

  if (improvedCount > 0 && worseCount === 0) return 'improved';
  if (worseCount > 0 && improvedCount === 0) return 'declined';
  if (improvedCount > 0 && worseCount > 0) return 'mixed';
  return 'flat';
}
