import { useMemo } from 'react';
import type { SessionConfig, SessionRecord } from '../types';
import { formatQuestion } from '../engine/questionGenerator';
import { formatAnswer, formatPercent, formatSeconds } from '../lib/format';
import { describeTags } from '../lib/tags';
import { ArrowLeftIcon, CheckIcon, TargetIcon } from '../components/icons';
import { makeConfig } from '../engine/config';

interface HistoryDetailPageProps {
  session: SessionRecord;
  onBack: () => void;
  onStartDrill: (config: SessionConfig) => void;
}

function friendlyTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();
  const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Hari ini, ${time}`;
  if (isYesterday) return `Kemarin, ${time}`;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function modeBadge(s: SessionRecord): string {
  if ((s.config.gameMode ?? 'questions') === 'time') {
    const mins = Math.round((s.config.durationSeconds ?? 60) / 60);
    return `${mins} Menit`;
  }
  return `${s.totalQuestions} Soal`;
}

export default function HistoryDetailPage({ session, onBack, onStartDrill }: HistoryDetailPageProps) {
  const attempts = session.attempts ?? [];
  const hasDetails = attempts.length > 0 && !session.isRolledUp;
  const avgMs = session.avgTimeMs || session.medianTimeMs || 0;
  const wrong = useMemo(() => attempts.filter((a) => !a.isCorrect), [attempts]);
  const faster = useMemo(() => attempts.filter((a) => a.totalTimeMs < avgMs), [attempts, avgMs]);
  const slower = useMemo(() => attempts.filter((a) => a.totalTimeMs > avgMs), [attempts, avgMs]);

  const title = session.customName || session.config.label;

  const startTargeted = () => {
    const sourceAttempts = [...wrong, ...slower];
    const tags = Array.from(
      new Set(
        sourceAttempts.flatMap((a) => a.tags).filter((tag) => tag !== 'multi:true' && !tag.startsWith('multi:')),
      ),
    ).slice(0, 3);

    const cfg = makeConfig({
      ...session.config,
      presetId: undefined,
      isWeaknessDrill: true,
      targetTags: tags.length > 0 ? tags : session.config.targetTags ?? [],
      label: tags.length > 0 ? `Latih: ${describeTags(tags)}` : `Latih: ${session.config.label}`,
      drill: {
        sourceConfigHash: session.configHash,
        sourceLabel: session.config.label,
        tags: tags.length > 0 ? tags : (session.config.targetTags ?? []),
        before: {
          accuracy: session.accuracy,
          medianThinkingMs: session.medianTimeMs,
          sampleSize: session.totalQuestions,
        },
        createdAt: Date.now(),
      },
    });
    onStartDrill(cfg);
  };

  return (
    <div className="min-h-dvh bg-app px-4 pt-5 pb-36">
      <div className="mx-auto max-w-lg">
        <header className="mb-4 flex items-start gap-3">
          <button type="button" onClick={onBack} className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-panel text-muted hover:text-ink" aria-label="Kembali ke Riwayat">
            <ArrowLeftIcon size={18} />
          </button>
          <div className="min-w-0 flex-1">
            <button type="button" onClick={onBack} className="text-left text-[11px] font-semibold text-muted hover:text-ink">Kembali ke Riwayat</button>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <h1 className="truncate text-2xl font-extrabold tracking-tight text-ink">{title}</h1>
              <span className="chip chip-active">{modeBadge(session)}</span>
            </div>
            <p className="mt-1 text-xs text-muted">{friendlyTime(session.timestamp)}</p>
          </div>
        </header>

        <section className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="card min-w-0 p-2.5 sm:p-3">
            <p className="field-label">Rata-rata</p>
            <p className="tnum mt-2 whitespace-nowrap text-[clamp(1.05rem,4.2vw,1.5rem)] font-bold leading-none text-ink">{formatSeconds(avgMs)}</p>
            <p className="mt-1 text-[10px] text-muted">dtk</p>
          </div>
          <div className="card min-w-0 p-2.5 sm:p-3">
            <p className="field-label">Benar</p>
            <p className="tnum mt-2 whitespace-nowrap text-[clamp(1.05rem,4.2vw,1.5rem)] font-bold leading-none text-good">{session.correctCount}/{session.totalQuestions}</p>
            <p className="mt-1 text-[10px] text-muted">soal</p>
          </div>
          <div className="card min-w-0 p-2.5 sm:p-3">
            <p className="field-label">Salah</p>
            <p className="tnum mt-2 whitespace-nowrap text-[clamp(1.05rem,4.2vw,1.5rem)] font-bold leading-none text-bad">{Math.max(0, session.totalQuestions - session.correctCount)}</p>
            <p className="mt-1 text-[10px] text-muted">soal</p>
          </div>
        </section>

        {!hasDetails ? (
          <section className="card mt-4 p-5">
            <p className="text-sm font-semibold text-ink">Ringkasan sesi ini masih tersedia.</p>
            <p className="mt-2 text-sm leading-relaxed text-muted">Rincian per soal hanya disimpan untuk 100 sesi terbaru. Sesi ini tetap dihitung di rekor, grafik, dan peta latihan.</p>
            <div className="mt-4 flex flex-wrap gap-2 text-xs text-muted">
              <span className="chip">Ketepatan {formatPercent(session.accuracy)}</span>
              <span className="chip">Kecepatan {formatSeconds(session.medianTimeMs)} dtk/soal</span>
            </div>
          </section>
        ) : (
          <>
            <section className="card mt-4 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink">{wrong.length} Soal Salah</h2>
                <span className="text-[11px] text-muted">Perlu diulang</span>
              </div>
              {wrong.length === 0 ? (
                <div className="mt-3 flex items-center gap-3 rounded-2xl bg-good/10 p-4">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-good text-white"><CheckIcon size={18} /></span>
                  <p className="text-sm font-medium text-ink">Semua jawaban benar!</p>
                </div>
              ) : (
                <div className="mt-3 space-y-2.5">
                  {wrong.map((a, i) => (
                    <div key={`${a.questionText}-${i}`} className="rounded-2xl border border-line bg-panel2/60 p-3">
                      <div className="flex items-start justify-between gap-3">
                        <p className="tnum text-base font-bold text-ink">{formatQuestion(a.questionText)} = ?</p>
                        <span className="tnum shrink-0 text-[11px] text-muted">{formatSeconds(a.totalTimeMs)} dtk</span>
                      </div>
                      <p className="mt-1 text-sm"><span className="text-muted">Jawabanmu: </span><span className="tnum font-bold text-bad">{formatAnswer(a.userAnswer)}</span></p>
                      <p className="mt-0.5 text-sm"><span className="text-muted">Seharusnya: </span><span className="tnum font-bold text-good">{formatAnswer(a.correctAnswer)}</span></p>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card mt-4 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink">Di Atas Rata-rata</h2>
                <span className="chip chip-active">{faster.length} Soal ({'<'} {formatSeconds(avgMs)} dtk)</span>
              </div>
              {faster.length === 0 ? (
                <p className="mt-3 text-sm text-muted">Belum ada soal yang lebih cepat dari rata-rata sesi ini.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {faster.map((a, i) => (
                    <div key={`${a.questionText}-f-${i}`} className="flex items-center justify-between gap-3 rounded-xl bg-panel2/60 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="tnum truncate text-sm font-semibold text-ink">{formatQuestion(a.questionText)} = {formatAnswer(a.correctAnswer)}</p>
                      </div>
                      <span className="tnum shrink-0 text-xs font-semibold text-good">{formatSeconds(a.totalTimeMs)} dtk</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card mt-4 p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-ink">Di Bawah Rata-rata</h2>
                <span className="chip bg-warn/10 text-warn border-warn/20">{slower.length} Soal ({'>'} {formatSeconds(avgMs)} dtk)</span>
              </div>
              {slower.length === 0 ? (
                <p className="mt-3 text-sm text-muted">Tidak ada soal yang lebih lambat dari rata-rata sesi ini.</p>
              ) : (
                <div className="mt-3 space-y-2">
                  {slower.map((a, i) => (
                    <div key={`${a.questionText}-s-${i}`} className="flex items-center justify-between gap-3 rounded-xl bg-panel2/60 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="tnum truncate text-sm font-semibold text-ink">
                          {formatQuestion(a.questionText)} = {formatAnswer(a.correctAnswer)}
                          {!a.isCorrect && <span className="text-muted"> (jawabanmu {formatAnswer(a.userAnswer)})</span>}
                        </p>
                      </div>
                      <span className="tnum shrink-0 text-xs font-semibold text-warn">{formatSeconds(a.totalTimeMs)} dtk</span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="mt-5">
              <button type="button" onClick={startTargeted} className="btn-primary w-full py-4 text-base">
                <TargetIcon size={18} /> Latih Soal yang Lambat & Salah
              </button>
              <p className="mt-2 text-center text-[11px] text-muted">Latihan akan fokus pada pola soal yang perlu diperkuat.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
