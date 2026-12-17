import { cn } from '../lib/cn';
import { BackspaceIcon } from './icons';
import type { ArenaKeypadSize, ArenaSubmitPosition } from '../types';

export interface NumpadProps {
  allowNegative: boolean;
  negativeActive?: boolean;
  canSubmit: boolean;
  disabled?: boolean;
  keypadSize?: ArenaKeypadSize;
  submitPosition?: ArenaSubmitPosition;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onToggleSign: () => void;
  onSubmit: () => void;
}

const DIGIT_KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3'] as const;

export function Numpad({
  allowNegative,
  negativeActive = false,
  canSubmit,
  disabled = false,
  keypadSize = 'big',
  submitPosition = 'bottom',
  onDigit,
  onBackspace,
  onClear,
  onToggleSign,
  onSubmit,
}: NumpadProps) {
  const tap = (action: () => void) => () => {
    action();
  };

  const keySize =
    keypadSize === 'xl'
      ? 'h-16 text-3xl sm:h-[4.5rem]'
      : keypadSize === 'normal'
        ? 'h-12 text-xl sm:h-14'
        : 'h-14 text-2xl sm:h-16';

  const keyClass = cn(
    'tnum flex min-h-12 items-center justify-center rounded-2xl border border-line bg-panel font-semibold text-ink shadow-[0_1px_0_rgba(0,0,0,0.05)] transition select-none active:scale-[0.97] active:bg-panel2 disabled:opacity-45',
    keySize,
  );

  const submitClass = cn(
    'flex items-center justify-center rounded-2xl bg-accent px-3 text-base font-extrabold tracking-[0.06em] text-accent-ink transition select-none active:scale-[0.98] active:bg-accent-strong disabled:opacity-40 sm:text-lg',
    keySize,
    allowNegative ? 'col-span-2' : 'col-span-3',
  );

  const submitButton = (
    <button
      type="button"
      disabled={disabled || !canSubmit}
      onClick={tap(onSubmit)}
      className={submitClass}
      aria-label="Kunci jawaban (OK)"
    >
      {submitPosition === 'top' ? 'Lanjut / OK ->' : 'OK'}
    </button>
  );

  return (
    <div className="grid grid-cols-3 gap-2 sm:gap-2.5" role="group" aria-label="Numpad jawaban">
      {submitPosition === 'top' && submitButton}

      {DIGIT_KEYS.map((d) => (
        <button
          key={d}
          type="button"
          disabled={disabled}
          onClick={tap(() => onDigit(d))}
          className={keyClass}
          aria-label={`Angka ${d}`}
        >
          {d}
        </button>
      ))}

      <button
        type="button"
        disabled={disabled}
        onClick={tap(onClear)}
        className={cn(keyClass, 'text-base font-bold tracking-wide text-bad')}
        aria-label="Hapus semua"
      >
        C
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={tap(() => onDigit('0'))}
        className={keyClass}
        aria-label="Angka 0"
      >
        0
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={tap(onBackspace)}
        className={keyClass}
        aria-label="Hapus satu digit"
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
            keyClass,
            submitPosition === 'top' ? 'col-span-3' : 'col-span-1',
            'text-3xl font-bold',
            negativeActive && 'border-accent bg-accent-soft text-accent-strong',
          )}
        >
          -
        </button>
      )}
      {submitPosition === 'bottom' && submitButton}
    </div>
  );
}
