import { useMemo } from 'react';
import type { HistorySnapshot, SessionConfig } from '../types';
import { PRESETS, buildPresetConfig, makeConfig, configDetail } from '../engine/config';
import { computeStreakSummary } from '../engine/streak';
import { formatPercent, formatSeconds } from '../lib/format';
import { cn } from '../lib/cn';
import { FlameIcon, PlayIcon, SlidersIcon, TargetIcon } from '../components/icons';

interface HomePageProps {
  snapshot: HistorySnapshot;
  onStart: (config: SessionConfig) => void;
  onEditPreset: (config: SessionConfig) => void;
  onOpenCustom: () => void;
}

const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

function modeCards() {
  const cards = PRESETS.slice(0, 5).map((p) => {
    const cfg = buildPresetConfig(p);
    const sample = p.id === 'add-2digit' ? '24 + 18 = ?' : p.id === 'square-1-20' ? '12^2 = ?' : p.id === 'sprint-3min' ? '7 × 8 = ?' : '7 × 8 = ?';
    const badge = cfg.gameMode === 'time' ? `${Math.round((cfg.durationSeconds ?? 60) / 60)} Menit` : `${cfg.totalQuestions} Soal`;
    return { preset: p, cfg, sample, badge };
  });
  return cards;
}

export default function HomePage({ snapshot, onStart, onEditPreset, onOpenCustom }: HomePageProps) {
  const streak = useMemo(() => computeStreakSummary(snapshot.sessions), [snapshot.sessions]);
  const cards = useMemo(() => modeCards(), []);
  const total = snapshot.sessions.length;
  const avgAccuracy = total > 0 ? snapshot.sessions.reduce((s, r) => s + r.accuracy, 0) / total : 0;
  const avgSpeed = total > 0 ? snapshot.sessions.reduce((s, r) => s + r.medianTimeMs, 0) / total : 0;
  const weakest = snapshot.tagStats.slice().sort((a, b) => b.weaknessScore - a.weaknessScore)[0];

  const quickDrill = () => {
    if (!weakest) return;
    const base = PRESETS[2] ? buildPresetConfig(PRESETS[2]) : buildPresetConfig(PRESETS[0]);
    onStart(makeConfig({ ...base, label: 'Latih Cepat', presetId: undefined }));
  };

  return (
    <main className="min-h-dvh bg-app px-4 pt-5 pb-28">
      <div className="mx-auto max-w-lg">
        <header className="mb-5 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold tracking-[0.18em] text-muted uppercase">Numetron</p>
            <h1 className="mt-1 text-[30px] font-bold tracking-tight text-ink" style={{ fontFamily: 'var(--font-sans)' }}>Siap latihan hari ini?</h1>
            <p className="mt-1 text-sm text-muted">Pilih mode, tekan Mulai, dan kejar rekor barumu.</p>
          </div>
          <div className="rounded-2xl bg-streak/15 px-3 py-2 text-right">
            <div className="flex items-center gap-1 text-streak"><FlameIcon size={16} /><span className="text-sm font-bold">{streak.currentStreak}</span></div>
            <p className="text-[10px] font-semibold text-muted">hari beruntun</p>
          </div>
        </header>

        <section className="card p-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="field-label">Minggu Ini</p>
              <p className="mt-1 text-sm font-semibold text-ink">{streak.totalActiveDays} hari aktif total</p>
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {DAY_LABELS.map((d, i) => (
                <div key={d} className="flex flex-col items-center gap-1">
                  <div className={cn('grid h-8 w-8 place-items-center rounded-full text-[10px] font-bold', streak.week[i] ? 'bg-accent text-accent-ink' : 'bg-panel2 text-muted')}>
                    {d.slice(0, 1)}
                  </div>
                  <span className="text-[9px] text-muted">{d}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="mt-4 grid grid-cols-3 gap-3">
          <div className="card p-3"><p className="field-label">Total Sesi</p><p className="tnum mt-2 text-2xl font-bold text-ink">{total}</p></div>
          <div className="card p-3"><p className="field-label">Ketepatan</p><p className="tnum mt-2 text-2xl font-bold text-ink">{total ? formatPercent(avgAccuracy) : '-'}</p></div>
          <div className="card p-3"><p className="field-label">Kecepatan</p><p className="tnum mt-2 text-2xl font-bold text-ink">{total ? formatSeconds(avgSpeed) : '-'}</p><p className="text-[10px] text-muted">dtk/soal</p></div>
        </section>

        {weakest && (
          <button type="button" onClick={quickDrill} className="card mt-4 flex w-full items-center justify-between gap-3 p-4 text-left active:translate-y-[1px]">
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-streak/15 text-streak"><TargetIcon size={20} /></div>
              <div>
                <p className="text-sm font-bold text-ink">Latih lagi bagian yang sulit</p>
                <p className="text-xs text-muted">Mulai sesi cepat untuk memperkuat titik lemahmumu.</p>
              </div>
            </div>
            <span className="text-accent"><PlayIcon size={18} /></span>
          </button>
        )}

        <section className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold text-ink">Mode Siap Pakai</h2>
            <button type="button" onClick={onOpenCustom} className="text-sm font-semibold text-accent">Buat Custom</button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {cards.map(({ preset, cfg, sample, badge }) => (
              <div key={preset.id} className="card flex flex-col p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-lg font-bold text-accent">{preset.badge}</div>
                  <button type="button" onClick={() => onEditPreset(cfg)} className="rounded-lg p-2 text-muted hover:bg-panel2 hover:text-ink" aria-label={`Ubah ${preset.name}`}>
                    <SlidersIcon size={16} />
                  </button>
                </div>
                <p className="mt-3 text-sm font-bold text-ink">{preset.name}</p>
                <p className="tnum mt-1 text-lg font-bold text-ink/90">{sample}</p>
                <p className="mt-1 text-[11px] text-muted">{configDetail(cfg)}</p>
                <div className="mt-3 flex items-center justify-between">
                  <span className="chip chip-active">{badge}</span>
                  <button type="button" onClick={() => onStart(cfg)} className="text-sm font-bold text-accent">Main</button>
                </div>
              </div>
            ))}
            <button type="button" onClick={onOpenCustom} className="card flex min-h-[168px] flex-col items-start justify-between p-4 text-left">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-panel2 text-accent"><SlidersIcon size={20} /></div>
              <div>
                <p className="text-sm font-bold text-ink">Buat Custom</p>
                <p className="mt-1 text-[11px] text-muted">Atur angka, waktu, dan gaya latihanmu sendiri.</p>
              </div>
              <span className="text-sm font-bold text-accent">Buka</span>
            </button>
          </div>
        </section>

        <div className="fixed inset-x-0 bottom-[76px] z-20 px-4">
          <div className="mx-auto max-w-lg">
            <button type="button" onClick={() => onStart(buildPresetConfig(PRESETS[0]))} className="btn-primary w-full py-4 text-base">
              <PlayIcon size={20} /> Mulai
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
