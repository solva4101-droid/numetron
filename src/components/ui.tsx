import { useEffect, useState, type ReactNode } from 'react';
import type { Range } from '../types';
import { cn } from '../lib/cn';

// ---------------------------------------------------------------------------
// NumberInput - input angka bulat dengan clamp saat blur
// ---------------------------------------------------------------------------

interface NumberInputProps {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  className?: string;
  id?: string;
}

export function NumberInput({ value, min, max, onChange, ariaLabel, className, id }: NumberInputProps) {
  const [text, setText] = useState(String(value));

  useEffect(() => {
    setText(String(value));
  }, [value]);

  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      spellCheck={false}
      value={text}
      aria-label={ariaLabel}
      onChange={(e) => {
        const raw = e.target.value.replace(/[^\d]/g, '').slice(0, 4);
        setText(raw);
        if (raw === '') return;
        const n = Number.parseInt(raw, 10);
        // Hanya kirim ke parent jika sudah dalam rentang valid → mengetik bebas tidak terpotong.
        if (n >= min && n <= max && n !== value) onChange(n);
      }}
      onBlur={() => {
        if (text === '') {
          setText(String(value));
          return;
        }
        const clamped = Math.min(max, Math.max(min, Number.parseInt(text, 10) || min));
        setText(String(clamped));
        if (clamped !== value) onChange(clamped);
      }}
      className={cn(
        'tnum h-10 w-16 rounded-xl border border-line bg-panel2 px-2 text-center text-sm font-semibold text-ink outline-none transition focus:border-accent focus:bg-panel',
        className,
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// RangeField - pasangan input min-maks
// ---------------------------------------------------------------------------

interface RangeFieldProps {
  label: string;
  value: Range;
  onChange: (range: Range) => void;
  min: number;
  max: number;
  disabled?: boolean;
  hint?: string;
}

export function RangeField({ label, value, onChange, min, max, disabled, hint }: RangeFieldProps) {
  return (
    <div className={cn('py-1.5', disabled && 'pointer-events-none opacity-40')}>
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm text-ink">{label}</span>
        <div className="flex items-center gap-1.5">
          <NumberInput
            value={value.min}
            min={min}
            max={max}
            onChange={(v) => onChange({ ...value, min: v })}
            ariaLabel={`${label} minimum`}
          />
          <span className="text-muted">-</span>
          <NumberInput
            value={value.max}
            min={min}
            max={max}
            onChange={(v) => onChange({ ...value, max: v })}
            ariaLabel={`${label} maksimum`}
          />
        </div>
      </div>
      {hint && <p className="mt-0.5 text-[11px] leading-snug text-muted">{hint}</p>}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Segmented - pilihan tunggal bergaya pil
// ---------------------------------------------------------------------------

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: ReactNode;
}

interface SegmentedProps<T extends string | number> {
  value: T;
  options: ReadonlyArray<SegmentedOption<T>>;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  size?: 'sm' | 'md';
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  className,
  size = 'md',
}: SegmentedProps<T>) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('inline-flex rounded-xl border border-line bg-panel2 p-1', className)}
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={cn(
              'flex-1 rounded-lg px-3 font-semibold whitespace-nowrap transition',
              size === 'sm' ? 'h-8 text-xs' : 'h-9 text-sm',
              active ? 'bg-panel text-ink shadow-sm ring-1 ring-line' : 'text-muted hover:text-ink',
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Toggle - switch on/off
// ---------------------------------------------------------------------------

interface ToggleProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
}

export function Toggle({ checked, onChange, label, description }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 py-2 text-left"
    >
      <span className="min-w-0">
        <span className="block text-sm font-medium text-ink">{label}</span>
        {description && <span className="mt-0.5 block text-xs leading-snug text-muted">{description}</span>}
      </span>
      <span
        className={cn(
          'relative h-6 w-11 shrink-0 rounded-full transition-colors',
          checked ? 'bg-accent' : 'bg-line',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all dark:bg-[#04201d]',
            checked ? 'left-[1.375rem] dark:bg-[#04201d]' : 'left-0.5 dark:bg-panel',
          )}
        />
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------
// Dialog - modal terpusat dengan overlay gelap
// ---------------------------------------------------------------------------

interface DialogProps {
  title: string;
  children: ReactNode;
  onClose?: () => void;
  className?: string;
}

export function Dialog({ title, children, onClose, className }: DialogProps) {
  return (
    <div
      className="animate-fade fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 backdrop-blur-sm sm:items-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose?.();
      }}
    >
      <div
        className={cn(
          'animate-slide-up max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl border border-line bg-panel p-5 shadow-2xl sm:max-w-md sm:rounded-3xl sm:p-6',
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
