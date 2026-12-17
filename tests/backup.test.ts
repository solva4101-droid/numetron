import { describe, expect, it } from 'vitest';
import type { BackupData } from '../src/types';
import {
  BACKUP_APP,
  BACKUP_SCHEMA_VERSION,
  DEFAULT_SETTINGS,
  backupFilename,
  buildBackup,
  parseBackup,
} from '../src/db/backup';
import { syntheticRecord, mulConfig } from './helpers';

function sampleBackup(): BackupData {
  const session = syntheticRecord(1);
  return buildBackup(
    {
      sessions: [session],
      tagStats: [
        {
          tag: 'factor:7',
          totalAttempts: 4,
          wrongCount: 1,
          outlierCount: 0,
          medianThinkingMs: 1200,
          baselineThinkingMs: 900,
          recentThinkingMs: [1000, 1400],
          weaknessScore: 12.5,
          updatedAt: 100,
        },
      ],
      personalBests: [
        {
          configHash: session.configHash,
          bestAccuracy: 0.9,
          bestMedianTimeMs: 1800,
          achievedAt: 100,
          sessionId: session.id,
        },
      ],
      mulCells: [
        {
          key: '7x8',
          a: 7,
          b: 8,
          totalAttempts: 3,
          wrongCount: 0,
          outlierCount: 0,
          recentThinkingMs: [1100],
          medianThinkingMs: 1100,
          updatedAt: 100,
        },
      ],
      settings: { ...DEFAULT_SETTINGS, hapticsEnabled: false, theme: 'dark' },
    },
    1_700_000_000_000,
  );
}

describe('backup: backupFilename', () => {
  it('berformat numetron-backup-YYYYMMDD-HHmm.json', () => {
    const local = new Date(2026, 11, 17, 14, 5, 9);
    expect(backupFilename(local)).toBe('numetron-backup-20261217-1405.json');
    expect(backupFilename(local.getTime())).toBe('numetron-backup-20261217-1405.json');
  });
});

describe('backup: buildBackup & parseBackup (roundtrip)', () => {
  it('membangun backup dengan metadata yang benar dan dapat di-parse ulang', () => {
    const backup = sampleBackup();
    expect(backup.app).toBe(BACKUP_APP);
    expect(backup.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(backup.exportedAt).toBe(1_700_000_000_000);

    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.app).toBe('numetron');
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.exportedAt).toBe(1_700_000_000_000);
    expect(parsed.sessions).toHaveLength(1);
    expect(parsed.sessions[0].id).toBe(backup.sessions[0].id);
    expect(parsed.sessions[0].config.label).toBe(backup.sessions[0].config.label);
    expect(parsed.sessions[0].attempts).toHaveLength(1);
    expect(parsed.tagStats).toEqual(backup.tagStats);
    expect(parsed.personalBests).toEqual(backup.personalBests);
    expect(parsed.mulCells).toEqual(backup.mulCells);
    expect(parsed.settings).toEqual(backup.settings);
  });

  it('menerima objek langsung (bukan string)', () => {
    const parsed = parseBackup(sampleBackup());
    expect(parsed.sessions).toHaveLength(1);
  });

  it('backup minimal tanpa mulCells/personalBests/settings tetap valid', () => {
    const parsed = parseBackup({
      app: 'numetron',
      schemaVersion: 1,
      sessions: [],
      tagStats: [],
    });
    expect(parsed.sessions).toEqual([]);
    expect(parsed.personalBests).toEqual([]);
    expect(parsed.mulCells).toEqual([]);
    expect(parsed.settings).toBeUndefined();
  });
});

describe('backup: parseBackup menolak input tidak valid dengan pesan jelas', () => {
  it('JSON rusak / kosong / bukan objek', () => {
    expect(() => parseBackup('')).toThrow('kosong');
    expect(() => parseBackup('{bukan json')).toThrow('File cadangan tidak bisa dibaca.');
    expect(() => parseBackup('[]')).toThrow('tidak dikenali');
    expect(() => parseBackup('"teks"')).toThrow('tidak dikenali');
    expect(() => parseBackup(null)).toThrow('tidak dikenali');
  });

  it('bukan backup Numetron, versi tidak dikenal, atau struktur wajib hilang', () => {
    expect(() => parseBackup({ app: 'aplikasi-lain', schemaVersion: 1, sessions: [], tagStats: [] })).toThrow(
      'bukan cadangan Numetron',
    );
    expect(() => parseBackup({ app: 'numetron', schemaVersion: 99, sessions: [], tagStats: [] })).toThrow(
      'versi aplikasi yang lebih baru',
    );
    expect(() => parseBackup({ app: 'numetron', schemaVersion: 0, sessions: [], tagStats: [] })).toThrow(
      'Versi file cadangan tidak dikenali',
    );
    expect(() => parseBackup({ app: 'numetron', schemaVersion: 1, tagStats: [] })).toThrow(
      'tidak memuat daftar sesi',
    );
    expect(() => parseBackup({ app: 'numetron', schemaVersion: 1, sessions: [] })).toThrow(
      'tidak memuat data yang dibutuhkan',
    );
  });
});

describe('backup: sanitasi isi file', () => {
  it('membuang entri sesi tidak valid, menduplikasi id (terakhir menang), & mengisi konfigurasi rusak', () => {
    const good = syntheticRecord(1, { timestamp: 5000 });
    const duplicate = syntheticRecord(1, { timestamp: 6000, accuracy: 1 });
    const missingId = { ...good, id: '' };
    const missingHash = { ...good, configHash: '' };
    const badTs = { ...good, id: 's_bad_ts', timestamp: 'kemarin' };
    const brokenConfig = {
      ...good,
      id: 's_broken_config',
      configHash: 'cbroken',
      timestamp: 7000,
      config: null,
      attempts: 'bukan array',
    };

    const parsed = parseBackup({
      app: 'numetron',
      schemaVersion: 1,
      sessions: [good, duplicate, missingId, missingHash, badTs, brokenConfig, 'string'],
      tagStats: [],
    });

    expect(parsed.sessions).toHaveLength(2);
    const dup = parsed.sessions.find((s) => s.id === good.id)!;
    expect(dup.timestamp).toBe(6000);
    expect(dup.accuracy).toBe(1);
    const broken = parsed.sessions.find((s) => s.id === 's_broken_config')!;
    expect(broken.configHash).toBe('cbroken');
    expect(broken.config.configHash).toBe('cbroken');
    expect(broken.attempts).toEqual([]);
    // Konfigurasi rusak dinormalkan ke default yang aman.
    expect(broken.config.operations).toEqual(['mul']);
    expect(Array.isArray(broken.config.mulLeftRange)).toBe(false);
    expect(broken.config.mulLeftRange.min).toBe(1);
  });

  it('menormalkan attempt, membatasi accuracy 0..1, dan menandai rolled-up', () => {
    const base = syntheticRecord(1);
    const parsed = parseBackup({
      app: 'numetron',
      schemaVersion: 1,
      sessions: [
        {
          ...base,
          id: 's_sanitize',
          accuracy: 5,
          totalQuestions: 20,
          correctCount: 999,
          isRolledUp: true,
          attempts: [
            { questionText: '7 × 8', correctAnswer: 56, userAnswer: 50, isCorrect: false },
            { questionText: '7 × 8' }, // correctAnswer hilang → dibuang
            { questionText: '8 × 8', correctAnswer: 64, userAnswer: null, isCorrect: false, tags: ['op:mul', 5] },
            'rusak',
          ],
        },
        {
          ...base,
          id: 's_rolled',
          isRolledUp: true,
          attempts: [],
        },
      ],
      tagStats: [],
    });
    const s = parsed.sessions.find((x) => x.id === 's_sanitize')!;
    expect(s.accuracy).toBe(1);
    expect(s.correctCount).toBe(20);
    expect(s.isRolledUp).toBeUndefined(); // masih punya attempts → bukan rolled-up
    expect(s.attempts).toHaveLength(2);
    expect(s.attempts[0]).toMatchObject({
      questionText: '7 × 8',
      correctAnswer: 56,
      userAnswer: 50,
      isCorrect: false,
      thinkingTimeMs: 0,
      typingTimeMs: 0,
      totalTimeMs: 0,
      backspaceCount: 0,
      isOutlier: false,
      tags: [],
    });
    expect(s.attempts[1].userAnswer).toBeNull();
    expect(s.attempts[1].tags).toEqual(['op:mul']);

    const rolled = parsed.sessions.find((x) => x.id === 's_rolled')!;
    expect(rolled.isRolledUp).toBe(true);
    expect(rolled.attempts).toEqual([]);
  });

  it('menyaring tagStats, personalBests, mulCells, dan settings', () => {
    const parsed = parseBackup({
      app: 'numetron',
      schemaVersion: 1,
      sessions: [],
      tagStats: [
        {
          tag: 'factor:7',
          totalAttempts: 5,
          wrongCount: 1,
          outlierCount: 0,
          medianThinkingMs: 1000,
          baselineThinkingMs: 900,
          recentThinkingMs: [1000, 'x', -5, 2000],
          weaknessScore: 999,
          updatedAt: 10,
        },
        { tag: 'op:mul', totalAttempts: 2, weaknessScore: -5 },
        { tag: '' },
        { tag: 'factor:7', totalAttempts: 9, wrongCount: 2, weaknessScore: 50, recentThinkingMs: [1000, -5, 'x', 2000] }, // duplikat → terakhir menang
        'rusak',
      ],
      personalBests: [
        { configHash: 'c1', bestAccuracy: 1.4, bestMedianTimeMs: 1500, achievedAt: 10, sessionId: 's1' },
        { configHash: '' },
        null,
      ],
      mulCells: [
        { a: 8, b: 7, totalAttempts: 3, wrongCount: 1, medianThinkingMs: 1200 },
        { a: 11, b: 2, totalAttempts: 3 },
        { a: 2.5, b: 3, totalAttempts: 1 },
        { key: '5x5' }, // a/b hilang → dibuang
      ],
      settings: { theme: 'ungu', hapticsEnabled: 'ya', autoUpdateCheck: false, lastUpdateCheckAt: 123 },
    });

    expect(parsed.tagStats).toHaveLength(2);
    const f7 = parsed.tagStats.find((t) => t.tag === 'factor:7')!;
    expect(f7.totalAttempts).toBe(9);
    expect(f7.wrongCount).toBe(2);
    expect(f7.weaknessScore).toBe(50);
    expect(f7.recentThinkingMs).toEqual([1000, 2000]);
    const mul = parsed.tagStats.find((t) => t.tag === 'op:mul')!;
    expect(mul.weaknessScore).toBe(0);
    expect(mul.recentThinkingMs).toEqual([]);

    expect(parsed.personalBests).toHaveLength(1);
    expect(parsed.personalBests[0].bestAccuracy).toBe(1);
    expect(parsed.personalBests[0].configHash).toBe('c1');

    expect(parsed.mulCells).toHaveLength(1);
    expect(parsed.mulCells[0]).toMatchObject({ key: '7x8', a: 7, b: 8, totalAttempts: 3 });

    expect(parsed.settings).toEqual({
      theme: 'system',
      hapticsEnabled: true,
      soundEnabled: true,
      autoUpdateCheck: false,
      arenaLayoutSlot: 1,
      arenaLayouts: {
        1: { submitPosition: 'top', keypadSize: 'xl' },
        2: { submitPosition: 'top', keypadSize: 'xl' },
      },
      lastUpdateCheckAt: 123,
    });
  });

  it('label konfigurasi kosong diberi fallback "Sesi" dan hash asli dipertahankan', () => {
    const base = syntheticRecord(1);
    const parsed = parseBackup({
      app: 'numetron',
      schemaVersion: 1,
      sessions: [
        {
          ...base,
          configHash: 'chasliasli',
          config: { ...mulConfig(5), label: 123, operations: ['add', 'mul'], opsPerQuestion: 9 },
        },
      ],
      tagStats: [],
    });
    const s = parsed.sessions[0];
    expect(s.configHash).toBe('chasliasli');
    expect(s.config.configHash).toBe('chasliasli');
    expect(s.config.label).toBe('Sesi');
    expect(s.config.operations).toEqual(['add', 'mul']);
    expect(s.config.opsPerQuestion).toBeLessThanOrEqual(3);
  });
});
