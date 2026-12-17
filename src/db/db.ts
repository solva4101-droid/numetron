import Dexie, { type Table } from 'dexie';
import type {
  MulCellStats,
  PersonalBest,
  SessionRecord,
  WeaknessTagStats,
} from '../types';

export const DB_NAME = 'numetron';
export const DB_VERSION = 1;

/** Detail `attempts` disimpan penuh hanya untuk 100 sesi terbaru. */
export const DETAILED_SESSION_LIMIT = 100;

/** Baris key-value sederhana untuk pengaturan aplikasi. */
export interface SettingRow {
  key: string;
  value: unknown;
}

/**
 * Database IndexedDB Numetron (via dexie).
 * - sessions: ringkasan semua sesi; attempts detail untuk 100 sesi terbaru.
 * - tagStats: agregat profil kelemahan per tag pola.
 * - personalBests: rekor per configHash.
 * - mulCells: agregat sel perkalian dasar 1-10 × 1-10 untuk heatmap.
 * - settings: preferensi aplikasi.
 */
export class NumetronDatabase extends Dexie {
  sessions!: Table<SessionRecord, string>;
  tagStats!: Table<WeaknessTagStats, string>;
  personalBests!: Table<PersonalBest, string>;
  mulCells!: Table<MulCellStats, string>;
  settings!: Table<SettingRow, string>;

  constructor(name: string = DB_NAME) {
    super(name);
    this.version(DB_VERSION).stores({
      sessions: 'id, configHash, timestamp, [configHash+timestamp]',
      tagStats: 'tag, updatedAt, weaknessScore',
      personalBests: 'configHash, achievedAt',
      mulCells: 'key, a, b, updatedAt',
      settings: 'key',
    });
  }
}

let singleton: NumetronDatabase | null = null;

/** Instance database tunggal untuk aplikasi. */
export function getDb(): NumetronDatabase {
  if (!singleton) singleton = new NumetronDatabase(DB_NAME);
  return singleton;
}
