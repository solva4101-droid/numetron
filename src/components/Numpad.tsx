import { cn } from '../lib/cn';
import { tapHaptic } from '../lib/native';
import { BackspaceIcon } from './icons';

export interface NumpadProps {
  allowNegative: boolean;
  negativeActive?: boolean;
  canSubmit: boolean;
  disabled?: boolean;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onToggleSign: () => void;
  onSubmit: () => void;
}

const DIGIT_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3'] as const;

const KEY_CLASS =
  'tnum flex h-14 min-h-12 items-center justify-center rounded-2xl border border-line bg-panel text-2xl font-semibold text-ink shadow-[0_1px_0_rgba(0,0,0,0.05)] transition select-none active:scale-[0.97] active:bg-panel2 disabled:opacity-45 sm:h-16';

/** Numpad kalkulator thumb-friendly: 0-9, C, ⌫, opsional −, dan OK lebar. */
export function Numpad({
  allowNegative,
  negativeActive = false,
  canSubmit,
  disabled = false,
  onDigit,
  onBackspace,
  onClear,
  onToggleSign,
  onSubmit,
}: NumpadProps) {
  // Getaran ringan hanya dipicu oleh sentuhan tombol on-screen (bukan keyboard fisik).
  const tap = (action: () => void) => () => {
    void tapHaptic('light');
    action();
  };

  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-2.5" role="group" aria-label="Numpad jawaban">
      {DIGIT_KEYS.map((d) => (
        <button
          key={d}
          type="button"
          disabled={disabled}
          onClick={tap(() => onDigit(d))}
          className={KEY_CLASS}
          aria-label={`Angka ${d}`}
        >
          {d}
        </button>
      ))}

      <button
        type="button"
        disabled={disabled}
        onClick={tap(onClear)}
        className={cn(KEY_CLASS, 'text-base font-bold tracking-wide text-bad')}
        aria-label="Hapus semua (Clear)"
      >
        C
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={tap(() => onDigit('0'))}
        className={KEY_CLASS}
        aria-label="Angka 0"
      >
        0
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={tap(onBackspace)}
        className={KEY_CLASS}
        aria-label="Hapus satu digit (Backspace)"
      >
        <BackspaceIcon size={26} />
      </button>

      {allowNegative && (
        <button
          type="button"
          disabled={disabled}
          onClick={tap(onToggleSign)}
          aria-pressed={negativeActive}
          aria-label="Ubah tanda negatif"
          className={cn(
            KEY_CLASS,
            'col-span-1 text-3xl font-bold',
            negativeActive && 'border-accent bg-accent-soft text-accent-strong',
          )}
        >
          −
        </button>
      )}
      <button
        type="button"
        disabled={disabled || !canSubmit}
        onClick={tap(onSubmit)}
        className={cn(
          'flex h-14 items-center justify-center rounded-2xl bg-accent text-lg font-extrabold tracking-[0.12em] text-accent-ink transition select-none active:scale-[0.98] active:bg-accent-strong disabled:opacity-40 sm:h-16',
          allowNegative ? 'col-span-2' : 'col-span-3',
        )}
        aria-label="Kunci jawaban (OK)"
      >
        OK
      </button>
    </div>
  );
}
