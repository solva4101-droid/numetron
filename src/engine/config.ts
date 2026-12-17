import type { GameMode, NumberMode, Operation, PickedNumbers, Range, SessionConfig } from '../types';

// ---------------------------------------------------------------------------
// Konstanta & batas realistis
// ---------------------------------------------------------------------------

export const ALL_OPERATIONS: readonly Operation[] = ['add', 'mul', 'pow', 'sub', 'div'];
export const CORE_OPERATIONS: readonly Operation[] = ['add', 'mul', 'pow'];
export const ADVANCED_OPERATIONS: readonly Operation[] = ['sub', 'div'];

export const OP_SYMBOL: Record<Operation, string> = {
  add: '+',
  mul: '×',
  pow: '^',
  sub: '-',
  div: '÷',
};

export const OP_NAME: Record<Operation, string> = {
  add: 'Penjumlahan',
  mul: 'Perkalian',
  pow: 'Perpangkatan',
  sub: 'Pengurangan',
  div: 'Pembagian',
};

export const LIMITS = {
  questions: { min: 1, max: 200 },
  durationSeconds: { min: 10, max: 3600 },
  addRange: { min: 1, max: 999 },
  subRange: { min: 1, max: 999 },
  mulFactor: { min: 1, max: 99 },
  divDivisor: { min: 2, max: 99 },
  divQuotient: { min: 1, max: 99 },
  powBase: { min: 1, max: 30 },
  powExp: { min: 1, max: 10 },
  opsPerQuestion: { min: 1, max: 3 },
} as const;

export const DURATION_PRESETS = [60, 180, 300] as const;
export const QUESTION_PRESETS = [10, 20, 30, 50] as const;

/** Batas realistis perpangkatan (PRD FR-2). */
export const POW_BASE_CAP_BY_EXP = {
  square: 30,
  cube: 12,
  high: 5,
} as const;

export const MAX_ANSWER_MAGNITUDE = 999_999;

// ---------------------------------------------------------------------------
// Tipe input konfigurasi
// ---------------------------------------------------------------------------

export type ConfigInput = Omit<SessionConfig, 'configHash' | 'label'> & { label?: string };

export const BASE_CONFIG: ConfigInput = {
  label: 'Kustom',
  operations: ['mul'],
  addRange: { min: 10, max: 99 },
  subRange: { min: 10, max: 99 },
  mulLeftRange: { min: 1, max: 10 },
  mulRightRange: { min: 1, max: 10 },
  divDivisorRange: { min: 2, max: 9 },
  divQuotientRange: { min: 2, max: 12 },
  powBaseRange: { min: 1, max: 20 },
  powExpRange: { min: 2, max: 2 },
  opsPerQuestion: 1,
  totalQuestions: 20,
  durationSeconds: 60,
  gameMode: 'questions',
  numberMode: 'range',
  allowNegative: false,
  feedbackMode: 'instant',
};

// ---------------------------------------------------------------------------
// Util angka & hash deterministik
// ---------------------------------------------------------------------------

export function clampInt(value: number, min: number, max: number, fallback: number): number {
  const n = Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeRange(range: Range | undefined, limits: { min: number; max: number }, fallback: Range): Range {
  const src = range ?? fallback;
  const a = clampInt(src.min, limits.min, limits.max, fallback.min);
  const b = clampInt(src.max, limits.min, limits.max, fallback.max);
  return a <= b ? { min: a, max: b } : { min: b, max: a };
}

function uniqueSortedInts(values: unknown, min: number, max: number, limit = 30): number[] {
  if (!Array.isArray(values)) return [];
  const out: number[] = [];
  for (const v of values) {
    const n = Number(v);
    if (!Number.isFinite(n)) continue;
    const i = Math.round(n);
    if (i < min || i > max) continue;
    if (!out.includes(i)) out.push(i);
  }
  out.sort((a, b) => a - b);
  return out.slice(0, limit);
}

export function sanitizePickedNumbers(input: PickedNumbers | undefined): PickedNumbers | undefined {
  if (!input || typeof input !== 'object') return undefined;
  const picked: PickedNumbers = {
    add: uniqueSortedInts(input.add, LIMITS.addRange.min, LIMITS.addRange.max),
    sub: uniqueSortedInts(input.sub, LIMITS.subRange.min, LIMITS.subRange.max),
    mulLeft: uniqueSortedInts(input.mulLeft, LIMITS.mulFactor.min, LIMITS.mulFactor.max),
    mulRight: uniqueSortedInts(input.mulRight, LIMITS.mulFactor.min, LIMITS.mulFactor.max),
    divDivisor: uniqueSortedInts(input.divDivisor, LIMITS.divDivisor.min, LIMITS.divDivisor.max),
    divQuotient: uniqueSortedInts(input.divQuotient, LIMITS.divQuotient.min, LIMITS.divQuotient.max),
    powBase: uniqueSortedInts(input.powBase, LIMITS.powBase.min, LIMITS.powBase.max),
    powExp: uniqueSortedInts(input.powExp, LIMITS.powExp.min, LIMITS.powExp.max),
  };
  const hasAny = Object.values(picked).some((arr) => (arr?.length ?? 0) > 0);
  return hasAny ? picked : undefined;
}

function fnv1a(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Hash deterministik (FNV-1a 32-bit) dari parameter kesulitan konfigurasi.
 * Tidak memasukkan label, feedbackMode, totalQuestions, atau flag drill
 * sehingga sesi dengan jenis soal sama tetap dapat dibandingkan.
 */
export function computeConfigHash(cfg: SessionConfig | ConfigInput): string {
  const ops = ALL_OPERATIONS.filter((o) => cfg.operations.includes(o));
  const numberMode: NumberMode = cfg.numberMode === 'pick' ? 'pick' : cfg.numberMode === 'random' ? 'random' : 'range';
  const gameMode: GameMode = cfg.gameMode === 'time' ? 'time' : 'questions';
  const picked = sanitizePickedNumbers(cfg.pickedNumbers);
  const canonical = {
    v: 2,
    ops,
    add: [cfg.addRange.min, cfg.addRange.max],
    sub: [cfg.subRange.min, cfg.subRange.max],
    mulL: [cfg.mulLeftRange.min, cfg.mulLeftRange.max],
    mulR: [cfg.mulRightRange.min, cfg.mulRightRange.max],
    divD: [cfg.divDivisorRange.min, cfg.divDivisorRange.max],
    divQ: [cfg.divQuotientRange.min, cfg.divQuotientRange.max],
    powB: [cfg.powBaseRange.min, cfg.powBaseRange.max],
    powE: [cfg.powExpRange.min, cfg.powExpRange.max],
    opq: cfg.opsPerQuestion,
    neg: !!cfg.allowNegative,
    gm: gameMode,
    nm: numberMode,
    pk: picked ?? null,
  };
  return 'c' + fnv1a(JSON.stringify(canonical));
}

// ---------------------------------------------------------------------------
// Sanitasi & finalisasi konfigurasi
// ---------------------------------------------------------------------------

/** Membersihkan input agar selalu valid & dalam batas realistis. */
export function sanitizeConfig(input: ConfigInput): Omit<SessionConfig, 'configHash'> {
  let operations = ALL_OPERATIONS.filter((o) => input.operations?.includes(o));
  if (operations.length === 0) operations = ['mul'];

  const addRange = sanitizeRange(input.addRange, LIMITS.addRange, BASE_CONFIG.addRange);
  const subRange = sanitizeRange(input.subRange, LIMITS.subRange, BASE_CONFIG.subRange);
  const mulLeftRange = sanitizeRange(input.mulLeftRange, LIMITS.mulFactor, BASE_CONFIG.mulLeftRange);
  const mulRightRange = sanitizeRange(input.mulRightRange, LIMITS.mulFactor, BASE_CONFIG.mulRightRange);
  const divDivisorRange = sanitizeRange(input.divDivisorRange, LIMITS.divDivisor, BASE_CONFIG.divDivisorRange);
  const divQuotientRange = sanitizeRange(input.divQuotientRange, LIMITS.divQuotient, BASE_CONFIG.divQuotientRange);
  const powBaseRange = sanitizeRange(input.powBaseRange, LIMITS.powBase, BASE_CONFIG.powBaseRange);
  const powExpRange = sanitizeRange(input.powExpRange, LIMITS.powExp, BASE_CONFIG.powExpRange);

  const opsPerQuestion = clampInt(input.opsPerQuestion, LIMITS.opsPerQuestion.min, LIMITS.opsPerQuestion.max, 1);
  const gameMode: GameMode = input.gameMode === 'time' ? 'time' : 'questions';
  const totalQuestions = clampInt(
    input.totalQuestions,
    LIMITS.questions.min,
    gameMode === 'time' ? 999 : LIMITS.questions.max,
    gameMode === 'time' ? 999 : BASE_CONFIG.totalQuestions,
  );
  const durationSeconds = clampInt(
    Number(input.durationSeconds ?? 60),
    LIMITS.durationSeconds.min,
    LIMITS.durationSeconds.max,
    60,
  );
  const numberMode: NumberMode = input.numberMode === 'pick' ? 'pick' : input.numberMode === 'random' ? 'random' : 'range';
  const pickedNumbers = numberMode === 'pick' ? sanitizePickedNumbers(input.pickedNumbers) : undefined;

  const sanitized: Omit<SessionConfig, 'configHash'> = {
    label: input.label?.trim() || '',
    presetId: input.presetId,
    operations,
    addRange,
    subRange,
    mulLeftRange,
    mulRightRange,
    divDivisorRange,
    divQuotientRange,
    powBaseRange,
    powExpRange,
    opsPerQuestion,
    totalQuestions,
    durationSeconds,
    gameMode,
    numberMode,
    pickedNumbers,
    allowNegative: !!input.allowNegative,
    feedbackMode: input.feedbackMode === 'exam' ? 'exam' : 'instant',
    isWeaknessDrill: input.isWeaknessDrill,
    targetTags: input.targetTags,
    drill: input.drill,
  };
  if (!sanitized.label) sanitized.label = describeConfig(sanitized);
  return sanitized;
}

/** Membuat SessionConfig final (tersanitasi + configHash). */
export function makeConfig(input: ConfigInput): SessionConfig {
  const clean = sanitizeConfig(input);
  return { ...clean, configHash: computeConfigHash(clean) };
}

/** Label ringkas otomatis untuk konfigurasi kustom. */
export function describeConfig(cfg: ConfigInput | SessionConfig): string {
  const ops = ALL_OPERATIONS.filter((o) => cfg.operations.includes(o));
  const syms = ops.map((o) => OP_SYMBOL[o]).join(' ');
  const multi = cfg.opsPerQuestion > 1 ? ` / ${cfg.opsPerQuestion} operasi` : '';
  const mode = cfg.gameMode === 'time' ? ` / ${cfg.durationSeconds ?? 60} dtk` : ` / ${cfg.totalQuestions} soal`;
  return `Kustom / ${syms}${multi}${mode}`;
}

/** Ringkasan detail untuk kartu konfigurasi. */
export function configDetail(cfg: SessionConfig): string {
  const bits: string[] = [];
  if (cfg.operations.includes('mul')) bits.push(`× ${rangeText(cfg.mulLeftRange)} x ${rangeText(cfg.mulRightRange)}`);
  if (cfg.operations.includes('add')) bits.push(`+ ${rangeText(cfg.addRange)}`);
  if (cfg.operations.includes('sub')) bits.push(`- ${rangeText(cfg.subRange)}${cfg.allowNegative ? ' (boleh minus)' : ''}`);
  if (cfg.operations.includes('div')) bits.push(`÷ ${rangeText(cfg.divDivisorRange)} / ${rangeText(cfg.divQuotientRange)}`);
  if (cfg.operations.includes('pow')) bits.push(`^ basis ${rangeText(cfg.powBaseRange)} pangkat ${rangeText(cfg.powExpRange)}`);
  if (cfg.opsPerQuestion > 1) bits.push(`${cfg.opsPerQuestion} operasi/soal`);
  if (cfg.gameMode === 'time') bits.push(`${cfg.durationSeconds ?? 60} detik`);
  return bits.join(' / ');
}

function rangeText(r: Range): string {
  return r.min === r.max ? `${r.min}` : `${r.min}-${r.max}`;
}

/** Apakah tombol minus pada numpad harus ditampilkan (opsi "Izinkan hasil negatif" aktif). */
export function needsMinusButton(cfg: SessionConfig): boolean {
  return cfg.allowNegative;
}

// ---------------------------------------------------------------------------
// Preset cepat 1-klik (PRD FR-1)
// ---------------------------------------------------------------------------

export interface Preset {
  id: string;
  name: string;
  description: string;
  badge: string;
  config: ConfigInput;
}

export const PRESETS: Preset[] = [
  {
    id: 'flash-1min',
    name: 'Kilat 1 Menit',
    description: 'Perkalian cepat sampai waktu habis',
    badge: '×',
    config: {
      ...BASE_CONFIG,
      label: 'Kilat 1 Menit',
      presetId: 'flash-1min',
      operations: ['mul'],
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      gameMode: 'time',
      durationSeconds: 60,
      totalQuestions: 999,
    },
  },
  {
    id: 'sprint-3min',
    name: 'Sprint 3 Menit',
    description: 'Tambah dan kali, kejar skor',
    badge: '+×',
    config: {
      ...BASE_CONFIG,
      label: 'Sprint 3 Menit',
      presetId: 'sprint-3min',
      operations: ['add', 'mul'],
      addRange: { min: 10, max: 99 },
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      gameMode: 'time',
      durationSeconds: 180,
      totalQuestions: 999,
    },
  },
  {
    id: 'mul-basic',
    name: 'Perkalian Dasar',
    description: 'Faktor 1-10 x 1-10',
    badge: '×',
    config: {
      ...BASE_CONFIG,
      label: 'Perkalian Dasar',
      presetId: 'mul-basic',
      operations: ['mul'],
      mulLeftRange: { min: 1, max: 10 },
      mulRightRange: { min: 1, max: 10 },
      totalQuestions: 20,
      gameMode: 'questions',
    },
  },
  {
    id: 'add-2digit',
    name: 'Tambah 2 Digit',
    description: 'Bilangan 10-99 + 10-99',
    badge: '+',
    config: {
      ...BASE_CONFIG,
      label: 'Tambah 2 Digit',
      presetId: 'add-2digit',
      operations: ['add'],
      addRange: { min: 10, max: 99 },
      totalQuestions: 20,
      gameMode: 'questions',
    },
  },
  {
    id: 'square-1-20',
    name: 'Kuadrat Cepat',
    description: 'Basis 1-20 dikuadratkan',
    badge: '^',
    config: {
      ...BASE_CONFIG,
      label: 'Kuadrat Cepat',
      presetId: 'square-1-20',
      operations: ['pow'],
      powBaseRange: { min: 1, max: 20 },
      powExpRange: { min: 2, max: 2 },
      totalQuestions: 20,
      gameMode: 'questions',
    },
  },
];

export function buildPresetConfig(preset: Preset): SessionConfig {
  return makeConfig({ ...preset.config, presetId: preset.id });
}

/** Draft awal untuk mode Custom. */
export function createCustomDraft(): ConfigInput {
  return {
    ...BASE_CONFIG,
    label: '',
    presetId: undefined,
    operations: ['add', 'mul', 'pow'],
    mulLeftRange: { min: 1, max: 10 },
    mulRightRange: { min: 1, max: 10 },
    powBaseRange: { min: 1, max: 20 },
    powExpRange: { min: 2, max: 2 },
    addRange: { min: 10, max: 99 },
    totalQuestions: 20,
    gameMode: 'questions',
    numberMode: 'range',
  };
}
