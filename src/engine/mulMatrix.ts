import type { MulCellStats, QuestionAttempt } from '../types';
import { digitLength, medianOf } from './math';
import { computeWeaknessScore } from './weaknessAnalyzer';

/** Window sampel thinking time per sel perkalian. */
export const MUL_CELL_WINDOW = 20;

/** Ukuran matriks heatmap perkalian dasar. */
export const MUL_MATRIX_MAX = 10;

export interface MulPair {
  a: number;
  b: number;
}

/**
 * Mengurai soal perkalian dasar murni berbentuk `a × b` dengan 1 ≤ a,b ≤ 10.
 * Soal multi-operasi atau faktor di luar 1-10 diabaikan.
 */
export function parseMulPair(text: string): MulPair | null {
  const m = /^\s*(\d+)\s*×\s*(\d+)\s*$/.exec(text);
  if (!m) return null;
  const x = Number(m[1]);
  const y = Number(m[2]);
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  if (x < 1 || x > MUL_MATRIX_MAX || y < 1 || y > MUL_MATRIX_MAX) return null;
  return x <= y ? { a: x, b: y } : { a: y, b: x };
}

/** Kunci kanonik sel (a ≤ b), mis. `7x8`. */
export function mulCellKey(a: number, b: number): string {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  return `${lo}x${hi}`;
}

/**
 * Menggabungkan attempt sesi ke agregat sel perkalian dasar.
 * Hanya sel yang tersentuh sesi ini yang dikembalikan (untuk bulkPut).
 */
export function mergeMulCells(
  existing: MulCellStats[],
  attempts: QuestionAttempt[],
  now: number,
  window = MUL_CELL_WINDOW,
): MulCellStats[] {
  const byKey = new Map<string, MulCellStats>();
  for (const cell of existing) byKey.set(cell.key, cell);

  interface Agg {
    a: number;
    b: number;
    count: number;
    wrong: number;
    outlier: number;
    samples: number[];
  }
  const agg = new Map<string, Agg>();
  for (const at of attempts) {
    const pair = parseMulPair(at.questionText);
    if (!pair) continue;
    const key = `${pair.a}x${pair.b}`;
    let g = agg.get(key);
    if (!g) {
      g = { a: pair.a, b: pair.b, count: 0, wrong: 0, outlier: 0, samples: [] };
      agg.set(key, g);
    }
    g.count += 1;
    if (!at.isCorrect) g.wrong += 1;
    if (at.isOutlier) g.outlier += 1;
    else g.samples.push(at.thinkingTimeMs);
  }

  const out: MulCellStats[] = [];
  for (const [key, g] of agg) {
    const prev = byKey.get(key);
    const recent = [...(prev?.recentThinkingMs ?? []), ...g.samples].slice(-window);
    out.push({
      key,
      a: g.a,
      b: g.b,
      totalAttempts: (prev?.totalAttempts ?? 0) + g.count,
      wrongCount: (prev?.wrongCount ?? 0) + g.wrong,
      outlierCount: (prev?.outlierCount ?? 0) + g.outlier,
      recentThinkingMs: recent,
      medianThinkingMs: Math.round(medianOf(recent)),
      updatedAt: now,
    });
  }
  return out;
}

export interface MulHeatmapCell {
  key: string;
  a: number;
  b: number;
  product: number;
  totalAttempts: number;
  wrongCount: number;
  outlierCount: number;
  medianThinkingMs: number;
  score: number;
  digitBucket: string;
}

export interface MulHeatmap {
  /** grid[a-1][b-1]; simetris karena a×b = b×a. */
  grid: Array<Array<MulHeatmapCell | null>>;
  /** Sel terisi (kanonik a ≤ b). */
  cells: MulHeatmapCell[];
  maxScore: number;
  sampledCells: number;
  baselineByDigits: Record<string, number>;
  overallBaselineMs: number;
}

/**
 * Membentuk matriks heatmap 10×10 dari agregat sel.
 * Skor tiap sel memakai `computeWeaknessScore` dengan baseline median thinking
 * dari sel-sel lain yang panjang digit jawabannya sama (normalisasi digit).
 */
export function buildMulHeatmap(stats: MulCellStats[]): MulHeatmap {
  const valid = stats.filter(
    (c) =>
      Number.isInteger(c.a) &&
      Number.isInteger(c.b) &&
      c.a >= 1 &&
      c.a <= MUL_MATRIX_MAX &&
      c.b >= 1 &&
      c.b <= MUL_MATRIX_MAX &&
      c.totalAttempts > 0,
  );

  const groups = new Map<string, number[]>();
  for (const c of valid) {
    if (c.medianThinkingMs <= 0) continue;
    const bucket = String(digitLength(c.a * c.b));
    const list = groups.get(bucket);
    if (list) list.push(c.medianThinkingMs);
    else groups.set(bucket, [c.medianThinkingMs]);
  }
  const baselineByDigits: Record<string, number> = {};
  for (const [bucket, samples] of groups) {
    baselineByDigits[bucket] = Math.round(medianOf(samples));
  }
  const allMedians = valid.filter((c) => c.medianThinkingMs > 0).map((c) => c.medianThinkingMs);
  const overallBaselineMs = Math.round(medianOf(allMedians));

  const grid: Array<Array<MulHeatmapCell | null>> = Array.from({ length: MUL_MATRIX_MAX }, () =>
    Array.from({ length: MUL_MATRIX_MAX }, () => null),
  );
  const cells: MulHeatmapCell[] = [];
  let maxScore = 0;

  for (const c of valid) {
    const lo = Math.min(c.a, c.b);
    const hi = Math.max(c.a, c.b);
    const key = `${lo}x${hi}`;
    const product = lo * hi;
    const digitBucket = String(digitLength(product));
    const baselineThinkingMs = baselineByDigits[digitBucket] ?? overallBaselineMs;
    const score = computeWeaknessScore({
      totalAttempts: c.totalAttempts,
      wrongCount: c.wrongCount,
      medianThinkingMs: c.medianThinkingMs,
      baselineThinkingMs,
    });
    const cell: MulHeatmapCell = {
      key,
      a: lo,
      b: hi,
      product,
      totalAttempts: c.totalAttempts,
      wrongCount: c.wrongCount,
      outlierCount: c.outlierCount,
      medianThinkingMs: c.medianThinkingMs,
      score,
      digitBucket,
    };
    grid[lo - 1][hi - 1] = cell;
    grid[hi - 1][lo - 1] = cell;
    cells.push(cell);
    if (score > maxScore) maxScore = score;
  }

  cells.sort((x, y) => x.a - y.a || x.b - y.b);
  return {
    grid,
    cells,
    maxScore,
    sampledCells: cells.length,
    baselineByDigits,
    overallBaselineMs,
  };
}
