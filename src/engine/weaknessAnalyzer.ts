import type {
  DiagnosisQuestion,
  DigitBaselineMap,
  Operation,
  QuestionAttempt,
  SessionAnalysis,
  SessionConfig,
  SessionRun,
  WeaknessTagStats,
} from '../types';
import { ALL_OPERATIONS } from './config';
import { clamp01, digitLength, medianOf } from './math';
import { applyOutlierCap, buildDigitBaselines, computeSessionMetrics } from './statsCalculator';

export { OUTLIER_FACTOR, applyOutlierCap, buildDigitBaselines } from './statsCalculator';
export type { OutlierResult } from './statsCalculator';

/** Jumlah sampel terbaru yang disimpan per tag untuk tren & median. */
export const RECENT_WINDOW = 20;

// ---------------------------------------------------------------------------
// Tag yang relevan untuk profil kelemahan
// ---------------------------------------------------------------------------

/** Tag `ans:*` & `multi:*` hanya metadata soal — tidak dinilai sebagai kelemahan. */
export function isScoredTag(tag: string): boolean {
  if (!tag) return false;
  if (tag.startsWith('ans:')) return false;
  if (tag.startsWith('multi:')) return false;
  return true;
}

const DRILLABLE_OPS = new Set<string>(ALL_OPERATIONS.map((o) => `op:${o}`));

/**
 * Apakah tag dapat ditargetkan generator soal (lihat `parseFocusTags`):
 * op:*, factor:N, square:a-b, cube:a-b, pow:eN.
 */
export function isDrillableTag(tag: string): boolean {
  if (DRILLABLE_OPS.has(tag)) return true;
  if (tag.startsWith('factor:')) {
    const n = Number(tag.slice(7));
    return Number.isInteger(n) && n >= 1 && n <= 12;
  }
  if (/^(square|cube):\d+-\d+$/.test(tag)) return true;
  if (/^pow:e\d+$/.test(tag)) return true;
  return false;
}

/** Bobot kekhususan tag untuk memilih fokus drill (makin spesifik makin diprioritaskan). */
export function tagSpecificity(tag: string): number {
  if (tag.startsWith('factor:')) return 1.35;
  if (tag.startsWith('square:') || tag.startsWith('cube:')) return 1.25;
  if (tag.startsWith('op:')) return 0.8;
  if (tag.startsWith('pow:')) return 0.75;
  return 0.6;
}

// ---------------------------------------------------------------------------
// Skor kelemahan
// ---------------------------------------------------------------------------

export interface WeaknessScoreInput {
  totalAttempts: number;
  wrongCount: number;
  medianThinkingMs: number;
  baselineThinkingMs: number;
}

/**
 * Skor kelemahan terkalibrasi 0–100:
 *  - 65% komponen kelambatan: rasio median thinking vs baseline digit yang setara.
 *    Rasio 1× → 0; 2× → 0.5; ≥3× → 1.
 *  - 35% komponen akurasi: proporsi jawaban salah.
 *  - Dikalikan faktor kepercayaan sampel n / (n + 3) agar 1–2 sampel tidak divonis.
 */
export function computeWeaknessScore(input: WeaknessScoreInput): number {
  const n = Math.max(0, input.totalAttempts);
  if (n === 0) return 0;
  const wrongRatio = clamp01(input.wrongCount / n);
  let slowness = 0;
  if (input.baselineThinkingMs > 0 && input.medianThinkingMs > 0) {
    const ratio = input.medianThinkingMs / input.baselineThinkingMs;
    slowness = clamp01((ratio - 1) / 2);
  }
  const confidence = n / (n + 3);
  const raw = 0.65 * slowness + 0.35 * wrongRatio;
  return Math.round(1000 * confidence * raw + 1e-9) / 10;
}

// ---------------------------------------------------------------------------
// Agregasi WeaknessTagStats (inkremental per sesi)
// ---------------------------------------------------------------------------

/**
 * Menggabungkan hasil satu sesi ke tabel agregat WeaknessTagStats (immutable).
 * Hanya tag yang muncul di sesi ini yang dikembalikan (baris baru / terbarui).
 */
export function mergeTagStats(
  existing: WeaknessTagStats[],
  attempts: QuestionAttempt[],
  digitBaselines: DigitBaselineMap,
  now: number,
): WeaknessTagStats[] {
  const existingMap = new Map(existing.map((s) => [s.tag, s]));

  interface Accumulator {
    newCount: number;
    wrong: number;
    outlier: number;
    samples: number[];
    baselines: number[];
  }
  const acc = new Map<string, Accumulator>();

  const nonOutlierThinking = attempts.filter((a) => !a.isOutlier).map((a) => a.thinkingTimeMs);
  const overallBaseline = medianOf(nonOutlierThinking);

  for (const a of attempts) {
    const key = String(digitLength(a.correctAnswer));
    const base = digitBaselines[key]?.medianMs || overallBaseline || a.thinkingTimeMs;
    for (const tag of a.tags) {
      if (!isScoredTag(tag)) continue;
      let entry = acc.get(tag);
      if (!entry) {
        entry = { newCount: 0, wrong: 0, outlier: 0, samples: [], baselines: [] };
        acc.set(tag, entry);
      }
      entry.newCount += 1;
      if (!a.isCorrect) entry.wrong += 1;
      if (a.isOutlier) entry.outlier += 1;
      else {
        entry.samples.push(a.thinkingTimeMs);
        entry.baselines.push(base);
      }
    }
  }

  const updated: WeaknessTagStats[] = [];
  for (const [tag, e] of acc) {
    const prev = existingMap.get(tag);
    const recent = [...(prev?.recentThinkingMs ?? []), ...e.samples].slice(-RECENT_WINDOW);
    const totalAttempts = (prev?.totalAttempts ?? 0) + e.newCount;
    const wrongCount = (prev?.wrongCount ?? 0) + e.wrong;
    const outlierCount = (prev?.outlierCount ?? 0) + e.outlier;
    const medianThinkingMs = recent.length > 0 ? medianOf(recent) : 0;

    let baselineThinkingMs = prev?.baselineThinkingMs ?? 0;
    if (e.baselines.length > 0) {
      const newBaseline = medianOf(e.baselines);
      baselineThinkingMs = baselineThinkingMs > 0 ? (baselineThinkingMs + newBaseline) / 2 : newBaseline;
    }

    updated.push({
      tag,
      totalAttempts,
      wrongCount,
      outlierCount,
      medianThinkingMs: Math.round(medianThinkingMs),
      baselineThinkingMs: Math.round(baselineThinkingMs),
      recentThinkingMs: recent.map((v) => Math.round(v)),
      weaknessScore: computeWeaknessScore({
        totalAttempts,
        wrongCount,
        medianThinkingMs,
        baselineThinkingMs,
      }),
      updatedAt: now,
    });
  }
  return updated;
}

/** Gabungkan daftar lama dengan daftar yang baru diperbarui (entri baru menimpa yang lama). */
export function mergeStatLists(
  existing: WeaknessTagStats[],
  updated: WeaknessTagStats[],
): WeaknessTagStats[] {
  const map = new Map(existing.map((s) => [s.tag, s]));
  for (const s of updated) map.set(s.tag, s);
  return Array.from(map.values());
}

/** Urutkan tag terlemah berdasarkan weaknessScore (desc) dengan tie-breaker deterministik. */
export function rankWeakTags(
  stats: WeaknessTagStats[],
  opts: { limit?: number; minSamples?: number } = {},
): WeaknessTagStats[] {
  const limit = opts.limit ?? 5;
  const minSamples = opts.minSamples ?? 1;
  return stats
    .filter((s) => isScoredTag(s.tag) && s.totalAttempts >= minSamples)
    .slice()
    .sort(
      (a, b) =>
        b.weaknessScore - a.weaknessScore ||
        b.wrongCount - a.wrongCount ||
        b.medianThinkingMs - a.medianThinkingMs ||
        a.tag.localeCompare(b.tag),
    )
    .slice(0, limit);
}

function coveredBy(chosen: string, candidate: string): boolean {
  if (chosen === candidate) return true;
  // factor:N lebih spesifik daripada op:mul / op:div
  if (chosen.startsWith('factor:') && (candidate === 'op:mul' || candidate === 'op:div')) return true;
  // square:* / cube:* lebih spesifik daripada op:pow / pow:eN
  if (
    (chosen.startsWith('square:') || chosen.startsWith('cube:')) &&
    (candidate === 'op:pow' || candidate.startsWith('pow:'))
  ) {
    return true;
  }
  return false;
}

/**
 * Apakah tag drillable dapat ditargetkan pada konfigurasi sesi tertentu
 * (operasi & rentangnya kompatibel dengan generator).
 */
export function tagSupportedByConfig(tag: string, cfg: SessionConfig): boolean {
  if (tag.startsWith('op:')) {
    return cfg.operations.includes(tag.slice(3) as Operation);
  }
  if (tag.startsWith('factor:')) {
    return cfg.operations.includes('mul');
  }
  if (tag.startsWith('square:')) {
    if (!cfg.operations.includes('pow')) return false;
    const m = /^square:(\d+)-(\d+)$/.exec(tag);
    if (!m) return false;
    const lo = Math.max(cfg.powBaseRange.min, Number(m[1]));
    const hi = Math.min(cfg.powBaseRange.max, Number(m[2]), 30);
    return lo <= hi;
  }
  if (tag.startsWith('cube:')) {
    if (!cfg.operations.includes('pow') || cfg.powExpRange.min > 3 || cfg.powExpRange.max < 3) return false;
    const m = /^cube:(\d+)-(\d+)$/.exec(tag);
    if (!m) return false;
    const lo = Math.max(cfg.powBaseRange.min, Number(m[1]));
    const hi = Math.min(cfg.powBaseRange.max, Number(m[2]), 12);
    return lo <= hi;
  }
  if (tag.startsWith('pow:e')) {
    const n = Number(tag.slice(5));
    if (!Number.isFinite(n)) return false;
    return cfg.operations.includes('pow') && n >= cfg.powExpRange.min && n <= cfg.powExpRange.max;
  }
  return false;
}

/**
 * Memilih 1–N tag fokus yang bisa ditargetkan generator untuk sesi drill.
 * Hanya tag drillable dengan skor > 0; memprioritaskan tag spesifik (factor:7)
 * di atas tag umum (op:mul) agar latihan benar-benar tertarget.
 */
export function selectFocusTags(stats: WeaknessTagStats[], count = 2): string[] {
  const candidates = stats
    .filter((s) => s.weaknessScore > 0 && isDrillableTag(s.tag))
    .map((s) => ({ tag: s.tag, weight: s.weaknessScore * tagSpecificity(s.tag) }))
    .sort((a, b) => b.weight - a.weight || a.tag.localeCompare(b.tag));

  const picked: string[] = [];
  for (const c of candidates) {
    if (picked.length >= count) break;
    if (picked.some((p) => coveredBy(p, c.tag))) continue;
    picked.push(c.tag);
  }
  return picked;
}

// ---------------------------------------------------------------------------
// Diagnosis soal
// ---------------------------------------------------------------------------

/**
 * Memilih maksimal `limit` soal untuk kartu diagnosis:
 * utamakan soal salah (paling lama dulu), lalu soal benar yang paling lambat
 * (outlier distraksi tidak dimasukkan sebagai "lambat").
 */
export function pickDiagnosisQuestions(attempts: QuestionAttempt[], limit = 5): DiagnosisQuestion[] {
  const wrong = attempts
    .filter((a) => !a.isCorrect)
    .sort((a, b) => b.totalTimeMs - a.totalTimeMs)
    .slice(0, limit)
    .map<DiagnosisQuestion>((attempt) => ({ attempt, label: 'wrong' }));

  const slowCorrect = attempts
    .filter((a) => a.isCorrect && !a.isOutlier)
    .sort((a, b) => b.totalTimeMs - a.totalTimeMs);

  const out = wrong.slice();
  for (const attempt of slowCorrect) {
    if (out.length >= limit) break;
    out.push({ attempt, label: 'slow' });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Orkestrasi analisis satu sesi
// ---------------------------------------------------------------------------

/**
 * Menganalisis satu sesi selesai:
 * outlier cap → metrik → baseline digit → update WeaknessTagStats → ranking kelemahan
 * → pemilihan soal diagnosis → pemilihan tag fokus drill.
 *
 * `existingStats` adalah statistik historis SEBELUM sesi ini (boleh kosong).
 */
export function analyzeSession(
  run: SessionRun,
  existingStats: WeaknessTagStats[] = [],
  now: number = Date.now(),
): SessionAnalysis {
  const { attempts } = applyOutlierCap(run.attempts);
  const digitBaselines = buildDigitBaselines(attempts);
  const metrics = computeSessionMetrics(attempts, run.totalTimeMs);
  const updatedTagStats = mergeTagStats(existingStats, attempts, digitBaselines, now);
  const merged = mergeStatLists(existingStats, updatedTagStats);
  const weakTags = rankWeakTags(merged, { limit: 5 });
  const diagnosisQuestions = pickDiagnosisQuestions(attempts, 5);
  // Hanya tag yang kompatibel dengan konfigurasi sumber yang bisa dijadikan fokus drill.
  const focusStats = merged.filter(
    (s) => isDrillableTag(s.tag) && tagSupportedByConfig(s.tag, run.config),
  );
  const focusTags = selectFocusTags(focusStats, 2);
  return {
    run,
    attempts,
    metrics,
    digitBaselines,
    updatedTagStats,
    weakTags,
    diagnosisQuestions,
    focusTags,
  };
}

// ---------------------------------------------------------------------------
// Pembagian sesi drill 70/30 (dipakai v1.0)
// ---------------------------------------------------------------------------

/** Menghitung jumlah soal fokus (≈70%) dan acak (≈30%) untuk sesi drill. */
export function drillSplit(total: number, focusRatio = 0.7): { focused: number; random: number } {
  const n = Math.max(1, Math.round(total));
  const focused = Math.min(n, Math.max(1, Math.round(n * focusRatio)));
  return { focused, random: n - focused };
}
