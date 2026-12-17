import type { DrillProgress } from '../types';
import {
  DRILL_ACCURACY_NOISE,
  DRILL_TIME_NOISE_MS,
  classifyDrillProgress,
  hasDrillBaseline,
} from '../engine/drillProgress';
import { formatPercent, formatSeconds } from '../lib/format';
import { cn } from '../lib/cn';
import { describeTags } from '../lib/tags';
import { CheckIcon, ClockIcon, InfoIcon, TargetIcon } from './icons';

interface DrillProgressCardProps {
  progress: DrillProgress;
}

const VERDICT_STYLE: Record<
  ReturnType<typeof classifyDrillProgress>,
  { label: string; badge: string }
> = {
  improved: { label: 'Membaik', badge: 'bg-good/15 text-good' },
  declined: { label: 'Belum membaik', badge: 'bg-bad/15 text-bad' },
  mixed: { label: 'Campuran', badge: 'bg-warn/15 text-warn' },
  flat: { label: 'Stabil', badge: 'bg-panel2 text-muted' },
};

function signedSeconds(ms: number): string {
  if (ms === 0) return '0,0 dtk';
  return `${ms < 0 ? '−' : '+'}${formatSeconds(Math.abs(ms))} dtk`;
}

function signedPoints(ratio: number): string {
  const points = Math.abs(ratio) * 100;
  if (points < 0.05) return '0 poin';
  const formatted = points.toLocaleString('id-ID', { maximumFractionDigits: 1 });
  return `${ratio < 0 ? '−' : '+'}${formatted} poin`;
}

function deltaTone(delta: number, noise: number): string {
  if (delta <= -noise) return 'text-good';
  if (delta >= noise) return 'text-bad';
  return 'text-muted';
}

/**
 * Indikator progres sesi "Perkuat Bagian Ini": membandingkan median thinking time &
 * akurasi sebelum vs sesudah pada pola fokus (FR-5).
 */
export default function DrillProgressCard({ progress }: DrillProgressCardProps) {
  const verdict = classifyDrillProgress(progress);
  const baseline = hasDrillBaseline(progress);
  const style = VERDICT_STYLE[verdict];

  const visibleTags = progress.tags.filter(
    (tag) => tag !== 'multi:true' && !tag.startsWith('multi:'),
  );
  const label = describeTags(visibleTags.length > 0 ? visibleTags : progress.tags, ' · ');

  const beforeTime = formatSeconds(progress.beforeMedianMs);
  const afterTime = formatSeconds(progress.afterMedianMs);
  const beforeAcc = formatPercent(progress.beforeAccuracy);
  const afterAcc = formatPercent(progress.afterAccuracy);
  const deltaMs = progress.afterMedianMs - progress.beforeMedianMs;
  const deltaAcc = progress.afterAccuracy - progress.beforeAccuracy;
  const timeDeltaShown = Math.abs(deltaMs) >= DRILL_TIME_NOISE_MS;
  const accDeltaShown = Math.abs(deltaAcc) >= DRILL_ACCURACY_NOISE;

  let headline: string;
  if (!baseline) {
    headline = `Sesi drill selesai: median ${afterTime} dtk · akurasi ${afterAcc} untuk ${label}.`;
  } else if (verdict === 'improved') {
    headline = timeDeltaShown
      ? `${label} membaik dari ${beforeTime} dtk → ${afterTime} dtk`
      : `${label} makin akurat: ${beforeAcc} → ${afterAcc} (median ${afterTime} dtk)`;
  } else if (verdict === 'declined') {
    headline = timeDeltaShown
      ? `${label} belum membaik: ${beforeTime} dtk → ${afterTime} dtk`
      : `${label} belum membaik: akurasi ${beforeAcc} → ${afterAcc}`;
  } else if (verdict === 'mixed') {
    headline = `${label}: ${beforeTime} dtk → ${afterTime} dtk, akurasi ${beforeAcc} → ${afterAcc}`;
  } else {
    headline = `${label} stabil di ${afterTime} dtk (akurasi ${afterAcc})`;
  }

  return (
    <section
      className="card animate-slide-up mt-3 p-4 sm:p-5"
      aria-labelledby="drill-progress-heading"
      data-testid="drill-progress"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent-soft text-accent-strong">
            <TargetIcon size={18} />
          </span>
          <div className="min-w-0">
            <p className="field-label flex items-center gap-1.5">
              <ClockIcon size={12} />
              Progres Drill
            </p>
            <h2
              id="drill-progress-heading"
              className="text-sm leading-tight font-bold tracking-tight text-ink"
            >
              Sebelum vs Sesudah
            </h2>
          </div>
        </div>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold',
            style.badge,
          )}
        >
          {verdict === 'improved' && <CheckIcon size={12} />}
          {style.label}
        </span>
      </div>

      <p className="mt-3 text-sm leading-snug font-semibold text-ink">{headline}</p>

      <div className="mt-3 grid grid-cols-2 gap-2.5">
        {/* Median thinking time */}
        <div className="rounded-2xl border border-line bg-panel2/60 p-3">
          <p className="text-[10px] leading-tight font-bold tracking-[0.12em] text-muted uppercase">
            Median berpikir
          </p>
          <p className="tnum mt-1.5 flex flex-wrap items-baseline gap-1 text-xs text-muted">
            {baseline ? (
              <>
                <span>{beforeTime}</span>
                <span aria-hidden="true">→</span>
                <span className="text-base font-extrabold text-ink">{afterTime}</span>
                <span className="text-[10px] font-semibold">dtk</span>
              </>
            ) : (
              <>
                <span className="text-base font-extrabold text-ink">{afterTime}</span>
                <span className="text-[10px] font-semibold">dtk</span>
              </>
            )}
          </p>
          {baseline && (
            <p
              className={cn(
                'tnum mt-1 text-[11px] font-bold',
                deltaTone(deltaMs, DRILL_TIME_NOISE_MS),
              )}
            >
              {timeDeltaShown ? `${signedSeconds(deltaMs)} vs sebelum` : 'Tidak berubah berarti'}
            </p>
          )}
        </div>

        {/* Akurasi */}
        <div className="rounded-2xl border border-line bg-panel2/60 p-3">
          <p className="text-[10px] leading-tight font-bold tracking-[0.12em] text-muted uppercase">
            Akurasi
          </p>
          <p className="tnum mt-1.5 flex flex-wrap items-baseline gap-1 text-xs text-muted">
            {baseline ? (
              <>
                <span>{beforeAcc}</span>
                <span aria-hidden="true">→</span>
                <span className="text-base font-extrabold text-ink">{afterAcc}</span>
              </>
            ) : (
              <span className="text-base font-extrabold text-ink">{afterAcc}</span>
            )}
          </p>
          {baseline && (
            <p
              className={cn(
                'tnum mt-1 text-[11px] font-bold',
                deltaTone(-deltaAcc, DRILL_ACCURACY_NOISE),
              )}
            >
              {accDeltaShown ? `${signedPoints(deltaAcc)} vs sebelum` : 'Tidak berubah berarti'}
            </p>
          )}
        </div>
      </div>

      <p className="mt-2.5 flex items-start gap-1.5 text-[11px] leading-relaxed text-muted">
        <InfoIcon size={13} className="mt-0.5 shrink-0" />
        <span>
          Dihitung dari {progress.sampleAfter} soal yang menyentuh pola fokus di sesi drill ini
          (median tanpa outlier)
          {baseline
            ? `, dibandingkan ${progress.sampleBefore} sampel sebelum latihan.`
            : '. Baseline sebelum belum tersedia; selesaikan sesi reguler untuk membandingkan.'}
        </span>
      </p>
    </section>
  );
}
