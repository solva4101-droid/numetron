import { Fragment, useMemo, useState } from 'react';
import type { MulCellStats } from '../types';
import { buildMulHeatmap } from '../engine/mulMatrix';
import { formatSeconds } from '../lib/format';
import { cn } from '../lib/cn';

const FACTORS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;

/** Warna latar sel berdasarkan skor kelemahan 0-100. */
export function heatCellTone(score: number | null): string {
  if (score === null) return 'border border-line/70 bg-panel2';
  if (score < 5) return 'bg-good/15';
  if (score < 15) return 'bg-good/30';
  if (score < 30) return 'bg-warn/35';
  if (score < 50) return 'bg-bad/45';
  if (score < 70) return 'bg-bad/65';
  return 'bg-bad/85';
}

const LEGEND_TONES: Array<{ className: string; label: string }> = [
  { className: 'bg-good/15', label: '0-5' },
  { className: 'bg-good/30', label: '5-15' },
  { className: 'bg-warn/35', label: '15-30' },
  { className: 'bg-bad/45', label: '30-50' },
  { className: 'bg-bad/65', label: '50-70' },
  { className: 'bg-bad/85', label: '70-100' },
];

/**
 * Heatmap Matriks Kelemahan perkalian dasar 1-10 × 1-10.
 * Grid CSS kustom (tanpa aset): baris = faktor pertama, kolom = faktor kedua.
 */
export default function WeaknessHeatmap({ cells }: { cells: MulCellStats[] }) {
  const map = useMemo(() => buildMulHeatmap(cells), [cells]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selectedCell = selectedKey ? (map.cells.find((c) => c.key === selectedKey) ?? null) : null;

  let selectedTitle = '';
  if (selectedKey) {
    const [lo, hi] = selectedKey.split('x').map(Number);
    selectedTitle = `${lo} × ${hi} = ${lo * hi}`;
  }

  return (
    <div>
      <div
        className="grid gap-1"
        style={{ gridTemplateColumns: '1.35rem repeat(10, minmax(0, 1fr))' }}
        role="grid"
        aria-label="Heatmap kelemahan perkalian 1 sampai 10"
      >
        <span aria-hidden="true" />
        {FACTORS.map((n) => (
          <span
            key={`col-${n}`}
            className="tnum grid place-items-center pb-0.5 text-[10px] font-semibold text-muted"
            aria-hidden="true"
          >
            {n}
          </span>
        ))}
        {FACTORS.map((row) => (
          <Fragment key={`row-${row}`}>
            <span
              className="tnum grid place-items-center pr-0.5 text-[10px] font-semibold text-muted"
              aria-hidden="true"
            >
              {row}
            </span>
            {FACTORS.map((col) => {
              const lo = Math.min(row, col);
              const hi = Math.max(row, col);
              const key = `${lo}x${hi}`;
              const cell = map.grid[row - 1][col - 1];
              const active = selectedKey === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedKey(key)}
                  aria-pressed={active}
                  aria-label={
                    cell
                      ? `${row} kali ${col} sama dengan ${cell.product}, skor kelemahan ${cell.score}`
                      : `${row} kali ${col}, belum ada data`
                  }
                  className={cn(
                    'aspect-square w-full rounded-[7px] transition active:scale-90',
                    heatCellTone(cell ? cell.score : null),
                    active && 'ring-2 ring-accent ring-offset-2 ring-offset-panel',
                  )}
                />
              );
            })}
          </Fragment>
        ))}
      </div>

      {/* Detail sel terpilih */}
      <div
        className="mt-3.5 min-h-[3.25rem] rounded-xl border border-line bg-panel2/60 px-3 py-2.5"
        aria-live="polite"
      >
        {!selectedKey && (
          <p className="text-[11px] leading-relaxed text-muted">
            Ketuk salah satu sel untuk melihat detail pola (jumlah soal, kesalahan, median waktu,
            dan skornya).
          </p>
        )}
        {selectedKey && !selectedCell && (
          <p className="text-[11px] leading-relaxed text-muted">
            <span className="tnum font-bold text-ink">{selectedTitle}</span> · Belum ada data.
            Kerjakan soal ini di sesi perkalian dasar untuk mengisi warnanya.
          </p>
        )}
        {selectedKey && selectedCell && (
          <div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="tnum text-sm font-extrabold text-ink">
                {selectedCell.a} × {selectedCell.b} = {selectedCell.product}
              </span>
              <span
                className={cn(
                  'tnum rounded-full px-2 py-0.5 text-[10px] font-bold',
                  selectedCell.score >= 50
                    ? 'bg-bad/15 text-bad'
                    : selectedCell.score >= 30
                      ? 'bg-warn/15 text-warn'
                      : 'bg-good/15 text-good',
                )}
              >
                Skor {selectedCell.score.toLocaleString('id-ID', { maximumFractionDigits: 1 })}
              </span>
            </div>
            <p className="tnum mt-1 text-[11px] leading-relaxed text-muted">
              {selectedCell.totalAttempts} soal ·{' '}
              <span className={selectedCell.wrongCount > 0 ? 'font-semibold text-bad' : ''}>
                {selectedCell.wrongCount} salah
              </span>{' '}
              · median berpikir {formatSeconds(selectedCell.medianThinkingMs)} dtk
              {selectedCell.outlierCount > 0 && ` · ${selectedCell.outlierCount} outlier`}
            </p>
          </div>
        )}
      </div>

      {/* Legenda */}
      <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
        <span className="text-[10px] font-semibold text-muted">Kuat</span>
        <div className="flex items-center gap-1">
          {LEGEND_TONES.map((tone) => (
            <span
              key={tone.className}
              title={`Skor ${tone.label}`}
              className={cn('h-3 w-4 rounded-[4px]', tone.className)}
            />
          ))}
        </div>
        <span className="text-[10px] font-semibold text-muted">Lemah</span>
        <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-muted">
          <span className="h-3 w-4 rounded-[4px] border border-line bg-panel2" />
          belum ada data
        </span>
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-muted">
        Skor 0-100 membandingkan median berpikir sel dengan baseline panjang digit jawaban yang
        sama, ditambah rasio kesalahan. Sel simetris (a × b = b × a).
      </p>
    </div>
  );
}
