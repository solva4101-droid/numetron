import type {
  AttemptDraft,
  DigitBaselineMap,
  PersonalBest,
  PersonalBestCheck,
  QuestionAttempt,
  SessionMetrics,
  SessionRecord,
  SessionRun,
} from '../types';
import { meanOf, medianOf } from './math';

/** Faktor outlier: waktu > 3× median sesi dianggap distraksi (bukan kelemahan permanen). */
export const OUTLIER_FACTOR = 3;

/** Akurasi minimum agar sebuah sesi cepat boleh dianggap rekor kecepatan. */
export const SPEED_PB_MIN_ACCURACY = 0.8;

/** Toleransi penurunan akurasi (poin rasio) saat mengejar rekor kecepatan. */
export const SPEED_PB_ACCURACY_TOLERANCE = 0.1;

// ---------------------------------------------------------------------------
// Outlier cap & normalisasi panjang digit
// ---------------------------------------------------------------------------

export interface OutlierResult {
  attempts: QuestionAttempt[];
  medianMs: number;
  outlierCount: number;
}

/**
 * Menandai `isOutlier: true` untuk soal dengan totalTimeMs > factor × median sesi.
 * Median dihitung dari seluruh soal (outlier sangat memengaruhi mean, bukan median).
 */
export function applyOutlierCap(attempts: AttemptDraft[], factor = OUTLIER_FACTOR): OutlierResult {
  const medianMs = medianOf(attempts.map((a) => a.totalTimeMs));
  const limit = medianMs * factor;
  let outlierCount = 0;
  const out: QuestionAttempt[] = attempts.map((a) => {
    const isOutlier = medianMs > 0 && a.totalTimeMs > limit;
    if (isOutlier) outlierCount += 1;
    return { ...a, isOutlier };
  });
  return { attempts: out, medianMs, outlierCount };
}

/**
 * Baseline median thinking time per panjang digit jawaban (outlier diabaikan)
 * agar ambang "lambat" dibandingkan terhadap soal dengan panjang jawaban setara.
 */
export function buildDigitBaselines(attempts: QuestionAttempt[]): DigitBaselineMap {
  const groups = new Map<string, number[]>();
  for (const a of attempts) {
    if (a.isOutlier) continue;
    const key = String(Math.abs(Math.trunc(a.correctAnswer)).toString().length);
    const list = groups.get(key);
    if (list) list.push(a.thinkingTimeMs);
    else groups.set(key, [a.thinkingTimeMs]);
  }
  const out: DigitBaselineMap = {};
  for (const [key, samples] of groups) {
    out[key] = { count: samples.length, medianMs: medianOf(samples) };
  }
  return out;
}

// ---------------------------------------------------------------------------
// Metrik sesi
// ---------------------------------------------------------------------------

/** Kecepatan efektif: soal per menit berdasarkan total waktu dinding sesi. */
export function computeSpeedPerMinute(totalQuestions: number, totalTimeMs: number): number {
  if (totalQuestions <= 0 || totalTimeMs <= 0) return 0;
  return Math.round((totalQuestions / (totalTimeMs / 60_000)) * 100) / 100;
}

/**
 * Ringkasan metrik satu sesi.
 * - Median dihitung dari SEMUA soal (robust terhadap distraksi).
 * - Rata-rata waktu & thinking memakai sampel non-outlier bila tersedia.
 */
export function computeSessionMetrics(
  attempts: QuestionAttempt[],
  totalTimeMs: number,
): SessionMetrics {
  const totalQuestions = attempts.length;
  let correctCount = 0;
  let outlierCount = 0;
  const times: number[] = [];
  const thinkings: number[] = [];
  const typings: number[] = [];
  const nonOutlierTimes: number[] = [];
  const nonOutlierThinkings: number[] = [];

  for (const a of attempts) {
    if (a.isCorrect) correctCount += 1;
    if (a.isOutlier) outlierCount += 1;
    times.push(a.totalTimeMs);
    thinkings.push(a.thinkingTimeMs);
    typings.push(a.typingTimeMs);
    if (!a.isOutlier) {
      nonOutlierTimes.push(a.totalTimeMs);
      nonOutlierThinkings.push(a.thinkingTimeMs);
    }
  }

  const avgTimeBase = nonOutlierTimes.length > 0 ? nonOutlierTimes : times;
  const avgThinkingBase = nonOutlierThinkings.length > 0 ? nonOutlierThinkings : thinkings;
  const safeTotalTime = Math.max(0, totalTimeMs);

  return {
    totalQuestions,
    correctCount,
    wrongCount: totalQuestions - correctCount,
    accuracy: totalQuestions > 0 ? correctCount / totalQuestions : 0,
    medianTimeMs: Math.round(medianOf(times)),
    avgTimeMs: Math.round(meanOf(avgTimeBase)),
    medianThinkingMs: Math.round(medianOf(thinkings)),
    avgThinkingMs: Math.round(meanOf(avgThinkingBase)),
    medianTypingMs: Math.round(medianOf(typings)),
    totalTimeMs: Math.round(safeTotalTime),
    outlierCount,
    speedPerMinute: computeSpeedPerMinute(totalQuestions, safeTotalTime),
  };
}

// ---------------------------------------------------------------------------
// Personal Best per configHash
// ---------------------------------------------------------------------------

export interface PersonalBestInput {
  accuracy: number;
  medianTimeMs: number;
}

/**
 * Membandingkan performa sesi terhadap Personal Best pada `configHash` yang sama.
 * - Sesi pertama untuk konfigurasi selalu menjadi rekor awal.
 * - Rekor akurasi: akurasi lebih tinggi (strict).
 * - Rekor kecepatan: median waktu lebih rendah, dengan syarat akurasi sesi
 *   ≥ 80% dan tidak turun > 10 poin rasio dari akurasi terbaik.
 * - `best` adalah rekor terbaru setelah sesi ini (atau rekor lama jika tidak pecah).
 */
export function checkPersonalBest(
  current: PersonalBestInput,
  previous: PersonalBest | null | undefined,
  configHash: string,
  opts: { sessionId?: string; achievedAt?: number } = {},
): PersonalBestCheck {
  const sessionId = opts.sessionId ?? '';
  const achievedAt = opts.achievedAt ?? Date.now();
  const accuracy = Math.min(1, Math.max(0, current.accuracy));
  const medianTimeMs = Math.max(0, current.medianTimeMs);

  if (!previous) {
    const best: PersonalBest = {
      configHash,
      bestAccuracy: accuracy,
      bestMedianTimeMs: medianTimeMs,
      achievedAt,
      sessionId,
    };
    return {
      isPersonalBest: true,
      isSpeedPb: true,
      isAccuracyPb: true,
      isFirstRecord: true,
      best,
    };
  }

  const isAccuracyPb = accuracy > previous.bestAccuracy;

  const prevBestMs = previous.bestMedianTimeMs > 0 ? previous.bestMedianTimeMs : Number.POSITIVE_INFINITY;
  const accuracyAllowsSpeed =
    accuracy >= SPEED_PB_MIN_ACCURACY &&
    accuracy >= previous.bestAccuracy - SPEED_PB_ACCURACY_TOLERANCE;
  const isSpeedPb = medianTimeMs > 0 && medianTimeMs < prevBestMs && accuracyAllowsSpeed;

  const isPersonalBest = isAccuracyPb || isSpeedPb;
  if (!isPersonalBest) {
    return { isPersonalBest: false, isSpeedPb: false, isAccuracyPb: false, isFirstRecord: false, best: previous };
  }

  const best: PersonalBest = {
    configHash,
    bestAccuracy: Math.max(previous.bestAccuracy, accuracy),
    bestMedianTimeMs: isSpeedPb ? medianTimeMs : previous.bestMedianTimeMs,
    achievedAt,
    sessionId,
  };
  return { isPersonalBest, isSpeedPb, isAccuracyPb, isFirstRecord: false, best };
}

/** Ambil rekor untuk configHash tertentu dari peta rekor (undefined jika belum ada). */
export function getPersonalBest(
  bests: Record<string, PersonalBest>,
  configHash: string,
): PersonalBest | undefined {
  return bests[configHash];
}

// ---------------------------------------------------------------------------
// Rekaman sesi (untuk penyimpanan IndexedDB di v0.3)
// ---------------------------------------------------------------------------

/** ID sesi unik yang ramah penyimpanan lokal. */
export function makeSessionId(now = Date.now(), random: () => number = Math.random): string {
  const rand = Math.floor(random() * 0xffffff)
    .toString(36)
    .padStart(4, '0');
  return `s_${now.toString(36)}_${rand}`;
}

/** Membentuk SessionRecord final dari run, attempts (dengan flag outlier), metrik, dan status PB. */
export function buildSessionRecord(
  run: SessionRun,
  attempts: QuestionAttempt[],
  metrics: SessionMetrics,
  opts: { id: string; isPersonalBest: boolean },
): SessionRecord {
  const cfg = run.config;
  const record: SessionRecord = {
    id: opts.id,
    configHash: cfg.configHash,
    config: cfg,
    timestamp: run.finishedAt,
    accuracy: metrics.accuracy,
    correctCount: metrics.correctCount,
    totalQuestions: metrics.totalQuestions,
    medianTimeMs: metrics.medianTimeMs,
    avgTimeMs: metrics.avgTimeMs,
    medianThinkingMs: metrics.medianThinkingMs,
    totalTimeMs: metrics.totalTimeMs,
    isPersonalBest: opts.isPersonalBest,
    attempts: attempts.slice(),
  };
  if (cfg.isWeaknessDrill) record.isDrill = true;
  return record;
}
