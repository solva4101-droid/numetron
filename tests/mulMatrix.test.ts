import { describe, expect, it } from 'vitest';
import type { MulCellStats, QuestionAttempt } from '../src/types';
import {
  buildMulHeatmap,
  mergeMulCells,
  mulCellKey,
  parseMulPair,
} from '../src/engine/mulMatrix';

function attempt(p: Partial<QuestionAttempt> & { questionText: string; correctAnswer: number }): QuestionAttempt {
  return {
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

function cell(p: Partial<MulCellStats> & { a: number; b: number }): MulCellStats {
  const lo = Math.min(p.a, p.b);
  const hi = Math.max(p.a, p.b);
  return {
    key: `${lo}x${hi}`,
    a: lo,
    b: hi,
    totalAttempts: 4,
    wrongCount: 0,
    outlierCount: 0,
    recentThinkingMs: [1000],
    medianThinkingMs: 1000,
    updatedAt: 1,
    ...p,
  };
}

describe('mulMatrix: parseMulPair & mulCellKey', () => {
  it('mengurai perkalian dasar murni dan menormalkan urutan faktor', () => {
    expect(parseMulPair('7 × 8')).toEqual({ a: 7, b: 8 });
    expect(parseMulPair('8 × 7')).toEqual({ a: 7, b: 8 });
    expect(parseMulPair(' 10 × 1 ')).toEqual({ a: 1, b: 10 });
    expect(parseMulPair('1 × 1')).toEqual({ a: 1, b: 1 });
    expect(parseMulPair('10×10')).toEqual({ a: 10, b: 10 });
  });

  it('menolak soal di luar 1–10 atau bukan perkalian murni', () => {
    expect(parseMulPair('11 × 2')).toBeNull();
    expect(parseMulPair('0 × 5')).toBeNull();
    expect(parseMulPair('7 × 12')).toBeNull();
    expect(parseMulPair('3 + 4')).toBeNull();
    expect(parseMulPair('(2 × 3) + 1')).toBeNull();
    expect(parseMulPair('7 × 8 × 2')).toBeNull();
    expect(parseMulPair('7 x 8')).toBeNull();
    expect(parseMulPair('2^3')).toBeNull();
    expect(parseMulPair('')).toBeNull();
  });

  it('mulCellKey kanonik (a ≤ b)', () => {
    expect(mulCellKey(8, 7)).toBe('7x8');
    expect(mulCellKey(3, 3)).toBe('3x3');
    expect(mulCellKey(10, 1)).toBe('1x10');
  });
});

describe('mulMatrix: mergeMulCells', () => {
  it('mengagregasi attempt perkalian dasar; mengabaikan soal non-perkalian', () => {
    const attempts: QuestionAttempt[] = [
      attempt({ questionText: '8 × 7', correctAnswer: 56, thinkingTimeMs: 1200 }),
      attempt({
        questionText: '7 × 8',
        correctAnswer: 56,
        userAnswer: 55,
        isCorrect: false,
        thinkingTimeMs: 2000,
      }),
      attempt({ questionText: '7 × 8', correctAnswer: 56, thinkingTimeMs: 99999, isOutlier: true }),
      attempt({ questionText: '3 × 4 × 5', correctAnswer: 60, thinkingTimeMs: 5000 }),
      attempt({ questionText: '11 × 2', correctAnswer: 22, thinkingTimeMs: 5000 }),
      attempt({ questionText: '2 × 3', correctAnswer: 6, thinkingTimeMs: 700 }),
    ];
    const updated = mergeMulCells([], attempts, 12345);
    expect(updated).toHaveLength(2);

    const c78 = updated.find((c) => c.key === '7x8')!;
    expect(c78.a).toBe(7);
    expect(c78.b).toBe(8);
    expect(c78.totalAttempts).toBe(3);
    expect(c78.wrongCount).toBe(1);
    expect(c78.outlierCount).toBe(1);
    expect(c78.recentThinkingMs).toEqual([1200, 2000]);
    expect(c78.medianThinkingMs).toBe(1600);
    expect(c78.updatedAt).toBe(12345);

    const c23 = updated.find((c) => c.key === '2x3')!;
    expect(c23.totalAttempts).toBe(1);
    expect(c23.wrongCount).toBe(0);
    expect(c23.medianThinkingMs).toBe(700);
  });

  it('menggabungkan dengan sel lama, membatasi window 20 sampel, dan tidak memutasi input', () => {
    const prevSamples = Array.from({ length: 18 }, (_, i) => 1000 + i * 100); // 1000..2700
    const existing: MulCellStats[] = [
      cell({
        a: 4,
        b: 9,
        totalAttempts: 20,
        wrongCount: 2,
        outlierCount: 1,
        recentThinkingMs: prevSamples,
        medianThinkingMs: 1850,
        updatedAt: 1,
      }),
    ];
    const prevSnapshot = JSON.stringify(existing);
    const attempts: QuestionAttempt[] = [
      attempt({ questionText: '9 × 4', correctAnswer: 36, thinkingTimeMs: 5000 }),
      attempt({ questionText: '4 × 9', correctAnswer: 36, userAnswer: 30, isCorrect: false, thinkingTimeMs: 7000 }),
      attempt({ questionText: '4 × 9', correctAnswer: 36, thinkingTimeMs: 90_000, isOutlier: true }),
    ];
    const updated = mergeMulCells(existing, attempts, 999, 20);
    expect(JSON.stringify(existing)).toBe(prevSnapshot);
    expect(updated).toHaveLength(1);
    const m = updated[0];
    expect(m.key).toBe('4x9');
    expect(m.totalAttempts).toBe(23);
    expect(m.wrongCount).toBe(3);
    expect(m.outlierCount).toBe(2);
    expect(m.recentThinkingMs).toHaveLength(20);
    // 18 lama + 2 sampel non-outlier = 20 → seluruh 18 lama + 5000 + 7000
    expect(m.recentThinkingMs[0]).toBe(1000);
    expect(m.recentThinkingMs[17]).toBe(2700);
    expect(m.recentThinkingMs[18]).toBe(5000);
    expect(m.recentThinkingMs[19]).toBe(7000);
    expect(m.medianThinkingMs).toBe(1950); // rata-rata sampel ke-10 (1900) & ke-11 (2000)
    expect(m.updatedAt).toBe(999);

    // Window kecil: hanya 2 sampel terakhir yang disimpan.
    const small = mergeMulCells(existing, attempts, 1000, 2);
    expect(small[0].recentThinkingMs).toEqual([5000, 7000]);
  });

  it('hanya mengembalikan sel yang tersentuh; attempts kosong → array kosong', () => {
    const existing = [cell({ a: 2, b: 2 })];
    expect(mergeMulCells(existing, [], 5)).toEqual([]);
    const touched = mergeMulCells(existing, [attempt({ questionText: '2 × 3', correctAnswer: 6 })], 5);
    expect(touched.map((c) => c.key)).toEqual(['2x3']);
  });
});

describe('mulMatrix: buildMulHeatmap', () => {
  it('matriks kosong aman', () => {
    const map = buildMulHeatmap([]);
    expect(map.grid).toHaveLength(10);
    expect(map.grid.every((row) => row.length === 10 && row.every((c) => c === null))).toBe(true);
    expect(map.cells).toEqual([]);
    expect(map.maxScore).toBe(0);
    expect(map.sampledCells).toBe(0);
    expect(map.overallBaselineMs).toBe(0);
  });

  it('normalisasi digit: baseline per panjang digit jawaban & skor via computeWeaknessScore', () => {
    const stats: MulCellStats[] = [
      cell({ a: 2, b: 3, totalAttempts: 4, medianThinkingMs: 1000, recentThinkingMs: [1000] }), // 6 → 1 digit
      cell({ a: 2, b: 2, totalAttempts: 4, medianThinkingMs: 2000, recentThinkingMs: [2000] }), // 4 → 1 digit
      cell({ a: 7, b: 8, totalAttempts: 4, medianThinkingMs: 1500, recentThinkingMs: [1500] }), // 56 → 2 digit
      cell({ a: 9, b: 9, totalAttempts: 4, medianThinkingMs: 3000, recentThinkingMs: [3000] }), // 81 → 2 digit
    ];
    const map = buildMulHeatmap(stats);
    expect(map.baselineByDigits).toEqual({ '1': 1500, '2': 2250 });
    expect(map.overallBaselineMs).toBe(1750);
    expect(map.sampledCells).toBe(4);
    expect(map.cells.map((c) => c.key)).toEqual(['2x2', '2x3', '7x8', '9x9']);

    const find = (a: number, b: number) => map.grid[a - 1][b - 1]!;
    // Simetris: a×b = b×a menunjuk sel yang sama.
    expect(find(3, 2)).toBe(find(2, 3));
    expect(find(8, 7)).toBe(find(7, 8));
    expect(find(2, 3).key).toBe('2x3');
    expect(find(2, 3).product).toBe(6);

    // 2×3 lebih cepat dari baseline 1-digit → skor 0.
    expect(find(2, 3).score).toBe(0);
    // 7×8 lebih cepat dari baseline 2-digit → skor 0.
    expect(find(7, 8).score).toBe(0);
    // 2×2 = 2000/1500 → slowness 1/6; n=4 → conf 4/7 → 6.2
    expect(find(2, 2).score).toBe(6.2);
    // 9×9 = 3000/2250 → rasio sama → skor sama.
    expect(find(9, 9).score).toBe(6.2);
    expect(map.maxScore).toBe(6.2);
    expect(find(2, 2).digitBucket).toBe('1');
    expect(find(9, 9).digitBucket).toBe('2');
  });

  it('kesalahan menaikkan skor; sel tanpa sampel non-outlier tetap memakai rasio salah', () => {
    const stats: MulCellStats[] = [
      cell({ a: 7, b: 7, totalAttempts: 4, wrongCount: 0, medianThinkingMs: 1000 }), // baseline 2-digit = 1000
      cell({ a: 8, b: 8, totalAttempts: 4, wrongCount: 2, medianThinkingMs: 1000 }),
    ];
    const map = buildMulHeatmap(stats);
    const c77 = map.grid[6][6]!;
    const c88 = map.grid[7][7]!;
    expect(c77.score).toBe(0);
    // n=4, wrong 2 → 50% × 0.35 × 4/7 = 10.0
    expect(c88.score).toBe(10);
    expect(c88.wrongCount).toBe(2);

    const allOutlier: MulCellStats[] = [
      cell({
        a: 5,
        b: 5,
        totalAttempts: 4,
        wrongCount: 1,
        outlierCount: 2,
        recentThinkingMs: [],
        medianThinkingMs: 0,
      }),
      cell({ a: 6, b: 6, totalAttempts: 4, medianThinkingMs: 2000, recentThinkingMs: [2000] }),
    ];
    const map2 = buildMulHeatmap(allOutlier);
    const c55 = map2.grid[4][4]!;
    expect(c55.medianThinkingMs).toBe(0);
    // baseline dari sel lain yang punya median (2-digit = 2000); median 0 → slowness 0; salah 1/4 → 5.0
    expect(c55.score).toBe(5);
    expect(map2.baselineByDigits).toEqual({ '2': 2000 });
  });

  it('mengabaikan sel tidak valid / tanpa attempt', () => {
    const stats: MulCellStats[] = [
      cell({ a: 0, b: 5, totalAttempts: 3 }),
      cell({ a: 11, b: 2, totalAttempts: 3 }),
      cell({ a: 3, b: 4, totalAttempts: 0 }),
      cell({ a: 3, b: 3, totalAttempts: 1, medianThinkingMs: 500 }),
    ];
    const map = buildMulHeatmap(stats);
    expect(map.sampledCells).toBe(1);
    expect(map.grid[2][2]?.key).toBe('3x3');
    expect(map.grid[0][4]).toBeNull();
  });
});
