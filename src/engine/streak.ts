import type { SessionRecord } from '../types';

export interface StreakSummary {
  /** 7 hari Sen-Min minggu berjalan, true = ada sesi selesai. */
  week: boolean[];
  currentStreak: number;
  totalActiveDays: number;
}

function localDayKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function startOfLocalDay(ts: number): Date {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d;
}

function addDays(d: Date, days: number): Date {
  const n = new Date(d);
  n.setDate(n.getDate() + days);
  return n;
}

/** Senin = 0 ... Minggu = 6 */
function mondayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

export function computeStreakSummary(sessions: SessionRecord[], now = Date.now()): StreakSummary {
  const dayKeys = new Set<string>();
  for (const s of sessions) {
    if (Number.isFinite(s.timestamp)) dayKeys.add(localDayKey(s.timestamp));
  }

  const today = startOfLocalDay(now);
  const todayKey = localDayKey(today.getTime());
  const yesterday = addDays(today, -1);
  const yesterdayKey = localDayKey(yesterday.getTime());

  // current streak: consecutive active days ending today or yesterday
  let currentStreak = 0;
  let cursor = dayKeys.has(todayKey) ? today : dayKeys.has(yesterdayKey) ? yesterday : null;
  while (cursor) {
    const key = localDayKey(cursor.getTime());
    if (!dayKeys.has(key)) break;
    currentStreak += 1;
    cursor = addDays(cursor, -1);
  }

  // week Mon-Sun containing today
  const monday = addDays(today, -mondayIndex(today));
  const week: boolean[] = [];
  for (let i = 0; i < 7; i++) {
    week.push(dayKeys.has(localDayKey(addDays(monday, i).getTime())));
  }

  return {
    week,
    currentStreak,
    totalActiveDays: dayKeys.size,
  };
}
