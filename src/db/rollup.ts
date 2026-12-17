import type { SessionRecord } from '../types';
import { DETAILED_SESSION_LIMIT, type NumetronDatabase } from './db';

export interface RollupPlan {
  /** Sesi lama yang perlu ditulis ulang (attempts dikosongkan, isRolledUp: true). */
  updates: SessionRecord[];
  totalSessions: number;
  /** Total sesi berstatus rolled-up setelah rollup dijalankan. */
  rolledUpTotal: number;
  /** Sesi dalam batas 100 terbaru yang masih menyimpan attempts detail. */
  detailedTotal: number;
}

function compareNewestFirst(a: SessionRecord, b: SessionRecord): number {
  return b.timestamp - a.timestamp || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
}

/** Ringkasan sesi tanpa array attempts detail. */
export function summarizeSession(session: SessionRecord): SessionRecord {
  return { ...session, attempts: [], isRolledUp: true };
}

/**
 * Murni: menentukan sesi mana yang harus diringkas.
 * - 100 sesi terbaru (timestamp desc, tie-break id desc) mempertahankan detail.
 * - Sesi lebih lama: attempts dikosongkan & `isRolledUp = true`; ringkasan metrik tetap.
 * - Idempoten: sesi yang sudah diringkas tidak dijadwalkan ulang.
 */
export function planRollup(
  sessions: SessionRecord[],
  keepDetailed = DETAILED_SESSION_LIMIT,
): RollupPlan {
  const sorted = sessions.slice().sort(compareNewestFirst);
  const limit = Math.max(0, keepDetailed);
  const updates: SessionRecord[] = [];
  let rolledUpTotal = 0;
  let detailedTotal = 0;

  for (let i = 0; i < sorted.length; i++) {
    const s = sorted[i];
    if (i < limit) {
      if (s.isRolledUp) rolledUpTotal += 1;
      else detailedTotal += 1;
      continue;
    }
    rolledUpTotal += 1;
    if (s.isRolledUp && (s.attempts?.length ?? 0) === 0) continue;
    updates.push(summarizeSession(s));
  }

  return {
    updates,
    totalSessions: sorted.length,
    rolledUpTotal,
    detailedTotal,
  };
}

/** Menjalankan rollup di dalam transaksi yang sudah terbuka. */
export async function applyRollup(
  db: NumetronDatabase,
  keepDetailed = DETAILED_SESSION_LIMIT,
): Promise<RollupPlan> {
  const sessions = await db.sessions.toArray();
  const plan = planRollup(sessions, keepDetailed);
  if (plan.updates.length > 0) await db.sessions.bulkPut(plan.updates);
  return plan;
}

/** Rollup dalam transaksi `rw` atas tabel sessions. */
export async function rollupSessions(
  db: NumetronDatabase,
  keepDetailed = DETAILED_SESSION_LIMIT,
): Promise<RollupPlan> {
  return db.transaction('rw', db.sessions, () => applyRollup(db, keepDetailed));
}
