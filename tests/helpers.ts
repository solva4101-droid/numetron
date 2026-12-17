import type {
  AttemptDraft,
  PersonalBest,
  SessionAnalysis,
  SessionConfig,
  SessionRecord,
  SessionRun,
  WeaknessTagStats,
} from '../src/types';
import { PRESETS, buildPresetConfig, makeConfig } from '../src/engine/config';
import { generateSession } from '../src/engine/questionGenerator';
import { mulberry32 } from '../src/engine/rng';
import { analyzeSession, mergeStatLists } from '../src/engine/weaknessAnalyzer';
import { checkPersonalBest, makeSessionId } from '../src/engine/statsCalculator';

/** Konfigurasi "Perkalian Dasar" dengan jumlah soal tertentu. */
export function mulConfig(total = 5): SessionConfig {
  const preset = PRESETS.find((p) => p.id === 'mul-basic') ?? PRESETS[0];
  return makeConfig({ ...buildPresetConfig(preset), totalQuestions: total, gameMode: 'questions' });
}

export interface RunOptions {
  count?: number;
  baseThinkingMs?: number;
  typingMs?: number;
  /** Setiap soal ke-N salah (0 = semua benar). */
  wrongEvery?: number;
  finishedAt?: number;
  seed?: number;
}

/** Membentuk SessionRun sintetis yang valid dari generator perkalian dasar. */
export function buildRun(opts: RunOptions = {}): SessionRun {
  const count = opts.count ?? 5;
  const cfg = mulConfig(count);
  const questions = generateSession(cfg, mulberry32(opts.seed ?? 42), count);
  const baseThink = opts.baseThinkingMs ?? 1000;
  const typing = opts.typingMs ?? 400;
  const wrongEvery = opts.wrongEvery ?? 0;
  const finishedAt = opts.finishedAt ?? 1_700_000_100_000;
  const attempts: AttemptDraft[] = questions.map((q, i) => {
    const thinking = baseThink + i * 50;
    const isCorrect = wrongEvery <= 0 || (i + 1) % wrongEvery !== 0;
    return {
      questionText: q.text,
      correctAnswer: q.answer,
      userAnswer: isCorrect ? q.answer : q.answer + 1,
      isCorrect,
      thinkingTimeMs: thinking,
      typingTimeMs: typing,
      totalTimeMs: thinking + typing,
      backspaceCount: 0,
      tags: q.tags,
    };
  });
  const totalTimeMs = attempts.reduce((sum, a) => sum + a.totalTimeMs, 0);
  return { config: cfg, attempts, totalTimeMs, startedAt: finishedAt - totalTimeMs, finishedAt };
}

export interface SimState {
  tagStats: WeaknessTagStats[];
  bests: Record<string, PersonalBest>;
}

export interface SimResult {
  analysis: SessionAnalysis;
  pb: ReturnType<typeof checkPersonalBest>;
  id: string;
  nextState: SimState;
}

/** Mensimulasikan alur App: analyzeSession → checkPersonalBest → update state di memori. */
export function simulateAnalysis(run: SessionRun, state: SimState, now = run.finishedAt): SimResult {
  const analysis = analyzeSession(run, state.tagStats, now);
  const id = makeSessionId(now, () => 0.123456);
  const pb = checkPersonalBest(
    { accuracy: analysis.metrics.accuracy, medianTimeMs: analysis.metrics.medianTimeMs },
    state.bests[run.config.configHash] ?? null,
    run.config.configHash,
    { sessionId: id, achievedAt: now },
  );
  const nextState: SimState = {
    tagStats:
      analysis.updatedTagStats.length > 0
        ? mergeStatLists(state.tagStats, analysis.updatedTagStats)
        : state.tagStats,
    bests: pb.isPersonalBest ? { ...state.bests, [run.config.configHash]: pb.best } : state.bests,
  };
  return { analysis, pb, id, nextState };
}

/** Rekaman sesi sintetis untuk menguji rollup tanpa menjalankan generator. */
export function syntheticRecord(i: number, overrides: Partial<SessionRecord> = {}): SessionRecord {
  const timestamp = 1_000_000 + i * 1000;
  return {
    id: `s_syn_${String(i).padStart(4, '0')}`,
    configHash: 'csynthetic1',
    config: mulConfig(20),
    timestamp,
    accuracy: 0.8,
    correctCount: 16,
    totalQuestions: 20,
    medianTimeMs: 1800,
    avgTimeMs: 2000,
    medianThinkingMs: 1000,
    totalTimeMs: 40_000,
    isPersonalBest: false,
    attempts: [
      {
        questionText: '7 × 8',
        correctAnswer: 56,
        userAnswer: 56,
        isCorrect: true,
        thinkingTimeMs: 900,
        typingTimeMs: 500,
        totalTimeMs: 1400,
        backspaceCount: 0,
        isOutlier: false,
        tags: ['op:mul', 'factor:7', 'factor:8', 'digits:1x1', 'ans:2d'],
      },
    ],
    ...overrides,
  };
}
