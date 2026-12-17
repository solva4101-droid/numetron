import { describe, expect, it } from 'vitest';
import {
  BASE_CONFIG,
  PRESETS,
  buildPresetConfig,
  computeConfigHash,
  createCustomDraft,
  describeConfig,
  makeConfig,
  needsMinusButton,
  sanitizeConfig,
  type ConfigInput,
} from '../src/engine/config';
import {
  formatQuestion,
  generateQuestion,
  generateSession,
  hasAdditionCarry,
  hasMultiplicationCarry,
  hasSubtractionBorrow,
  squareBucket,
} from '../src/engine/questionGenerator';
import { mulberry32 } from '../src/engine/rng';
import type { Operation, SessionConfig } from '../src/types';

// ---------------------------------------------------------------------------
// Evaluator ekspresi independen (recursive descent) untuk memverifikasi KABATAKU
// ---------------------------------------------------------------------------
function evaluateExpression(input: string, exactDivision = false): number {
  const src = input.replace(/÷/g, '/').replace(/×/g, '*').replace(/−/g, '-').replace(/\^/g, '^');
  let pos = 0;

  const peek = () => src[pos];
  const skipSpaces = () => {
    while (src[pos] === ' ') pos++;
  };
  const parseNumber = (): number => {
    skipSpaces();
    const start = pos;
    while (pos < src.length && /[0-9]/.test(src[pos])) pos++;
    if (start === pos) throw new Error(`Angka diharapkan pada posisi ${pos} di "${input}"`);
    return Number(src.slice(start, pos));
  };
  const parsePrimary = (): number => {
    skipSpaces();
    if (peek() === '(') {
      pos++;
      const v = parseExpression();
      skipSpaces();
      if (peek() !== ')') throw new Error(`')' diharapkan di "${input}"`);
      pos++;
      return v;
    }
    return parseNumber();
  };
  const parseUnary = (): number => {
    skipSpaces();
    if (peek() === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };
  const parsePower = (): number => {
    const base = parseUnary();
    skipSpaces();
    if (peek() === '^') {
      pos++;
      return Math.pow(base, parsePower());
    }
    return base;
  };
  const parseTerm = (): number => {
    let value = parsePower();
    for (;;) {
      skipSpaces();
      const ch = peek();
      if (ch === '*' || ch === '/') {
        pos++;
        const rhs = parsePower();
        if (ch === '/' && exactDivision && (rhs === 0 || value % rhs !== 0)) {
          throw new Error(`Pembagian tidak exact: ${value} ÷ ${rhs} pada "${input}"`);
        }
        value = ch === '*' ? value * rhs : value / rhs;
      } else break;
    }
    return value;
  };
  const parseExpression = (): number => {
    let value = parseTerm();
    for (;;) {
      skipSpaces();
      const ch = peek();
      if (ch === '+' || ch === '-') {
        pos++;
        const rhs = parseTerm();
        value = ch === '+' ? value + rhs : value - rhs;
      } else break;
    }
    return value;
  };

  const result = parseExpression();
  skipSpaces();
  if (pos !== src.length) throw new Error(`Token tak terduga di "${input}" posisi ${pos}`);
  return result;
}

function digits(n: number): number {
  return Math.abs(n).toString().length;
}

function makeInput(overrides: Partial<ConfigInput>): ConfigInput {
  return { ...BASE_CONFIG, label: 'Test', ...overrides };
}

const rng = (seed: number) => mulberry32(seed);

// ---------------------------------------------------------------------------
// Hash & konfigurasi
// ---------------------------------------------------------------------------
describe('config: hash deterministik & sanitasi', () => {
  it('menghasilkan configHash yang sama untuk input yang sama', () => {
    const a = makeConfig(PRESETS.find((p) => p.id === 'mul-basic')!.config);
    const b = makeConfig(PRESETS.find((p) => p.id === 'mul-basic')!.config);
    expect(a.configHash).toBe(b.configHash);
    expect(a.configHash).toMatch(/^c[0-9a-f]{8}$/);
  });

  it('mengabaikan label, feedbackMode, totalQuestions, dan urutan operasi', () => {
    const a = makeConfig(
      makeInput({
        operations: ['add', 'mul'],
        totalQuestions: 10,
        feedbackMode: 'instant',
        label: 'A',
      }),
    );
    const b = makeConfig(
      makeInput({
        operations: ['mul', 'add'],
        totalQuestions: 50,
        feedbackMode: 'exam',
        label: 'B',
      }),
    );
    expect(a.configHash).toBe(b.configHash);
    expect(a.label).toBe('A');
    expect(b.label).toBe('B');
  });

  it('berubah jika parameter kesulitan berubah', () => {
    const base = makeConfig(PRESETS.find((p) => p.id === 'mul-basic')!.config);
    const variants = [
      makeConfig({ ...PRESETS.find((p) => p.id === 'mul-basic')!.config, mulRightRange: { min: 1, max: 12 } }),
      makeConfig({ ...PRESETS.find((p) => p.id === 'mul-basic')!.config, totalQuestions: 10, operations: ['add'] }),
      makeConfig({ ...PRESETS.find((p) => p.id === 'mul-basic')!.config, opsPerQuestion: 2 }),
      makeConfig({ ...PRESETS.find((p) => p.id === 'mul-basic')!.config, allowNegative: true }),
    ];
    for (const v of variants) expect(v.configHash).not.toBe(base.configHash);
    expect(new Set(PRESETS.map((p) => buildPresetConfig(p).configHash)).size).toBe(PRESETS.length);
  });

  it('menyimpan configHash yang konsisten dengan computeConfigHash', () => {
    const cfg = buildPresetConfig(PRESETS[2]);
    expect(computeConfigHash(cfg)).toBe(cfg.configHash);
  });

  it('menyanitasi batas tidak realistis', () => {
    const clean = sanitizeConfig(
      makeInput({
        operations: [],
        totalQuestions: 9999,
        opsPerQuestion: 9,
        powBaseRange: { min: 1, max: 500 },
        powExpRange: { min: 2, max: 99 },
        addRange: { min: 90, max: 10 },
        mulLeftRange: { min: 0, max: -5 },
        divDivisorRange: { min: 0, max: 500 },
      }),
    );
    expect(clean.operations).toEqual(['mul']);
    expect(clean.totalQuestions).toBe(200);
    expect(clean.opsPerQuestion).toBe(3);
    expect(clean.powBaseRange).toEqual({ min: 1, max: 30 });
    expect(clean.powExpRange).toEqual({ min: 2, max: 10 });
    expect(clean.addRange).toEqual({ min: 10, max: 90 });
    expect(clean.mulLeftRange).toEqual({ min: 1, max: 1 });
    expect(clean.divDivisorRange).toEqual({ min: 2, max: 99 });
  });

  it('mengisi label otomatis untuk mode custom & tombol minus mengikuti allowNegative', () => {
    const custom = makeConfig({ ...createCustomDraft(), label: '' });
    expect(custom.label).toMatch(/^Kustom/);
    expect(describeConfig(custom)).toBe(custom.label);
    expect(needsMinusButton(makeConfig(makeInput({ operations: ['sub'], allowNegative: false })))).toBe(false);
    expect(needsMinusButton(makeConfig(makeInput({ operations: ['sub'], allowNegative: true })))).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Preset & operasi tunggal
// ---------------------------------------------------------------------------
describe('generator: preset cepat', () => {
  it('Perkalian Dasar 1–10: faktor dalam rentang, jawaban benar, tag lengkap', () => {
    const cfg = buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic')!);
    const qs = generateSession(cfg, rng(101), 200);
    for (const q of qs) {
      const m = /^(\d+) × (\d+)$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const a = Number(m![1]);
      const b = Number(m![2]);
      expect(a).toBeGreaterThanOrEqual(1);
      expect(a).toBeLessThanOrEqual(10);
      expect(b).toBeGreaterThanOrEqual(1);
      expect(b).toBeLessThanOrEqual(10);
      expect(q.answer).toBe(a * b);
      expect(q.tags).toContain('op:mul');
      expect(q.tags).toContain(`factor:${a}`);
      expect(q.tags).toContain(`factor:${b}`);
      expect(q.tags).toContain(`digits:${digits(a)}x${digits(b)}`);
      expect(q.tags).toContain(`has_carry:${hasMultiplicationCarry(a, b)}`);
      expect(q.tags).toContain(`ans:${digits(q.answer)}d`);
      expect(q.signature).toBe(`${a}×${b}`);
    }
  });

  it('Tambah 2 Digit: operand 10-99 dan tag carry akurat', () => {
    const cfg = buildPresetConfig(PRESETS.find((p) => p.id === 'add-2digit')!);
    const qs = generateSession(cfg, rng(202), 200);
    for (const q of qs) {
      const m = /^(\d+) \+ (\d+)$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const a = Number(m![1]);
      const b = Number(m![2]);
      expect(a).toBeGreaterThanOrEqual(10);
      expect(a).toBeLessThanOrEqual(99);
      expect(b).toBeGreaterThanOrEqual(10);
      expect(b).toBeLessThanOrEqual(99);
      expect(q.answer).toBe(a + b);
      expect(q.tags).toContain('op:add');
      expect(q.tags).toContain('digits:2+2');
      expect(q.tags).toContain(`has_carry:${hasAdditionCarry(a, b)}`);
      expect(q.tags).toContain(`ans:${digits(a + b)}d`);
    }
    // Pastikan kedua kemungkinan carry muncul
    expect(qs.some((q) => q.tags.includes('has_carry:true'))).toBe(true);
    expect(qs.some((q) => q.tags.includes('has_carry:false'))).toBe(true);
  });

  it('Kuadrat Cepat: basis 1-20, eksponen 2, bucket square benar', () => {
    const cfg = buildPresetConfig(PRESETS.find((p) => p.id === 'square-1-20')!);
    const qs = generateSession(cfg, rng(303), 200);
    for (const q of qs) {
      const m = /^(\d+)\^(\d+)$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const base = Number(m![1]);
      const exp = Number(m![2]);
      expect(exp).toBe(2);
      expect(base).toBeGreaterThanOrEqual(1);
      expect(base).toBeLessThanOrEqual(20);
      expect(q.answer).toBe(base * base);
      expect(q.tags).toContain('op:pow');
      expect(q.tags).toContain('pow:e2');
      expect(q.tags).toContain(`square:${squareBucket(base)}`);
      expect(formatQuestion(q.text)).toBe(`${formatQuestion(`${base}^2`)}`);
    }
    expect(qs.some((q) => q.tags.includes('square:1-10'))).toBe(true);
    expect(qs.some((q) => q.tags.includes('square:11-20'))).toBe(true);
  });

  it('Campuran Kilat hanya memakai operasi yang dikonfigurasi', () => {
    const cfg = makeConfig({
      ...BASE_CONFIG,
      label: 'Campuran Kilat',
      operations: ['add', 'mul', 'pow'],
      addRange: { min: 10, max: 99 },
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      powBaseRange: { min: 1, max: 20 },
      powExpRange: { min: 2, max: 2 },
      totalQuestions: 20,
      gameMode: 'questions',
    });
    const qs = generateSession(cfg, rng(404), 300);
    const opsSeen = new Set<string>();
    for (const q of qs) {
      const opTags = q.tags.filter((t) => t.startsWith('op:'));
      expect(opTags).toHaveLength(1);
      expect(['op:add', 'op:mul', 'op:pow']).toContain(opTags[0]);
      opsSeen.add(opTags[0]);
      if (opTags[0] === 'op:add') {
        expect(q.text).toMatch(/^\d+ \+ \d+$/);
        expect(q.answer).toBeLessThanOrEqual(198);
      } else if (opTags[0] === 'op:mul') {
        expect(q.text).toMatch(/^\d+ × \d+$/);
        expect(q.answer).toBeLessThanOrEqual(100);
      } else {
        expect(q.text).toMatch(/^\d+\^2$/);
        expect(q.answer).toBeLessThanOrEqual(400);
      }
    }
    expect(opsSeen.size).toBe(3);
  });
});

describe('generator: aturan edge cases (FR-2)', () => {
  it('pembagian selalu exact integer', () => {
    const cfg = makeConfig(
      makeInput({
        operations: ['div'],
        divDivisorRange: { min: 2, max: 12 },
        divQuotientRange: { min: 2, max: 12 },
      }),
    );
    const qs = generateSession(cfg, rng(505), 400);
    for (const q of qs) {
      const m = /^(\d+) ÷ (\d+)$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const dividend = Number(m![1]);
      const divisor = Number(m![2]);
      expect(divisor).toBeGreaterThanOrEqual(2);
      expect(divisor).toBeLessThanOrEqual(12);
      expect(dividend % divisor).toBe(0);
      expect(q.answer).toBe(dividend / divisor);
      expect(q.answer).toBeGreaterThanOrEqual(2);
      expect(q.answer).toBeLessThanOrEqual(12);
      expect(q.tags).toContain('op:div');
    }
  });

  it('pengurangan default tidak pernah negatif', () => {
    const cfg = makeConfig(
      makeInput({ operations: ['sub'], subRange: { min: 10, max: 99 }, allowNegative: false }),
    );
    const qs = generateSession(cfg, rng(606), 400);
    for (const q of qs) {
      const m = /^(\d+) - (\d+)$/.exec(q.text);
      expect(m).not.toBeNull();
      const a = Number(m![1]);
      const b = Number(m![2]);
      expect(a).toBeGreaterThanOrEqual(b);
      expect(q.answer).toBe(a - b);
      expect(q.answer).toBeGreaterThanOrEqual(0);
      expect(q.tags).not.toContain('negative:true');
      expect(q.tags).toContain(`has_borrow:${hasSubtractionBorrow(a, b)}`);
    }
  });

  it('pengurangan dengan allowNegative menghasilkan soal negatif', () => {
    const cfg = makeConfig(
      makeInput({ operations: ['sub'], subRange: { min: 10, max: 99 }, allowNegative: true }),
    );
    const qs = generateSession(cfg, rng(707), 600);
    const negatives = qs.filter((q) => q.answer < 0);
    expect(negatives.length).toBeGreaterThan(20);
    for (const q of negatives) {
      expect(q.tags).toContain('negative:true');
      const m = /^(\d+) - (\d+)$/.exec(q.text)!;
      expect(q.answer).toBe(Number(m[1]) - Number(m[2]));
    }
    for (const q of qs) {
      const m = /^(\d+) - (\d+)$/.exec(q.text)!;
      expect(q.answer).toBe(Number(m[1]) - Number(m[2]));
    }
  });

  it('batas realistis perpangkatan: kuadrat ≤ 30, kubik ≤ 12, pangkat tinggi basis ≤ 5', () => {
    const cfg = makeConfig(
      makeInput({
        operations: ['pow'],
        powBaseRange: { min: 1, max: 30 },
        powExpRange: { min: 2, max: 10 },
      }),
    );
    const qs = generateSession(cfg, rng(808), 600);
    let sawSquare = false;
    let sawCube = false;
    let sawHigh = false;
    for (const q of qs) {
      const m = /^(\d+)\^(\d+)$/.exec(q.text);
      expect(m, q.text).not.toBeNull();
      const base = Number(m![1]);
      const exp = Number(m![2]);
      expect(exp).toBeGreaterThanOrEqual(2);
      expect(exp).toBeLessThanOrEqual(10);
      expect(q.answer).toBe(Math.pow(base, exp));
      expect(Number.isSafeInteger(q.answer)).toBe(true);
      expect(Math.abs(q.answer)).toBeLessThanOrEqual(999_999);
      if (exp === 2) {
        expect(base).toBeLessThanOrEqual(30);
        sawSquare = true;
      } else if (exp === 3) {
        expect(base).toBeLessThanOrEqual(12);
        sawCube = true;
      } else {
        expect(base).toBeLessThanOrEqual(5);
        sawHigh = true;
      }
    }
    expect(sawSquare).toBe(true);
    expect(sawCube).toBe(true);
    expect(sawHigh).toBe(true);
  });

  it('eksponen tidak realistis untuk rentang basis diturunkan ke kuadrat yang valid', () => {
    const cfg = makeConfig(
      makeInput({
        operations: ['pow'],
        powBaseRange: { min: 21, max: 30 },
        powExpRange: { min: 3, max: 3 },
      }),
    );
    const qs = generateSession(cfg, rng(909), 100);
    for (const q of qs) {
      const m = /^(\d+)\^(\d+)$/.exec(q.text)!;
      const base = Number(m[1]);
      const exp = Number(m[2]);
      expect(exp).toBe(2);
      expect(base).toBeGreaterThanOrEqual(21);
      expect(base).toBeLessThanOrEqual(30);
      expect(q.answer).toBe(base * base);
    }
  });

  it('anti-duplikat beruntun untuk perkalian 1×1 (ruang variasi sempit)', () => {
    const cfg = makeConfig(
      makeInput({
        operations: ['mul'],
        mulLeftRange: { min: 1, max: 9 },
        mulRightRange: { min: 1, max: 9 },
      }),
    );
    const qs = generateSession(cfg, rng(1010), 120);
    for (let i = 1; i < qs.length; i++) {
      expect(qs[i].signature).not.toBe(qs[i - 1].signature);
    }
    // 20 soal pertama sebisa mungkin unik (tidak mengulang soal yang sama)
    const first20 = qs.slice(0, 20).map((q) => q.signature);
    expect(new Set(first20).size).toBe(20);
  });

  it('menghormati jumlah soal custom & deterministik untuk seed yang sama', () => {
    const cfg = makeConfig(PRESETS.find((p) => p.id === 'mul-basic')!.config);
    const a = generateSession(cfg, rng(11), 37);
    const b = generateSession(cfg, rng(11), 37);
    const c = generateSession(cfg, rng(12), 37);
    expect(a).toHaveLength(37);
    expect(a.map((q) => q.signature)).toEqual(b.map((q) => q.signature));
    expect(a.map((q) => q.signature)).not.toEqual(c.map((q) => q.signature));
    expect(generateSession(cfg, rng(11))).toHaveLength(cfg.totalQuestions);
  });

  it('tidak pernah menghasilkan duplikat beruntun pada semua preset (mode exam & instant)', () => {
    for (const preset of PRESETS) {
      const cfg = buildPresetConfig({ ...preset, config: { ...preset.config, feedbackMode: 'exam' } });
      const qs = generateSession(cfg, rng(4321), 150);
      for (let i = 1; i < qs.length; i++) {
        expect(qs[i].signature).not.toBe(qs[i - 1].signature);
      }
      for (const q of qs) {
        expect(Number.isFinite(q.answer)).toBe(true);
        expect(Number.isInteger(q.answer)).toBe(true);
        expect(q.text.length).toBeGreaterThan(2);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Multi-operasi & KABATAKU
// ---------------------------------------------------------------------------
const TWO_OP_COMBOS: Operation[][] = [
  ['add', 'mul'],
  ['add', 'sub'],
  ['add', 'div'],
  ['mul', 'sub'],
  ['mul', 'div'],
  ['mul', 'pow'],
  ['pow', 'add'],
  ['pow', 'sub'],
  ['sub', 'div'],
  ['add'],
  ['mul'],
  ['sub'],
  ['div'],
  ['pow'],
];

const THREE_OP_COMBOS: Operation[][] = [
  ['add', 'mul', 'sub'],
  ['add', 'mul', 'div'],
  ['add', 'mul', 'pow'],
  ['pow', 'sub', 'mul'],
  ['add', 'sub'],
  ['mul', 'add', 'pow'],
  ['add', 'div'],
  ['sub'],
  ['div'],
  ['pow'],
  ['mul'],
  ['add'],
];

function fullConfig(ops: Operation[], opsPerQuestion: number, extra: Partial<ConfigInput> = {}): SessionConfig {
  return makeConfig(
    makeInput({
      operations: ops,
      opsPerQuestion,
      addRange: { min: 10, max: 99 },
      subRange: { min: 10, max: 99 },
      mulLeftRange: { min: 2, max: 12 },
      mulRightRange: { min: 2, max: 12 },
      divDivisorRange: { min: 2, max: 9 },
      divQuotientRange: { min: 2, max: 9 },
      powBaseRange: { min: 2, max: 20 },
      powExpRange: { min: 2, max: 2 },
      ...extra,
    }),
  );
}

describe('generator: multi-operasi KABATAKU / PEMDAS', () => {
  it('jawaban selalu sama dengan evaluator ekspresi independen (2 operasi, semua kombinasi)', () => {
    let multiCount = 0;
    for (const ops of TWO_OP_COMBOS) {
      const cfg = fullConfig(ops, 2);
      const qs = generateSession(cfg, rng(2000 + ops.length * 17 + ops[0].charCodeAt(0)), 120);
      for (const q of qs) {
        expect(Number.isInteger(q.answer), `${q.text} → ${q.answer}`).toBe(true);
        expect(Math.abs(q.answer)).toBeLessThanOrEqual(999_999);
        expect(evaluateExpression(q.text), q.text).toBe(q.answer);
        if (q.tags.includes('multi:true')) {
          multiCount++;
          expect(q.tags).toContain('multi:2');
        }
      }
    }
    expect(multiCount).toBeGreaterThan(1000);
  });

  it('jawaban selalu sama dengan evaluator ekspresi independen (3 operasi)', () => {
    let multi3 = 0;
    for (const ops of THREE_OP_COMBOS) {
      const cfg = fullConfig(ops, 3);
      const qs = generateSession(cfg, rng(3000 + ops.length * 31 + ops[0].charCodeAt(0)), 120);
      for (const q of qs) {
        expect(Number.isInteger(q.answer), `${q.text} → ${q.answer}`).toBe(true);
        expect(evaluateExpression(q.text), q.text).toBe(q.answer);
        if (q.tags.includes('multi:true')) {
          multi3++;
          expect(q.tags).toContain('multi:3');
        }
      }
    }
    expect(multi3).toBeGreaterThan(900);
  });

  it('multi-operasi benar-benar dihasilkan (bukan fallback operasi tunggal)', () => {
    for (const [ops, opq] of [
      [['add', 'mul'], 2],
      [['add', 'mul', 'pow'], 2],
      [['add', 'mul', 'pow'], 3],
      [['mul', 'div'], 2],
      [['sub', 'mul'], 2],
      [['add', 'div'], 3],
    ] as Array<[Operation[], number]>) {
      const cfg = fullConfig(ops, opq);
      const qs = generateSession(cfg, rng(777 + opq * 13 + ops.length), 80);
      const multi = qs.filter((q) => q.tags.includes(`multi:${opq}`));
      expect(multi.length, `ops=${ops.join(',')} opq=${opq}`).toBeGreaterThan(70);
    }
  });

  it('menampilkan tanda kurung eksplisit saat urutan evaluasi diubah', () => {
    const cfg = fullConfig(['add', 'mul'], 2);
    const texts = generateSession(cfg, rng(55), 300).map((q) => q.text);
    const grouped = texts.filter((t) => t.includes('('));
    const standard = texts.filter((t) => !t.includes('('));
    expect(grouped.length).toBeGreaterThan(20);
    expect(standard.length).toBeGreaterThan(20);
    for (const t of grouped) {
      // (a + b) × c, a × (b + c), atau (a + b) × c + d — kurung mengubah urutan alami
      expect(t).toMatch(
        /^(\(\d+ \+ \d+\) × \d+|\d+ × \(\d+ \+ \d+\)|\(\d+ \+ \d+\) × \d+ \+ \d+)$/,
      );
    }
    for (const t of standard) {
      // a + b × c, a × b + c, a × (b + c) tidak ada, atau a × b × c → tanpa kurung
      expect(t).toMatch(/^(\d+ \+ \d+ × \d+|\d+ × \d+ \+ \d+|\d+ × \d+ × \d+|\d+ \+ \d+ \+ \d+)$/);
    }
  });

  it('pembagian pada multi-operasi selalu exact dan tidak ada pembagian tak bulat', () => {
    for (const [ops, opq] of [
      [['add', 'div'], 2],
      [['div', 'mul'], 2],
      [['mul', 'div'], 2],
      [['add', 'div', 'mul'], 3],
      [['add', 'mul', 'div'], 3],
      [['add', 'div'], 3],
    ] as Array<[Operation[], number]>) {
      const cfg = fullConfig(ops, opq);
      const qs = generateSession(cfg, rng(4242 + opq), 150);
      for (const q of qs) {
        // exactDivision=true → evaluator melempar error bila ada langkah pembagian yang tidak bulat
        expect(() => evaluateExpression(q.text, true), q.text).not.toThrow();
        expect(evaluateExpression(q.text, true), q.text).toBe(q.answer);
        expect(Number.isInteger(q.answer)).toBe(true);
      }
    }
  });

  it('tanpa allowNegative, hasil multi-operasi berpengurangan tidak pernah negatif', () => {
    for (const ops of [
      ['sub', 'mul'],
      ['mul', 'sub'],
      ['add', 'sub'],
      ['pow', 'sub'],
      ['pow', 'sub', 'mul'],
      ['add', 'mul', 'sub'],
      ['mul', 'sub', 'add'],
      ['pow', 'add', 'sub'],
      ['pow', 'sub'],
    ] as Operation[][]) {
      const cfg = fullConfig(ops, ops.length === 2 ? 2 : 3, { allowNegative: false });
      const qs = generateSession(cfg, rng(9000 + ops.join('').length + ops[0].charCodeAt(0)), 200);
      for (const q of qs) {
        expect(evaluateExpression(q.text), q.text).toBe(q.answer);
        expect(q.answer, q.text).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// Focus tags (fondasi sesi drill)
// ---------------------------------------------------------------------------
describe('generator: focusTags', () => {
  it('factor:7 memaksa faktor 7 pada perkalian', () => {
    const cfg = buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic')!);
    const qs = generateSession(cfg, rng(31), 100, ['factor:7']);
    for (const q of qs) {
      const m = /^(\d+) × (\d+)$/.exec(q.text)!;
      expect([Number(m[1]), Number(m[2])]).toContain(7);
      expect(q.tags).toContain('factor:7');
    }
  });

  it('square:11-20 memfokuskan kuadrat basis 11–20', () => {
    const cfg = makeConfig(
      makeInput({
        operations: ['pow'],
        powBaseRange: { min: 1, max: 30 },
        powExpRange: { min: 2, max: 2 },
      }),
    );
    const qs = generateSession(cfg, rng(32), 100, ['square:11-20']);
    for (const q of qs) {
      const m = /^(\d+)\^2$/.exec(q.text)!;
      const base = Number(m[1]);
      expect(base).toBeGreaterThanOrEqual(11);
      expect(base).toBeLessThanOrEqual(20);
      expect(q.tags).toContain('square:11-20');
    }
  });

  it('op:add pada konfigurasi campuran hanya menghasilkan penjumlahan', () => {
    const cfg = buildPresetConfig(PRESETS[3]);
    const qs = generateSession(cfg, rng(33), 120, ['op:add']);
    for (const q of qs) {
      expect(q.tags).toContain('op:add');
      expect(q.text).toMatch(/^\d+ \+ \d+$/);
    }
  });

  it('generateQuestion tunggal menghormati focusTags', () => {
    const cfg = buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic')!);
    const r = rng(34);
    for (let i = 0; i < 50; i++) {
      const q = generateQuestion(cfg, r, ['factor:8']);
      const m = /^(\d+) × (\d+)$/.exec(q.text)!;
      expect([Number(m[1]), Number(m[2])]).toContain(8);
    }
  });
});

// ---------------------------------------------------------------------------
// Helper murni & format
// ---------------------------------------------------------------------------
describe('helper pola & format soal', () => {
  it('deteksi carry penjumlahan', () => {
    expect(hasAdditionCarry(12, 34)).toBe(false);
    expect(hasAdditionCarry(15, 27)).toBe(true);
    expect(hasAdditionCarry(95, 5)).toBe(true);
    expect(hasAdditionCarry(10, 10)).toBe(false);
    expect(hasAdditionCarry(99, 1)).toBe(true);
  });

  it('deteksi borrow pengurangan', () => {
    expect(hasSubtractionBorrow(99, 23)).toBe(false);
    expect(hasSubtractionBorrow(52, 27)).toBe(true);
    expect(hasSubtractionBorrow(100, 23)).toBe(true);
    expect(hasSubtractionBorrow(8, 3)).toBe(false);
  });

  it('deteksi carry perkalian', () => {
    expect(hasMultiplicationCarry(2, 3)).toBe(false);
    expect(hasMultiplicationCarry(7, 8)).toBe(true);
    expect(hasMultiplicationCarry(23, 4)).toBe(true);
    expect(hasMultiplicationCarry(12, 3)).toBe(false);
    expect(hasMultiplicationCarry(12, 1)).toBe(false);
    expect(hasMultiplicationCarry(47, 2)).toBe(true);
  });

  it('bucket kuadrat', () => {
    expect(squareBucket(1)).toBe('1-10');
    expect(squareBucket(10)).toBe('1-10');
    expect(squareBucket(11)).toBe('11-20');
    expect(squareBucket(20)).toBe('11-20');
    expect(squareBucket(21)).toBe('21-30');
    expect(squareBucket(30)).toBe('21-30');
  });

  it('format tampilan soal', () => {
    expect(formatQuestion('12^2')).toBe('12²');
    expect(formatQuestion('2^10')).toBe('2¹⁰');
    expect(formatQuestion('5^3')).toBe('5³');
    expect(formatQuestion('12 - 5')).toBe('12 − 5');
    expect(formatQuestion('(3 + 4) × 5')).toBe('(3 + 4) × 5');
    expect(formatQuestion('(13 - 5) × 4')).toBe('(13 − 5) × 4');
  });
});
