import type {
  AppSettings,
  BackupData,
  DrillMeta,
  MulCellStats,
  PersonalBest,
  QuestionAttempt,
  SessionConfig,
  SessionRecord,
  ThemePreference,
  WeaknessTagStats,
} from '../types';
import { BASE_CONFIG, makeConfig, type ConfigInput } from '../engine/config';
import { MUL_CELL_WINDOW, mulCellKey } from '../engine/mulMatrix';

export const BACKUP_APP = 'numetron';
export const BACKUP_SCHEMA_VERSION = 1;

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  hapticsEnabled: true,
  soundEnabled: true,
  autoUpdateCheck: true,
  arenaLayoutSlot: 1,
  arenaLayouts: {
    1: { submitPosition: 'bottom', keypadSize: 'big' },
    2: { submitPosition: 'top', keypadSize: 'normal' },
  },
};

// ---------------------------------------------------------------------------
// Helper validasi
// ---------------------------------------------------------------------------

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
function isStr(v: unknown): v is string {
  return typeof v === 'string';
}
function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function num(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function bool(v: unknown, fallback = false): boolean {
  return typeof v === 'boolean' ? v : fallback;
}
function nonNeg(v: unknown, fallback = 0): number {
  return Math.max(0, num(v, fallback));
}
function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}
function stringList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter(isStr) : [];
}

// ---------------------------------------------------------------------------
// Nama file & pembentuk backup
// ---------------------------------------------------------------------------

/** Nama file backup, mis. `numetron-backup-20261217-1425.json`. */
export function backupFilename(now: Date | number = new Date()): string {
  const d = now instanceof Date ? now : new Date(now);
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
  return `numetron-backup-${stamp}.json`;
}

export interface BackupSource {
  sessions: SessionRecord[];
  tagStats: WeaknessTagStats[];
  personalBests: PersonalBest[];
  mulCells: MulCellStats[];
  settings?: AppSettings;
}

export function buildBackup(source: BackupSource, now = Date.now()): BackupData {
  return {
    app: BACKUP_APP,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: now,
    sessions: source.sessions,
    tagStats: source.tagStats,
    personalBests: source.personalBests,
    mulCells: source.mulCells,
    settings: source.settings,
  };
}

// ---------------------------------------------------------------------------
// Sanitasi tiap entitas
// ---------------------------------------------------------------------------

function sanitizeAttempt(raw: unknown): QuestionAttempt | null {
  if (!isObj(raw)) return null;
  if (!isStr(raw.questionText)) return null;
  const correctAnswer = num(raw.correctAnswer, Number.NaN);
  if (!Number.isFinite(correctAnswer)) return null;
  const rawUser = raw.userAnswer;
  const userAnswer =
    rawUser === null || rawUser === undefined ? null : Number.isFinite(num(rawUser, Number.NaN)) ? num(rawUser) : null;
  return {
    questionText: raw.questionText,
    correctAnswer,
    userAnswer,
    isCorrect: bool(raw.isCorrect),
    thinkingTimeMs: nonNeg(raw.thinkingTimeMs),
    typingTimeMs: nonNeg(raw.typingTimeMs),
    totalTimeMs: nonNeg(raw.totalTimeMs),
    backspaceCount: Math.max(0, Math.round(nonNeg(raw.backspaceCount))),
    isOutlier: bool(raw.isOutlier),
    tags: stringList(raw.tags),
  };
}

function sanitizeConfig(raw: unknown, storedHash: string): SessionConfig {
  const obj = isObj(raw) ? raw : {};
  const drill = isObj(obj.drill) ? (obj.drill as unknown as DrillMeta) : undefined;
  const input: ConfigInput = {
    ...BASE_CONFIG,
    ...(obj as Partial<ConfigInput>),
    label: str(obj.label, 'Sesi'),
    feedbackMode: obj.feedbackMode === 'exam' ? 'exam' : 'instant',
    isWeaknessDrill: bool(obj.isWeaknessDrill) || undefined,
    targetTags: Array.isArray(obj.targetTags) ? stringList(obj.targetTags) : undefined,
    drill,
  };
  const cfg = makeConfig(input);
  return { ...cfg, configHash: storedHash || cfg.configHash };
}

function sanitizeSession(raw: unknown): SessionRecord | null {
  if (!isObj(raw)) return null;
  const id = str(raw.id).trim();
  const configHash = str(raw.configHash).trim();
  if (!id || !configHash) return null;
  const timestamp = num(raw.timestamp, Number.NaN);
  if (!Number.isFinite(timestamp)) return null;

  const attempts = Array.isArray(raw.attempts)
    ? raw.attempts.map(sanitizeAttempt).filter((a): a is QuestionAttempt => a !== null)
    : [];
  const totalQuestions = Math.max(0, Math.round(num(raw.totalQuestions, attempts.length)));
  const fallbackCorrect = attempts.filter((a) => a.isCorrect).length;
  const correctCount = Math.max(
    0,
    Math.min(totalQuestions, Math.round(num(raw.correctCount, fallbackCorrect))),
  );
  const record: SessionRecord = {
    id,
    configHash,
    config: sanitizeConfig(raw.config, configHash),
    timestamp,
    accuracy: clamp01(num(raw.accuracy, totalQuestions > 0 ? correctCount / totalQuestions : 0)),
    correctCount,
    totalQuestions,
    medianTimeMs: nonNeg(raw.medianTimeMs),
    avgTimeMs: nonNeg(raw.avgTimeMs),
    medianThinkingMs: nonNeg(raw.medianThinkingMs),
    totalTimeMs: nonNeg(raw.totalTimeMs),
    isPersonalBest: bool(raw.isPersonalBest),
    attempts,
  };
  if (bool(raw.isDrill) || record.config.isWeaknessDrill) record.isDrill = true;
  if (attempts.length === 0 && bool(raw.isRolledUp)) record.isRolledUp = true;
  return record;
}

function sanitizeTagStat(raw: unknown): WeaknessTagStats | null {
  if (!isObj(raw)) return null;
  const tag = str(raw.tag).trim();
  if (!tag) return null;
  const recent = Array.isArray(raw.recentThinkingMs)
    ? raw.recentThinkingMs
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
        .slice(-MUL_CELL_WINDOW)
    : [];
  return {
    tag,
    totalAttempts: Math.max(0, Math.round(nonNeg(raw.totalAttempts))),
    wrongCount: Math.max(0, Math.round(nonNeg(raw.wrongCount))),
    outlierCount: Math.max(0, Math.round(nonNeg(raw.outlierCount))),
    medianThinkingMs: nonNeg(raw.medianThinkingMs),
    baselineThinkingMs: nonNeg(raw.baselineThinkingMs),
    recentThinkingMs: recent,
    weaknessScore: Math.min(100, Math.max(0, num(raw.weaknessScore))),
    updatedAt: nonNeg(raw.updatedAt),
  };
}

function sanitizeBest(raw: unknown): PersonalBest | null {
  if (!isObj(raw)) return null;
  const configHash = str(raw.configHash).trim();
  if (!configHash) return null;
  return {
    configHash,
    bestAccuracy: clamp01(num(raw.bestAccuracy)),
    bestMedianTimeMs: nonNeg(raw.bestMedianTimeMs),
    achievedAt: nonNeg(raw.achievedAt),
    sessionId: str(raw.sessionId),
  };
}

function sanitizeMulCell(raw: unknown): MulCellStats | null {
  if (!isObj(raw)) return null;
  if (typeof raw.a !== 'number' || typeof raw.b !== 'number') return null;
  if (!Number.isInteger(raw.a) || !Number.isInteger(raw.b)) return null;
  const a = raw.a;
  const b = raw.b;
  if (a < 1 || a > 10 || b < 1 || b > 10) return null;
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const recent = Array.isArray(raw.recentThinkingMs)
    ? raw.recentThinkingMs
        .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
        .slice(-MUL_CELL_WINDOW)
    : [];
  return {
    key: mulCellKey(lo, hi),
    a: lo,
    b: hi,
    totalAttempts: Math.max(0, Math.round(nonNeg(raw.totalAttempts))),
    wrongCount: Math.max(0, Math.round(nonNeg(raw.wrongCount))),
    outlierCount: Math.max(0, Math.round(nonNeg(raw.outlierCount))),
    recentThinkingMs: recent,
    medianThinkingMs: nonNeg(raw.medianThinkingMs),
    updatedAt: nonNeg(raw.updatedAt),
  };
}

function sanitizeArenaLayout(raw: unknown, _fallback: AppSettings['arenaLayouts'][1]): AppSettings['arenaLayouts'][1] {
  const r = isObj(raw) ? raw : {};
  const submitPosition = r.submitPosition === 'top' ? 'top' : 'bottom';
  const keypadSize = r.keypadSize === 'normal' || r.keypadSize === 'xl' ? r.keypadSize : 'big';
  return { submitPosition, keypadSize };
}

function sanitizeSettings(raw: unknown): AppSettings | undefined {
  if (!isObj(raw)) return undefined;
  const theme: ThemePreference =
    raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system' ? raw.theme : 'system';
  const layoutsRaw = isObj(raw.arenaLayouts) ? raw.arenaLayouts : {};
  const settings: AppSettings = {
    theme,
    hapticsEnabled: bool(raw.hapticsEnabled, DEFAULT_SETTINGS.hapticsEnabled),
    soundEnabled: bool(raw.soundEnabled, DEFAULT_SETTINGS.soundEnabled),
    autoUpdateCheck: bool(raw.autoUpdateCheck, DEFAULT_SETTINGS.autoUpdateCheck ?? true),
    arenaLayoutSlot: raw.arenaLayoutSlot === 2 ? 2 : 1,
    arenaLayouts: {
      1: sanitizeArenaLayout(layoutsRaw['1'], DEFAULT_SETTINGS.arenaLayouts[1]),
      2: sanitizeArenaLayout(layoutsRaw['2'], DEFAULT_SETTINGS.arenaLayouts[2]),
    },
  };
  if (typeof raw.lastUpdateCheckAt === 'number' && Number.isFinite(raw.lastUpdateCheckAt)) {
    settings.lastUpdateCheckAt = raw.lastUpdateCheckAt;
  }
  return settings;
}

// ---------------------------------------------------------------------------
// Parsing backup
// ---------------------------------------------------------------------------

/**
 * Memvalidasi & menormalkan isi file backup (string JSON atau objek).
 * Melempar `Error` berbahasa Indonesia bila file tidak dikenali.
 */
export function parseBackup(input: string | unknown): BackupData {
  let raw: unknown = input;
  if (typeof input === 'string') {
    if (input.trim().length === 0) throw new Error('File backup kosong.');
    try {
      raw = JSON.parse(input);
    } catch {
      throw new Error('File backup bukan JSON yang valid.');
    }
  }
  if (!isObj(raw)) throw new Error('Struktur file backup tidak dikenali.');
  if (raw.app !== BACKUP_APP) throw new Error('File ini bukan backup Numetron.');
  const schemaVersion = num(raw.schemaVersion, Number.NaN);
  if (!Number.isFinite(schemaVersion) || schemaVersion < 1) {
    throw new Error('Versi file backup tidak dikenali.');
  }
  if (schemaVersion > BACKUP_SCHEMA_VERSION) {
    throw new Error(
      'File backup dibuat oleh versi Numetron yang lebih baru. Perbarui aplikasi terlebih dahulu.',
    );
  }
  if (!Array.isArray(raw.sessions)) {
    throw new Error('File backup tidak memuat daftar sesi.');
  }
  if (!Array.isArray(raw.tagStats)) {
    throw new Error('File backup tidak memuat profil kelemahan.');
  }

  // Deduplikasi berdasarkan kunci utama (entri terakhir menang).
  const sessions = new Map<string, SessionRecord>();
  for (const item of raw.sessions) {
    const s = sanitizeSession(item);
    if (s) sessions.set(s.id, s);
  }
  const tagStats = new Map<string, WeaknessTagStats>();
  for (const item of raw.tagStats) {
    const t = sanitizeTagStat(item);
    if (t) tagStats.set(t.tag, t);
  }
  const personalBests = new Map<string, PersonalBest>();
  if (Array.isArray(raw.personalBests)) {
    for (const item of raw.personalBests) {
      const b = sanitizeBest(item);
      if (b) personalBests.set(b.configHash, b);
    }
  }
  const mulCells = new Map<string, MulCellStats>();
  if (Array.isArray(raw.mulCells)) {
    for (const item of raw.mulCells) {
      const c = sanitizeMulCell(item);
      if (c) mulCells.set(c.key, c);
    }
  }

  return {
    app: BACKUP_APP,
    schemaVersion,
    exportedAt: nonNeg(raw.exportedAt),
    sessions: [...sessions.values()],
    tagStats: [...tagStats.values()],
    personalBests: [...personalBests.values()],
    mulCells: [...mulCells.values()],
    settings: sanitizeSettings(raw.settings),
  };
}
