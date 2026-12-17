/** Utilitas matematika murni untuk statistik & diagnostik. */

/** Median dari array nilai (tidak mengubah array input). Array kosong → 0. */
export function medianOf(values: readonly number[]): number {
  const n = values.length;
  if (n === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  return n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/** Rata-rata aritmetika. Array kosong → 0. */
export function meanOf(values: readonly number[]): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) sum += v;
  return sum / values.length;
}

/** Batasi nilai ke rentang [0, 1]. */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

/** Jumlah digit absolut sebuah bilangan bulat (0 → 1). */
export function digitLength(n: number): number {
  return Math.abs(Math.trunc(n)).toString().length;
}
