/**
 * RNG deterministik (mulberry32) agar generator soal & pengujian dapat direproduksi.
 * Tidak menggunakan Math.random secara langsung supaya seed bisa diinjeksi.
 */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Membuat RNG baru; tanpa seed memakai waktu + entropy runtime. */
export function createRng(seed?: number): Rng {
  if (typeof seed === 'number' && Number.isFinite(seed)) return mulberry32(seed);
  const s = (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0;
  return mulberry32(s);
}

/** Bilangan bulat acak inklusif [min, max]. */
export function randInt(rng: Rng, min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return lo + Math.floor(rng() * (hi - lo + 1));
}

/** Pilih satu elemen acak dari array non-kosong. */
export function pickOne<T>(rng: Rng, items: readonly T[]): T {
  return items[Math.floor(rng() * items.length)];
}

/** Fisher-Yates shuffle (mengembalikan array baru). */
export function shuffle<T>(rng: Rng, items: readonly T[]): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
