/**
 * Label manusiawi untuk tag pola soal (dipakai di kartu diagnosis, hasil, & drill).
 * Contoh: "factor:7" → "Faktor 7", "square:11-20" → "Kuadrat 11-20".
 */

const OP_LABELS: Record<string, string> = {
  add: 'Penjumlahan',
  mul: 'Perkalian',
  pow: 'Perpangkatan',
  sub: 'Pengurangan',
  div: 'Pembagian',
};

export function describeTag(tag: string): string {
  if (!tag) return '';
  if (tag.startsWith('op:')) return OP_LABELS[tag.slice(3)] ?? tag;
  if (tag.startsWith('factor:')) return `Faktor ${tag.slice(7)}`;
  if (tag.startsWith('digits:')) {
    const m = /^(\d+)([+\-x/])(\d+)$/.exec(tag.slice(7));
    if (!m) return tag;
    const [, a, op, b] = m;
    if (op === '+') return `Penjumlahan ${a}+${b} digit`;
    if (op === '-') return `Pengurangan ${a}−${b} digit`;
    if (op === 'x') return `Perkalian ${a}×${b} digit`;
    return `Pembagian ${a}÷${b} digit`;
  }
  if (tag === 'multi:true') return 'Multi-operasi';
  if (tag.startsWith('multi:')) return `${tag.slice(6)} operasi`;
  if (tag === 'has_carry:true') return 'Penjumlahan dengan simpanan';
  if (tag === 'has_carry:false') return 'Penjumlahan tanpa simpanan';
  if (tag === 'has_borrow:true') return 'Pengurangan dengan meminjam';
  if (tag === 'has_borrow:false') return 'Pengurangan tanpa meminjam';
  if (tag === 'negative:true') return 'Hasil negatif';
  if (tag.startsWith('square:')) return `Kuadrat ${tag.slice(7).replace('-', '-')}`;
  if (tag.startsWith('cube:')) return `Kubik ${tag.slice(5).replace('-', '-')}`;
  if (tag.startsWith('pow:e')) return `Pangkat ${tag.slice(5)}`;
  if (tag.startsWith('ans:')) return `Jawaban ${tag.slice(4).replace('d', ' digit')}`;
  return tag;
}

/** Ringkasan beberapa tag sekaligus, mis. "Faktor 7 · Perkalian". */
export function describeTags(tags: readonly string[], separator = ' · '): string {
  return tags.map(describeTag).filter(Boolean).join(separator);
}

/** Pilih tag paling informatif untuk ditampilkan pada satu soal (maks. `limit`). */
export function pickDisplayTags(tags: readonly string[], limit = 3): string[] {
  const priority = (t: string): number => {
    if (t.startsWith('factor:')) return 0;
    if (t.startsWith('square:') || t.startsWith('cube:')) return 1;
    if (t.startsWith('op:')) return 2;
    if (t.startsWith('pow:')) return 3;
    if (t.startsWith('digits:')) return 4;
    if (t.startsWith('has_carry') || t.startsWith('has_borrow')) return 5;
    if (t === 'negative:true') return 6;
    if (t.startsWith('multi:')) return 7;
    return 9; // ans:* & lainnya
  };
  return tags
    .slice()
    .sort((a, b) => priority(a) - priority(b) || a.localeCompare(b))
    .slice(0, limit);
}
