import { LockIcon, PauseIcon } from './icons';

export type PauseReason = 'manual' | 'auto' | 'back';

interface PauseOverlayProps {
  reason: PauseReason;
  onResume: () => void;
  onExit: () => void;
}

const COPY: Record<PauseReason, { title: string; body: string }> = {
  manual: {
    title: 'Tes Dijeda',
    body: 'Timer dihentikan dan teks soal disembunyikan. Lanjutkan saat kamu sudah siap.',
  },
  auto: {
    title: 'Dijeda Otomatis',
    body: 'Aplikasi sempat tidak aktif di layar. Timer dihentikan sementara agar pengukuran tetap adil.',
  },
  back: {
    title: 'Jeda atau Keluar?',
    body: 'Progres sesi ini masih aman selama kamu berada di sini. Pilih lanjut atau keluar dari tes.',
  },
};

/** Overlayanti-cheat saat tes dijeda: menutup teks soal dan menawarkan lanjut / keluar. */
export function PauseOverlay({ reason, onResume, onExit }: PauseOverlayProps) {
  const copy = COPY[reason];
  return (
    <div
      className="animate-fade absolute inset-0 z-30 flex items-center justify-center bg-app/85 p-5 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={copy.title}
    >
      <div className="animate-pop w-full max-w-sm rounded-3xl border border-line bg-panel p-6 shadow-2xl">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-accent-soft text-accent-strong">
          {reason === 'back' ? <PauseIcon size={26} /> : <LockIcon size={26} />}
        </div>
        <h2 className="mt-5 text-center text-xl font-bold tracking-tight text-ink">{copy.title}</h2>
        <p className="mt-2 text-center text-sm leading-relaxed text-muted">{copy.body}</p>

        <button type="button" onClick={onResume} className="btn-primary mt-6 w-full" autoFocus>
          Lanjutkan Tes
        </button>
        <button type="button" onClick={onExit} className="btn-ghost mt-2 w-full text-bad hover:text-bad">
          Keluar dari Tes
        </button>
        <p className="mt-3 text-center text-[11px] leading-relaxed text-muted">
          Timer berhenti selama jeda. Keluar akan membuang progres sesi ini.
        </p>
      </div>
    </div>
  );
}
