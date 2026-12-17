import { useEffect, useMemo, useState } from 'react';
import type { ConfigInput } from '../engine/config';
import type { Operation, Range, SessionConfig } from '../types';
import {
  ALL_OPERATIONS,
  LIMITS,
  createCustomDraft,
  makeConfig,
} from '../engine/config';
import { generateSession, formatQuestion } from '../engine/questionGenerator';
import { cn } from '../lib/cn';
import { NumberInput, RangeField, Toggle } from '../components/ui';
import { ArrowLeftIcon, PlayIcon, RefreshIcon } from '../components/icons';

interface SetupPageProps {
  initialConfig?: SessionConfig | null;
  onStart: (config: SessionConfig) => void;
  onBack?: () => void;
  onOpenHistory?: () => void;
  onOpenSettings?: () => void;
}

const QUESTION_CHIPS = [10, 20, 30, 50] as const;
const TIME_CHIPS = [
  { label: '1 Menit', seconds: 60 },
  { label: '3 Menit', seconds: 180 },
  { label: '5 Menit', seconds: 300 },
] as const;
const PICK_BASE = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

const OP_UI: Array<{ op: Operation; label: string; symbol: string }> = [
  { op: 'add', label: 'Tambah', symbol: '+' },
  { op: 'mul', label: 'Kali', symbol: '×' },
  { op: 'pow', label: 'Pangkat', symbol: '^' },
  { op: 'sub', label: 'Kurang', symbol: '-' },
  { op: 'div', label: 'Bagi', symbol: '÷' },
];

function clampPick(n: number): number {
  return Math.max(1, Math.min(999, Math.round(n)));
}

function uniqueSorted(nums: number[]): number[] {
  return Array.from(new Set(nums.map(clampPick))).sort((a, b) => a - b);
}

function toggleNum(list: number[] | undefined, n: number): number[] {
  const set = new Set(list ?? []);
  if (set.has(n)) set.delete(n);
  else set.add(n);
  return Array.from(set).sort((a, b) => a - b);
}

function draftFromInitial(initial?: SessionConfig | null): ConfigInput {
  if (!initial) return createCustomDraft();
  const { configHash: _h, ...rest } = initial;
  return { ...rest };
}

function applyDigitPreset(draft: ConfigInput, digits: 1 | 2 | 3): ConfigInput {
  const range: Range = digits === 1 ? { min: 1, max: 9 } : digits === 2 ? { min: 10, max: 99 } : { min: 100, max: 999 };
  const mulRange: Range = digits === 1 ? { min: 1, max: 9 } : digits === 2 ? { min: 10, max: 99 } : { min: 2, max: 20 };
  return {
    ...draft,
    addRange: range,
    subRange: range,
    mulLeftRange: mulRange,
    mulRightRange: digits === 1 ? { min: 1, max: 9 } : { min: 1, max: 12 },
    divQuotientRange: digits === 1 ? { min: 2, max: 9 } : { min: 2, max: 20 },
    divDivisorRange: digits === 1 ? { min: 2, max: 9 } : { min: 2, max: 12 },
  };
}

function pickedForOp(draft: ConfigInput, op: Operation): number[] {
  const p = draft.pickedNumbers ?? {};
  switch (op) {
    case 'add': return p.add ?? [];
    case 'sub': return p.sub ?? [];
    case 'mul': return p.mulRight ?? p.mulLeft ?? [];
    case 'div': return p.divQuotient ?? [];
    case 'pow': return p.powBase ?? [];
  }
}

function setPickedForOp(draft: ConfigInput, op: Operation, nums: number[]): ConfigInput {
  const clean = uniqueSorted(nums);
  const p = { ...(draft.pickedNumbers ?? {}) };
  if (op === 'add') p.add = clean;
  if (op === 'sub') p.sub = clean;
  if (op === 'mul') { p.mulLeft = clean; p.mulRight = clean; }
  if (op === 'div') { p.divQuotient = clean; p.divDivisor = clean.filter((n) => n >= 2); }
  if (op === 'pow') { p.powBase = clean; p.powExp = p.powExp?.length ? p.powExp : [2]; }
  return { ...draft, pickedNumbers: p };
}

export default function SetupPage({ initialConfig, onStart, onBack }: SetupPageProps) {
  const [draft, setDraft] = useState<ConfigInput>(() => draftFromInitial(initialConfig));
  const [previewSeed, setPreviewSeed] = useState(0);
  const [customPick, setCustomPick] = useState('');

  useEffect(() => {
    if (initialConfig) setDraft(draftFromInitial(initialConfig));
  }, [initialConfig]);

  const update = (patch: Partial<ConfigInput>) => setDraft((d) => ({ ...d, ...patch }));

  const config = useMemo(() => makeConfig({ ...draft, label: draft.label || '', presetId: undefined }), [draft]);

  const preview = useMemo(() => {
    try {
      const seed = (s: number) => {
        let t = s >>> 0;
        return () => {
          t += 0x6d2b79f5;
          let r = Math.imul(t ^ (t >>> 15), 1 | t);
          r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
          return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
        };
      };
      return generateSession(config, seed(previewSeed + 1), 3);
    } catch {
      return [];
    }
  }, [config, previewSeed]);

  const has = (op: Operation) => draft.operations.includes(op);
  const gameMode = draft.gameMode ?? 'questions';
  const numberMode = draft.numberMode ?? 'range';
  const isMixed = (draft.opsPerQuestion ?? 1) > 1;

  const toggleOp = (op: Operation) => {
    setDraft((d) => {
      const exists = d.operations.includes(op);
      let operations: Operation[];
      if (exists) {
        if (d.operations.length === 1) return d;
        operations = d.operations.filter((o) => o !== op);
      } else {
        operations = ALL_OPERATIONS.filter((o) => o === op || d.operations.includes(o));
      }
      return { ...d, operations, allowNegative: operations.includes('sub') ? d.allowNegative : false };
    });
  };

  const setMixed = (mixed: boolean) => {
    update({ opsPerQuestion: mixed ? 2 : 1 });
  };

  const activePickOp: Operation = has('mul') ? 'mul' : has('add') ? 'add' : has('sub') ? 'sub' : has('div') ? 'div' : 'pow';
  const picked = pickedForOp(draft, activePickOp);

  const addCustomPick = () => {
    const n = Number.parseInt(customPick, 10);
    if (!Number.isFinite(n)) return;
    setDraft((d) => setPickedForOp(d, activePickOp, [...pickedForOp(d, activePickOp), clampPick(n)]));
    setCustomPick('');
  };

  return (
    <div className="min-h-dvh bg-app text-ink">
      <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-3 sm:px-6 safe-top">
        <header className="safe-top flex items-center gap-3">
          {onBack && (
            <button type="button" onClick={onBack} className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-panel text-muted hover:text-ink" aria-label="Kembali">
              <ArrowLeftIcon size={18} />
            </button>
          )}
          <div>
            <p className="field-label">Atur Latihan</p>
            <h1 className="text-2xl font-extrabold tracking-tight text-ink">Buat sesi sesuai maumu</h1>
          </div>
        </header>

        <section className="card mt-5 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="field-label">Contoh Soal</p>
              <p className="mt-1 text-xs text-muted">Contoh berubah saat pengaturan diubah.</p>
            </div>
            <button type="button" onClick={() => setPreviewSeed((s) => s + 1)} className="btn-ghost text-xs">
              <RefreshIcon size={14} /> Acak Contoh
            </button>
          </div>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {preview.length > 0 ? preview.map((q, i) => (
              <div key={`${q.signature}-${i}`} className="rounded-2xl bg-panel2 px-4 py-3 text-center">
                <p className="tnum text-2xl font-extrabold text-ink">{formatQuestion(q.text)} = ?</p>
              </div>
            )) : (
              <p className="text-sm text-muted">Pilih operasi untuk melihat contoh soal.</p>
            )}
          </div>
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <p className="field-label">Mode Waktu</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {([
              { value: 'time' as const, label: 'Dengan Waktu' },
              { value: 'questions' as const, label: 'Tanpa Waktu' },
            ]).map((opt) => {
              const active = gameMode === opt.value;
              return (
                <button key={opt.value} type="button" onClick={() => update({ gameMode: opt.value })} aria-pressed={active}
                  className={cn('rounded-2xl border p-3 text-left transition', active ? 'border-accent bg-accent-soft' : 'border-line bg-panel2')}>
                  <span className="text-sm font-bold text-ink">{opt.label}</span>
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-muted">
            {gameMode === 'time'
              ? 'Hitung mundur, jawab sebanyak-banyaknya sebelum waktu habis.'
              : 'Tanpa batas waktu, kecepatan tiap soal tetap dihitung.'}
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            {gameMode === 'time' ? (
              <>
                {TIME_CHIPS.map((c) => {
                  const active = draft.durationSeconds === c.seconds;
                  return (
                    <button key={c.seconds} type="button" onClick={() => update({ durationSeconds: c.seconds })} aria-pressed={active}
                      className={cn('h-10 rounded-xl border px-3 text-sm font-bold transition', active ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-ink')}>
                      {c.label}
                    </button>
                  );
                })}
                <span className="ml-auto flex items-center gap-2 text-xs text-muted">
                  Custom
                  <NumberInput value={Math.max(1, Math.round((draft.durationSeconds ?? 60) / 60))} min={1} max={30} onChange={(m) => update({ durationSeconds: m * 60 })} ariaLabel="Durasi menit" />
                  <span>menit</span>
                </span>
              </>
            ) : (
              <>
                {QUESTION_CHIPS.map((n) => {
                  const active = draft.totalQuestions === n;
                  return (
                    <button key={n} type="button" onClick={() => update({ totalQuestions: n })} aria-pressed={active}
                      className={cn('tnum h-10 min-w-[3rem] rounded-xl border px-3 text-sm font-bold transition', active ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-ink')}>
                      {n}
                    </button>
                  );
                })}
                <span className="ml-auto flex items-center gap-2 text-xs text-muted">
                  Custom
                  <NumberInput value={draft.totalQuestions} min={LIMITS.questions.min} max={LIMITS.questions.max} onChange={(totalQuestions) => update({ totalQuestions })} ariaLabel="Jumlah soal custom" />
                  <span>soal</span>
                </span>
              </>
            )}
          </div>
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <p className="field-label">Pilih Operasi</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {OP_UI.map(({ op, label, symbol }) => {
              const active = has(op);
              return (
                <button key={op} type="button" onClick={() => toggleOp(op)} aria-pressed={active}
                  className={cn('inline-flex h-11 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold transition active:scale-95',
                    active ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted hover:text-ink')}>
                  <span className="tnum text-lg leading-none font-extrabold">{symbol}</span>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setMixed(false)} aria-pressed={!isMixed} className={cn('rounded-xl border px-3 py-2 text-sm font-semibold', !isMixed ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted')}>1 Operasi</button>
            <button type="button" onClick={() => setMixed(true)} aria-pressed={isMixed} className={cn('rounded-xl border px-3 py-2 text-sm font-semibold', isMixed ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted')}>Campuran</button>
          </div>

          {has('sub') && (
            <div className="mt-3 border-t border-line/70 pt-2">
              <Toggle checked={draft.allowNegative} onChange={(allowNegative) => update({ allowNegative })} label="Izinkan hasil minus" description="Jika aktif, jawaban boleh bernilai negatif." />
            </div>
          )}
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <p className="field-label">Atur Angka</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {([
              { value: 'random' as const, label: 'Acak' },
              { value: 'range' as const, label: 'Rentang' },
              { value: 'pick' as const, label: 'Pilih Angka' },
            ]).map((opt) => {
              const active = numberMode === opt.value;
              return (
                <button key={opt.value} type="button" onClick={() => update({ numberMode: opt.value })} aria-pressed={active}
                  className={cn('rounded-xl border px-2 py-2.5 text-sm font-semibold', active ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted')}>
                  {opt.label}
                </button>
              );
            })}
          </div>

          {numberMode === 'random' && (
            <div className="mt-4">
              <p className="text-sm font-semibold text-ink">Pilih tingkat angka</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {([1, 2, 3] as const).map((d) => (
                  <button key={d} type="button" onClick={() => setDraft((cur) => ({ ...applyDigitPreset(cur, d), numberMode: 'random' }))}
                    className="h-10 rounded-xl border border-line bg-panel2 px-4 text-sm font-bold text-ink hover:border-accent/40">
                    {d} Digit
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] text-muted">Angka akan dipilih acak dari tingkat digit yang kamu pilih.</p>
            </div>
          )}

          {numberMode === 'range' && (
            <div className="mt-3 divide-y divide-line/70 rounded-2xl border border-line bg-panel2/60 px-3.5">
              {has('add') && <RangeField label="Rentang penjumlahan" value={draft.addRange} onChange={(addRange) => update({ addRange })} min={LIMITS.addRange.min} max={LIMITS.addRange.max} />}
              {has('sub') && <RangeField label="Rentang pengurangan" value={draft.subRange} onChange={(subRange) => update({ subRange })} min={LIMITS.subRange.min} max={LIMITS.subRange.max} />}
              {has('mul') && (
                <>
                  <RangeField label="Faktor kiri" value={draft.mulLeftRange} onChange={(mulLeftRange) => update({ mulLeftRange })} min={LIMITS.mulFactor.min} max={LIMITS.mulFactor.max} />
                  <RangeField label="Faktor kanan" value={draft.mulRightRange} onChange={(mulRightRange) => update({ mulRightRange })} min={LIMITS.mulFactor.min} max={LIMITS.mulFactor.max} />
                </>
              )}
              {has('div') && (
                <>
                  <RangeField label="Pembagi" value={draft.divDivisorRange} onChange={(divDivisorRange) => update({ divDivisorRange })} min={LIMITS.divDivisor.min} max={LIMITS.divDivisor.max} />
                  <RangeField label="Hasil bagi" value={draft.divQuotientRange} onChange={(divQuotientRange) => update({ divQuotientRange })} min={LIMITS.divQuotient.min} max={LIMITS.divQuotient.max} />
                </>
              )}
              {has('pow') && (
                <>
                  <RangeField label="Basis" value={draft.powBaseRange} onChange={(powBaseRange) => update({ powBaseRange })} min={LIMITS.powBase.min} max={LIMITS.powBase.max} />
                  <RangeField label="Pangkat" value={draft.powExpRange} onChange={(powExpRange) => update({ powExpRange })} min={LIMITS.powExp.min} max={LIMITS.powExp.max} />
                </>
              )}
            </div>
          )}

          {numberMode === 'pick' && (
            <div className="mt-4">
              <p className="text-sm font-semibold text-ink">Pilih angka yang boleh muncul</p>
              <p className="mt-1 text-[11px] text-muted">Berlaku untuk operasi {OP_UI.find((o) => o.op === activePickOp)?.label.toLowerCase()} (dan dipakai sebagai angka utama latihan).</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {PICK_BASE.map((n) => {
                  const active = picked.includes(n);
                  return (
                    <button key={n} type="button" onClick={() => setDraft((d) => setPickedForOp(d, activePickOp, toggleNum(pickedForOp(d, activePickOp), n)))} aria-pressed={active}
                      className={cn('tnum grid h-10 w-10 place-items-center rounded-xl border text-sm font-bold transition', active ? 'border-accent bg-accent-soft text-accent-strong' : 'border-line bg-panel2 text-muted hover:text-ink')}>
                      {n}
                    </button>
                  );
                })}
              </div>
              <div className="mt-3 flex items-center gap-2">
                <input
                  value={customPick}
                  onChange={(e) => setCustomPick(e.target.value.replace(/[^\d]/g, '').slice(0, 3))}
                  inputMode="numeric"
                  placeholder="Tambah angka, mis. 15"
                  className="h-10 w-full rounded-xl border border-line bg-panel2 px-3 text-sm text-ink outline-none focus:border-accent"
                  aria-label="Tambah angka custom"
                />
                <button type="button" onClick={addCustomPick} className="btn-secondary h-10 shrink-0 px-4">Tambah</button>
              </div>
              {picked.length > 0 && (
                <p className="tnum mt-2 text-[11px] text-muted">Dipilih: {picked.join(', ')}</p>
              )}
              {picked.length === 0 && (
                <p className="mt-2 text-[11px] text-warn">Pilih minimal 1 angka agar soal sesuai pilihanmu.</p>
              )}
            </div>
          )}
        </section>

        <section className="card mt-4 p-4 sm:p-5">
          <p className="field-label">Gaya Cek Jawaban</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {([
              { mode: 'instant' as const, title: 'Langsung Cek', desc: 'Jawaban langsung dinilai saat kamu tekan OK.' },
              { mode: 'exam' as const, title: 'Mode Ujian', desc: 'Jawaban dinilai di akhir sesi, tanpa bocoran.' },
            ]).map((opt) => {
              const active = draft.feedbackMode === opt.mode;
              return (
                <button key={opt.mode} type="button" onClick={() => update({ feedbackMode: opt.mode })} aria-pressed={active}
                  className={cn('rounded-2xl border p-3 text-left transition', active ? 'border-accent bg-accent-soft' : 'border-line bg-panel2 hover:border-accent/40')}>
                  <span className="block text-sm font-bold text-ink">{opt.title}</span>
                  <span className="mt-1 block text-[11px] leading-snug text-muted">{opt.desc}</span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-app via-app/95 to-transparent px-4 pb-4 pt-3 safe-bottom">
        <div className="mx-auto max-w-2xl">
          <button type="button" onClick={() => onStart(config)} className="btn-primary h-14 w-full text-base shadow-lg">
            <PlayIcon size={18} />
            Mulai Sekarang
            <span className="tnum rounded-lg bg-accent-ink/15 px-2 py-0.5 text-xs font-bold">
              {gameMode === 'time' ? `${Math.round((draft.durationSeconds ?? 60) / 60)} menit` : `${config.totalQuestions} soal`}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}
