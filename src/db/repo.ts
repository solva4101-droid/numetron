import type {
  AppSettings,
  BackupData,
  HistorySnapshot,
  PersonalBest,
  PersonalBestCheck,
  SessionAnalysis,
  SessionRecord,
  SessionRun,
  WeaknessTagStats,
} from '../types';
import { makeSessionId, buildSessionRecord } from '../engine/statsCalculator';
import { analyzeSession, mergeStatLists } from '../engine/weaknessAnalyzer';
import { mergeMulCells } from '../engine/mulMatrix';
import { DEFAULT_SETTINGS, buildBackup, parseBackup } from './backup';
import { DETAILED_SESSION_LIMIT, getDb, type NumetronDatabase } from './db';
import { applyRollup, rollupSessions, type RollupPlan } from './rollup';

export const SETTINGS_KEY = 'app';

// ---------------------------------------------------------------------------
// Snapshot & pembacaan
// ---------------------------------------------------------------------------

/** Membaca seluruh data yang dibutuhkan UI dalam satu potret. */
export async function loadSnapshot(db: NumetronDatabase = getDb()): Promise<HistorySnapshot> {
  const [sessions, tagStats, bestRows, mulCells] = await Promise.all([
    db.sessions.toArray(),
    db.tagStats.toArray(),
    db.personalBests.toArray(),
    db.mulCells.toArray(),
  ]);
  sessions.sort((a, b) => b.timestamp - a.timestamp || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
  const bests: Record<string, PersonalBest> = {};
  for (const b of bestRows) bests[b.configHash] = b;
  return { sessions, tagStats, bests, mulCells };
}

export async function getAllSessions(db: NumetronDatabase = getDb()): Promise<SessionRecord[]> {
  const list = await db.sessions.toArray();
  return list.sort((a, b) => b.timestamp - a.timestamp || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
}

export async function getSessionsByConfig(
  configHash: string,
  db: NumetronDatabase = getDb(),
): Promise<SessionRecord[]> {
  const list = await db.sessions.where('configHash').equals(configHash).toArray();
  return list.sort((a, b) => a.timestamp - b.timestamp);
}

export async function getTagStats(db: NumetronDatabase = getDb()): Promise<WeaknessTagStats[]> {
  return db.tagStats.toArray();
}

export async function getPersonalBests(
  db: NumetronDatabase = getDb(),
): Promise<Record<string, PersonalBest>> {
  const rows = await db.personalBests.toArray();
  const map: Record<string, PersonalBest> = {};
  for (const b of rows) map[b.configHash] = b;
  return map;
}

export async function getSettings(db: NumetronDatabase = getDb()): Promise<AppSettings> {
  const row = await db.settings.get(SETTINGS_KEY);
  const raw = row?.value;
  if (raw && typeof raw === 'object') {
    return { ...DEFAULT_SETTINGS, ...(raw as Partial<AppSettings>) };
  }
  return { ...DEFAULT_SETTINGS };
}

export async function saveSettings(
  patch: Partial<AppSettings>,
  db: NumetronDatabase = getDb(),
): Promise<AppSettings> {
  const next = { ...(await getSettings(db)), ...patch };
  await db.settings.put({ key: SETTINGS_KEY, value: next });
  return next;
}

// ---------------------------------------------------------------------------
// Menyimpan hasil sesi
// ---------------------------------------------------------------------------

export interface SaveSessionInput {
  run: SessionRun;
  analysis: SessionAnalysis;
  pb: PersonalBestCheck;
  /** ID sesi; default diturunkan dari timestamp. */
  id?: string;
  timestamp?: number;
}

export interface SaveSessionOutcome {
  record: SessionRecord;
  rollup: RollupPlan;
  snapshot: HistorySnapshot;
}

/**
 * Menyimpan satu sesi selesai secara atomik:
 * 1. tulis SessionRecord (ringkasan + attempts detail),
 * 2. gabungkan WeaknessTagStats ke tabel agregat,
 * 3. simpan Personal Best bila pecah rekor,
 * 4. perbarui agregat heatmap perkalian dasar,
 * 5. jalankan auto-rollup (detail penuh hanya untuk 100 sesi terbaru).
 */
export async function saveSessionResult(
  input: SaveSessionInput,
  db: NumetronDatabase = getDb(),
): Promise<SaveSessionOutcome> {
  const { run, analysis, pb } = input;
  const timestamp = input.timestamp ?? run.finishedAt ?? Date.now();
  const id = input.id ?? makeSessionId(timestamp);
  const record = buildSessionRecord(run, analysis.attempts, analysis.metrics, {
    id,
    isPersonalBest: pb.isPersonalBest,
  });

  return db.transaction(
    'rw',
    [db.sessions, db.tagStats, db.personalBests, db.mulCells],
    async () => {
      await db.sessions.put(record);

      const existingStats = await db.tagStats.toArray();
      const mergedStats = mergeStatLists(existingStats, analysis.updatedTagStats);
      if (mergedStats.length > 0) await db.tagStats.bulkPut(mergedStats);

      if (pb.isPersonalBest) await db.personalBests.put(pb.best);

      const existingCells = await db.mulCells.toArray();
      const cellUpdates = mergeMulCells(existingCells, analysis.attempts, timestamp);
      if (cellUpdates.length > 0) await db.mulCells.bulkPut(cellUpdates);

      const rollup = await applyRollup(db, DETAILED_SESSION_LIMIT);
      const snapshot = await loadSnapshot(db);
      return { record, rollup, snapshot };
    },
  );
}

// ---------------------------------------------------------------------------
// Rollup manual, hapus data, monitor storage
// ---------------------------------------------------------------------------

/** Tombol manual "Ringkas Detail Lama": menyisakan 100 sesi terbaru berdetail penuh. */
export async function manualRollup(
  db: NumetronDatabase = getDb(),
  keepDetailed: number = DETAILED_SESSION_LIMIT,
): Promise<RollupPlan> {
  return rollupSessions(db, keepDetailed);
}

export async function clearAllData(db: NumetronDatabase = getDb()): Promise<void> {
  await db.transaction(
    'rw',
    [db.sessions, db.tagStats, db.personalBests, db.mulCells, db.settings],
    async () => {
      await Promise.all([
        db.sessions.clear(),
        db.tagStats.clear(),
        db.personalBests.clear(),
        db.mulCells.clear(),
        db.settings.clear(),
      ]);
    },
  );
}

export interface StorageInfo {
  /** Perkiraan pemakaian origin (jika browser mendukung StorageManager). */
  originUsageBytes: number;
  quotaBytes: number;
  /** Ukuran data Numetron (JSON backup terkompresi UTF-8). */
  dataBytes: number;
  totalSessions: number;
  detailedSessions: number;
  rolledUpSessions: number;
  totalQuestions: number;
  tagStats: number;
  personalBests: number;
  mulCells: number;
}

export async function getStorageInfo(db: NumetronDatabase = getDb()): Promise<StorageInfo> {
  const [snapshot, backup] = await Promise.all([loadSnapshot(db), exportBackup(db)]);
  const json = JSON.stringify(backup);
  const dataBytes = typeof Blob !== 'undefined' ? new Blob([json]).size : json.length * 2;

  let originUsageBytes = 0;
  let quotaBytes = 0;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      originUsageBytes = est.usage ?? 0;
      quotaBytes = est.quota ?? 0;
    }
  } catch {
    /* StorageManager tidak tersedia / ditolak */
  }

  let detailedSessions = 0;
  let rolledUpSessions = 0;
  let totalQuestions = 0;
  for (const s of snapshot.sessions) {
    if (s.isRolledUp) rolledUpSessions += 1;
    else detailedSessions += 1;
    totalQuestions += s.totalQuestions;
  }

  return {
    originUsageBytes,
    quotaBytes,
    dataBytes,
    totalSessions: snapshot.sessions.length,
    detailedSessions,
    rolledUpSessions,
    totalQuestions,
    tagStats: snapshot.tagStats.length,
    personalBests: Object.keys(snapshot.bests).length,
    mulCells: snapshot.mulCells.length,
  };
}

// ---------------------------------------------------------------------------
// Export / Import JSON
// ---------------------------------------------------------------------------

export async function exportBackup(
  db: NumetronDatabase = getDb(),
  now = Date.now(),
): Promise<BackupData> {
  const [sessions, tagStats, personalBests, mulCells, settings] = await Promise.all([
    getAllSessions(db),
    db.tagStats.toArray(),
    db.personalBests.toArray(),
    db.mulCells.toArray(),
    getSettings(db),
  ]);
  return buildBackup({ sessions, tagStats, personalBests, mulCells, settings }, now);
}

export interface ImportSummary {
  sessions: number;
  tagStats: number;
  personalBests: number;
  mulCells: number;
  rolledUp: number;
}

/**
 * Mengganti seluruh data lokal dengan isi backup yang sudah tervalidasi
 * (mode replace agar hasil impor deterministik).
 */
export async function importBackup(
  raw: string | unknown,
  db: NumetronDatabase = getDb(),
): Promise<ImportSummary> {
  const backup = parseBackup(raw);
  return db.transaction(
    'rw',
    [db.sessions, db.tagStats, db.personalBests, db.mulCells, db.settings],
    async () => {
      await Promise.all([
        db.sessions.clear(),
        db.tagStats.clear(),
        db.personalBests.clear(),
        db.mulCells.clear(),
        db.settings.clear(),
      ]);
      if (backup.sessions.length > 0) await db.sessions.bulkPut(backup.sessions);
      if (backup.tagStats.length > 0) await db.tagStats.bulkPut(backup.tagStats);
      if (backup.personalBests.length > 0) await db.personalBests.bulkPut(backup.personalBests);
      if (backup.mulCells.length > 0) await db.mulCells.bulkPut(backup.mulCells);
      if (backup.settings) await db.settings.put({ key: SETTINGS_KEY, value: backup.settings });
      const rollup = await applyRollup(db, DETAILED_SESSION_LIMIT);
      return {
        sessions: backup.sessions.length,
        tagStats: backup.tagStats.length,
        personalBests: backup.personalBests.length,
        mulCells: backup.mulCells.length,
        rolledUp: rollup.updates.length,
      };
    },
  );
}


export async function renameSession(
  id: string,
  customName: string,
  db: NumetronDatabase = getDb(),
): Promise<void> {
  const session = await db.sessions.get(id);
  if (!session) return;
  const name = customName.trim().slice(0, 40);
  await db.sessions.update(id, { customName: name || undefined });
}

function recomputePersonalBests(sessions: SessionRecord[]): PersonalBest[] {
  const byHash = new Map<string, SessionRecord[]>();
  for (const s of sessions) {
    const arr = byHash.get(s.configHash) ?? [];
    arr.push(s);
    byHash.set(s.configHash, arr);
  }
  const out: PersonalBest[] = [];
  for (const [configHash, list] of byHash) {
    list.sort((a, b) => a.timestamp - b.timestamp);
    let best: PersonalBest | null = null;
    for (const s of list) {
      const accuracy = s.accuracy;
      const median = s.medianTimeMs;
      if (!best) {
        best = { configHash, bestAccuracy: accuracy, bestMedianTimeMs: median, achievedAt: s.timestamp, sessionId: s.id };
        continue;
      }
      const isAccuracyPb = accuracy > best.bestAccuracy;
      const speedPb: boolean = median < best.bestMedianTimeMs && accuracy >= best.bestAccuracy - 0.1;
      if (isAccuracyPb || speedPb) {
        best = {
          configHash,
          bestAccuracy: Math.max(best.bestAccuracy, accuracy),
          bestMedianTimeMs: speedPb ? median : best.bestMedianTimeMs,
          achievedAt: s.timestamp,
          sessionId: s.id,
        };
      }
    }
    if (best) out.push(best);
  }
  return out;
}

async function rebuildDerivedData(db: NumetronDatabase): Promise<HistorySnapshot> {
  const sessions = await getAllSessions(db);
  // Rebuild personal bests from all remaining sessions (summary is enough).
  const bests = recomputePersonalBests(sessions);
  const bestSessionIds = new Set(bests.map((b) => b.sessionId).filter(Boolean));
  await db.personalBests.clear();
  if (bests.length > 0) await db.personalBests.bulkPut(bests);

  // Sinkronkan flag isPersonalBest pada record sesi agar konsisten setelah hapus.
  const sessionUpdates: SessionRecord[] = [];
  for (const s of sessions) {
    const shouldBePb = bestSessionIds.has(s.id);
    if (Boolean(s.isPersonalBest) !== shouldBePb) {
      sessionUpdates.push({ ...s, isPersonalBest: shouldBePb });
    }
  }
  if (sessionUpdates.length > 0) await db.sessions.bulkPut(sessionUpdates);

  // Rebuild tag stats and mul cells from detailed sessions only.
  const detailed = sessions.filter((s) => !s.isRolledUp && Array.isArray(s.attempts) && s.attempts.length > 0);
  detailed.sort((a, b) => a.timestamp - b.timestamp);
  let tagStats: WeaknessTagStats[] = [];
  let mulCells: import('../types').MulCellStats[] = [];
  for (const s of detailed) {
    const run = { config: s.config, attempts: s.attempts.map((a) => ({ ...a })), totalTimeMs: s.totalTimeMs, startedAt: s.timestamp, finishedAt: s.timestamp };
    const analysis = analyzeSession(run as SessionRun, tagStats, s.timestamp);
    tagStats = mergeStatLists(tagStats, analysis.updatedTagStats);
    mulCells = mergeMulCells(mulCells, analysis.attempts, s.timestamp);
  }
  await db.tagStats.clear();
  await db.mulCells.clear();
  if (tagStats.length > 0) await db.tagStats.bulkPut(tagStats);
  if (mulCells.length > 0) await db.mulCells.bulkPut(mulCells);

  return loadSnapshot(db);
}

export async function deleteSessions(
  ids: string[],
  db: NumetronDatabase = getDb(),
): Promise<HistorySnapshot> {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length === 0) return loadSnapshot(db);
  await db.transaction('rw', [db.sessions, db.tagStats, db.personalBests, db.mulCells], async () => {
    await db.sessions.bulkDelete(unique);
    await rebuildDerivedData(db);
  });
  return loadSnapshot(db);
}

export async function deleteSession(id: string, db: NumetronDatabase = getDb()): Promise<HistorySnapshot> {
  return deleteSessions([id], db);
}
