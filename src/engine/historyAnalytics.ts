import type {
  PersonalBest,
  SessionConfig,
  SessionRecord,
  WeaknessTagStats,
} from '../types';
import { rankWeakTags } from './weaknessAnalyzer';

export interface TrendPoint {
  sessionId: string;
  timestamp: number;
  /** 0..1 */
  accuracy: number;
  /** 0..100 dengan satu desimal */
  accuracyPct: number;
  medianTimeMs: number;
  /** Detik per soal berdasarkan median (metrik utama anti-distraksi). */
  speedSeconds: number;
  /** Soal per menit berdasarkan total waktu berjalan. */
  speedPerMinute: number;
  totalQuestions: number;
  isPersonalBest: boolean;
  isDrill: boolean;
}

/** Deret waktu sesi (terlama → terbaru) untuk grafik tren, opsional per configHash. */
export function buildTrendSeries(sessions: SessionRecord[], configHash?: string): TrendPoint[] {
  return sessions
    .filter((s) => (configHash ? s.configHash === configHash : true))
    .slice()
    .sort((a, b) => a.timestamp - b.timestamp || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((s) => ({
      sessionId: s.id,
      timestamp: s.timestamp,
      accuracy: s.accuracy,
      accuracyPct: Math.round(s.accuracy * 1000) / 10,
      medianTimeMs: s.medianTimeMs,
      speedSeconds: Math.round(s.medianTimeMs) / 1000,
      speedPerMinute:
        s.totalTimeMs > 0
          ? Math.round((s.totalQuestions / (s.totalTimeMs / 60_000)) * 100) / 100
          : 0,
      totalQuestions: s.totalQuestions,
      isPersonalBest: s.isPersonalBest,
      isDrill: Boolean(s.isDrill),
    }));
}

export interface GlobalSummary {
  totalSessions: number;
  totalQuestions: number;
  totalCorrect: number;
  /** Akurasi tertimbang jumlah soal (0..1). */
  overallAccuracy: number;
  totalPracticeMs: number;
  drillSessions: number;
  pbSessions: number;
  activeConfigs: number;
  detailedSessions: number;
  rolledUpSessions: number;
}

/** Ringkasan lintas kategori untuk Dashboard Historis. */
export function computeGlobalSummary(sessions: SessionRecord[]): GlobalSummary {
  let totalQuestions = 0;
  let totalCorrect = 0;
  let totalPracticeMs = 0;
  let drillSessions = 0;
  let pbSessions = 0;
  let detailedSessions = 0;
  let rolledUpSessions = 0;
  const hashes = new Set<string>();

  for (const s of sessions) {
    totalQuestions += Math.max(0, s.totalQuestions);
    totalCorrect += Math.max(0, Math.min(s.totalQuestions, s.correctCount));
    totalPracticeMs += Math.max(0, s.totalTimeMs);
    if (s.isDrill) drillSessions += 1;
    if (s.isPersonalBest) pbSessions += 1;
    if (s.isRolledUp) rolledUpSessions += 1;
    else detailedSessions += 1;
    hashes.add(s.configHash);
  }

  return {
    totalSessions: sessions.length,
    totalQuestions,
    totalCorrect,
    overallAccuracy: totalQuestions > 0 ? totalCorrect / totalQuestions : 0,
    totalPracticeMs,
    drillSessions,
    pbSessions,
    activeConfigs: hashes.size,
    detailedSessions,
    rolledUpSessions,
  };
}

export interface ConfigGroup {
  configHash: string;
  /** Label dari sesi non-drill terbaru (atau terbaru bila hanya drill). */
  label: string;
  /** Konfigurasi representatif (non-drill diutamakan). */
  config: SessionConfig;
  /** Terbaru lebih dulu. */
  sessions: SessionRecord[];
  lastAt: number;
  best: PersonalBest | null;
  drillCount: number;
}

/** Mengelompokkan sesi per configHash untuk grafik tren per konfigurasi. */
export function groupSessionsByConfig(
  sessions: SessionRecord[],
  bests: Record<string, PersonalBest>,
): ConfigGroup[] {
  const map = new Map<string, SessionRecord[]>();
  for (const s of sessions) {
    const list = map.get(s.configHash);
    if (list) list.push(s);
    else map.set(s.configHash, [s]);
  }

  const groups: ConfigGroup[] = [];
  for (const [configHash, list] of map) {
    const sorted = list
      .slice()
      .sort((a, b) => b.timestamp - a.timestamp || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
    const representative = sorted.find((s) => !s.config.isWeaknessDrill) ?? sorted[0];
    groups.push({
      configHash,
      label: representative.config.label,
      config: representative.config,
      sessions: sorted,
      lastAt: sorted[0].timestamp,
      best: bests[configHash] ?? null,
      drillCount: sorted.filter((s) => s.isDrill).length,
    });
  }

  groups.sort((a, b) => b.lastAt - a.lastAt);
  return groups;
}

/** 5 pola terlemah lintas sesi (hanya yang berskor > 0). */
export function topWeakTags(tagStats: WeaknessTagStats[], limit = 5): WeaknessTagStats[] {
  return rankWeakTags(tagStats, { limit }).filter((s) => s.weaknessScore > 0);
}


/** Kalimat perbandingan ramah pengguna antara sesi sekarang dan sesi sebelumnya. */
export function compareWithPrevious(
  current: { accuracy: number; medianTimeMs: number; correctCount: number; gameMode?: 'questions' | 'time' },
  previous: { accuracy: number; medianTimeMs: number; correctCount: number } | null | undefined,
): string | null {
  if (!previous) return null;
  if (current.gameMode === 'time') {
    const diff = current.correctCount - previous.correctCount;
    if (diff > 0) return `+${diff} soal benar lebih banyak dari sesi sebelumnya!`;
    if (diff < 0) return `${Math.abs(diff)} soal benar lebih sedikit dari sesi sebelumnya.`;
    return 'Jumlah soal benar sama dengan sesi sebelumnya.';
  }
  const diffMs = previous.medianTimeMs - current.medianTimeMs;
  const diffSec = (Math.abs(diffMs) / 1000).toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  if (diffMs > 50) return `Lebih cepat ${diffSec} detik dari sesi sebelumnya!`;
  if (diffMs < -50) return `Lebih lambat ${diffSec} detik dari sesi sebelumnya.`;
  return 'Kecepatanmu hampir sama dengan sesi sebelumnya.';
}
