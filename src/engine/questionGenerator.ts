import type { GeneratedQuestion, Operation, Range, SessionConfig } from '../types';
import {
  ALL_OPERATIONS,
  LIMITS,
  MAX_ANSWER_MAGNITUDE,
  POW_BASE_CAP_BY_EXP,
  makeConfig,
  type ConfigInput,
} from './config';
import { createRng, pickOne, randInt, shuffle, type Rng } from './rng';

// ---------------------------------------------------------------------------
// Utilitas angka & pola
// ---------------------------------------------------------------------------

export function digitCount(n: number): number {
  return Math.abs(Math.trunc(n)).toString().length;
}

export function inRange(n: number, r: Range): boolean {
  return n >= r.min && n <= r.max;
}

/** Apakah penjumlahan a + b melibatkan carry (simpan) pada minimal satu kolom digit. */
export function hasAdditionCarry(a: number, b: number): boolean {
  let x = Math.abs(a);
  let y = Math.abs(b);
  let carry = 0;
  while (x > 0 || y > 0) {
    const s = (x % 10) + (y % 10) + carry;
    if (s >= 10) return true;
    carry = Math.floor(s / 10);
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return carry > 0;
}

/** Apakah pengurangan a − b (a ≥ b ≥ 0) melibatkan pinjam (borrow). */
export function hasSubtractionBorrow(a: number, b: number): boolean {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y > 0) {
    if (x % 10 < y % 10) return true;
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return false;
}

/**
 * Apakah perkalian a × b melibatkan carry pada perkalian bersusun.
 * Carry terjadi bila ada perkalian satu digit × satu digit yang hasilnya ≥ 10
 * (mis. 47 × 2 → 7 × 2 = 14 carry; 12 × 3 → 2×3 dan 1×3 tidak carry).
 */
export function hasMultiplicationCarry(a: number, b: number): boolean {
  const x0 = Math.abs(a);
  let y = Math.abs(b);
  while (y > 0) {
    const d = y % 10;
    if (d > 0) {
      let x = x0;
      while (x > 0) {
        if ((x % 10) * d >= 10) return true;
        x = Math.floor(x / 10);
      }
    }
    y = Math.floor(y / 10);
  }
  return false;
}

/** Bucket basis perpangkatan untuk tag `square:11-20`. */
export function squareBucket(base: number): string {
  if (base <= 10) return '1-10';
  if (base <= 20) return '11-20';
  return '21-30';
}

/** Kunci normalisasi untuk deteksi duplikat. */
export function questionSignature(text: string): string {
  return text.replace(/\s+/g, '').replace(/−/g, '-').toLowerCase();
}

const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '-': '⁻',
};

/** Format tampilan soal: `12^2` → `12²`, `-` → `−`. */
export function formatQuestion(text: string): string {
  return text
    .replace(/\^(-?\d+)/g, (_, n: string) =>
      n
        .split('')
        .map((ch) => SUPERSCRIPTS[ch] ?? ch)
        .join(''),
    )
    .replace(/-/g, '−');
}

// ---------------------------------------------------------------------------
// Representasi internal satu soal sebelum finalisasi tag
// ---------------------------------------------------------------------------

interface Built {
  text: string;
  answer: number;
  ops: Operation[];
  factors?: number[];
  digitsTag?: string;
  carryTag?: string;
  extraTags?: string[];
}

function finishQuestion(b: Built): GeneratedQuestion {
  const tags = new Set<string>();
  for (const op of b.ops) tags.add(`op:${op}`);
  if (b.ops.length > 1) {
    tags.add('multi:true');
    tags.add(`multi:${b.ops.length}`);
  }
  for (const f of b.factors ?? []) {
    if (Number.isInteger(f) && f >= 1 && f <= 12) tags.add(`factor:${f}`);
  }
  if (b.digitsTag) tags.add(b.digitsTag);
  if (b.carryTag) tags.add(b.carryTag);
  for (const t of b.extraTags ?? []) tags.add(t);
  tags.add(`ans:${digitCount(b.answer)}d`);
  const text = b.text;
  return {
    text,
    answer: b.answer,
    tags: Array.from(tags),
    signature: questionSignature(text),
  };
}

// ---------------------------------------------------------------------------
// Parsing tag fokus (untuk sesi drill "Perkuat Bagian Ini")
// ---------------------------------------------------------------------------

interface ParsedFocus {
  ops: Operation[];
  factors: number[];
  preferPow: boolean;
  /** Bucket basis kuadrat yang diminta, mis. square:11-20. */
  squareRange: Range | null;
  /** Bucket basis kubik yang diminta, mis. cube:1-10. */
  cubeRange: Range | null;
  /** Eksponen spesifik yang diminta, mis. pow:e3. */
  exp: number | null;
}

export function parseFocusTags(focusTags: string[]): ParsedFocus {
  const ops: Operation[] = [];
  const factors: number[] = [];
  let preferPow = false;
  let squareRange: Range | null = null;
  let cubeRange: Range | null = null;
  let exp: number | null = null;

  for (const tag of focusTags) {
    if (tag.startsWith('op:')) {
      const op = tag.slice(3) as Operation;
      if (ALL_OPERATIONS.includes(op)) ops.push(op);
    } else if (tag.startsWith('factor:')) {
      const n = Number.parseInt(tag.slice(7), 10);
      if (Number.isFinite(n)) factors.push(n);
    } else if (tag.startsWith('square:')) {
      preferPow = true;
      const m = /^square:(\d+)-(\d+)$/.exec(tag);
      if (m) squareRange = { min: Number(m[1]), max: Number(m[2]) };
    } else if (tag.startsWith('cube:')) {
      preferPow = true;
      exp = 3;
      const m = /^cube:(\d+)-(\d+)$/.exec(tag);
      if (m) cubeRange = { min: Number(m[1]), max: Number(m[2]) };
    } else if (tag.startsWith('pow:e')) {
      preferPow = true;
      const n = Number.parseInt(tag.slice(5), 10);
      if (Number.isFinite(n)) exp = n;
    }
  }
  return { ops, factors, preferPow, squareRange, cubeRange, exp };
}

const EMPTY_FOCUS: ParsedFocus = {
  ops: [],
  factors: [],
  preferPow: false,
  squareRange: null,
  cubeRange: null,
  exp: null,
};

// ---------------------------------------------------------------------------
// Perpangkatan: batas realistis
// ---------------------------------------------------------------------------

function maxBaseForExp(exp: number, configuredMax: number): number {
  const cap =
    exp <= 2
      ? POW_BASE_CAP_BY_EXP.square
      : exp === 3
        ? POW_BASE_CAP_BY_EXP.cube
        : POW_BASE_CAP_BY_EXP.high;
  return Math.min(configuredMax, cap);
}

function pow2Available(cfg: SessionConfig): boolean {
  return cfg.powExpRange.min <= 2 && cfg.powExpRange.max >= 2;
}

function pickPowPair(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): { base: number; exp: number } {
  const r = cfg.powBaseRange;

  // Fokus kuadrat pada bucket tertentu (mis. square:11-20)
  if (focus.squareRange) {
    const lo = Math.max(r.min, focus.squareRange.min);
    const hi = Math.min(r.max, focus.squareRange.max, POW_BASE_CAP_BY_EXP.square);
    if (lo <= hi) return { base: randInt(rng, lo, hi), exp: 2 };
  }
  // Fokus kubik pada bucket tertentu (mis. cube:1-10) bila eksponen 3 dikonfigurasi
  if (focus.cubeRange && inRange(3, cfg.powExpRange)) {
    const lo = Math.max(r.min, focus.cubeRange.min);
    const hi = Math.min(r.max, focus.cubeRange.max, POW_BASE_CAP_BY_EXP.cube);
    if (lo <= hi) return { base: randInt(rng, lo, hi), exp: 3 };
  }

  let exp: number;
  if (focus.exp !== null && inRange(focus.exp, cfg.powExpRange)) {
    exp = focus.exp;
  } else {
    exp = randInt(rng, cfg.powExpRange.min, cfg.powExpRange.max);
  }

  let hi = maxBaseForExp(exp, r.max);
  if (r.min > hi) {
    // Eksponen tidak realistis untuk rentang basis yang diminta → turunkan ke kuadrat.
    exp = 2;
    hi = Math.min(r.max, POW_BASE_CAP_BY_EXP.square);
  }
  if (r.min > hi) {
    return { base: Math.max(1, Math.min(r.min, POW_BASE_CAP_BY_EXP.square)), exp: 2 };
  }

  let base = randInt(rng, r.min, hi);
  let answer = Math.pow(base, exp);
  while (answer > MAX_ANSWER_MAGNITUDE && exp > 1) {
    exp -= 1;
    answer = Math.pow(base, exp);
  }
  return { base, exp };
}

// ---------------------------------------------------------------------------
// Generator operasi tunggal
// ---------------------------------------------------------------------------

function chooseSingleOp(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): Operation {
  const focused = cfg.operations.filter((o) => focus.ops.includes(o));
  const candidates = focused.length > 0 ? focused : cfg.operations;
  const weight: Record<Operation, number> = { add: 3, mul: 3, sub: 2, div: 2, pow: 2 };
  if (focus.preferPow && candidates.includes('pow')) weight.pow *= 4;
  if (focus.factors.length > 0 && candidates.includes('mul')) weight.mul *= 2.5;

  let total = 0;
  for (const op of candidates) total += weight[op];
  let roll = rng() * total;
  for (const op of candidates) {
    roll -= weight[op];
    if (roll < 0) return op;
  }
  return candidates[candidates.length - 1];
}

function pickNum(rng: Rng, range: Range, picked?: number[]): number {
  if (picked && picked.length > 0) return pickOne(rng, picked);
  return randInt(rng, range.min, range.max);
}

function generateAdd(cfg: SessionConfig, rng: Rng): Built {
  const picked = cfg.numberMode === 'pick' ? cfg.pickedNumbers?.add : undefined;
  const a = pickNum(rng, cfg.addRange, picked);
  const b = pickNum(rng, cfg.addRange, picked);
  return {
    text: `${a} + ${b}`,
    answer: a + b,
    ops: ['add'],
    digitsTag: `digits:${digitCount(a)}+${digitCount(b)}`,
    carryTag: `has_carry:${hasAdditionCarry(a, b)}`,
  };
}

function generateSub(cfg: SessionConfig, rng: Rng): Built {
  const picked = cfg.numberMode === 'pick' ? cfg.pickedNumbers?.sub : undefined;
  let a = pickNum(rng, cfg.subRange, picked);
  let b = pickNum(rng, cfg.subRange, picked);
  if (!cfg.allowNegative && a < b) [a, b] = [b, a];
  const negative = a < b;
  return {
    text: `${a} - ${b}`,
    answer: a - b,
    ops: ['sub'],
    digitsTag: `digits:${digitCount(a)}-${digitCount(b)}`,
    carryTag: negative ? undefined : `has_borrow:${hasSubtractionBorrow(a, b)}`,
    extraTags: negative ? ['negative:true'] : undefined,
  };
}

function generateMul(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): Built {
  const pick = cfg.numberMode === 'pick';
  let a = pickNum(rng, cfg.mulLeftRange, pick ? cfg.pickedNumbers?.mulLeft : undefined);
  let b = pickNum(rng, cfg.mulRightRange, pick ? cfg.pickedNumbers?.mulRight : undefined);

  const factor = focus.factors.length > 0 ? pickOne(rng, focus.factors) : undefined;
  if (factor !== undefined && !pick) {
    const canLeft = inRange(factor, cfg.mulLeftRange);
    const canRight = inRange(factor, cfg.mulRightRange);
    if (canLeft && (!canRight || rng() < 0.5)) a = factor;
    else if (canRight) b = factor;
  }

  return {
    text: `${a} × ${b}`,
    answer: a * b,
    ops: ['mul'],
    factors: [a, b],
    digitsTag: `digits:${digitCount(a)}x${digitCount(b)}`,
    carryTag: `has_carry:${hasMultiplicationCarry(a, b)}`,
  };
}

function generateDiv(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): Built {
  const pick = cfg.numberMode === 'pick';
  let divisor = pickNum(rng, cfg.divDivisorRange, pick ? cfg.pickedNumbers?.divDivisor : undefined);
  let quotient = pickNum(rng, cfg.divQuotientRange, pick ? cfg.pickedNumbers?.divQuotient : undefined);

  const factor = focus.factors.length > 0 ? pickOne(rng, focus.factors) : undefined;
  if (factor !== undefined && !pick) {
    if (inRange(factor, cfg.divDivisorRange) && factor >= 2) divisor = factor;
    else if (inRange(factor, cfg.divQuotientRange)) quotient = factor;
  }

  // Pembagian selalu exact integer: dividend = divisor × quotient.
  const dividend = divisor * quotient;
  return {
    text: `${dividend} ÷ ${divisor}`,
    answer: quotient,
    ops: ['div'],
    factors: [divisor, quotient],
    digitsTag: `digits:${digitCount(dividend)}/${digitCount(divisor)}`,
  };
}

function generatePow(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): Built {
  const pick = cfg.numberMode === 'pick';
  let base: number;
  let exp: number;
  if (pick && (cfg.pickedNumbers?.powBase?.length || cfg.pickedNumbers?.powExp?.length)) {
    base = pickNum(rng, cfg.powBaseRange, cfg.pickedNumbers?.powBase);
    exp = pickNum(rng, cfg.powExpRange, cfg.pickedNumbers?.powExp);
  } else {
    const pair = pickPowPair(cfg, rng, focus);
    base = pair.base;
    exp = pair.exp;
  }
  const answer = Math.pow(base, exp);
  const extraTags: string[] = [];
  if (exp === 2) extraTags.push(`square:${squareBucket(base)}`);
  else if (exp === 3) extraTags.push(`cube:${squareBucket(base)}`);
  extraTags.push(`pow:e${exp}`);
  return {
    text: `${base}^${exp}`,
    answer,
    ops: ['pow'],
    extraTags,
  };
}

function generateSingleBuilt(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): Built {
  switch (chooseSingleOp(cfg, rng, focus)) {
    case 'add':
      return generateAdd(cfg, rng);
    case 'sub':
      return generateSub(cfg, rng);
    case 'mul':
      return generateMul(cfg, rng, focus);
    case 'div':
      return generateDiv(cfg, rng, focus);
    case 'pow':
      return generatePow(cfg, rng, focus);
  }
}

// ---------------------------------------------------------------------------
// Multi-operasi (KABATAKU / PEMDAS)
//
// Strategi: template ekspresi yang sudah terbukti mengikuti prioritas operasi
// standar. Tanda kurung ditampilkan eksplisit setiap kali urutan evaluasi
// berbeda dari prioritas alami. Setiap template membangun nilai dari bawah ke
// atas sehingga pembagian selalu exact dan pengurangan dapat dikendalikan.
// ---------------------------------------------------------------------------

type TemplateBuilder = (cfg: SessionConfig, rng: Rng) => Built | null;

interface MultiTemplate {
  id: string;
  needs: Operation[];
  build: TemplateBuilder;
}

const ALLOWED_MUL_FACTORS: Operation[] = ['mul'];

function pickSubtrahend(rng: Rng, left: number, range: Range): number | null {
  const hi = Math.min(range.max, Math.max(0, left));
  if (hi < range.min) return null;
  return randInt(rng, range.min, hi);
}

function pickMultiPowBase(cfg: SessionConfig, rng: Rng, maxBase: number): number | null {
  const lo = Math.max(2, cfg.powBaseRange.min);
  const hi = Math.min(cfg.powBaseRange.max, maxBase, POW_BASE_CAP_BY_EXP.square);
  if (lo > hi) return null;
  return randInt(rng, lo, hi);
}

function randomDivisor(cfg: SessionConfig, rng: Rng, max = 9): number {
  const hi = Math.min(cfg.divDivisorRange.max, Math.max(cfg.divDivisorRange.min, max));
  return randInt(rng, cfg.divDivisorRange.min, hi);
}

function randomQuotient(cfg: SessionConfig, rng: Rng, min = 2, max = 9): number {
  const lo = Math.max(cfg.divQuotientRange.min, min);
  const hi = Math.max(lo, Math.min(cfg.divQuotientRange.max, max));
  return randInt(rng, Math.min(lo, hi), hi);
}

const TEMPLATES_2: MultiTemplate[] = [
  {
    id: 'add-mul-front',
    needs: ['add', ...ALLOWED_MUL_FACTORS],
    build: (cfg, rng) => {
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const b = randInt(rng, 2, 9);
      const c = randInt(rng, 2, 9);
      return { text: `${a} + ${b} × ${c}`, answer: a + b * c, ops: ['add', 'mul'], factors: [b, c] };
    },
  },
  {
    id: 'mul-add-front',
    needs: [...ALLOWED_MUL_FACTORS, 'add'],
    build: (cfg, rng) => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 9);
      const c = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return { text: `${a} × ${b} + ${c}`, answer: a * b + c, ops: ['mul', 'add'], factors: [a, b] };
    },
  },
  {
    id: 'sub-mul',
    needs: ['sub', 'mul'],
    build: (cfg, rng) => {
      const b = randInt(rng, 2, 9);
      const c = randInt(rng, 2, 9);
      const p = b * c;
      const sr = cfg.subRange;
      let a: number;
      if (cfg.allowNegative) {
        a = randInt(rng, sr.min, sr.max);
      } else {
        const lo = Math.max(sr.min, p);
        if (lo > sr.max) return null;
        a = randInt(rng, lo, sr.max);
      }
      return { text: `${a} - ${b} × ${c}`, answer: a - p, ops: ['sub', 'mul'], factors: [b, c] };
    },
  },
  {
    id: 'mul-sub',
    needs: ['mul', 'sub'],
    build: (cfg, rng) => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 9);
      const p = a * b;
      let c: number;
      if (cfg.allowNegative) {
        c = randInt(rng, cfg.subRange.min, cfg.subRange.max);
      } else {
        const picked = pickSubtrahend(rng, p, cfg.subRange);
        if (picked === null) return null;
        c = picked;
      }
      return { text: `${a} × ${b} - ${c}`, answer: p - c, ops: ['mul', 'sub'], factors: [a, b] };
    },
  },
  {
    id: 'group-add-mul',
    needs: ['add', 'mul'],
    build: (_cfg, rng) => {
      const a = randInt(rng, 2, 12);
      const b = randInt(rng, 2, 12);
      const c = randInt(rng, 2, 9);
      return { text: `(${a} + ${b}) × ${c}`, answer: (a + b) * c, ops: ['add', 'mul'], factors: [c] };
    },
  },
  {
    id: 'group-sub-mul',
    needs: ['sub', 'mul'],
    build: (_cfg, rng) => {
      const b = randInt(rng, 2, 9);
      const diff = randInt(rng, 2, 12);
      const a = b + diff;
      const c = randInt(rng, 2, 9);
      return { text: `(${a} - ${b}) × ${c}`, answer: diff * c, ops: ['sub', 'mul'], factors: [c] };
    },
  },
  {
    id: 'mul-group-add',
    needs: ['mul', 'add'],
    build: (_cfg, rng) => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 12);
      const c = randInt(rng, 2, 12);
      return { text: `${a} × (${b} + ${c})`, answer: a * (b + c), ops: ['mul', 'add'], factors: [a] };
    },
  },
  {
    id: 'add-div',
    needs: ['add', 'div'],
    build: (cfg, rng) => {
      const c = randomDivisor(cfg, rng);
      const q = randomQuotient(cfg, rng, 2, 9);
      const b = c * q;
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return { text: `${a} + ${b} ÷ ${c}`, answer: a + q, ops: ['add', 'div'], factors: [c, q] };
    },
  },
  {
    id: 'div-add',
    needs: ['div', 'add'],
    build: (cfg, rng) => {
      const c = randomDivisor(cfg, rng);
      const q = randomQuotient(cfg, rng, 2, 9);
      const b = c * q;
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return { text: `${b} ÷ ${c} + ${a}`, answer: q + a, ops: ['div', 'add'], factors: [c, q] };
    },
  },
  {
    id: 'pow-add',
    needs: ['pow', 'add'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const base = pickMultiPowBase(cfg, rng, 15);
      if (base === null) return null;
      const b = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return {
        text: `${base}^2 + ${b}`,
        answer: base * base + b,
        ops: ['pow', 'add'],
        extraTags: [`square:${squareBucket(base)}`],
      };
    },
  },
  {
    id: 'pow-sub',
    needs: ['pow', 'sub'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const base = pickMultiPowBase(cfg, rng, 12);
      if (base === null) return null;
      const sq = base * base;
      let b: number;
      if (cfg.allowNegative) {
        b = randInt(rng, cfg.subRange.min, cfg.subRange.max);
      } else {
        const picked = pickSubtrahend(rng, sq, cfg.subRange);
        if (picked === null) return null;
        b = picked;
      }
      return {
        text: `${base}^2 - ${b}`,
        answer: sq - b,
        ops: ['pow', 'sub'],
        extraTags: [`square:${squareBucket(base)}`],
      };
    },
  },
  {
    id: 'pow-mul',
    needs: ['pow', 'mul'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const base = pickMultiPowBase(cfg, rng, 12);
      if (base === null) return null;
      const b = randInt(rng, 2, 6);
      return {
        text: `${base}^2 × ${b}`,
        answer: base * base * b,
        ops: ['pow', 'mul'],
        factors: [b],
        extraTags: [`square:${squareBucket(base)}`],
      };
    },
  },
  {
    id: 'add-sub',
    needs: ['add', 'sub'],
    build: (cfg, rng) => {
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const b = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      let c: number;
      if (cfg.allowNegative) {
        c = randInt(rng, cfg.subRange.min, cfg.subRange.max);
      } else {
        const picked = pickSubtrahend(rng, a + b, cfg.subRange);
        if (picked === null) return null;
        c = picked;
      }
      return { text: `${a} + ${b} - ${c}`, answer: a + b - c, ops: ['add', 'sub'] };
    },
  },
  {
    id: 'mul-mul',
    needs: ['mul'],
    build: (_cfg, rng) => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 9);
      const c = randInt(rng, 2, 9);
      return { text: `${a} × ${b} × ${c}`, answer: a * b * c, ops: ['mul', 'mul'], factors: [a, b, c] };
    },
  },
  {
    id: 'add-add',
    needs: ['add'],
    build: (cfg, rng) => {
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const b = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const c = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return { text: `${a} + ${b} + ${c}`, answer: a + b + c, ops: ['add', 'add'] };
    },
  },
  {
    id: 'sub-sub',
    needs: ['sub'],
    build: (cfg, rng) => {
      const b = randInt(rng, 2, 20);
      const c = randInt(rng, 2, 20);
      const extra = randInt(rng, 0, 25);
      const a = Math.min(cfg.subRange.max, b + c + extra);
      if (!cfg.allowNegative && a < b + c) {
        return { text: `${b + c + extra} - ${b} - ${c}`, answer: extra, ops: ['sub', 'sub'] };
      }
      return { text: `${a} - ${b} - ${c}`, answer: a - b - c, ops: ['sub', 'sub'] };
    },
  },
  {
    id: 'div-mul',
    needs: ['div', 'mul'],
    build: (cfg, rng) => {
      const c = randomDivisor(cfg, rng);
      const q = randomQuotient(cfg, rng, 2, 9);
      const a = c * q;
      const m = randInt(rng, 2, 9);
      return { text: `${a} ÷ ${c} × ${m}`, answer: q * m, ops: ['div', 'mul'], factors: [c, q, m] };
    },
  },
  {
    id: 'mul-div',
    needs: ['mul', 'div'],
    build: (cfg, rng) => {
      const c = randomDivisor(cfg, rng);
      const t = randomQuotient(cfg, rng, 2, 9);
      const b = c * t;
      const a = randInt(rng, 2, 9);
      return { text: `${a} × ${b} ÷ ${c}`, answer: a * t, ops: ['mul', 'div'], factors: [a, b, c] };
    },
  },
  {
    id: 'pow-pow',
    needs: ['pow'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const lo = Math.max(2, cfg.powBaseRange.min);
      const hi = Math.min(cfg.powBaseRange.max, 15);
      if (lo > hi) return null;
      const a = randInt(rng, lo, hi);
      const b = randInt(rng, lo, hi);
      return {
        text: `${a}^2 + ${b}^2`,
        answer: a * a + b * b,
        ops: ['pow', 'pow'],
        extraTags: [`square:${squareBucket(a)}`, `square:${squareBucket(b)}`],
      };
    },
  },
  {
    id: 'div-div',
    needs: ['div'],
    build: (cfg, rng) => {
      const b = randomDivisor(cfg, rng, 6);
      const c = randomDivisor(cfg, rng, 6);
      const q = randomQuotient(cfg, rng, 1, 9);
      const a = b * c * q;
      return { text: `${a} ÷ ${b} ÷ ${c}`, answer: q, ops: ['div', 'div'], factors: [b, c] };
    },
  },
];

const TEMPLATES_3: MultiTemplate[] = [
  {
    id: 'add-mul-sub',
    needs: ['add', 'mul', 'sub'],
    build: (cfg, rng) => {
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const b = randInt(rng, 2, 9);
      const c = randInt(rng, 2, 9);
      const p = b * c;
      let d: number;
      if (cfg.allowNegative) {
        d = randInt(rng, cfg.subRange.min, cfg.subRange.max);
      } else {
        const picked = pickSubtrahend(rng, a + p, cfg.subRange);
        if (picked === null) return null;
        d = picked;
      }
      return { text: `${a} + ${b} × ${c} - ${d}`, answer: a + p - d, ops: ['add', 'mul', 'sub'], factors: [b, c] };
    },
  },
  {
    id: 'group-add-mul-add',
    needs: ['add', 'mul'],
    build: (cfg, rng) => {
      const a = randInt(rng, 2, 12);
      const b = randInt(rng, 2, 12);
      const c = randInt(rng, 2, 9);
      const d = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return {
        text: `(${a} + ${b}) × ${c} + ${d}`,
        answer: (a + b) * c + d,
        ops: ['add', 'mul', 'add'],
        factors: [c],
      };
    },
  },
  {
    id: 'mul-add-mul',
    needs: ['mul', 'add'],
    build: (_cfg, rng) => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 9);
      const c = randInt(rng, 2, 9);
      const d = randInt(rng, 2, 9);
      return { text: `${a} × ${b} + ${c} × ${d}`, answer: a * b + c * d, ops: ['mul', 'add', 'mul'], factors: [a, b, c, d] };
    },
  },
  {
    id: 'pow-sub-mul',
    needs: ['pow', 'sub', 'mul'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const base = pickMultiPowBase(cfg, rng, 12);
      if (base === null) return null;
      const sq = base * base;
      const b = randInt(rng, 2, 9);
      const c = randInt(rng, 2, 9);
      const p = b * c;
      if (!cfg.allowNegative && p > sq) return null;
      return {
        text: `${base}^2 - ${b} × ${c}`,
        answer: sq - p,
        ops: ['pow', 'sub', 'mul'],
        factors: [b, c],
        extraTags: [`square:${squareBucket(base)}`],
      };
    },
  },
  {
    id: 'group-add-div-add',
    needs: ['add', 'div'],
    build: (cfg, rng) => {
      const c = randomDivisor(cfg, rng);
      const q = randomQuotient(cfg, rng, 2, 9);
      const sum = c * q;
      if (sum < 4) return null;
      const a = randInt(rng, 2, sum - 2);
      const b = sum - a;
      const d = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return {
        text: `(${a} + ${b}) ÷ ${c} + ${d}`,
        answer: q + d,
        ops: ['add', 'div', 'add'],
        factors: [c, q],
      };
    },
  },
  {
    id: 'sub-add-mul',
    needs: ['sub', 'add', 'mul'],
    build: (cfg, rng) => {
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const bHi = Math.min(cfg.subRange.max, a);
      const b = bHi >= cfg.subRange.min ? randInt(rng, cfg.subRange.min, bHi) : Math.min(a, 9);
      const c = randInt(rng, 2, 9);
      const d = randInt(rng, 2, 9);
      return { text: `${a} - ${b} + ${c} × ${d}`, answer: a - b + c * d, ops: ['sub', 'add', 'mul'], factors: [c, d] };
    },
  },
  {
    id: 'mul-sub-add',
    needs: ['mul', 'sub', 'add'],
    build: (cfg, rng) => {
      const a = randInt(rng, 2, 9);
      const b = randInt(rng, 2, 9);
      const p = a * b;
      let c: number;
      if (cfg.allowNegative) {
        c = randInt(rng, cfg.subRange.min, cfg.subRange.max);
      } else {
        const picked = pickSubtrahend(rng, p, cfg.subRange);
        if (picked === null) return null;
        c = picked;
      }
      const d = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return { text: `${a} × ${b} - ${c} + ${d}`, answer: p - c + d, ops: ['mul', 'sub', 'add'], factors: [a, b] };
    },
  },
  {
    id: 'add-quad',
    needs: ['add'],
    build: (cfg, rng) => {
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const b = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const c = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      const d = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return { text: `${a} + ${b} + ${c} + ${d}`, answer: a + b + c + d, ops: ['add', 'add', 'add'] };
    },
  },
  {
    id: 'sub-quad',
    needs: ['sub'],
    build: (_cfg, rng) => {
      const b = randInt(rng, 2, 15);
      const c = randInt(rng, 2, 15);
      const d = randInt(rng, 2, 15);
      const extra = randInt(rng, 0, 20);
      const a = b + c + d + extra;
      return { text: `${a} - ${b} - ${c} - ${d}`, answer: extra, ops: ['sub', 'sub', 'sub'] };
    },
  },
  {
    id: 'mul-quad',
    needs: ['mul'],
    build: (_cfg, rng) => {
      const a = randInt(rng, 2, 6);
      const b = randInt(rng, 2, 6);
      const c = randInt(rng, 2, 6);
      const d = randInt(rng, 2, 6);
      return { text: `${a} × ${b} × ${c} × ${d}`, answer: a * b * c * d, ops: ['mul', 'mul', 'mul'], factors: [a, b, c, d] };
    },
  },
  {
    id: 'div-div-div',
    needs: ['div'],
    build: (cfg, rng) => {
      const b = randomDivisor(cfg, rng, 5);
      const c = randomDivisor(cfg, rng, 5);
      const d = randomDivisor(cfg, rng, 4);
      const q = randomQuotient(cfg, rng, 1, 9);
      const a = b * c * d * q;
      return { text: `${a} ÷ ${b} ÷ ${c} ÷ ${d}`, answer: q, ops: ['div', 'div', 'div'], factors: [b, c] };
    },
  },
  {
    id: 'pow-add-sub',
    needs: ['pow', 'add', 'sub'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const lo = Math.max(2, cfg.powBaseRange.min);
      const hi = Math.min(cfg.powBaseRange.max, 10);
      if (lo > hi) return null;
      const a = randInt(rng, lo, hi);
      const b = randInt(rng, lo, hi);
      const sum = a * a + b * b;
      let c: number;
      if (cfg.allowNegative) {
        c = randInt(rng, cfg.subRange.min, cfg.subRange.max);
      } else {
        // c² tidak boleh melebihi a² + b² → batasi c ≤ ⌊√sum⌋
        const picked = pickSubtrahend(rng, Math.floor(Math.sqrt(sum)), {
          min: cfg.subRange.min,
          max: Math.min(cfg.subRange.max, cfg.subRange.min + 20),
        });
        if (picked === null) return null;
        c = picked;
      }
      return {
        text: `${a}^2 + ${b}^2 - ${c}^2`,
        answer: sum - c * c,
        ops: ['pow', 'add', 'sub'],
        extraTags: [`square:${squareBucket(a)}`, `square:${squareBucket(b)}`],
      };
    },
  },
  {
    id: 'pow-3-plus',
    needs: ['pow'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const lo = Math.max(2, cfg.powBaseRange.min);
      const hi = Math.min(cfg.powBaseRange.max, 10);
      if (lo > hi) return null;
      const a = randInt(rng, lo, hi);
      const b = randInt(rng, lo, hi);
      const c = randInt(rng, lo, hi);
      return {
        text: `${a}^2 + ${b}^2 + ${c}^2`,
        answer: a * a + b * b + c * c,
        ops: ['pow', 'pow', 'pow'],
        extraTags: [`square:${squareBucket(a)}`, `square:${squareBucket(b)}`, `square:${squareBucket(c)}`],
      };
    },
  },
  {
    id: 'pow-sub-only',
    needs: ['pow', 'sub'],
    build: (cfg, rng) => {
      if (!pow2Available(cfg)) return null;
      const lo = Math.max(2, cfg.powBaseRange.min);
      const hi = Math.min(cfg.powBaseRange.max, 12);
      if (lo > hi) return null;
      const a = randInt(rng, lo, hi);
      const b = randInt(rng, lo, hi);
      const diff = a * a - b * b;
      let c: number;
      if (cfg.allowNegative) {
        c = randInt(rng, cfg.subRange.min, cfg.subRange.max);
      } else {
        const picked = pickSubtrahend(rng, diff, cfg.subRange);
        if (picked === null) return null;
        c = picked;
      }
      return {
        text: `${a}^2 - ${b}^2 - ${c}`,
        answer: diff - c,
        ops: ['pow', 'sub', 'sub'],
        extraTags: [`square:${squareBucket(a)}`, `square:${squareBucket(b)}`],
      };
    },
  },
  {
    id: 'mul-div-add',
    needs: ['mul', 'div', 'add'],
    build: (cfg, rng) => {
      const c = randomDivisor(cfg, rng);
      const t = randomQuotient(cfg, rng, 2, 9);
      const b = c * t;
      const a = randInt(rng, 2, 9);
      const d = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return {
        text: `${a} × ${b} ÷ ${c} + ${d}`,
        answer: a * t + d,
        ops: ['mul', 'div', 'add'],
        factors: [a, b, c],
      };
    },
  },
  {
    id: 'add-mul-div',
    needs: ['add', 'mul', 'div'],
    build: (cfg, rng) => {
      const d = randomDivisor(cfg, rng);
      const t = randomQuotient(cfg, rng, 2, 9);
      const c = d * t;
      const b = randInt(rng, 2, 9);
      const a = randInt(rng, cfg.addRange.min, cfg.addRange.max);
      return {
        text: `${a} + ${b} × ${c} ÷ ${d}`,
        answer: a + b * t,
        ops: ['add', 'mul', 'div'],
        factors: [b, c, d],
      };
    },
  },
];

function generateMultiBuilt(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): Built {
  const pool = cfg.opsPerQuestion >= 3 ? TEMPLATES_3 : TEMPLATES_2;
  let candidates = pool.filter((t) => t.needs.every((o) => cfg.operations.includes(o)));

  const focusOps = focus.ops.filter((o) => cfg.operations.includes(o));
  if (focusOps.length > 0) {
    const focused = candidates.filter((t) => t.needs.some((o) => focusOps.includes(o)));
    if (focused.length > 0) candidates = focused;
  }

  if (candidates.length > 0) {
    for (let attempt = 0; attempt < 24; attempt++) {
      const tpl = pickOne(rng, candidates);
      const built = tpl.build(cfg, rng);
      if (built && Number.isFinite(built.answer) && Math.abs(built.answer) <= MAX_ANSWER_MAGNITUDE) {
        return built;
      }
    }
  }
  return generateSingleBuilt(cfg, rng, focus);
}

// ---------------------------------------------------------------------------
// API publik
// ---------------------------------------------------------------------------

type ConfigLike = SessionConfig | ConfigInput;

function asSessionConfig(config: ConfigLike): SessionConfig {
  return 'configHash' in config && typeof config.configHash === 'string'
    ? (config as SessionConfig)
    : makeConfig(config as ConfigInput);
}

function generateOne(cfg: SessionConfig, rng: Rng, focus: ParsedFocus): GeneratedQuestion {
  const built = cfg.opsPerQuestion > 1 ? generateMultiBuilt(cfg, rng, focus) : generateSingleBuilt(cfg, rng, focus);
  return finishQuestion(built);
}

/**
 * Menghasilkan satu soal acak sesuai konfigurasi.
 * `focusTags` (opsional) mengarahkan soal ke pola tertentu untuk sesi drill.
 */
export function generateQuestion(config: ConfigLike, rng: Rng = createRng(), focusTags: string[] = []): GeneratedQuestion {
  const cfg = asSessionConfig(config);
  return generateOne(cfg, rng, focusTags.length > 0 ? parseFocusTags(focusTags) : EMPTY_FOCUS);
}

/**
 * Menghasilkan satu sesi penuh soal.
 * - Anti-duplikat beruntun dijamin (identik tidak muncul dua kali berturut-turut).
 * - Soal yang sudah muncul dihindari selama masih ada ruang variasi.
 */
export function generateSession(
  config: ConfigLike,
  rng: Rng = createRng(),
  count?: number,
  focusTags: string[] = [],
): GeneratedQuestion[] {
  const cfg = asSessionConfig(config);
  const maxQ = cfg.gameMode === 'time' ? 999 : LIMITS.questions.max;
  const total = Math.max(
    LIMITS.questions.min,
    Math.min(maxQ, Math.round(count ?? cfg.totalQuestions)),
  );
  const focus = focusTags.length > 0 ? parseFocusTags(focusTags) : EMPTY_FOCUS;

  const out: GeneratedQuestion[] = [];
  const used = new Set<string>();
  let lastSig = '';

  for (let i = 0; i < total; i++) {
    let chosen: GeneratedQuestion | null = null;

    // Fase 1: cari soal yang belum pernah muncul & bukan duplikat beruntun.
    for (let tries = 0; tries < 60; tries++) {
      const candidate = generateOne(cfg, rng, focus);
      if (candidate.signature === lastSig) continue;
      if (used.has(candidate.signature)) continue;
      chosen = candidate;
      break;
    }
    // Fase 2: variasi sudah habis → cukup hindari duplikat beruntun.
    if (!chosen) {
      for (let tries = 0; tries < 80; tries++) {
        const candidate = generateOne(cfg, rng, focus);
        if (candidate.signature !== lastSig) {
          chosen = candidate;
          break;
        }
      }
    }
    // Fase 3: fallback terakhir (hanya mungkin jika ruang soal benar-benar tunggal).
    if (!chosen) chosen = generateOne(cfg, rng, focus);

    used.add(chosen.signature);
    lastSig = chosen.signature;
    out.push(chosen);
  }
  return out;
}

/**
 * Menghasilkan sesi drill tertarget "Perkuat Bagian Ini":
 * ≈70% soal difokuskan ke `focusTags` dan ≈30% soal acak dari konfigurasi yang sama,
 * lalu diacak sambil tetap menghindari duplikat beruntun.
 */
export function generateDrillQuestions(
  config: ConfigLike,
  focusTags: string[],
  rng: Rng = createRng(),
  count?: number,
  focusRatio = 0.7,
): GeneratedQuestion[] {
  const cfg = asSessionConfig(config);
  const total = Math.max(
    LIMITS.questions.min,
    Math.min(LIMITS.questions.max, Math.round(count ?? cfg.totalQuestions)),
  );
  const tags = focusTags.filter((t) => t.trim().length > 0);
  if (tags.length === 0) return generateSession(cfg, rng, total);

  const ratio = Math.min(0.9, Math.max(0.1, focusRatio));
  const focusedCount = Math.min(total, Math.max(1, Math.round(total * ratio)));
  const randomCount = total - focusedCount;
  const focused = generateSession(cfg, rng, focusedCount, tags);
  const random = randomCount > 0 ? generateSession(cfg, rng, randomCount, []) : [];
  const mixed = shuffle(rng, [...focused, ...random]);

  // Perbaiki duplikat beruntun yang mungkin muncul dari penggabungan dua aliran.
  for (let i = 1; i < mixed.length; i++) {
    const prevSig = mixed[i - 1].signature;
    if (mixed[i].signature !== prevSig) continue;
    let swapped = false;
    for (let j = i + 1; j < mixed.length; j++) {
      const candidateSig = mixed[j].signature;
      const nextSig = j + 1 < mixed.length ? mixed[j + 1].signature : null;
      if (candidateSig === prevSig || candidateSig === mixed[i].signature) continue;
      if (nextSig !== null && mixed[i].signature === nextSig) continue;
      if (j > i + 1 && mixed[j - 1].signature === mixed[i].signature) continue;
      [mixed[i], mixed[j]] = [mixed[j], mixed[i]];
      swapped = true;
      break;
    }
    if (!swapped) {
      // Ruang variasi sangat sempit → coba ganti paksa dengan soal fokus baru.
      for (let tries = 0; tries < 40; tries++) {
        const candidate = generateQuestion(cfg, rng, tags);
        if (candidate.signature !== prevSig) {
          mixed[i] = candidate;
          break;
        }
      }
    }
  }
  return mixed;
}


/** Perpanjang antrean soal mode waktu. Menghindari duplikat beruntun bila memungkinkan. */
export function extendTimeBuffer(
  config: SessionConfig,
  existing: GeneratedQuestion[],
  count: number,
  random: () => number = Math.random,
): GeneratedQuestion[] {
  const extra: GeneratedQuestion[] = [];
  const recent = new Set(existing.slice(-30).map((x) => x.signature));
  let guard = 0;
  const maxGuard = Math.max(20, count * 20);
  while (extra.length < count && guard < maxGuard) {
    guard++;
    const cand = generateQuestion(config, random);
    const lastSig = extra.length > 0 ? extra[extra.length - 1].signature : existing[existing.length - 1]?.signature;
    if (cand.signature === lastSig && guard < count * 10) continue;
    if (recent.has(cand.signature) && guard < count * 10) continue;
    recent.add(cand.signature);
    extra.push(cand);
  }
  return extra;
}
