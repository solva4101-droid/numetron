import { describe, expect, it } from 'vitest';
import {
  UPDATE_CHECK_COOLDOWN_MS,
  canAutoCheck,
  isNewerVersion,
  normalizeChangelog,
  parseUpdateManifest,
  resolveApkUrl,
} from '../src/engine/updateManager';

const SHA = 'a'.repeat(64);

const valid = {
  version_code: 10042,
  version_name: '1.0.0',
  sha256: SHA,
  apk_size_bytes: 15_000_000,
  changelog: '- Drill lebih pintar\n- Perbaikan bug',
  updated_at: '2026-12-17T08:00:00.000Z',
};

describe('parseUpdateManifest', () => {
  it('menerima objek dan string JSON yang valid', () => {
    expect(parseUpdateManifest(valid)).toEqual(valid);
    expect(parseUpdateManifest(JSON.stringify(valid))).toEqual(valid);
  });

  it('menormalkan sha256 ke huruf kecil dan memangkas spasi nama versi', () => {
    const parsed = parseUpdateManifest({
      ...valid,
      version_name: '  1.0.0  ',
      sha256: `  ${SHA.toUpperCase()}  `,
    });
    expect(parsed.version_name).toBe('1.0.0');
    expect(parsed.sha256).toBe(SHA);
  });

  it('mengisi changelog & updated_at kosong bila tidak ada', () => {
    const { changelog: _c, updated_at: _u, ...rest } = valid;
    const parsed = parseUpdateManifest(rest);
    expect(parsed.changelog).toBe('');
    expect(parsed.updated_at).toBe('');
  });

  it('menolak input kosong, bukan JSON, dan bukan objek', () => {
    expect(() => parseUpdateManifest('')).toThrow(/kosong/i);
    expect(() => parseUpdateManifest('{bukan json')).toThrow(/JSON/i);
    expect(() => parseUpdateManifest('[]')).toThrow(/tidak dikenali/i);
    expect(() => parseUpdateManifest(null)).toThrow(/tidak dikenali/i);
  });

  it('menolak version_code tidak valid', () => {
    for (const bad of [0, -1, 1.5, '10042', null, undefined]) {
      expect(() => parseUpdateManifest({ ...valid, version_code: bad })).toThrow(/version_code/);
    }
  });

  it('menolak version_name kosong atau terlalu panjang', () => {
    expect(() => parseUpdateManifest({ ...valid, version_name: '' })).toThrow(/version_name/);
    expect(() => parseUpdateManifest({ ...valid, version_name: 'x'.repeat(61) })).toThrow(
      /version_name/,
    );
  });

  it('menolak sha256 yang bukan 64 hex', () => {
    for (const bad of ['', 'abc', 'g'.repeat(64), SHA.slice(1), `${SHA}0`]) {
      expect(() => parseUpdateManifest({ ...valid, sha256: bad })).toThrow(/sha256/);
    }
  });

  it('menolak apk_size_bytes tidak valid', () => {
    for (const bad of [0, -5, 12.5, '100', null]) {
      expect(() => parseUpdateManifest({ ...valid, apk_size_bytes: bad })).toThrow(
        /apk_size_bytes/,
      );
    }
  });
});

describe('isNewerVersion', () => {
  it('true hanya bila manifest lebih tinggi', () => {
    expect(isNewerVersion(1, 2)).toBe(true);
    expect(isNewerVersion(1, 1)).toBe(false);
    expect(isNewerVersion(2, 1)).toBe(false);
    expect(isNewerVersion(10042, 10043)).toBe(true);
  });

  it('aman untuk angka tidak valid', () => {
    expect(isNewerVersion(NaN, 2)).toBe(false);
    expect(isNewerVersion(-1, 2)).toBe(false);
    expect(isNewerVersion(1, 1.5)).toBe(false);
    expect(isNewerVersion(1, NaN)).toBe(false);
  });
});

describe('canAutoCheck', () => {
  const now = 1_700_000_000_000;

  it('boleh saat belum pernah cek', () => {
    expect(canAutoCheck(null, now)).toBe(true);
    expect(canAutoCheck(undefined, now)).toBe(true);
    expect(canAutoCheck(0, now)).toBe(true);
    expect(canAutoCheck(NaN, now)).toBe(true);
  });

  it('menghormati cooldown 30 menit', () => {
    expect(canAutoCheck(now - 1000, now)).toBe(false);
    expect(canAutoCheck(now - UPDATE_CHECK_COOLDOWN_MS + 1, now)).toBe(false);
    expect(canAutoCheck(now - UPDATE_CHECK_COOLDOWN_MS, now)).toBe(true);
    expect(canAutoCheck(now - UPDATE_CHECK_COOLDOWN_MS - 1, now)).toBe(true);
  });

  it('boleh lagi bila jam perangkat mundur', () => {
    expect(canAutoCheck(now + 60_000, now)).toBe(true);
  });

  it('mendukung cooldown kustom', () => {
    expect(canAutoCheck(now - 5000, now, 1000)).toBe(true);
    expect(canAutoCheck(now - 500, now, 1000)).toBe(false);
  });
});

describe('normalizeChangelog', () => {
  it('memecah baris, menghapus bullet, dan mengabaikan baris kosong', () => {
    expect(normalizeChangelog('- Drill lebih pintar\n\n* Perbaikan bug\n- Tampilan baru')).toEqual([
      'Drill lebih pintar',
      'Perbaikan bug',
      'Tampilan baru',
    ]);
  });

  it('menyaring log commit teknis dan hash', () => {
    const raw = [
      'fix(ui): finalize stitch redesign wiring and arena features (537abab)',
      'feat: tambah mode latihan',
      'chore(release): bump version',
      '- Perbaikan tampilan pembaruan',
      'abc1234',
      'Merge branch main',
    ].join('\n');
    expect(normalizeChangelog(raw)).toEqual(['Perbaikan tampilan pembaruan']);
  });

  it('membatasi maksimal 3 poin ramah pengguna', () => {
    const lines = Array.from({ length: 10 }, (_, i) => `- Poin ${i + 1}`).join('\n');
    const result = normalizeChangelog(lines);
    expect(result).toHaveLength(3);
    expect(result[0]).toBe('Poin 1');
    expect(result[2]).toBe('Poin 3');
  });

  it('string kosong menghasilkan daftar kosong', () => {
    expect(normalizeChangelog('')).toEqual([]);
    expect(normalizeChangelog('   \n  \n')).toEqual([]);
  });
});

describe('resolveApkUrl', () => {
  it('membentuk URL sibling latest.apk', () => {
    expect(
      resolveApkUrl('https://github.com/owner/numetron/releases/latest/download/latest.json'),
    ).toBe('https://github.com/owner/numetron/releases/latest/download/latest.apk');
    expect(resolveApkUrl('https://example.com/releases/1.0/latest.json?v=2')).toBe(
      'https://example.com/releases/1.0/latest.apk',
    );
  });

  it('mengembalikan string kosong untuk URL tidak valid atau skema terlarang', () => {
    expect(resolveApkUrl('')).toBe('');
    expect(resolveApkUrl('bukan url')).toBe('');
    expect(resolveApkUrl('ftp://example.com/latest.json')).toBe('');
  });
});
