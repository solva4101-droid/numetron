import { HomeIcon, HistoryIcon, SettingsIcon } from './icons';
import { cn } from '../lib/cn';

export type NavTab = 'home' | 'history' | 'settings';

interface BottomNavProps {
  active: NavTab;
  onChange: (tab: NavTab) => void;
}

const items: { id: NavTab; label: string; Icon: typeof HomeIcon }[] = [
  { id: 'home', label: 'Beranda', Icon: HomeIcon },
  { id: 'history', label: 'Riwayat', Icon: HistoryIcon },
  { id: 'settings', label: 'Pengaturan', Icon: SettingsIcon },
];

export default function BottomNav({ active, onChange }: BottomNavProps) {
  return (
    <nav className="safe-bottom fixed inset-x-0 bottom-0 z-30 border-t border-line/60 bg-panel/95 backdrop-blur">
      <div className="mx-auto grid max-w-lg grid-cols-3 px-2 pt-2 pb-1">
        {items.map(({ id, label, Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onChange(id)}
              className={cn(
                'flex flex-col items-center gap-1 rounded-xl px-3 py-2 text-[11px] font-semibold transition',
                isActive ? 'text-accent' : 'text-muted hover:text-ink',
              )}
            >
              <Icon size={20} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
