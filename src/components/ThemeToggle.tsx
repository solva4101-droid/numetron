import { useTheme } from '../theme';
import { cn } from '../lib/cn';
import type { ThemePreference } from '../types';
import { MonitorIcon, MoonIcon, SunIcon } from './icons';

const OPTIONS: Array<{ value: ThemePreference; label: string; Icon: typeof SunIcon }> = [
  { value: 'system', label: 'Ikuti sistem', Icon: MonitorIcon },
  { value: 'light', label: 'Mode terang', Icon: SunIcon },
  { value: 'dark', label: 'Mode gelap', Icon: MoonIcon },
];

/** Kontrol segmented tema: System / Light / Dark. */
export function ThemeToggle({ className }: { className?: string }) {
  const { preference, setPreference } = useTheme();
  return (
    <div
      role="group"
      aria-label="Tema tampilan"
      className={cn('inline-flex items-center gap-0.5 rounded-xl border border-line bg-panel p-1', className)}
    >
      {OPTIONS.map(({ value, label, Icon }) => {
        const active = preference === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setPreference(value)}
            aria-pressed={active}
            aria-label={label}
            title={label}
            className={cn(
              'grid h-8 w-8 place-items-center rounded-lg transition',
              active ? 'bg-accent-soft text-accent-strong' : 'text-muted hover:text-ink',
            )}
          >
            <Icon size={16} />
          </button>
        );
      })}
    </div>
  );
}
