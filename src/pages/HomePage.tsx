import { useMemo, useState } from 'react';
import type { HistorySnapshot, SessionConfig } from '../types';
import { PRESETS, buildPresetConfig, makeConfig, configDetail } from '../engine/config';
import { computeStreakSummary } from '../engine/streak';
import { selectFocusTags } from '../engine/weaknessAnalyzer';
import { formatPercent, formatSeconds } from '../lib/format';
import { describeTag } from '../lib/tags';
import { cn } from '../lib/cn';
import { FlameIcon, LogoGlyph, PlayIcon, SlidersIcon, TargetIcon } from '../components/icons';

interface HomePageProps {
  snapshot: HistorySnapshot;
  onStart: (config: SessionConfig) => void;
  onEditPreset: (config: SessionConfig) => void;
  onOpenCustom: () => void;
  onDrill?: (focusTags: string[]) => void;
}

const DAY_LABELS = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];

type CardId = string;

function sampleForPreset(id: string): string {
  switch (id) {
    case 'flash-1min':
      return '7 × 8 = ?';
    case 'sprint-3min':
      return '12 + 4 × 5 = ?';
    case 'mul-basic':
      return '6 × 9 = ?';
    case 'add-2digit':
      return '46 + 38 = ?';
    case 'square-1-20':
      return '14² = ?';
    default:
      return '7 × 8 = ?';
  }
}

export default function HomePage({
  snapshot,
  onStart,
  onEditPreset,
  onOpenCustom,
  onDrill,
}: HomePageProps) {
  const streak = useMemo(() => computeStreakSummary(snapshot.sessions), [snapshot.sessions]);
  const cards = useMemo(
    () =>
      PRESETS.slice(0, 5).map((p) => {
        const cfg = buildPresetConfig(p);
        const badge =
          cfg.gameMode === 'time'
            ? `${Math.round((cfg.durationSeconds ?? 60) / 60)} Menit`
            : `${cfg.totalQuestions} Soal`;
        return { preset: p, cfg, sample: sampleForPreset(p.id), badge };
      }),
    [],
  );
  const [selected, setSelected] = useState<CardId>(cards[0]?.preset.id ?? 'flash-1min');

  const total = snapshot.sessions.length;
  const avgAccuracy = total > 0 ? snapshot.sessions.reduce((s, r) => s + r.accuracy, 0) / total : 0;
  const avgSpeed =
    total > 0 ? snapshot.sessions.reduce((s, r) => s + r.medianTimeMs, 0) / total : 0;

  const focusTags = useMemo(() => selectFocusTags(snapshot.tagStats, 2), [snapshot.tagStats]);
  const weakest = snapshot.tagStats.slice().sort((a, b) => b.weaknessScore - a.weaknessScore)[0];
  const fallbackTag = useMemo(() => {
    if (weakest) return weakest.tag;
    const last = snapshot.sessions.slice().sort((a, b) => b.timestamp - a.timestamp)[0];
    const t = last?.config?.targetTags?.[0];
    if (t) return t;
    // derive from last config operations
    const op = last?.config?.operations?.[0];
    return op ? `op:${op}` : 'op:mul';
  }, [weakest, snapshot.sessions]);
  const weakLabel = weakest ? describeTag(weakest.tag) : describeTag(fallbackTag);

  const handleQuickDrill = () => {
    const tags = focusTags.length > 0 ? focusTags : [fallbackTag];
    if (onDrill) {
      onDrill(tags);
      return;
    }
    const base = buildPresetConfig(PRESETS.find((p) => p.id === 'mul-basic') ?? PRESETS[0]);
    onStart(makeConfig({ ...base, label: 'Latih Cepat', presetId: undefined, isWeaknessDrill: true, targetTags: tags }));
  };

  const handleStart = () => {
    if (selected === 'custom') {
      onOpenCustom();
      return;
    }
    const card = cards.find((c) => c.preset.id === selected) ?? cards[0];
    if (card) onStart(card.cfg);
  };

  return (
    <main className="min-h-dvh bg-app px-4 pt-5 pb-48">
      <div className="mx-auto max-w-lg">
        <header className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-xl shadow-sm">
                <LogoGlyph className="h-full w-full" />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-bold tracking-[0.18em] text-muted uppercase">Tuno</p>
                <h1
                  className="mt-0.5 text-[30px] font-bold tracking-tight text-ink"
                  style={{ fontFamily: 'var(--font-sans)' }}
                >
                  Siap latihan hari ini?
                </h1>
              </div>
            </div>
            <p className="mt-1.5 text-sm text-muted">Pilih mode, tekan Mulai, dan kejar rekor barumu.</p>
          </div>
          <div className="shrink-0 rounded-2xl bg-streak/15 px-3 py-2 text-right">
            <div className="flex items-center justify-end gap-1 text-streak whitespace-nowrap">
              <FlameIcon size={16} />
              <span className="tnum text-sm font-bold">{streak.currentStreak} hari</span>
            </div>
            <p className="text-[10px] font-semibold text-muted whitespace-nowrap">beruntun</p>
          </div>
        </header>

        <section className="card p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="field-label">Minggu Ini</p>
              <p className="mt-1 text-sm font-semibold text-ink">{streak.totalActiveDays} hari aktif total</p>
            </div>
            <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
              {DAY_LABELS.map((d, i) => {
                const active = streak.week[i];
                return (
                  <div key={d} className="flex flex-col items-center gap-1">
                    <div
                      className={cn(
                        'grid h-7 w-7 place-items-center rounded-full text-[10px] font-bold sm:h-8 sm:w-8',
                        active ? 'bg-streak/20 text-streak' : 'bg-panel2 text-muted',
                      )}
                    >
                      {active ? <FlameIcon size={14} /> : d.slice(0, 1)}
                    </div>
                    <span className="text-[9px] text-muted">{d}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        <section className="mt-4 grid grid-cols-3 gap-3">
          <div className="card p-3">
            <p className="field-label">Total Sesi</p>
            <p className="tnum mt-2 text-2xl font-bold text-ink">{total}</p>
          </div>
          <div className="card p-3">
            <p className="field-label">Ketepatan</p>
            <p className="tnum mt-2 text-2xl font-bold text-ink">
              {total ? formatPercent(avgAccuracy) : '-'}
            </p>
          </div>
          <div className="card p-3">
            <p className="field-label">Kecepatan</p>
            <p className="tnum mt-2 text-2xl font-bold text-ink">
              {total ? formatSeconds(avgSpeed) : '-'}
            </p>
            <p className="text-[10px] text-muted">dtk/soal</p>
          </div>
        </section>

        {weakest && (
          <button
            type="button"
            onClick={handleQuickDrill}
            className="card mt-4 flex w-full items-center justify-between gap-3 p-4 text-left active:translate-y-[1px]"
          >
            <div className="flex items-center gap-3">
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-streak/15 text-streak">
                <TargetIcon size={20} />
              </div>
              <div>
                <p className="text-sm font-bold text-ink">Latih lagi bagian yang sulit</p>
                <p className="text-xs text-muted">{weakLabel ? `Fokus: ${weakLabel}` : 'Mulai sesi cepat untuk memperkuat titik lemahmu.'}</p>
              </div>
            </div>
            <span className="text-accent">
              <PlayIcon size={18} />
            </span>
          </button>
        )}

        <section className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-lg font-bold text-ink">Mode Siap Pakai</h2>
            <button type="button" onClick={onOpenCustom} className="text-sm font-semibold text-accent">
              Buat Custom
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {cards.map(({ preset, cfg, sample, badge }) => {
              const isSelected = selected === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelected(preset.id)}
                  className={cn(
                    'card flex min-w-0 flex-col p-4 text-left transition',
                    isSelected ? 'border-accent ring-2 ring-accent/20' : 'hover:border-accent/40',
                  )}
                >
                  <div className="flex w-full items-start justify-between gap-2">
                    <div className="grid h-10 w-10 place-items-center rounded-xl bg-accent-soft text-lg font-bold text-accent">
                      {preset.badge === 'x'
                        ? '×'
                        : preset.badge === '+x'
                          ? '+×'
                          : preset.badge === 'x^2'
                            ? 'x²'
                            : preset.badge}
                    </div>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        onEditPreset(cfg);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.stopPropagation();
                          onEditPreset(cfg);
                        }
                      }}
                      className="rounded-lg p-2 text-muted hover:bg-panel2 hover:text-ink"
                      aria-label={`Ubah ${preset.name}`}
                    >
                      <SlidersIcon size={16} />
                    </span>
                  </div>
                  <p className="mt-3 text-sm font-bold text-ink">{preset.name}</p>
                  <p className="tnum mt-1 whitespace-nowrap text-[15px] font-bold tracking-tight text-ink/90 sm:text-lg">{sample}</p>
                  <p className="mt-1 text-[11px] leading-snug text-muted [overflow-wrap:anywhere]">{configDetail(cfg)}</p>
                  <div className="mt-3 flex items-center justify-between">
                    <span className="chip chip-active">{badge}</span>
                    <span className="text-sm font-bold text-accent">{isSelected ? 'Dipilih' : 'Pilih'}</span>
                  </div>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setSelected('custom')}
              className={cn(
                'card flex min-h-[168px] min-w-0 flex-col items-start justify-between p-4 text-left transition',
                selected === 'custom' ? 'border-accent ring-2 ring-accent/20' : 'hover:border-accent/40',
              )}
            >
              <div className="grid h-10 w-10 place-items-center rounded-xl bg-panel2 text-accent">
                <SlidersIcon size={20} />
              </div>
              <div>
                <p className="text-sm font-bold text-ink">Buat Custom</p>
                <p className="mt-1 text-[11px] text-muted">
                  Atur angka, waktu, dan gaya latihanmu sendiri.
                </p>
              </div>
              <span className="text-sm font-bold text-accent">{selected === 'custom' ? 'Dipilih' : 'Pilih'}</span>
            </button>
          </div>
        </section>
      </div>

      <div className="fixed inset-x-0 z-20 px-4" style={{ bottom: 'calc(76px + 16px)' }}>
        <div className="mx-auto max-w-lg rounded-2xl bg-app/95 pt-2 pb-1 backdrop-blur-sm">
          <button type="button" onClick={handleStart} className="btn-primary w-full py-4 text-base shadow-[0_4px_0_var(--app-play-lip)]">
            <PlayIcon size={20} /> Mulai
          </button>
        </div>
      </div>
    </main>
  );
}
