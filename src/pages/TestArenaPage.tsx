import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import type { AppSettings, AttemptDraft, GeneratedQuestion, SessionConfig, SessionRun } from '../types';
import { formatQuestion, generateDrillQuestions, generateQuestion, generateSession } from '../engine/questionGenerator';
import { needsMinusButton } from '../engine/config';
import { formatClock } from '../lib/format';
import { cn } from '../lib/cn';
import { Numpad } from '../components/Numpad';
import { CountdownOverlay } from '../components/CountdownOverlay';
import { PauseOverlay, type PauseReason } from '../components/PauseOverlay';
import { ClockIcon, FlameIcon, LockIcon, PauseIcon, XIcon } from '../components/icons';
import { playCorrect, playFanfare, playTap, playTick, playWrong } from '../lib/sound';
import { DEFAULT_ARENA_LAYOUT } from '../types';

type Phase = 'countdown' | 'running' | 'paused' | 'finished';

const MAX_INPUT_DIGITS = 6;
const FLASH_MS = 160;
const EXTEND_BATCH = 30;

interface TestArenaPageProps {
  config: SessionConfig;
  appSettings?: AppSettings | null;
  onFinish: (run: SessionRun) => void;
  onExit: () => void;
}

export default function TestArenaPage({ config, appSettings, onFinish, onExit }: TestArenaPageProps) {
  const isTimeMode = (config.gameMode ?? 'questions') === 'time';
  const durationMs = Math.max(10, config.durationSeconds ?? 60) * 1000;
  const layout =
    (appSettings?.arenaLayouts?.[appSettings?.arenaLayoutSlot ?? 1] ?? DEFAULT_ARENA_LAYOUT) as {
      submitPosition: 'top' | 'bottom';
      keypadSize: 'normal' | 'big' | 'xl';
    };

  const [questions, setQuestions] = useState<GeneratedQuestion[]>(() =>
    config.isWeaknessDrill && config.targetTags && config.targetTags.length > 0
      ? generateDrillQuestions(config, config.targetTags)
      : generateSession(config),
  );
  const questionsRef = useRef<GeneratedQuestion[]>(questions);
  useEffect(() => {
    questionsRef.current = questions;
  }, [questions]);

  const [phase, setPhase] = useState<Phase>('countdown');
  const phaseRef = useRef<Phase>('countdown');
  const [pauseReason, setPauseReason] = useState<PauseReason>('manual');
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  const [input, setInput] = useState('');
  const inputRef = useRef('');
  const [flash, setFlash] = useState<'good' | 'bad' | null>(null);
  const lockedRef = useRef(false);
  const [elapsed, setElapsed] = useState(0);
  const [combo, setCombo] = useState(0);
  const comboRef = useRef(0);
  const [correctCount, setCorrectCount] = useState(0);
  const lastTickSecondRef = useRef<number>(-1);

  const attemptsRef = useRef<AttemptDraft[]>([]);
  const questionStartRef = useRef(0);
  const firstDigitAtRef = useRef<number | null>(null);
  const backspaceRef = useRef(0);
  const pausedAtRef = useRef(0);
  const elapsedAccumRef = useRef(0);
  const runStartRef = useRef(0);
  const startedAtRef = useRef(0);
  const finishedRef = useRef(false);
  const flashTimerRef = useRef<number | null>(null);

  const allowNegative = needsMinusButton(config);

  const changePhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const setInputBoth = useCallback((value: string) => {
    inputRef.current = value;
    setInput(value);
  }, []);

  const resetInput = useCallback(() => {
    inputRef.current = '';
    setInput('');
    firstDigitAtRef.current = null;
    backspaceRef.current = 0;
  }, []);

  const handleCountdownDone = useCallback(() => {
    if (phaseRef.current !== 'countdown') return;
    const now = performance.now();
    questionStartRef.current = now;
    runStartRef.current = now;
    startedAtRef.current = Date.now();
    elapsedAccumRef.current = 0;
    setElapsed(0);
    changePhase('running');
  }, [changePhase]);

  const finishSession = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    const now = performance.now();
    const elapsedTotal =
      elapsedAccumRef.current + (phaseRef.current === 'running' ? now - runStartRef.current : 0);
    const capped = isTimeMode ? Math.min(elapsedTotal, durationMs) : elapsedTotal;
    changePhase('finished');
    playFanfare();
    const run: SessionRun = {
      config,
      attempts: attemptsRef.current.slice(),
      totalTimeMs: Math.max(0, Math.round(capped)),
      startedAt: startedAtRef.current || Date.now(),
      finishedAt: Date.now(),
    };
    onFinish(run);
  }, [changePhase, config, durationMs, isTimeMode, onFinish]);

  const extendQuestionsIfNeeded = useCallback(
    (nextIndex: number) => {
      if (!isTimeMode) return;
      const q = questionsRef.current;
      if (nextIndex < q.length - 5) return;
      const extra: GeneratedQuestion[] = [];
      const recent = new Set(q.slice(-30).map((x) => x.signature));
      let guard = 0;
      while (extra.length < EXTEND_BATCH && guard < EXTEND_BATCH * 20) {
        guard++;
        const cand = generateQuestion(config);
        if (recent.has(cand.signature)) continue;
        recent.add(cand.signature);
        extra.push(cand);
      }
      if (extra.length > 0) {
        const merged = [...q, ...extra];
        questionsRef.current = merged;
        setQuestions(merged);
      }
    },
    [config, isTimeMode],
  );

  const advance = useCallback(() => {
    lockedRef.current = false;
    flashTimerRef.current = null;
    const next = indexRef.current + 1;
    resetInput();
    extendQuestionsIfNeeded(next);
    const total = questionsRef.current.length;
    if (!isTimeMode && next >= total) {
      finishSession();
      return;
    }
    if (next >= total) {
      finishSession();
      return;
    }
    indexRef.current = next;
    setIndex(next);
    setFlash(null);
    if (phaseRef.current === 'running') {
      questionStartRef.current = performance.now();
    } else {
      questionStartRef.current = 0;
    }
  }, [extendQuestionsIfNeeded, finishSession, isTimeMode, resetInput]);

  const submit = useCallback(() => {
    if (phaseRef.current !== 'running' || lockedRef.current) return;
    const raw = inputRef.current;
    if (raw === '' || raw === '-') return;
    const value = Number(raw);
    if (!Number.isFinite(value)) return;

    const q = questionsRef.current[indexRef.current];
    if (!q) return;
    const now = performance.now();
    const start = questionStartRef.current || now;
    const first = firstDigitAtRef.current;
    const totalMs = Math.max(0, now - start);
    const thinking = first !== null ? Math.max(0, first - start) : totalMs;
    const typing = first !== null ? Math.max(0, now - first) : 0;
    const isCorrect = value === q.answer;

    const attempt: AttemptDraft = {
      questionText: q.text,
      correctAnswer: q.answer,
      userAnswer: value,
      isCorrect,
      thinkingTimeMs: Math.round(thinking),
      typingTimeMs: Math.round(typing),
      totalTimeMs: Math.round(totalMs),
      backspaceCount: backspaceRef.current,
      tags: q.tags,
    };
    attemptsRef.current.push(attempt);

    if (isCorrect) {
      const nextCombo = comboRef.current + 1;
      comboRef.current = nextCombo;
      setCombo(nextCombo);
      setCorrectCount((c) => c + 1);
      playCorrect(nextCombo);
    } else {
      comboRef.current = 0;
      setCombo(0);
      playWrong();
    }

    if (config.feedbackMode === 'instant') {
      lockedRef.current = true;
      setFlash(isCorrect ? 'good' : 'bad');
      flashTimerRef.current = window.setTimeout(() => {
        advance();
      }, FLASH_MS);
    } else {
      advance();
    }
  }, [advance, config.feedbackMode]);

  const pause = useCallback(
    (reason: PauseReason) => {
      if (phaseRef.current !== 'running') return;
      const now = performance.now();
      elapsedAccumRef.current += now - runStartRef.current;
      pausedAtRef.current = now;
      setElapsed(elapsedAccumRef.current);
      setPauseReason(reason);
      changePhase('paused');
    },
    [changePhase],
  );

  const resume = useCallback(() => {
    if (phaseRef.current !== 'paused') return;
    const now = performance.now();
    const shift = now - pausedAtRef.current;
    if (questionStartRef.current > 0) {
      questionStartRef.current += shift;
      if (firstDigitAtRef.current !== null) firstDigitAtRef.current += shift;
    } else {
      questionStartRef.current = now;
    }
    runStartRef.current = now;
    changePhase('running');
  }, [changePhase]);

  const pressDigit = useCallback(
    (d: string) => {
      if (phaseRef.current !== 'running' || lockedRef.current) return;
      const cur = inputRef.current;
      const digits = cur.startsWith('-') ? cur.slice(1) : cur;
      if (digits.length >= MAX_INPUT_DIGITS) return;
      let next: string;
      if (cur === '0') next = d;
      else if (cur === '-0') next = '-' + d;
      else next = cur + d;
      setInputBoth(next);
      if (firstDigitAtRef.current === null) firstDigitAtRef.current = performance.now();
      playTap();
    },
    [setInputBoth],
  );

  const backspace = useCallback(() => {
    if (phaseRef.current !== 'running' || lockedRef.current) return;
    const cur = inputRef.current;
    if (cur === '') return;
    setInputBoth(cur.slice(0, -1));
    backspaceRef.current += 1;
    playTap();
  }, [setInputBoth]);

  const clearInput = useCallback(() => {
    if (phaseRef.current !== 'running' || lockedRef.current) return;
    if (inputRef.current === '') return;
    setInputBoth('');
    backspaceRef.current += 1;
    playTap();
  }, [setInputBoth]);

  const toggleSign = useCallback(() => {
    if (phaseRef.current !== 'running' || lockedRef.current) return;
    if (!allowNegative) return;
    const cur = inputRef.current;
    setInputBoth(cur.startsWith('-') ? cur.slice(1) : '-' + cur);
    playTap();
  }, [allowNegative, setInputBoth]);

  useEffect(() => {
    if (phase !== 'running') return;
    const id = window.setInterval(() => {
      const nowElapsed = elapsedAccumRef.current + (performance.now() - runStartRef.current);
      setElapsed(nowElapsed);
      if (isTimeMode) {
        const remaining = Math.max(0, durationMs - nowElapsed);
        const sec = Math.ceil(remaining / 1000);
        if (remaining <= 0) {
          window.clearInterval(id);
          finishSession();
          return;
        }
        if (sec <= 10 && sec > 0 && lastTickSecondRef.current !== sec) {
          lastTickSecondRef.current = sec;
          playTick();
        }
      }
    }, 100);
    return () => window.clearInterval(id);
  }, [phase, isTimeMode, durationMs, finishSession]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const current = phaseRef.current;
      if (current === 'countdown' || current === 'finished') return;
      if (e.key === 'Escape') {
        if (current === 'paused') {
          e.preventDefault();
          resume();
        } else {
          e.preventDefault();
          clearInput();
        }
        return;
      }
      if (current !== 'running') return;
      if (e.key.length === 1 && e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        pressDigit(e.key);
        return;
      }
      if (e.key === '-') {
        e.preventDefault();
        toggleSign();
        return;
      }
      if (e.key === 'Backspace') {
        e.preventDefault();
        backspace();
        return;
      }
      if (e.key === 'Delete') {
        e.preventDefault();
        clearInput();
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        submit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') pause('auto');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [pause]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: PluginListenerHandle | null = null;
    void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) pause('auto');
    })
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (handle) void handle.remove().catch(() => {});
    };
  }, [pause]);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let disposed = false;
    let handle: PluginListenerHandle | null = null;
    void CapacitorApp.addListener('backButton', () => {
      if (phaseRef.current === 'running') pause('back');
      else if (phaseRef.current === 'paused') resume();
    })
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (handle) void handle.remove().catch(() => {});
    };
  }, [pause, resume]);

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return;
    try {
      window.history.pushState({ numetronArena: true }, '');
    } catch {
      /* ignore */
    }
    const onPopState = () => {
      if (phaseRef.current === 'finished') return;
      try {
        window.history.pushState({ numetronArena: true }, '');
      } catch {
        /* ignore */
      }
      if (phaseRef.current === 'running') pause('back');
      else if (phaseRef.current === 'paused') resume();
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [pause, resume]);

  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (phaseRef.current === 'running' || phaseRef.current === 'paused') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  useEffect(
    () => () => {
      if (flashTimerRef.current !== null) window.clearTimeout(flashTimerRef.current);
    },
    [],
  );

  const paused = phase === 'paused';
  const showCountdown = phase === 'countdown';
  const total = questions.length;
  const current = questions[Math.min(index, total - 1)];
  const locked = phase !== 'running' || flash !== null;
  const isNegative = input.startsWith('-');
  const remainingMs = isTimeMode ? Math.max(0, durationMs - elapsed) : 0;
  const remainingSec = Math.ceil(remainingMs / 1000);
  const progressPct = isTimeMode
    ? (remainingMs / durationMs) * 100
    : total > 0
      ? (Math.min(index, total) / total) * 100
      : 0;
  const timerDanger = isTimeMode && remainingSec <= 10 && phase === 'running';

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden bg-app text-ink">
      {showCountdown ? (
        <CountdownOverlay totalQuestions={isTimeMode ? Math.max(1, Math.round(durationMs / 1000)) : total} subtitle={isTimeMode ? `Mode waktu ${Math.round(durationMs / 60000)} menit - fokus mulai sekarang` : undefined} onComplete={handleCountdownDone} />
      ) : (
        <>
          <header className="safe-top mx-auto w-full max-w-md px-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => pause('back')}
                  aria-label="Jeda atau keluar dari latihan"
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-line bg-panel text-muted transition active:scale-95 hover:text-ink"
                >
                  <XIcon size={18} />
                </button>
                <div className="min-w-0">
                  {isTimeMode ? (
                    <>
                      <p className="text-sm leading-tight font-bold tracking-tight text-ink">
                        <span className="tnum text-accent-strong">{correctCount}</span>{' '}
                        <span className="font-medium text-muted">Benar</span>
                      </p>
                      <p className="max-w-[9rem] truncate text-[11px] leading-tight text-muted sm:max-w-[12rem]">
                        {config.label}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm leading-tight font-bold tracking-tight text-ink">
                        Soal <span className="tnum text-accent-strong">{Math.min(index + 1, total)}</span>{' '}
                        <span className="tnum font-medium text-muted">/ {total}</span>
                      </p>
                      <p className="max-w-[9rem] truncate text-[11px] leading-tight text-muted sm:max-w-[12rem]">
                        {config.label}
                      </p>
                    </>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className={cn('tnum inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-sm font-semibold', timerDanger ? 'border-bad/40 bg-bad/10 text-bad animate-pulse' : 'border-line bg-panel text-ink')}>
                  <ClockIcon size={14} className={timerDanger ? 'text-bad' : 'text-muted'} />
                  {formatClock(isTimeMode ? remainingMs : elapsed)}
                </span>
                <button
                  type="button"
                  onClick={() => pause('manual')}
                  aria-label="Jeda"
                  disabled={paused}
                  className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-panel text-ink transition active:scale-95 disabled:opacity-40"
                >
                  <PauseIcon size={16} />
                </button>
              </div>
            </div>

            <div
              className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-line"
              role="progressbar"
              aria-label="Progres"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progressPct)}
            >
              <div
                className={cn('h-full rounded-full transition-[width] duration-200 ease-linear', timerDanger ? 'bg-bad' : 'bg-accent')}
                style={{ width: `${Math.max(0, Math.min(100, progressPct))}%` }}
              />
            </div>
          </header>

          <main className="mx-auto flex min-h-0 w-full max-w-md flex-1 flex-col items-center justify-center overflow-y-auto px-4 py-4">
            {paused ? (
              <div className="flex flex-col items-center gap-3 text-center text-muted">
                <div className="grid h-16 w-16 place-items-center rounded-2xl border border-line bg-panel">
                  <LockIcon size={28} />
                </div>
                <p className="text-sm">Soal disembunyikan</p>
              </div>
            ) : (
              <div key={index} className="animate-pop flex w-full flex-col items-center">
                {combo >= 2 && config.feedbackMode === 'instant' && (
                  <div className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-streak/15 px-3 py-1 text-xs font-bold text-streak">
                    <FlameIcon size={14} /> {combo}x Beruntun
                  </div>
                )}
                <p className="field-label">Hitung cepat</p>
                <div className="tnum mt-3 text-center text-[2.75rem] leading-none font-extrabold tracking-tight text-ink sm:text-6xl" aria-live="polite">
                  {formatQuestion(current?.text ?? '')} <span className="text-muted">=</span>
                </div>

                <div
                  className={cn(
                    'mt-7 min-w-[11.5rem] rounded-2xl border-2 bg-panel px-6 py-3.5 text-center shadow-sm transition-colors',
                    flash === 'good' && 'border-good',
                    flash === 'bad' && 'border-bad',
                    flash === null && 'border-line',
                  )}
                >
                  <p className="field-label">Jawabanmu</p>
                  <p className={cn('tnum mt-0.5 text-4xl leading-tight font-extrabold', input === '' ? 'text-muted/40' : 'text-ink')}>
                    {input === '' ? '-' : input}
                    {input !== '' && <span className="ml-0.5 inline-block h-7 w-0.5 animate-pulse bg-accent align-middle" aria-hidden="true" />}
                  </p>
                </div>

                <p className="mt-5 text-center text-xs leading-relaxed text-muted">
                  {config.feedbackMode === 'instant'
                    ? 'Jawaban langsung dicek saat kamu tekan OK.'
                    : 'Mode ujian, hasil dilihat di akhir sesi.'}
                </p>
              </div>
            )}
          </main>

          <footer className="mx-auto w-full max-w-md px-3 sm:px-4">
            <div className="safe-bottom">
              <Numpad
                allowNegative={allowNegative}
                negativeActive={isNegative}
                canSubmit={input !== '' && input !== '-'}
                disabled={locked || paused}
                keypadSize={layout.keypadSize}
                submitPosition={layout.submitPosition}
                onDigit={pressDigit}
                onBackspace={backspace}
                onClear={clearInput}
                onToggleSign={toggleSign}
                onSubmit={submit}
              />
            </div>
          </footer>
        </>
      )}

      {paused && <PauseOverlay reason={pauseReason} onResume={resume} onExit={onExit} />}

      {flash && (
        <div
          className={cn(
            'animate-fade pointer-events-none fixed inset-0 z-40',
            flash === 'good' ? 'bg-good/25' : 'bg-bad/25',
          )}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
