import { describe, expect, it } from 'vitest';
import { BASE_CONFIG, PRESETS, buildPresetConfig, makeConfig } from '../src/engine/config';
import {
  generateDrillQuestions,
  generateSession,
  parseFocusTags,
} from '../src/engine/questionGenerator';
import { mulberry32 } from '../src/engine/rng';
import { describeTag, describeTags, pickDisplayTags } from '../src/lib/tags';
import type { GeneratedQuestion } from '../src/types';

const rng = (seed: number) => mulberry32(seed);

function expectNoConsecutiveDuplicates(qs: GeneratedQuestion[]): void {
  for (let i = 1; i < qs.length; i++) {
    expect(qs[i].signature, `duplikat beruntun pada indeks ${i}: ${qs[i].text}`).not.toBe(
      qs[i - 1].signature,
    );
  }
}

function countWhere(qs: GeneratedQuestion[], pred: (q: GeneratedQuestion) => boolean): number {
  return qs.filter(pred).length;
}

// ---------------------------------------------------------------------------
// Sesi drill 70/30
// ---------------------------------------------------------------------------
describe('generateDrillQuestions: 70% fokus + 30% acak', () => {
  const mulCfg = buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic')!); // Perkalian Dasar, 20 soal

  it('menghormati jumlah soal, anti-duplikat beruntun, & deterministik per seed', () => {
    const a = generateDrillQuestions(mulCfg, ['factor:7'], rng(1234));
    const b = generateDrillQuestions(mulCfg, ['factor:7'], rng(1234));
    const c = generateDrillQuestions(mulCfg, ['factor:7'], rng(5678));
    expect(a).toHaveLength(20);
    expect(a.map((q) => q.signature)).toEqual(b.map((q) => q.signature));
    expect(a.map((q) => q.signature)).not.toEqual(c.map((q) => q.signature));
    expectNoConsecutiveDuplicates(a);
    expectNoConsecutiveDuplicates(c);

    for (const q of a) {
      const m = /^(\d+) × (\d+)$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const x = Number(m![1]);
      const y = Number(m![2]);
      expect(x).toBeGreaterThanOrEqual(1);
      expect(x).toBeLessThanOrEqual(10);
      expect(y).toBeGreaterThanOrEqual(1);
      expect(y).toBeLessThanOrEqual(10);
      expect(q.answer).toBe(x * y);
    }
  });

  it('≈70% soal berasal dari pola fokus (faktor 7) dan sisanya acak', () => {
    const qs = generateDrillQuestions(mulCfg, ['factor:7'], rng(1234));
    const focused = countWhere(qs, (q) => q.tags.includes('factor:7'));
    // 70% dari 20 = 14 soal fokus; soal acak bisa kebetulan memuat faktor 7 juga.
    expect(focused).toBeGreaterThanOrEqual(14);
    expect(focused).toBeLessThan(20);

    const half = generateDrillQuestions(mulCfg, ['factor:7'], rng(1234), 20, 0.5);
    const focusedHalf = countWhere(half, (q) => q.tags.includes('factor:7'));
    expect(half).toHaveLength(20);
    expect(focusedHalf).toBeGreaterThanOrEqual(10);
    expect(focusedHalf).toBeLessThan(focused);
    expectNoConsecutiveDuplicates(half);
  });

  it('tanpa focusTags identik dengan generateSession biasa', () => {
    const drill = generateDrillQuestions(mulCfg, [], rng(99), 15);
    const plain = generateSession(mulCfg, rng(99), 15);
    expect(drill.map((q) => q.signature)).toEqual(plain.map((q) => q.signature));
    expect(generateDrillQuestions(mulCfg, ['   '], rng(99), 15).map((q) => q.signature)).toEqual(
      plain.map((q) => q.signature),
    );
  });

  it('jumlah soal kecil & pembulatan 70% tetap valid', () => {
    for (const total of [1, 2, 3, 5, 7, 10, 50]) {
      const qs = generateDrillQuestions(mulCfg, ['factor:3'], rng(50 + total), total);
      expect(qs).toHaveLength(total);
      expectNoConsecutiveDuplicates(qs);
    }
    const single = generateDrillQuestions(mulCfg, ['factor:3'], rng(7), 1);
    expect(single).toHaveLength(1);
    expect(single[0].tags).toContain('factor:3');
    expect(single[0].text).toMatch(/3 ×|× 3/);
  });

  it('fokus operasi: op:add pada Campuran Kilat → minimal 70% soal penjumlahan', () => {
    const mixed = buildPresetConfig(PRESETS[3]);
    const qs = generateDrillQuestions(mixed, ['op:add'], rng(4242), 20);
    expect(qs).toHaveLength(20);
    expectNoConsecutiveDuplicates(qs);
    const adds = countWhere(qs, (q) => q.tags.includes('op:add'));
    expect(adds).toBeGreaterThanOrEqual(14);
    for (const q of qs) {
      expect(['op:add', 'op:mul', 'op:pow']).toContain(q.tags.find((t) => t.startsWith('op:')));
    }
    for (const q of qs) {
      // Semua soal tetap valid terhadap konfigurasi Campuran Kilat.
      if (q.tags.includes('op:add')) expect(q.text).toMatch(/^\d+ \+ \d+$/);
      if (q.tags.includes('op:mul')) expect(q.text).toMatch(/^\d+ × \d+$/);
      if (q.tags.includes('op:pow')) expect(q.text).toMatch(/^\d+\^2$/);
    }
  });

  it('fokus kuadrat: square:11-20 memaksa basis 11–20 pada soal fokus', () => {
    const cfg = makeConfig({
      ...BASE_CONFIG,
      operations: ['pow'],
      powBaseRange: { min: 1, max: 30 },
      powExpRange: { min: 2, max: 2 },
      totalQuestions: 20,
    });
    const qs = generateDrillQuestions(cfg, ['square:11-20'], rng(8181));
    expect(qs).toHaveLength(20);
    expectNoConsecutiveDuplicates(qs);
    const focused = countWhere(qs, (q) => q.tags.includes('square:11-20'));
    expect(focused).toBeGreaterThanOrEqual(14);
    // Semua soal (fokus maupun acak) harus kuadrat basis 1–30.
    for (const q of qs) {
      const m = /^(\d+)\^2$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const base = Number(m![1]);
      expect(base).toBeGreaterThanOrEqual(1);
      expect(base).toBeLessThanOrEqual(30);
      expect(q.answer).toBe(base * base);
    }
  });

  it('fokus kubik: cube:1-10 memaksa eksponen 3 & basis bucket', () => {
    const cfg = makeConfig({
      ...BASE_CONFIG,
      operations: ['pow'],
      powBaseRange: { min: 1, max: 12 },
      powExpRange: { min: 3, max: 3 },
      totalQuestions: 20,
    });
    const qs = generateDrillQuestions(cfg, ['cube:1-10'], rng(5151));
    expect(qs).toHaveLength(20);
    expectNoConsecutiveDuplicates(qs);
    for (const q of qs) {
      const m = /^(\d+)\^3$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const base = Number(m![1]);
      expect(base).toBeGreaterThanOrEqual(1);
      expect(base).toBeLessThanOrEqual(12);
      expect(q.answer).toBe(base * base * base);
    }
    expect(countWhere(qs, (q) => q.tags.includes('cube:1-10'))).toBeGreaterThanOrEqual(14);

    // Bucket atas: cube:11-20 → basis 11–12.
    const upper = generateSession(cfg, rng(52), 20, ['cube:11-20']);
    for (const q of upper) {
      const m = /^(\d+)\^3$/.exec(q.text)!;
      expect(Number(m[1])).toBeGreaterThanOrEqual(11);
      expect(Number(m[1])).toBeLessThanOrEqual(12);
    }
  });

  it('fokus eksponen: pow:e3 memaksa pangkat 3 pada konfigurasi multi-eksponen', () => {
    const cfg = makeConfig({
      ...BASE_CONFIG,
      operations: ['pow'],
      powBaseRange: { min: 1, max: 12 },
      powExpRange: { min: 2, max: 10 },
      totalQuestions: 20,
    });
    const qs = generateDrillQuestions(cfg, ['pow:e3'], rng(6363));
    expect(qs).toHaveLength(20);
    expectNoConsecutiveDuplicates(qs);
    const focused = countWhere(qs, (q) => q.tags.includes('pow:e3'));
    expect(focused).toBeGreaterThanOrEqual(14);
    for (const q of qs) {
      const m = /^(\d+)\^(\d+)$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const base = Number(m![1]);
      const exp = Number(m![2]);
      expect(exp).toBeGreaterThanOrEqual(2);
      expect(exp).toBeLessThanOrEqual(10);
      expect(q.answer).toBe(Math.pow(base, exp));
      if (exp === 3) expect(base).toBeLessThanOrEqual(12);
    }
    for (const q of qs.filter((x) => x.tags.includes('pow:e3'))) {
      expect(q.text).toMatch(/\^3$/);
    }
  });
});

// ---------------------------------------------------------------------------
// parseFocusTags
// ---------------------------------------------------------------------------
describe('parseFocusTags', () => {
  it('mengurai op, factor, square, cube, dan pow:eN', () => {
    expect(parseFocusTags(['op:add', 'op:mul', 'factor:7', 'factor:9'])).toEqual({
      ops: ['add', 'mul'],
      factors: [7, 9],
      preferPow: false,
      squareRange: null,
      cubeRange: null,
      exp: null,
    });
    expect(parseFocusTags(['square:11-20'])).toEqual({
      ops: [],
      factors: [],
      preferPow: true,
      squareRange: { min: 11, max: 20 },
      cubeRange: null,
      exp: null,
    });
    expect(parseFocusTags(['cube:1-10'])).toEqual({
      ops: [],
      factors: [],
      preferPow: true,
      squareRange: null,
      cubeRange: { min: 1, max: 10 },
      exp: 3,
    });
    expect(parseFocusTags(['pow:e5'])).toMatchObject({ preferPow: true, exp: 5 });
    // Tag tak dikenal diabaikan tanpa error.
    expect(parseFocusTags(['has_carry:true', 'digits:2+2', 'op:bogus', 'factor:abc'])).toEqual({
      ops: [],
      factors: [],
      preferPow: false,
      squareRange: null,
      cubeRange: null,
      exp: null,
    });
  });
});

// ---------------------------------------------------------------------------
// Label tag
// ---------------------------------------------------------------------------
describe('lib/tags: label manusiawi', () => {
  it('describeTag memetakan seluruh jenis tag', () => {
    expect(describeTag('op:add')).toBe('Penjumlahan');
    expect(describeTag('op:mul')).toBe('Perkalian');
    expect(describeTag('op:pow')).toBe('Perpangkatan');
    expect(describeTag('op:sub')).toBe('Pengurangan');
    expect(describeTag('op:div')).toBe('Pembagian');
    expect(describeTag('factor:7')).toBe('Faktor 7');
    expect(describeTag('digits:2+2')).toBe('Penjumlahan 2+2 digit');
    expect(describeTag('digits:2-2')).toBe('Pengurangan 2−2 digit');
    expect(describeTag('digits:2x1')).toBe('Perkalian 2×1 digit');
    expect(describeTag('digits:3/2')).toBe('Pembagian 3÷2 digit');
    expect(describeTag('digits:aneh')).toBe('digits:aneh');
    expect(describeTag('multi:true')).toBe('Multi-operasi');
    expect(describeTag('multi:3')).toBe('3 operasi');
    expect(describeTag('has_carry:true')).toBe('Penjumlahan dengan simpanan');
    expect(describeTag('has_carry:false')).toBe('Penjumlahan tanpa simpanan');
    expect(describeTag('has_borrow:true')).toBe('Pengurangan dengan meminjam');
    expect(describeTag('has_borrow:false')).toBe('Pengurangan tanpa meminjam');
    expect(describeTag('negative:true')).toBe('Hasil negatif');
    expect(describeTag('square:1-10')).toBe('Kuadrat 1-10');
    expect(describeTag('square:11-20')).toBe('Kuadrat 11-20');
    expect(describeTag('cube:1-10')).toBe('Kubik 1-10');
    expect(describeTag('cube:11-20')).toBe('Kubik 11-20');
    expect(describeTag('pow:e2')).toBe('Pangkat 2');
    expect(describeTag('pow:e10')).toBe('Pangkat 10');
    expect(describeTag('ans:3d')).toBe('Jawaban 3 digit');
    expect(describeTag('lainnya')).toBe('lainnya');
    expect(describeTag('')).toBe('');
  });

  it('describeTags menggabungkan label dengan pemisah', () => {
    expect(describeTags(['factor:7', 'op:mul'])).toBe('Faktor 7 · Perkalian');
    expect(describeTags([])).toBe('');
    expect(describeTags(['op:add'], ' + ')).toBe('Penjumlahan');
  });

  it('pickDisplayTags memprioritaskan tag informatif & membatasi jumlah', () => {
    expect(
      pickDisplayTags(['ans:2d', 'has_carry:false', 'op:mul', 'factor:7', 'digits:1x1'], 3),
    ).toEqual(['factor:7', 'op:mul', 'digits:1x1']);
    expect(pickDisplayTags(['multi:true', 'pow:e2', 'square:11-20', 'op:pow'], 2)).toEqual([
      'square:11-20',
      'op:pow',
    ]);
    expect(pickDisplayTags(['op:mul', 'factor:3'], 5)).toEqual(['factor:3', 'op:mul']);
    expect(pickDisplayTags([], 3)).toEqual([]);
    // Tidak memutasi input.
    const input = ['ans:1d', 'op:add'];
    pickDisplayTags(input, 1);
    expect(input).toEqual(['ans:1d', 'op:add']);
  });
});
