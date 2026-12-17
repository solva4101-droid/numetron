import { useEffect, useState } from 'react';

interface CountdownOverlayProps {
  totalQuestions: number;
  /** Dipanggil sekali setelah hitungan 3-2-1 (dan "GO") selesai. */
  onComplete: () => void;
}

const STEP_MS = 800;
const GO_MS = 420;

/** Layar persiapan 3 - 2 - 1 sebelum soal pertama muncul (agar waktu soal #1 tidak bias). */
export function CountdownOverlay({ totalQuestions, onComplete }: CountdownOverlayProps) {
  const [count, setCount] = useState(3);

  useEffect(() => {
    const timer = window.setTimeout(
      () => {
        if (count > 0) setCount((c) => c - 1);
        else onComplete();
      },
      count > 0 ? STEP_MS : GO_MS,
    );
    return () => window.clearTimeout(timer);
  }, [count, onComplete]);

  return (
    <div className="safe-top safe-bottom flex flex-1 flex-col items-center justify-center px-6 text-center">
      <p className="field-label">Bersiap</p>
      <h2 className="mt-2 text-2xl font-bold tracking-tight text-ink">
        {totalQuestions} soal · fokus mulai sekarang
      </h2>

      <div className="relative mt-10 grid h-44 w-44 place-items-center rounded-full border border-line bg-panel shadow-sm sm:h-52 sm:w-52">
        <div className="absolute inset-[-10px] rounded-full border-2 border-accent-soft" aria-hidden="true" />
        <span
          key={count}
          className="animate-count tnum text-7xl font-extrabold tracking-tight text-accent sm:text-8xl"
          aria-live="assertive"
          aria-label={count > 0 ? `Hitung mundur ${count}` : 'Mulai'}
        >
          {count > 0 ? count : 'GO'}
        </span>
      </div>

      <p className="mt-10 max-w-xs text-sm leading-relaxed text-muted">
        Soal pertama muncul setelah hitungan selesai. Tidak ada auto-submit - tekan{' '}
        <span className="font-semibold text-ink">OK</span> untuk mengunci jawaban.
      </p>
    </div>
  );
}
