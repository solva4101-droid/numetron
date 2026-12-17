import { useEffect, useMemo, useRef, useState } from 'react';
import type { HistorySnapshot, PersonalBestCheck, SessionAnalysis } from '../types';
import { configDetail } from '../engine/config';
import { formatQuestion } from '../engine/questionGenerator';
import { formatAnswer, formatClock, formatPercent, formatSeconds } from '../lib/format';
import { compareWithPrevious } from '../engine/historyAnalytics';
import { describeTag } from '../lib/tags';
import { ArrowLeftIcon, CheckIcon, HomeIcon, PencilIcon, PlayIcon, TargetIcon, TrophyIcon } from '../components/icons';

interface ResultPageProps {
  analysis: SessionAnalysis;
  pb: PersonalBestCheck;
  snapshot?: HistorySnapshot;
  sessionId?: string;
  onRetry: () => void;
  onHome: () => void;
  onDrill?: (focusTags: string[]) => void;
  onHistory?: () => void;
  onRenameSession?: (id: string, name: string) => Promise<void> | void;
}

function accuracyTone(ratio: number): string {
  if (ratio >= 0.8) return 'var(--app-good)';
  if (ratio >= 0.5) return 'var(--app-warn)';
  return 'var(--app-bad)';
}

function AccuracyRing({ ratio }: { ratio: number }) {
  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(1, Math.max(0, ratio));
  return (
    <svg viewBox="0 0 100 100" className="h-28 w-28 -rotate-90 sm:h-32 sm:w-32" aria-hidden="true">
      <circle cx="50" cy="50" r={radius} fill="none" stroke="var(--app-line)" strokeWidth="8" />
      <circle cx="50" cy="50" r={radius} fill="none" stroke={accuracyTone(clamped)} strokeWidth="8" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={circumference * (1 - clamped)} />
    </svg>
  );
}

function Confetti() {
  const pieces = Array.from({ length: 18 });
  const colors = ['#38bdf8', '#fbbf24', '#4ade80', '#fb7185', '#a78bfa'];
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 h-40 overflow-hidden" aria-hidden="true">
      {pieces.map((_, i) => (
        <span
          key={i}
          className="absolute top-0 h-2.5 w-2.5 rounded-sm"
          style={{
            left: `${(i * 100) / pieces.length}%`,
            background: colors[i % colors.length],
            animation: `confetti-fall ${900 + (i % 5) * 120}ms ease-out ${i * 35}ms both`,
          }}
        />
      ))}
    </div>
  );
}

export default function ResultPage({ analysis, pb, snapshot, sessionId: sessionIdProp, onRetry, onHome, onDrill, onHistory, onRenameSession }: ResultPageProps) {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const { run, metrics, attempts, weakTags, focusTags } = analysis;
  const cfg = run.config;
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(cfg.label);
  const renameCancelledRef = useRef(false);

  const sessionId = useMemo(() => {
    if (sessionIdProp) return sessionIdProp;
    const s = snapshot?.sessions.find((x) => x.configHash === cfg.configHash && x.timestamp === run.finishedAt);
    return s?.id;
  }, [sessionIdProp, snapshot, cfg.configHash, run.finishedAt]);

  const currentRecord = snapshot?.sessions.find((s) => s.id === sessionId);
  useEffect(() => {
    if (currentRecord?.customName) setName(currentRecord.customName);
  }, [currentRecord?.customName]);

  const previous = useMemo(() => {
    const list = (snapshot?.sessions ?? []).filter((s) => s.configHash === cfg.configHash && s.timestamp < run.finishedAt);
    list.sort((a, b) => b.timestamp - a.timestamp);
    return list[0];
  }, [snapshot, cfg.configHash, run.finishedAt]);

  const comparison = useMemo(() => compareWithPrevious({
    accuracy: metrics.accuracy,
    medianTimeMs: metrics.medianTimeMs,
    correctCount: metrics.correctCount,
    gameMode: (cfg.gameMode ?? 'questions') as 'questions' | 'time',
  }, previous), [previous, cfg.gameMode, metrics.accuracy, metrics.medianTimeMs, metrics.correctCount]);

  const patterns = weakTags.filter((s) => s.weaknessScore > 0).slice(0, 4);
  const wrong = useMemo(() => attempts.filter((a) => !a.isCorrect), [attempts]);
  const avgMs = metrics.avgTimeMs || metrics.medianTimeMs || 0;
  const faster = useMemo(() => attempts.filter((a) => a.totalTimeMs < avgMs), [attempts, avgMs]);
  const slower = useMemo(() => attempts.filter((a) => a.totalTimeMs > avgMs), [attempts, avgMs]);
  const isPerfect = metrics.totalQuestions > 0 && metrics.accuracy === 1;
  const showConfetti = isPerfect || pb.isPersonalBest;
  const title = currentRecord?.customName || name || cfg.label;

  const saveName = async () => {
    if (renameCancelledRef.current) {
      renameCancelledRef.current = false;
      setEditing(false);
      return;
    }
    setEditing(false);
    if (sessionId && onRenameSession) await onRenameSession(sessionId, name);
  };

  return (
    <div className="min-h-dvh bg-app pb-10 text-ink">
      <div className="mx-auto w-full max-w-2xl px-4 pt-5 sm:px-6">
        <header className="flex items-center justify-between gap-2">
          <button type="button" onClick={onHome} className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-line bg-panel px-3 text-sm font-semibold text-ink transition active:scale-95 hover:bg-panel2">
            <ArrowLeftIcon size={16} /> Beranda
          </button>
          <div className="flex items-center gap-2">
            {pb.isPersonalBest && <span className="chip chip-active"><TrophyIcon size={12} /> Rekor Baru!</span>}
            {isPerfect && <span className="chip bg-good/15 text-good border-good/20">Sempurna 100%!</span>}
          </div>
        </header>

        <section className="card animate-slide-up relative mt-5 overflow-hidden p-5 sm:p-6">
          {showConfetti && <Confetti />}
          <div className="relative flex flex-col items-center gap-5 sm:flex-row sm:items-center">
            <div className="relative grid shrink-0 place-items-center">
              <AccuracyRing ratio={metrics.accuracy} />
              <div className="absolute inset-0 grid place-items-center">
                <span className="tnum text-2xl font-extrabold tracking-tight text-ink">{formatPercent(metrics.accuracy)}</span>
              </div>
            </div>
            <div className="min-w-0 flex-1 text-center sm:text-left">
              <p className="field-label">Sesi Selesai</p>
              <div className="mt-1 flex items-center justify-center gap-2 sm:justify-start">
                {editing ? (
                  <input
                    value={name}
                    onChange={(e) => { renameCancelledRef.current = false; setName(e.target.value); }}
                    onBlur={() => void saveName()}
                    onKeyDown={(e) => {
                      e.stopPropagation();
                      if (e.key === 'Enter') { e.preventDefault(); void saveName(); }
                      if (e.key === 'Escape') { e.preventDefault(); renameCancelledRef.current = true; setEditing(false); }
                    }}
                    maxLength={40}
                    className="h-10 w-full max-w-xs rounded-xl border border-line bg-panel2 px-3 text-lg font-bold text-ink outline-none focus:border-accent"
                    autoFocus
                  />
                ) : (
                  <>
                    <h1 className="truncate text-2xl font-extrabold tracking-tight text-ink">{title}</h1>
                    {sessionId && onRenameSession && (
                      <button type="button" onClick={() => { renameCancelledRef.current = false; setEditing(true); }} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-panel2 hover:text-ink" aria-label="Ubah nama sesi">
                        <PencilIcon size={16} />
                      </button>
                    )}
                  </>
                )}
              </div>
              <p className="mt-1 text-xs text-muted">{configDetail(cfg)}</p>
              {comparison && <p className="mt-2 text-sm font-semibold text-accent-strong">{comparison}</p>}
            </div>
          </div>
        </section>

        <section className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="card min-w-0 p-4">
            <p className="field-label">Benar</p>
            <p className="tnum mt-2 whitespace-nowrap text-[clamp(1.2rem,4.5vw,1.6rem)] font-bold leading-none text-ink">
              {metrics.correctCount}<span className="text-[0.75em] font-semibold text-muted">/{metrics.totalQuestions}</span>
            </p>
          </div>
          <div className="card min-w-0 p-4">
            <p className="field-label">Ketepatan</p>
            <p className="tnum mt-2 whitespace-nowrap text-[clamp(1.2rem,4.5vw,1.6rem)] font-bold leading-none text-ink">{formatPercent(metrics.accuracy)}</p>
          </div>
          <div className="card min-w-0 p-4">
            <p className="field-label">Kecepatan</p>
            <p className="tnum mt-2 whitespace-nowrap text-[clamp(1.2rem,4.5vw,1.6rem)] font-bold leading-none text-ink">{formatSeconds(metrics.medianTimeMs)}</p>
            <p className="mt-1 text-[10px] text-muted">dtk/soal</p>
          </div>
          <div className="card min-w-0 p-4">
            <p className="field-label">Total Waktu</p>
            <p className="tnum mt-2 whitespace-nowrap text-[clamp(1.2rem,4.5vw,1.6rem)] font-bold leading-none text-ink">{formatClock(run.totalTimeMs)}</p>
          </div>
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold tracking-tight text-ink">Perlu Dilatih Lagi</h2>
            <span className="text-[11px] text-muted">{patterns.length} pola</span>
          </div>
          {patterns.length === 0 ? (
            <div className="mt-3 flex items-center gap-3 rounded-2xl bg-accent-soft/70 p-4">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-accent text-accent-ink"><CheckIcon size={18} /></span>
              <p className="text-sm text-ink">Tidak ada pola yang perlu dikhawatirkan. Kerja bagus!</p>
            </div>
          ) : (
            <>
              <div className="mt-3 flex flex-wrap gap-2">
                {patterns.map((p) => (
                  <span key={p.tag} className="inline-flex items-center rounded-full bg-streak/12 px-3 py-1.5 text-xs font-semibold text-streak">{describeTag(p.tag)}</span>
                ))}
              </div>
              {onDrill && focusTags.length > 0 && (
                <button type="button" onClick={() => onDrill(focusTags)} className="btn-primary mt-4 w-full">
                  <TargetIcon size={18} /> Latih Bagian Ini
                </button>
              )}
            </>
          )}
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold tracking-tight text-ink">{wrong.length} Soal Salah</h2>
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
                    <p className="tnum min-w-0 text-base font-bold text-ink">{formatQuestion(a.questionText)} = ?</p>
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
            <h2 className="text-sm font-bold tracking-tight text-ink">Di Atas Rata-rata</h2>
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
            <h2 className="text-sm font-bold tracking-tight text-ink">Di Bawah Rata-rata</h2>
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

        <div className="mt-6 grid grid-cols-2 gap-3 pb-2">
          <button type="button" onClick={onHome} className="btn-secondary w-full"><HomeIcon size={17} /> Ke Beranda</button>
          <button type="button" onClick={onRetry} className="btn-primary w-full"><PlayIcon size={17} /> Main Lagi</button>
        </div>
        {onHistory && (
          <button type="button" onClick={onHistory} className="btn-ghost mt-2 w-full text-muted">Lihat Riwayat</button>
        )}
      </div>
    </div>
  );
}
