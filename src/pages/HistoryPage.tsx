import { useEffect, useMemo, useState } from 'react';
import type { HistorySnapshot, SessionRecord } from '../types';
import {
  computeGlobalSummary,
  groupSessionsByConfig,
  topWeakTags,
} from '../engine/historyAnalytics';
import { selectFocusTags } from '../engine/weaknessAnalyzer';
import { configDetail } from '../engine/config';
import { formatQuestion } from '../engine/questionGenerator';
import {
  formatAnswer,
  formatClock,
  formatDateTime,
  formatPercent,
  formatSeconds,
} from '../lib/format';
import { describeTag } from '../lib/tags';
import { cn } from '../lib/cn';
import { ThemeToggle } from '../components/ThemeToggle';
import TrendChart, { type TrendMetric } from '../components/TrendChart';
import WeaknessHeatmap from '../components/WeaknessHeatmap';
import { Segmented } from '../components/ui';
import {
  ArrowLeftIcon,
  BoltIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  HistoryIcon,
  InfoIcon,
  SlidersIcon,
  TargetIcon,
  TrophyIcon,
} from '../components/icons';

interface HistoryPageProps {
  snapshot: HistorySnapshot;
  onBack: () => void;
  onOpenSettings: () => void;
  onDrill: (focusTags: string[]) => void;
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

function accuracyPillClass(accuracy: number): string {
  if (accuracy >= 0.8) return 'bg-good/15 text-good';
  if (accuracy >= 0.5) return 'bg-warn/15 text-warn';
  return 'bg-bad/10 text-bad';
}

function SummaryCard({ label, value, unit, sub }: { label: string; value: string; unit?: string; sub: string }) {
  return (
    <div className="card p-3.5">
      <p className="text-[10px] leading-tight font-bold tracking-[0.12em] text-muted uppercase">
        {label}
      </p>
      <p className="tnum mt-1.5 flex items-baseline gap-1 text-2xl leading-none font-extrabold tracking-tight text-ink">
        {value}
        {unit && <span className="text-[11px] font-semibold text-muted">{unit}</span>}
      </p>
      <p className="mt-1.5 text-[11px] leading-snug text-muted">{sub}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Daftar sesi untuk konfigurasi terpilih
// ---------------------------------------------------------------------------

function SessionList({ sessions }: { sessions: SessionRecord[] }) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? sessions : sessions.slice(0, 12);
  const hiddenCount = sessions.length - visible.length;

  return (
    <div>
      <ul className="divide-y divide-line">
        {visible.map((s) => {
          const open = expandedId === s.id;
          const wrong = s.attempts.filter((a) => !a.isCorrect);
          const isSummaryOnly = Boolean(s.isRolledUp) || s.attempts.length === 0;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => setExpandedId(open ? null : s.id)}
                aria-expanded={open}
                className="flex w-full items-center gap-3 py-3 text-left transition active:opacity-80"
              >
                <span
                  className={cn(
                    'tnum grid h-10 w-11 shrink-0 place-items-center rounded-xl text-xs font-extrabold',
                    accuracyPillClass(s.accuracy),
                  )}
                >
                  {formatPercent(s.accuracy)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-ink">
                      {formatDateTime(s.timestamp)}
                    </span>
                    {s.isDrill && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[9px] font-bold text-accent-strong">
                        <TargetIcon size={10} />
                        Drill
                      </span>
                    )}
                    {s.isPersonalBest && (
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-good/15 px-1.5 py-0.5 text-[9px] font-bold text-good">
                        <TrophyIcon size={10} />
                        PB
                      </span>
                    )}
                    {isSummaryOnly && (
                      <span className="rounded-full bg-panel2 px-1.5 py-0.5 text-[9px] font-bold text-muted">
                        Diringkas
                      </span>
                    )}
                  </span>
                  <span className="tnum mt-0.5 block text-[11px] leading-snug text-muted">
                    {s.correctCount}/{s.totalQuestions} benar · median {formatSeconds(s.medianTimeMs)}{' '}
                    dtk · {formatClock(s.totalTimeMs)}
                  </span>
                </span>
                {s.isDrill && wrong.length > 0 && (
                  <span className="tnum shrink-0 rounded-full bg-bad/10 px-2 py-0.5 text-[10px] font-bold text-bad">
                    {wrong.length} salah
                  </span>
                )}
                <ChevronDownIcon
                  size={15}
                  className={cn('shrink-0 text-muted transition-transform', open && 'rotate-180')}
                />
              </button>

              {open && (
                <div className="animate-fade pb-3.5 pl-13">
                  <div className="rounded-xl border border-line bg-panel2/60 p-3">
                    <p className="tnum text-[11px] leading-relaxed text-muted">
                      Rata-rata {formatSeconds(s.avgTimeMs)} dtk/soal · median berpikir{' '}
                      {formatSeconds(s.medianThinkingMs)} dtk · {s.totalQuestions} soal
                    </p>
                    {isSummaryOnly ? (
                      <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                        Detail butir soal sesi ini sudah diringkas otomatis untuk menghemat ruang
                        (auto-rollup: hanya 100 sesi terbaru yang menyimpan detail penuh).
                        Ringkasan metrik & titik grafiknya tetap tersimpan.
                      </p>
                    ) : wrong.length === 0 ? (
                      <p className="mt-1.5 text-[11px] font-semibold text-good">
                        Semua {s.attempts.length} jawaban benar.
                      </p>
                    ) : (
                      <ul className="mt-2 space-y-1.5">
                        {wrong.map((a, i) => (
                          <li
                            key={`${a.questionText}-${i}`}
                            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px]"
                          >
                            <span className="tnum font-semibold text-ink">
                              {formatQuestion(a.questionText)}
                            </span>
                            <span className="tnum text-muted">
                              <span className="font-bold text-bad">{formatAnswer(a.userAnswer)}</span>
                              {' → '}
                              <span className="font-bold text-good">
                                {formatAnswer(a.correctAnswer)}
                              </span>{' '}
                              · {formatSeconds(a.totalTimeMs)} dtk
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="btn-ghost mt-1 w-full text-xs"
        >
          Tampilkan {hiddenCount} sesi lainnya
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Halaman Riwayat & Progres
// ---------------------------------------------------------------------------

export default function HistoryPage({ snapshot, onBack, onOpenSettings, onDrill }: HistoryPageProps) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const summary = useMemo(() => computeGlobalSummary(snapshot.sessions), [snapshot.sessions]);
  const weak = useMemo(() => topWeakTags(snapshot.tagStats, 5), [snapshot.tagStats]);
  const focusTags = useMemo(() => selectFocusTags(snapshot.tagStats, 2), [snapshot.tagStats]);
  const groups = useMemo(
    () => groupSessionsByConfig(snapshot.sessions, snapshot.bests),
    [snapshot.sessions, snapshot.bests],
  );

  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [metric, setMetric] = useState<TrendMetric>('speed');
  const activeGroup =
    groups.find((g) => g.configHash === selectedHash) ?? groups[0] ?? null;

  const avgPerQuestionMs =
    summary.totalQuestions > 0 ? summary.totalPracticeMs / summary.totalQuestions : 0;

  return (
    <div className="min-h-dvh bg-app pb-10 text-ink">
      <div className="mx-auto w-full max-w-2xl px-4 pt-3 sm:px-6">
        <header className="safe-top flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink transition active:scale-95 hover:bg-panel2"
          >
            <ArrowLeftIcon size={16} />
            Setup
          </button>
          <ThemeToggle />
        </header>

        <div className="mt-5">
          <p className="field-label flex items-center gap-1.5">
            <HistoryIcon size={13} />
            Dashboard Historis
          </p>
          <h1 className="mt-1 text-2xl leading-tight font-extrabold tracking-tight text-ink sm:text-3xl">
            Riwayat &amp; Progres
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-muted sm:text-sm">
            Performa lintas sesi, tren per konfigurasi, dan peta kelemahan perkalian dasar — semua
            tersimpan lokal di perangkatmu.
          </p>
        </div>

        {snapshot.sessions.length === 0 ? (
          <section className="card mt-5 flex flex-col items-center px-5 py-10 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-accent-strong">
              <HistoryIcon size={26} />
            </span>
            <h2 className="mt-4 text-lg font-bold tracking-tight text-ink">Belum ada riwayat</h2>
            <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-muted">
              Selesaikan sesi pertamamu untuk mulai melihat grafik tren, Personal Best, heatmap
              kelemahan, dan profil pola terlemah lintas sesi.
            </p>
            <button type="button" onClick={onBack} className="btn-primary mt-5 px-6">
              Mulai Sesi Pertama
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-ghost mt-1 text-xs"
            >
              <SlidersIcon size={14} />
              Pengaturan &amp; Data (Impor backup)
            </button>
          </section>
        ) : (
          <>
            {/* ---------------------------------------------------- Ringkasan */}
            <section
              className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4"
              aria-label="Ringkasan keseluruhan"
            >
              <SummaryCard
                label="Total Sesi"
                value={String(summary.totalSessions)}
                sub={
                  summary.drillSessions > 0
                    ? `${summary.drillSessions} sesi drill tertarget`
                    : 'Termasuk semua konfigurasi'
                }
              />
              <SummaryCard
                label="Soal Dijawab"
                value={String(summary.totalQuestions)}
                sub={`${summary.totalCorrect} benar · ${formatPercent(summary.overallAccuracy)} akurasi`}
              />
              <SummaryCard
                label="Waktu Latihan"
                value={formatClock(summary.totalPracticeMs)}
                sub={`Rata-rata ${formatSeconds(avgPerQuestionMs)} dtk/soal`}
              />
              <SummaryCard
                label="Kategori Aktif"
                value={String(summary.activeConfigs)}
                sub={`${summary.pbSessions} sesi rekor · ${summary.detailedSessions} berdetail`}
              />
            </section>

            {/* -------------------------------------------- Pola terlemah global */}
            <section className="card mt-3 p-4 sm:p-5" aria-labelledby="global-weak-heading">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="global-weak-heading"
                  className="flex items-center gap-2 text-sm font-bold tracking-tight text-ink"
                >
                  <BoltIcon size={16} className="text-accent-strong" />
                  5 Pola Terlemah Global
                </h2>
                <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                  {snapshot.tagStats.length} pola terprofil
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-muted">
                Diakumulasi dari seluruh sesi. Skor 0–100 memadukan kelambatan relatif terhadap
                baseline digit dan rasio kesalahan.
              </p>

              {weak.length === 0 ? (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-panel2/70 px-3 py-2.5 text-[11px] leading-relaxed text-muted">
                  <InfoIcon size={14} className="mt-0.5 shrink-0" />
                  Belum ada pola dengan skor kelemahan di atas nol. Terus berlatih atau coba
                  konfigurasi yang lebih menantang.
                </p>
              ) : (
                <ul className="mt-3 space-y-3">
                  {weak.map((stat) => {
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
                            className={cn(
                              'h-full rounded-full transition-[width] duration-500',
                              scoreBarClass(stat.weaknessScore),
                            )}
                            style={{
                              width: `${Math.max(4, Math.min(100, stat.weaknessScore))}%`,
                            }}
                          />
                        </div>
                        <p className="tnum mt-1 text-[11px] leading-snug text-muted">
                          {correct}/{stat.totalAttempts} benar · median berpikir{' '}
                          {formatSeconds(stat.medianThinkingMs)} dtk · baseline{' '}
                          {formatSeconds(stat.baselineThinkingMs)} dtk
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}

              {focusTags.length > 0 && (
                <div className="mt-4 border-t border-line pt-3.5">
                  <p className="text-xs font-semibold text-muted">Rekomendasi fokus latihan</p>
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
                    onClick={() => onDrill(focusTags)}
                    className="btn-primary mt-3 h-12 w-full"
                  >
                    <TargetIcon size={17} />
                    Latih Pola Terlemah
                  </button>
                  <p className="mt-1.5 text-center text-[11px] leading-snug text-muted">
                    70% soal dari pola di atas · 30% soal acak untuk menjaga ritme.
                  </p>
                </div>
              )}
            </section>

            {/* ------------------------------------------------------- Heatmap */}
            <section className="card mt-3 p-4 sm:p-5" aria-labelledby="heatmap-heading">
              <div className="flex items-center justify-between gap-2">
                <h2
                  id="heatmap-heading"
                  className="text-sm font-bold tracking-tight text-ink"
                >
                  Heatmap Perkalian 1–10
                </h2>
                <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                  {snapshot.mulCells.length}/100 sel
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-snug text-muted">
                Matriks kelemahan perkalian dasar dari seluruh sesi (termasuk sesi yang detailnya
                sudah diringkas).
              </p>
              <div className="mt-4">
                <WeaknessHeatmap cells={snapshot.mulCells} />
              </div>
            </section>

            {/* ----------------------------------------- Tren per konfigurasi */}
            <section className="mt-6" aria-labelledby="trend-heading">
              <div className="flex items-end justify-between gap-2">
                <h2 id="trend-heading" className="field-label">
                  Tren per Konfigurasi
                </h2>
                <span className="text-[11px] text-muted">{groups.length} konfigurasi</span>
              </div>

              <div className="no-scrollbar -mx-4 mt-2.5 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
                {groups.map((g) => {
                  const active = activeGroup?.configHash === g.configHash;
                  return (
                    <button
                      key={g.configHash}
                      type="button"
                      onClick={() => setSelectedHash(g.configHash)}
                      aria-pressed={active}
                      className={cn(
                        'shrink-0 rounded-xl border px-3 py-2 text-left transition active:scale-95',
                        active
                          ? 'border-accent bg-accent text-accent-ink shadow-sm'
                          : 'border-line bg-panel text-ink hover:bg-panel2',
                      )}
                    >
                      <span className="block max-w-[11rem] truncate text-xs font-bold">
                        {g.label}
                      </span>
                      <span
                        className={cn(
                          'tnum mt-0.5 block text-[10px] font-semibold',
                          active ? 'text-accent-ink/80' : 'text-muted',
                        )}
                      >
                        {g.sessions.length} sesi
                        {g.drillCount > 0 ? ` · ${g.drillCount} drill` : ''}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activeGroup && (
                <>
                  <div className="card mt-3 p-4 sm:p-5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold tracking-tight text-ink">
                          {activeGroup.label}
                        </h3>
                        <p className="mt-0.5 text-[11px] leading-snug text-muted">
                          {configDetail(activeGroup.config)}
                        </p>
                      </div>
                      <Segmented<TrendMetric>
                        value={metric}
                        onChange={setMetric}
                        ariaLabel="Metrik grafik tren"
                        size="sm"
                        options={[
                          { value: 'speed', label: 'Kecepatan' },
                          { value: 'accuracy', label: 'Akurasi' },
                        ]}
                      />
                    </div>

                    <div className="mt-3">
                      <TrendChart sessions={activeGroup.sessions} metric={metric} />
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-good" />
                        Personal Best
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-2 w-2 rounded-full bg-accent" />
                        Sesi biasa
                      </span>
                      <span className="ml-auto">
                        {metric === 'speed'
                          ? 'Makin rendah makin cepat (median/soal).'
                          : 'Makin tinggi makin akurat.'}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                      {activeGroup.best ? (
                        <>
                          <span className="tnum inline-flex items-center gap-1.5 rounded-lg bg-good/15 px-2.5 py-1 text-[11px] font-bold text-good">
                            <TrophyIcon size={12} />
                            PB Akurasi {formatPercent(activeGroup.best.bestAccuracy)}
                          </span>
                          <span className="tnum inline-flex items-center gap-1.5 rounded-lg bg-accent-soft px-2.5 py-1 text-[11px] font-bold text-accent-strong">
                            <ClockIcon size={12} />
                            PB Median {formatSeconds(activeGroup.best.bestMedianTimeMs)} dtk/soal
                          </span>
                          <span className="text-[10px] text-muted">
                            {formatDateTime(activeGroup.best.achievedAt)}
                          </span>
                        </>
                      ) : (
                        <span className="text-[11px] text-muted">
                          Belum ada Personal Best tercatat untuk konfigurasi ini.
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="card mt-3 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold tracking-tight text-ink">
                        Riwayat Sesi Konfigurasi Ini
                      </h3>
                      <span className="tnum rounded-full bg-panel2 px-2.5 py-0.5 text-[11px] font-semibold text-muted">
                        {activeGroup.sessions.length} sesi
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted">
                      Ketuk sesi untuk melihat detail jawaban salah (bila belum diringkas).
                    </p>
                    <SessionList key={activeGroup.configHash} sessions={activeGroup.sessions} />
                  </div>
                </>
              )}
            </section>
          </>
        )}

        {/* --------------------------------------------------------- Footer nav */}
        <button
          type="button"
          onClick={onOpenSettings}
          className="btn-secondary mt-5 w-full justify-between"
        >
          <span className="inline-flex items-center gap-2">
            <SlidersIcon size={16} />
            Pengaturan, Backup &amp; Penyimpanan
          </span>
          <ChevronRightIcon size={16} className="text-muted" />
        </button>
        <p className="mt-3 text-center text-[11px] leading-relaxed text-muted">
          Semua data tersimpan lokal (IndexedDB) di perangkat ini. Ekspor backup JSON secara berkala
          agar data aman saat ganti perangkat.
        </p>
      </div>
    </div>
  );
}
