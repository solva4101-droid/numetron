import { useEffect } from 'react';
import type { PersonalBestCheck, SessionAnalysis } from '../types';
import { configDetail } from '../engine/config';
import { formatQuestion } from '../engine/questionGenerator';
import { computeDrillProgress } from '../engine/drillProgress';
import { formatAnswer, formatClock, formatPercent, formatSeconds } from '../lib/format';
import { describeTag, describeTags, pickDisplayTags } from '../lib/tags';
import { cn } from '../lib/cn';
import { ThemeToggle } from '../components/ThemeToggle';
import DrillProgressCard from '../components/DrillProgressCard';
import {
  ArrowLeftIcon,
  BoltIcon,
  CheckIcon,
  ClockIcon,
  HistoryIcon,
  HomeIcon,
  InfoIcon,
  RotateCcwIcon,
  TargetIcon,
  TrophyIcon,
} from '../components/icons';

interface ResultPageProps {
  analysis: SessionAnalysis;
  pb: PersonalBestCheck;
  onRetry: () => void;
  onHome: () => void;
  onDrill?: (focusTags: string[]) => void;
  onHistory?: () => void;
}

function accuracyTone(ratio: number): string {
  if (ratio >= 0.8) return 'var(--app-good)';
  if (ratio >= 0.5) return 'var(--app-warn)';
  return 'var(--app-bad)';
}

function scoreBarClass(score: number): string {
  if (score >= 50) return 'bg-bad';
  if (score >= 25) return 'bg-warn';
  return 'bg-accent';
}

function scoreTextClass(score: number): string {
  if (score >= 50) return 'text-bad';
  if (score >= 25) return 'text-warn';
  return 'text-accent-strong';
}

function headlineFor(accuracy: number, total: number): string {
  if (total === 0) return 'Sesi selesai.';
  if (accuracy >= 0.9) return 'Luar biasa!';
  if (accuracy >= 0.7) return 'Kerja bagus!';
  if (accuracy >= 0.5) return 'Terus asah.';
  return 'Jangan menyerah.';
}

function AccuracyRing({ ratio }: { ratio: number }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(1, Math.max(0, ratio));
  return (
    <svg viewBox="0 0 100 100" className="h-28 w-28 -rotate-90 sm:h-32 sm:w-32" aria-hidden="true">
      <circle cx="50" cy="50" r={radius} fill="none" stroke="var(--app-line)" strokeWidth="8" />
      <circle
        cx="50"
        cy="50"
        r={radius}
        fill="none"
        stroke={accuracyTone(clamped)}
        strokeWidth="8"
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={circumference * (1 - clamped)}
        className="transition-[stroke-dashoffset] duration-700 ease-out"
      />
    </svg>
  );
}

/** Halaman hasil sesi: metrik anti-distraksi, Personal Best, diagnosis, review salah, & aksi drill. */
export default function ResultPage({
  analysis,
  pb,
  onRetry,
  onHome,
  onDrill,
  onHistory,
}: ResultPageProps) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const { run, metrics, attempts, weakTags, diagnosisQuestions, focusTags, digitBaselines } =
    analysis;
  const cfg = run.config;
  const total = metrics.totalQuestions;
  const patterns = weakTags.filter((s) => s.weaknessScore > 0).slice(0, 4);
  const headline = headlineFor(metrics.accuracy, total);
  const speedLabel = metrics.speedPerMinute.toLocaleString('id-ID', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });

  const wrongRows = attempts
    .map((attempt, index) => ({ attempt, no: index + 1 }))
    .filter((row) => !row.attempt.isCorrect);

  const summaryCards: Array<{ label: string; value: string; unit: string; sub: string }> = [
    {
      label: 'Total waktu',
      value: formatClock(run.totalTimeMs),
      unit: '',
      sub: 'Hanya menghitung waktu berjalan (tanpa jeda).',
    },
    {
      label: 'Median / soal',
      value: formatSeconds(metrics.medianTimeMs),
      unit: 'dtk',
      sub: 'Metrik utama — tahan terhadap distraksi.',
    },
    {
      label: 'Rata-rata / soal',
      value: formatSeconds(metrics.avgTimeMs),
      unit: 'dtk',
      sub:
        metrics.outlierCount > 0
          ? `${metrics.outlierCount} outlier dikecualikan.`
          : 'Tanpa outlier pada sesi ini.',
    },
    {
      label: 'Kecepatan',
      value: speedLabel,
      unit: 'soal/mnt',
      sub: `${total} soal dalam ${formatClock(run.totalTimeMs)}.`,
    },
    {
      label: 'Thinking (median)',
      value: formatSeconds(metrics.medianThinkingMs),
      unit: 'dtk',
      sub: 'Soal tampil → digit pertama.',
    },
    {
      label: 'Typing (median)',
      value: formatSeconds(metrics.medianTypingMs),
      unit: 'dtk',
      sub: 'Digit pertama → OK ditekan.',
    },
  ];

  let pbTitle = '';
  let pbDesc = '';
  if (pb.isFirstRecord) {
    pbTitle = 'Rekor Pertama Tercatat';
    pbDesc = `Sesi ini menjadi Personal Best awal: ${formatPercent(pb.best.bestAccuracy)} · ${formatSeconds(pb.best.bestMedianTimeMs)} dtk/soal.`;
  } else if (pb.isPersonalBest) {
    pbTitle = 'Personal Best Baru!';
    if (pb.isSpeedPb && pb.isAccuracyPb) {
      pbDesc = `Lebih cepat dan lebih akurat dari rekor sebelumnya: ${formatPercent(pb.best.bestAccuracy)} · ${formatSeconds(pb.best.bestMedianTimeMs)} dtk/soal.`;
    } else if (pb.isSpeedPb) {
      pbDesc = `Rekor kecepatan baru: ${formatSeconds(pb.best.bestMedianTimeMs)} dtk/soal (median) untuk konfigurasi ini.`;
    } else {
      pbDesc = `Rekor akurasi baru: ${formatPercent(pb.best.bestAccuracy)} untuk konfigurasi ini.`;
    }
  }

  const drillTags =
    cfg.isWeaknessDrill && cfg.targetTags && cfg.targetTags.length > 0
      ? cfg.targetTags.filter((t) => t !== 'multi:true' && !t.startsWith('multi:'))
      : [];
  const drillProgress = computeDrillProgress(cfg, attempts);

  return (
    <div className="min-h-dvh bg-app pb-10 text-ink">
      <div className="mx-auto w-full max-w-2xl px-4 pt-3 sm:px-6">
        {/* ------------------------------------------------------------ Header */}
        <header className="safe-top flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onHome}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink transition active:scale-95 hover:bg-panel2"
          >
            <ArrowLeftIcon size={16} />
            Setup
          </button>
          <div className="flex items-center gap-2">
            {cfg.isWeaknessDrill && (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-1 text-[11px] font-bold text-accent-strong">
                <TargetIcon size={12} />
                Drill Tertarget
              </span>
            )}
            <ThemeToggle />
          </div>
        </header>

        {/* -------------------------------------------------------------- Hero */}
        <section className="card animate-slide-up mt-5 p-5 sm:p-6">
          <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
            <div className="relative grid shrink-0 place-items-center">
              <AccuracyRing ratio={metrics.accuracy} />
              <div className="absolute inset-0 grid place-items-center">
                <span className="tnum text-2xl font-extrabold tracking-tight text-ink sm:text-[1.7rem]">
                  {formatPercent(metrics.accuracy)}
                </span>
              </div>
            </div>

            <div className="min-w-0 flex-1 text-center sm:text-left">
              <p className="field-label">Sesi Selesai</p>
              <h1 className="mt-1 text-2xl leading-tight font-extrabold tracking-tight text-ink sm:text-3xl">
                {headline}
              </h1>
              <p className="mt-1.5 text-sm leading-snug text-muted">
                <span className="font-bold text-good">{metrics.correctCount} benar</span> ·{' '}
                <span className="font-bold text-bad">{metrics.wrongCount} salah</span> dari {total}{' '}
                soal
              </p>
              <p className="mt-1 truncate text-xs font-medium text-muted" title={cfg.label}>
                {cfg.label}
              </p>
              <p className="mt-0.5 truncate text-[11px] text-muted/90" title={configDetail(cfg)}>
                {configDetail(cfg)}
              </p>
              {drillTags.length > 0 && (
                <p className="mt-1.5 truncate text-[11px] font-semibold text-accent-strong">
                  Fokus: {describeTags(drillTags)}
                </p>
              )}
            </div>
          </div>

          {/* Personal Best */}
          {pb.isPersonalBest ? (
            <div className="mt-5 flex items-start gap-3 rounded-2xl border border-accent/30 bg-accent-soft/70 p-3.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent text-accent-ink">
                <TrophyIcon size={18} />
              </span>
              <div className="min-w-0">
                <p className="text-sm leading-tight font-bold text-accent-strong">{pbTitle}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">{pbDesc}</p>
              </div>
            </div>
          ) : (
            <div className="mt-5 flex items-center gap-2.5 rounded-2xl border border-line bg-panel2/70 px-3.5 py-2.5">
              <TrophyIcon size={15} className="shrink-0 text-muted" />
              <p className="tnum text-xs leading-snug text-muted">
                PB saat ini{' '}
                <span className="font-bold text-ink">{formatPercent(pb.best.bestAccuracy)}</span> ·{' '}
                <span className="font-bold text-ink">
                  {formatSeconds(pb.best.bestMedianTimeMs)} dtk
                </span>
                /soal
              </p>
            </div>
          )}
        </section>

        {/* ------------------------------------------ Indikator progres drill */}
        {drillProgress && <DrillProgressCard progress={drillProgress} />}

        {/* ----------------------------------------------------------- Metrik */}
        <section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Ringkasan metrik">
          {summaryCards.map((card) => (
            <div key={card.label} className="card p-3.5">
              <p className="text-[10px] leading-tight font-bold tracking-[0.12em] text-muted uppercase">
                {card.label}
              </p>
              <p className="tnum mt-1.5 flex items-baseline gap-1 text-[1.6rem] leading-none font-extrabold tracking-tight text-ink">
                {card.value}
                {card.unit && (
                  <span className="text-[11px] font-semibold text-muted">{card.unit}</span>
                )}
              </p>
              <p className="mt-1.5 text-[11px] leading-snug text-muted">{card.sub}</p>
            </div>
          ))}
        </section>

        {metrics.outlierCount > 0 && (
          <p className="mt-2.5 flex items-start gap-2 rounded-xl border border-line bg-panel2/60 px-3 py-2 text-[11px] leading-relaxed text-muted">
            <InfoIcon size={14} className="mt-0.5 shrink-0" />
            <span>
              <span className="font-semibold text-ink">{metrics.outlierCount} soal</span> melewati
              3× median sesi dan dianggap distraksi (outlier). Soal tersebut tidak dipakai untuk
              rata-rata maupun profil kelemahan.
            </span>
          </p>
        )}

        {/* -------------------------------------------------- Pola & Diagnosis */}
        <section className="mt-3 grid gap-3" aria-labelledby="diagnosis-heading">
          <div className="card p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="diagnosis-heading"
                className="flex items-center gap-2 text-sm font-bold tracking-tight text-ink"
              >
                <BoltIcon size={16} className="text-accent-strong" />
                Pola Terlemah
              </h2>
              <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                {patterns.length} pola
              </span>
            </div>

            {patterns.length === 0 ? (
              <div className="mt-3 flex items-start gap-3 rounded-2xl bg-accent-soft/70 p-3.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
                  <CheckIcon size={17} />
                </span>
                <div>
                  <p className="text-sm font-bold text-ink">Tidak ada pola lemah menonjol</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted">
                    Semua pola di sesi ini relatif cepat dan akurat. Coba naikkan kesulitan atau
                    jumlah soal untuk tantangan baru.
                  </p>
                </div>
              </div>
            ) : (
              <ul className="mt-3 space-y-3">
                {patterns.map((stat) => {
                  const correct = Math.max(0, stat.totalAttempts - stat.wrongCount);
                  return (
                    <li key={stat.tag}>
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="truncate text-sm font-semibold text-ink">
                          {describeTag(stat.tag)}
                        </span>
                        <span
                          className={cn(
                            'tnum shrink-0 text-sm font-extrabold',
                            scoreTextClass(stat.weaknessScore),
                          )}
                        >
                          {stat.weaknessScore.toLocaleString('id-ID', {
                            maximumFractionDigits: 1,
                          })}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-line">
                        <div
                          className={cn('h-full rounded-full transition-[width] duration-500', scoreBarClass(stat.weaknessScore))}
                          style={{ width: `${Math.max(4, Math.min(100, stat.weaknessScore))}%` }}
                        />
                      </div>
                      <p className="tnum mt-1 text-[11px] leading-snug text-muted">
                        {correct}/{stat.totalAttempts} benar · median berpikir{' '}
                        {formatSeconds(stat.medianThinkingMs)} dtk
                        {stat.outlierCount > 0 && ` · ${stat.outlierCount} outlier`}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}

            {/* Fokus drill + CTA */}
            <div className="mt-4 border-t border-line pt-4">
              {focusTags.length > 0 ? (
                <>
                  <p className="text-xs font-semibold text-muted">Fokus latihan berikutnya</p>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {focusTags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center rounded-lg bg-accent-soft px-2.5 py-1 text-xs font-bold text-accent-strong"
                      >
                        {describeTag(tag)}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => onDrill?.(focusTags)}
                    disabled={!onDrill}
                    className="btn-primary mt-3 h-13 w-full text-base shadow-lg shadow-accent/15"
                  >
                    <TargetIcon size={18} />
                    Perkuat Bagian Ini
                  </button>
                  <p className="mt-2 text-center text-[11px] leading-snug text-muted">
                    70% soal dari pola terlemah · 30% soal acak untuk menjaga ritme.
                  </p>
                </>
              ) : (
                <p className="flex items-start gap-2 rounded-xl bg-panel2/70 px-3 py-2.5 text-[11px] leading-relaxed text-muted">
                  <InfoIcon size={14} className="mt-0.5 shrink-0" />
                  Belum ada pola yang cukup menonjol untuk didrill dari sesi ini. Ulangi sesi atau
                  coba konfigurasi lain.
                </p>
              )}
            </div>
          </div>

          {/* Sorotan soal */}
          <div className="card p-4 sm:p-5" aria-labelledby="highlight-heading">
            <div className="flex items-center justify-between gap-2">
              <h2
                id="highlight-heading"
                className="flex items-center gap-2 text-sm font-bold tracking-tight text-ink"
              >
                <ClockIcon size={16} className="text-accent-strong" />
                Sorotan Soal
              </h2>
              <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                {diagnosisQuestions.length} soal
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-muted">
              Soal yang salah atau paling lama dikerjakan (3–5 teratas) — periksa polanya.
            </p>

            {diagnosisQuestions.length === 0 ? (
              <div className="mt-3 flex items-center gap-3 rounded-2xl bg-accent-soft/70 p-3.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
                  <CheckIcon size={17} />
                </span>
                <p className="text-xs leading-relaxed text-muted">
                  {total === 0
                    ? 'Tidak ada jawaban tercatat pada sesi ini.'
                    : 'Semua soal terjawab benar dan tidak ada yang menonjol lambat. Kerja rapi!'}
                </p>
              </div>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {diagnosisQuestions.map(({ attempt, label }, i) => (
                  <li
                    key={`${attempt.questionText}-${i}`}
                    className="rounded-2xl border border-line bg-panel2/60 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="tnum text-[15px] leading-snug font-bold text-ink">
                        {formatQuestion(attempt.questionText)}{' '}
                        <span className="text-muted">=</span>{' '}
                        <span className={attempt.isCorrect ? 'text-good' : 'text-ink'}>
                          {label === 'wrong' ? '?' : formatAnswer(attempt.correctAnswer)}
                        </span>
                      </p>
                      <span
                        className={cn(
                          'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase',
                          label === 'wrong'
                            ? 'bg-bad/10 text-bad'
                            : 'bg-warn/15 text-warn',
                        )}
                      >
                        {label === 'wrong' ? 'Salah' : 'Lambat'}
                      </span>
                    </div>

                    {label === 'wrong' && (
                      <p className="tnum mt-1.5 text-xs text-muted">
                        Jawabanmu{' '}
                        <span className="font-bold text-bad">{formatAnswer(attempt.userAnswer)}</span>
                        {' → '}kunci{' '}
                        <span className="font-bold text-good">
                          {formatAnswer(attempt.correctAnswer)}
                        </span>
                      </p>
                    )}

                    <p className="tnum mt-1.5 text-[11px] leading-relaxed text-muted">
                      Total {formatSeconds(attempt.totalTimeMs)} dtk · berpikir{' '}
                      {formatSeconds(attempt.thinkingTimeMs)} dtk · mengetik{' '}
                      {formatSeconds(attempt.typingTimeMs)} dtk
                      {attempt.backspaceCount > 0 && ` · ${attempt.backspaceCount}× hapus`}
                    </p>

                    <div className="mt-2 flex flex-wrap gap-1">
                      {pickDisplayTags(attempt.tags, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md border border-line bg-panel px-1.5 py-0.5 text-[10px] font-semibold text-muted"
                        >
                          {describeTag(tag)}
                        </span>
                      ))}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* ------------------------------------------------------ Review salah */}
        <section className="card mt-3 p-4 sm:p-5" aria-labelledby="review-heading">
          <div className="flex items-center justify-between gap-2">
            <h2 id="review-heading" className="text-sm font-bold tracking-tight text-ink">
              Review Jawaban Salah
            </h2>
            <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
              {wrongRows.length} soal
            </span>
          </div>

          {wrongRows.length === 0 ? (
            <div className="mt-4 flex items-center gap-3 rounded-2xl bg-accent-soft/70 p-4">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-accent text-accent-ink">
                <CheckIcon size={20} />
              </span>
              <div>
                <p className="text-sm font-bold text-ink">
                  {total === 0 ? 'Tidak ada jawaban tercatat.' : 'Sempurna — semua jawaban benar!'}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">
                  {total === 0
                    ? 'Selesaikan minimal satu soal untuk melihat review.'
                    : 'Coba tingkatkan kesulitan atau kecepatan di sesi berikutnya.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-2 overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[10px] tracking-wider text-muted uppercase">
                    <th className="py-2 pr-2 font-semibold">#</th>
                    <th className="py-2 pr-2 font-semibold">Soal</th>
                    <th className="py-2 pr-2 text-right font-semibold">Jawabanmu</th>
                    <th className="py-2 pr-2 text-right font-semibold">Kunci</th>
                    <th className="py-2 text-right font-semibold">Waktu</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {wrongRows.map(({ attempt, no }, i) => (
                    <tr key={`${attempt.questionText}-${no}-${i}`}>
                      <td className="tnum py-2.5 pr-2 text-xs text-muted">{no}</td>
                      <td className="tnum py-2.5 pr-2 font-semibold whitespace-nowrap text-ink">
                        {formatQuestion(attempt.questionText)}
                      </td>
                      <td className="tnum py-2.5 pr-2 text-right font-bold whitespace-nowrap text-bad">
                        {formatAnswer(attempt.userAnswer)}
                      </td>
                      <td className="tnum py-2.5 pr-2 text-right font-bold whitespace-nowrap text-good">
                        {formatAnswer(attempt.correctAnswer)}
                      </td>
                      <td className="tnum py-2.5 text-right whitespace-nowrap text-muted">
                        {formatSeconds(attempt.totalTimeMs)} dtk
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* ------------------------------------------------------ Normalisasi digit */}
        {Object.keys(digitBaselines).length > 0 && (
          <section className="card mt-3 p-4 sm:p-5" aria-labelledby="baseline-heading">
            <h2 id="baseline-heading" className="text-sm font-bold tracking-tight text-ink">
              Baseline Thinking per Panjang Jawaban
            </h2>
            <p className="mt-1 text-[11px] leading-snug text-muted">
              Ambang “lambat” dibandingkan dengan soal berpanjang jawaban setara, bukan rata-rata
              mentah seluruh sesi.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {Object.entries(digitBaselines)
                .sort((a, b) => Number(a[0]) - Number(b[0]))
                .map(([digits, base]) => (
                  <div
                    key={digits}
                    className="flex items-center gap-2 rounded-xl border border-line bg-panel2/60 px-3 py-2"
                  >
                    <span className="grid h-7 min-w-7 place-items-center rounded-lg bg-accent-soft px-1.5 text-xs font-extrabold text-accent-strong">
                      {digits} digit
                    </span>
                    <span className="tnum text-xs text-muted">
                      median{' '}
                      <span className="font-bold text-ink">{formatSeconds(base.medianMs)} dtk</span>{' '}
                      · {base.count} soal
                    </span>
                  </div>
                ))}
            </div>
          </section>
        )}

        {/* ------------------------------------------------------------- Aksi */}
        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={onRetry}
            className={cn(
              'w-full text-base',
              focusTags.length > 0 && onDrill ? 'btn-secondary' : 'btn-primary h-13 shadow-lg shadow-accent/15',
            )}
          >
            <RotateCcwIcon size={18} />
            Ulangi Sesi
          </button>
          <button type="button" onClick={onHome} className="btn-secondary w-full">
            <HomeIcon size={17} />
            Kembali ke Setup
          </button>
          {onHistory && (
            <button type="button" onClick={onHistory} className="btn-ghost w-full">
              <HistoryIcon size={16} />
              Lihat Riwayat &amp; Progres
            </button>
          )}
        </div>

        <p className="mt-4 text-center text-[11px] leading-relaxed text-muted">
          Skor kelemahan 0–100 dihitung dari kelambatan relatif terhadap baseline digit + akurasi.
          Semua data tersimpan lokal di perangkatmu.
        </p>
      </div>
    </div>
  );
}
