import { useMemo, useState } from 'react';
import type { ConfigInput } from '../engine/config';
import type { Operation, Range, SessionConfig } from '../types';
import {
  ALL_OPERATIONS,
  LIMITS,
  OP_NAME,
  OP_SYMBOL,
  PRESETS,
  buildPresetConfig,
  createCustomDraft,
  makeConfig,
} from '../engine/config';
import { cn } from '../lib/cn';
import { ThemeToggle } from '../components/ThemeToggle';
import { NumberInput, RangeField, Segmented, Toggle } from '../components/ui';
import {
  ChevronRightIcon,
  HistoryIcon,
  LogoGlyph,
  PlayIcon,
  ShieldIcon,
  SlidersIcon,
} from '../components/icons';

interface SetupPageProps {
  onStart: (config: SessionConfig) => void;
  onOpenHistory?: () => void;
  onOpenSettings?: () => void;
}

const QUESTION_CHIPS = [10, 20, 30, 50] as const;

const MUL_DIGIT_PRESETS: Array<{ label: string; left: Range; right: Range }> = [
  { label: '1×1', left: { min: 1, max: 9 }, right: { min: 1, max: 9 } },
  { label: '2×1', left: { min: 10, max: 99 }, right: { min: 1, max: 9 } },
  { label: '2×2', left: { min: 10, max: 99 }, right: { min: 10, max: 99 } },
];

const POW_PRESETS: Array<{ label: string; base: Range; exp: Range }> = [
  { label: 'Kuadrat 1–20', base: { min: 1, max: 20 }, exp: { min: 2, max: 2 } },
  { label: 'Kubik 1–12', base: { min: 1, max: 12 }, exp: { min: 3, max: 3 } },
  { label: 'Pangkat 2–10 (basis 2–5)', base: { min: 2, max: 5 }, exp: { min: 2, max: 10 } },
];

function sameRange(a: Range, b: Range): boolean {
  return a.min === b.min && a.max === b.max;
}

export default function SetupPage({ onStart, onOpenHistory, onOpenSettings }: SetupPageProps) {
  const [draft, setDraft] = useState<ConfigInput>(() => createCustomDraft());

  const update = (patch: Partial<ConfigInput>) => setDraft((d) => ({ ...d, ...patch }));

  // Konfigurasi final (label otomatis + configHash) untuk tombol mulai custom.
  const customConfig = useMemo(
    () => makeConfig({ ...draft, label: '', presetId: undefined }),
    [draft],
  );

  const toggleOp = (op: Operation) => {
    setDraft((d) => {
      const has = d.operations.includes(op);
      let operations: Operation[];
      if (has) {
        if (d.operations.length === 1) return d; // minimal satu operasi
        operations = d.operations.filter((o) => o !== op);
      } else {
        operations = ALL_OPERATIONS.filter((o) => o === op || d.operations.includes(o));
      }
      return {
        ...d,
        operations,
        allowNegative: operations.includes('sub') ? d.allowNegative : false,
      };
    });
  };

  const has = (op: Operation) => draft.operations.includes(op);

  return (
    <div className="min-h-dvh bg-app text-ink">
      <div className="mx-auto w-full max-w-2xl px-4 pt-3 pb-2 sm:px-6">
        {/* ---------------------------------------------------------- Header */}
        <header className="safe-top flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent text-accent-ink shadow-sm">
              <LogoGlyph className="h-6 w-6" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl leading-none font-extrabold tracking-tight text-ink">
                Nume<span className="text-accent">tron</span>
              </h1>
              <p className="mt-1 truncate text-[11px] leading-none text-muted sm:text-xs">
                Ukur kecepatan & kelemahan berhitung
              </p>
            </div>
          </div>
          <ThemeToggle className="shrink-0" />
        </header>

        {/* ------------------------------------------------------ Quick nav */}
        {(onOpenHistory || onOpenSettings) && (
          <nav aria-label="Navigasi cepat" className="mt-3 grid grid-cols-2 gap-2">
            {onOpenHistory && (
              <button
                type="button"
                onClick={onOpenHistory}
                className="flex h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-left text-xs font-semibold text-ink transition hover:border-accent/50 hover:bg-panel2 active:scale-[0.98]"
              >
                <HistoryIcon size={16} className="shrink-0 text-accent-strong" />
                <span className="min-w-0 flex-1 truncate">Riwayat &amp; Progres</span>
                <ChevronRightIcon size={14} className="shrink-0 text-muted" />
              </button>
            )}
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex h-11 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-left text-xs font-semibold text-ink transition hover:border-accent/50 hover:bg-panel2 active:scale-[0.98]"
              >
                <SlidersIcon size={16} className="shrink-0 text-accent-strong" />
                <span className="min-w-0 flex-1 truncate">Pengaturan &amp; Data</span>
                <ChevronRightIcon size={14} className="shrink-0 text-muted" />
              </button>
            )}
          </nav>
        )}

        {/* ---------------------------------------------------------- Presets */}
        <section className="mt-6" aria-labelledby="preset-heading">
          <div className="flex items-end justify-between gap-2">
            <h2 id="preset-heading" className="field-label">
              Preset Cepat
            </h2>
            <span className="text-[11px] text-muted">1 ketuk untuk mulai</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3">
            {PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onStart(buildPresetConfig(preset))}
                className="card group relative flex flex-col p-3.5 text-left transition hover:border-accent/60 active:scale-[0.98] sm:p-4"
              >
                <div className="flex items-center justify-between">
                  <span className="tnum grid h-9 min-w-9 place-items-center rounded-xl bg-accent-soft px-2 text-sm font-extrabold text-accent-strong">
                    {preset.badge}
                  </span>
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-panel2 text-muted transition group-hover:bg-accent group-hover:text-accent-ink">
                    <PlayIcon size={13} />
                  </span>
                </div>
                <h3 className="mt-3 text-[15px] leading-tight font-bold tracking-tight text-ink">
                  {preset.name}
                </h3>
                <p className="mt-1 text-xs leading-snug text-muted">{preset.description}</p>
                <p className="mt-2.5 text-[11px] font-medium text-muted">
                  {preset.config.totalQuestions ?? 20} soal · Instant Flash
                </p>
              </button>
            ))}
          </div>
        </section>

        {/* ----------------------------------------------------------- Custom */}
        <section className="mt-7" aria-labelledby="custom-heading">
          <div className="flex items-end justify-between gap-2">
            <h2 id="custom-heading" className="field-label">
              Mode Custom
            </h2>
            <span className="text-[11px] text-muted">Atur sendiri kesulitannya</span>
          </div>

          <div className="card mt-3 p-4 sm:p-5">
            {/* Operasi */}
            <div>
              <p className="text-sm font-semibold text-ink">Jenis operasi</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {ALL_OPERATIONS.map((op) => {
                  const active = has(op);
                  return (
                    <button
                      key={op}
                      type="button"
                      onClick={() => toggleOp(op)}
                      aria-pressed={active}
                      className={cn(
                        'inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition active:scale-95',
                        active
                          ? 'border-accent bg-accent-soft text-accent-strong'
                          : 'border-line bg-panel2 text-muted hover:text-ink',
                      )}
                    >
                      <span className="tnum text-base leading-none font-extrabold">{OP_SYMBOL[op]}</span>
                      <span>{OP_NAME[op]}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-[11px] leading-relaxed text-muted">
                Minimal satu operasi. Pengurangan &amp; pembagian adalah opsi lanjutan.
              </p>
            </div>

            {/* Parameter per operasi */}
            <div className="mt-4 divide-y divide-line/70 rounded-2xl border border-line bg-panel2/60 px-3.5">
              {has('add') && (
                <RangeField
                  label="Rentang penjumlahan"
                  value={draft.addRange}
                  onChange={(addRange) => update({ addRange })}
                  min={LIMITS.addRange.min}
                  max={LIMITS.addRange.max}
                  hint="Kedua bilangan diambil dari rentang ini. 10–99 = penjumlahan 2 digit."
                />
              )}

              {has('sub') && (
                <>
                  <RangeField
                    label="Rentang pengurangan"
                    value={draft.subRange}
                    onChange={(subRange) => update({ subRange })}
                    min={LIMITS.subRange.min}
                    max={LIMITS.subRange.max}
                  />
                  <Toggle
                    checked={draft.allowNegative}
                    onChange={(allowNegative) => update({ allowNegative })}
                    label="Izinkan hasil negatif"
                    description="Jika aktif, tombol − otomatis muncul di numpad saat tes."
                  />
                </>
              )}

              {has('mul') && (
                <div className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-ink">Faktor perkalian</span>
                    <div className="flex gap-1.5">
                      {MUL_DIGIT_PRESETS.map((p) => {
                        const active =
                          sameRange(draft.mulLeftRange, p.left) && sameRange(draft.mulRightRange, p.right);
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() =>
                              update({ mulLeftRange: { ...p.left }, mulRightRange: { ...p.right } })
                            }
                            aria-pressed={active}
                            className={cn(
                              'tnum h-8 rounded-lg border px-2.5 text-xs font-bold transition active:scale-95',
                              active
                                ? 'border-accent bg-accent-soft text-accent-strong'
                                : 'border-line bg-panel text-muted hover:text-ink',
                            )}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="mt-1">
                    <RangeField
                      label="Faktor kiri"
                      value={draft.mulLeftRange}
                      onChange={(mulLeftRange) => update({ mulLeftRange })}
                      min={LIMITS.mulFactor.min}
                      max={LIMITS.mulFactor.max}
                    />
                    <RangeField
                      label="Faktor kanan"
                      value={draft.mulRightRange}
                      onChange={(mulRightRange) => update({ mulRightRange })}
                      min={LIMITS.mulFactor.min}
                      max={LIMITS.mulFactor.max}
                    />
                  </div>
                </div>
              )}

              {has('div') && (
                <>
                  <RangeField
                    label="Pembagi"
                    value={draft.divDivisorRange}
                    onChange={(divDivisorRange) => update({ divDivisorRange })}
                    min={LIMITS.divDivisor.min}
                    max={LIMITS.divDivisor.max}
                    hint="Pembagian selalu exact integer (tanpa sisa/desimal)."
                  />
                  <RangeField
                    label="Hasil bagi"
                    value={draft.divQuotientRange}
                    onChange={(divQuotientRange) => update({ divQuotientRange })}
                    min={LIMITS.divQuotient.min}
                    max={LIMITS.divQuotient.max}
                  />
                </>
              )}

              {has('pow') && (
                <div className="py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm text-ink">Perpangkatan</span>
                    <div className="flex flex-wrap gap-1.5">
                      {POW_PRESETS.map((p) => {
                        const active =
                          sameRange(draft.powBaseRange, p.base) && sameRange(draft.powExpRange, p.exp);
                        return (
                          <button
                            key={p.label}
                            type="button"
                            onClick={() =>
                              update({ powBaseRange: { ...p.base }, powExpRange: { ...p.exp } })
                            }
                            aria-pressed={active}
                            className={cn(
                              'h-8 rounded-lg border px-2.5 text-xs font-bold transition active:scale-95',
                              active
                                ? 'border-accent bg-accent-soft text-accent-strong'
                                : 'border-line bg-panel text-muted hover:text-ink',
                            )}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  <div className="mt-1">
                    <RangeField
                      label="Basis"
                      value={draft.powBaseRange}
                      onChange={(powBaseRange) => update({ powBaseRange })}
                      min={LIMITS.powBase.min}
                      max={LIMITS.powBase.max}
                    />
                    <RangeField
                      label="Eksponen"
                      value={draft.powExpRange}
                      onChange={(powExpRange) => update({ powExpRange })}
                      min={LIMITS.powExp.min}
                      max={LIMITS.powExp.max}
                      hint="Batas realistis: kuadrat basis ≤ 30, kubik basis ≤ 12, pangkat ≥ 4 basis ≤ 5."
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Operasi per soal */}
            <div className="mt-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-ink">Operasi per soal</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-muted">
                  Pilih 2–3 untuk soal multi-operasi. Urutan mengikuti KABATAKU; tanda kurung
                  ditampilkan eksplisit bila urutan diubah.
                </p>
              </div>
              <Segmented
                value={draft.opsPerQuestion}
                options={[
                  { value: 1, label: '1' },
                  { value: 2, label: '2' },
                  { value: 3, label: '3' },
                ]}
                onChange={(opsPerQuestion) => update({ opsPerQuestion })}
                ariaLabel="Jumlah operasi per soal"
                className="shrink-0"
              />
            </div>

            {/* Jumlah soal */}
            <div className="mt-5">
              <p className="text-sm font-semibold text-ink">Jumlah soal per sesi</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {QUESTION_CHIPS.map((n) => {
                  const active = draft.totalQuestions === n;
                  return (
                    <button
                      key={n}
                      type="button"
                      onClick={() => update({ totalQuestions: n })}
                      aria-pressed={active}
                      className={cn(
                        'tnum h-10 min-w-[3rem] rounded-xl border px-3 text-sm font-bold transition active:scale-95',
                        active
                          ? 'border-accent bg-accent-soft text-accent-strong'
                          : 'border-line bg-panel2 text-ink hover:border-accent/50',
                      )}
                    >
                      {n}
                    </button>
                  );
                })}
                <span className="ml-auto flex items-center gap-2 text-xs text-muted">
                  Custom
                  <NumberInput
                    value={draft.totalQuestions}
                    min={LIMITS.questions.min}
                    max={LIMITS.questions.max}
                    onChange={(totalQuestions) => update({ totalQuestions })}
                    ariaLabel="Jumlah soal custom"
                  />
                </span>
              </div>
            </div>

            {/* Mode feedback */}
            <div className="mt-5">
              <p className="text-sm font-semibold text-ink">Mode umpan balik</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {(
                  [
                    {
                      mode: 'instant' as const,
                      title: 'Instant Flash',
                      desc: 'Kilatan hijau/merah 150 ms tiap jawaban.',
                    },
                    {
                      mode: 'exam' as const,
                      title: 'Mode Ujian',
                      desc: 'Tanpa indikasi benar/salah sampai selesai.',
                    },
                  ] as const
                ).map((opt) => {
                  const active = draft.feedbackMode === opt.mode;
                  return (
                    <button
                      key={opt.mode}
                      type="button"
                      onClick={() => update({ feedbackMode: opt.mode })}
                      aria-pressed={active}
                      className={cn(
                        'rounded-2xl border p-3 text-left transition active:scale-[0.98]',
                        active ? 'border-accent bg-accent-soft' : 'border-line bg-panel2 hover:border-accent/40',
                      )}
                    >
                      <span className="flex items-center gap-2 text-sm font-bold text-ink">
                        <span
                          className={cn(
                            'grid h-4 w-4 shrink-0 place-items-center rounded-full border',
                            active ? 'border-accent' : 'border-muted/60',
                          )}
                        >
                          {active && <span className="h-2 w-2 rounded-full bg-accent" />}
                        </span>
                        {opt.title}
                      </span>
                      <span className="mt-1 block text-[11px] leading-snug text-muted">{opt.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        {/* ------------------------------------------------- Sticky start CTA */}
        <div className="sticky bottom-0 z-10 mt-5 bg-gradient-to-t from-app via-app/95 to-transparent pt-3">
          <button
            type="button"
            onClick={() => onStart(customConfig)}
            className="btn-primary h-14 w-full text-base shadow-lg shadow-accent/20"
          >
            <PlayIcon size={18} />
            Mulai Tes Custom
            <span className="tnum rounded-lg bg-accent-ink/15 px-1.5 py-0.5 text-xs font-bold">
              {customConfig.totalQuestions} soal
            </span>
          </button>
          <div className="flex items-center justify-center gap-1.5 pt-2.5 pb-1 text-[11px] text-muted">
            <ShieldIcon size={13} />
            100% lokal di perangkat · tanpa akun · tanpa internet
          </div>
        </div>
      </div>
    </div>
  );
}
