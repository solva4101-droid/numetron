import { useCallback, useEffect, useRef, useState } from 'react';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';
import type {
  HistorySnapshot,
  PersonalBest,
  PersonalBestCheck,
  SessionAnalysis,
  SessionConfig,
  SessionRecord,
  SessionRun,
  WeaknessTagStats,
} from './types';
import { BASE_CONFIG, PRESETS, buildPresetConfig, makeConfig } from './engine/config';
import {
  analyzeSession,
  mergeStatLists,
  tagSupportedByConfig,
} from './engine/weaknessAnalyzer';
import { checkPersonalBest, makeSessionId } from './engine/statsCalculator';
import { describeTags } from './lib/tags';
import { setHapticsAllowed } from './lib/native';
import { getSettings, loadSnapshot, saveSessionResult, renameSession, deleteSession, deleteSessions } from './db/repo';
import { getDb } from './db/db';
import { ThemeProvider } from './theme';
import { UpdateProvider } from './update/UpdateProvider';
import { useUpdater } from './update/updateContext';
import { LogoGlyph } from './components/icons';
import BottomNav, { type NavTab } from './components/BottomNav';
import { setSoundEnabled } from './lib/sound';
import HomePage from './pages/HomePage';
import SetupPage from './pages/SetupPage';
import TestArenaPage from './pages/TestArenaPage';
import ResultPage from './pages/ResultPage';
import HistoryPage from './pages/HistoryPage';
import HistoryDetailPage from './pages/HistoryDetailPage';
import SettingsPage from './pages/SettingsPage';

type Screen = 'home' | 'setup' | 'arena' | 'result' | 'history' | 'historyDetail' | 'settings';

interface ResultState {
  analysis: SessionAnalysis;
  pb: PersonalBestCheck;
}

const EMPTY_SNAPSHOT: HistorySnapshot = {
  sessions: [],
  tagStats: [],
  bests: {},
  mulCells: [],
};

/** Konfigurasi cadangan untuk drill global bila belum ada sesi dengan konfigurasi yang cocok. */
const FALLBACK_CONFIGS: SessionConfig[] = [
  ...PRESETS.map((p) => buildPresetConfig(p)),
  makeConfig({
    ...BASE_CONFIG,
    label: 'Kubik 1-12',
    operations: ['pow'],
    powBaseRange: { min: 1, max: 12 },
    powExpRange: { min: 3, max: 3 },
    totalQuestions: 20,
  }),
  makeConfig({
    ...BASE_CONFIG,
    label: 'Pangkat 2-10',
    operations: ['pow'],
    powBaseRange: { min: 2, max: 5 },
    powExpRange: { min: 2, max: 10 },
    totalQuestions: 20,
  }),
  makeConfig({
    ...BASE_CONFIG,
    label: 'Pengurangan',
    operations: ['sub'],
    totalQuestions: 20,
  }),
  makeConfig({
    ...BASE_CONFIG,
    label: 'Pembagian',
    operations: ['div'],
    totalQuestions: 20,
  }),
];

/** Memilih konfigurasi sumber drill dari sesi terbaru yang mendukung tag fokus. */
function resolveDrillSource(focusTags: string[], sessions: SessionRecord[]): SessionConfig | null {
  const candidates = sessions
    .filter((s) => !s.config.isWeaknessDrill)
    .slice()
    .sort((a, b) => b.timestamp - a.timestamp)
    .map((s) => s.config);

  const supportsAll = candidates.find((c) => focusTags.every((t) => tagSupportedByConfig(t, c)));
  if (supportsAll) return supportsAll;

  const first = focusTags[0];
  const supportsFirst = candidates.find((c) => tagSupportedByConfig(first, c));
  if (supportsFirst) return supportsFirst;

  return (
    FALLBACK_CONFIGS.find((c) => focusTags.some((t) => tagSupportedByConfig(t, c))) ?? null
  );
}

/**
 * Membangun konfigurasi sesi "Perkuat Bagian Ini":
 * configHash tetap sama dengan sumber (label/total/drill tidak memengaruhi hash)
 * agar tren tetap sebanding, dengan targetTags untuk generator 70/30.
 */
function createDrillConfig(
  source: SessionConfig,
  focusTags: string[],
  focusStats: WeaknessTagStats[],
  fallback: { accuracy: number; medianThinkingMs: number; sampleSize: number },
): SessionConfig | null {
  const supported = focusTags.filter((t) => tagSupportedByConfig(t, source));
  if (supported.length === 0) return null;

  const stats = focusStats.filter((s) => supported.includes(s.tag));
  const beforeAccuracy =
    stats.length > 0
      ? stats.reduce(
          (sum, s) => sum + (s.totalAttempts - s.wrongCount) / Math.max(1, s.totalAttempts),
          0,
        ) / stats.length
      : fallback.accuracy;
  const beforeThinking =
    stats.length > 0
      ? stats.reduce((sum, s) => sum + s.medianThinkingMs, 0) / stats.length
      : fallback.medianThinkingMs;
  const sampleSize =
    stats.length > 0
      ? Math.min(...stats.map((s) => s.totalAttempts))
      : fallback.sampleSize;

  const visible = supported.filter((t) => t !== 'multi:true' && !t.startsWith('multi:'));
  return makeConfig({
    ...source,
    label: `Perkuat: ${describeTags(visible.length > 0 ? visible : supported)}`,
    presetId: undefined,
    isWeaknessDrill: true,
    targetTags: supported.slice(),
    drill: {
      sourceConfigHash: source.configHash,
      sourceLabel: source.label,
      tags: supported.slice(),
      before: {
        accuracy: beforeAccuracy,
        medianThinkingMs: Math.round(beforeThinking),
        sampleSize,
      },
      createdAt: Date.now(),
    },
  });
}

export default function App() {
  return (
    <ThemeProvider>
      <UpdateProvider>
        <AppRouter />
      </UpdateProvider>
    </ThemeProvider>
  );
}

function AppRouter() {
  const [screen, setScreen] = useState<Screen>('home');
  const [config, setConfig] = useState<SessionConfig | null>(null);
  const [result, setResult] = useState<ResultState | null>(null);
  const [arenaKey, setArenaKey] = useState(0);
  const [snapshot, setSnapshot] = useState<HistorySnapshot>(EMPTY_SNAPSHOT);
  const [ready, setReady] = useState(false);
  const [appSettings, setAppSettings] = useState<import('./types').AppSettings | null>(null);
  const [detailSessionId, setDetailSessionId] = useState<string | null>(null);

  const { dialogOpen, closeDialog } = useUpdater();

  // Referensi sinkron untuk mesin diagnostik & Personal Best saat sesi selesai.
  const tagStatsRef = useRef<WeaknessTagStats[]>([]);
  const bestsRef = useRef<Record<string, PersonalBest>>({});

  const syncPreferences = useCallback(async () => {
    try {
      const s = await getSettings();
      setHapticsAllowed(s.hapticsEnabled);
      setSoundEnabled(s.soundEnabled ?? true);
      setAppSettings(s);
    } catch {
      /* pengaturan belum bisa dibaca, pakai default */
    }
  }, []);

  const refreshSnapshot = useCallback(async () => {
    try {
      const snap = await loadSnapshot(getDb());
      tagStatsRef.current = snap.tagStats;
      bestsRef.current = snap.bests;
      setSnapshot(snap);
    } catch (err) {
      console.warn('[numetron] gagal memuat data lokal', err);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await Promise.all([refreshSnapshot(), syncPreferences()]);
      if (alive) setReady(true);
    })();
    return () => {
      alive = false;
    };
  }, [refreshSnapshot, syncPreferences]);

  const handleStart = useCallback((next: SessionConfig) => {
    setConfig(next);
    setResult(null);
    setArenaKey((k) => k + 1);
    setScreen('arena');
  }, []);

  const handleFinish = useCallback((run: SessionRun) => {
    const now = Date.now();
    const analysis = analyzeSession(run, tagStatsRef.current, now);
    const sessionId = makeSessionId(now);

    // Perbarui ref secara optimistis agar sesi berikutnya langsung memakai profil terbaru,
    // walau penyimpanan IndexedDB gagal (mis. mode privat).
    tagStatsRef.current = mergeStatLists(tagStatsRef.current, analysis.updatedTagStats);

    const pb = checkPersonalBest(
      { accuracy: analysis.metrics.accuracy, medianTimeMs: analysis.metrics.medianTimeMs },
      bestsRef.current[run.config.configHash] ?? null,
      run.config.configHash,
      { sessionId, achievedAt: now },
    );
    if (pb.isPersonalBest) bestsRef.current[run.config.configHash] = pb.best;

    setResult({ analysis, pb });
    setScreen('result');

    // Simpan ke IndexedDB (record + tagStats + PB + heatmap + auto-rollup).
    void (async () => {
      try {
        const outcome = await saveSessionResult(
          { run, analysis, pb, id: sessionId, timestamp: now },
          getDb(),
        );
        tagStatsRef.current = outcome.snapshot.tagStats;
        bestsRef.current = outcome.snapshot.bests;
        setSnapshot(outcome.snapshot);
      } catch (err) {
        console.warn('[numetron] gagal menyimpan sesi ke IndexedDB (mode memori)', err);
      }
    })();
  }, []);

  const handleExit = useCallback(() => {
    setResult(null);
    setConfig(null);
    setScreen('home');
  }, []);

  const handleRetry = useCallback(() => {
    setArenaKey((k) => k + 1);
    setResult(null);
    setScreen('arena');
  }, []);

  const handleHome = useCallback(() => {
    setResult(null);
    setConfig(null);
    setScreen('home');
  }, []);

  /** "Perkuat Bagian Ini" dari halaman hasil: sumber = konfigurasi sesi barusan. */
  const handleDrill = useCallback(
    (focusTags: string[]) => {
      if (!result || focusTags.length === 0) return;
      const { analysis } = result;
      const drillConfig = createDrillConfig(
        analysis.run.config,
        focusTags,
        analysis.weakTags,
        {
          accuracy: analysis.metrics.accuracy,
          medianThinkingMs: analysis.metrics.medianThinkingMs,
          sampleSize: analysis.metrics.totalQuestions,
        },
      );
      if (!drillConfig) return;
      setConfig(drillConfig);
      setResult(null);
      setArenaKey((k) => k + 1);
      setScreen('arena');
    },
    [result],
  );

  /** "Latih Pola Terlemah" dari Dashboard/Beranda: pilih konfigurasi sumber dari riwayat. */
  const handleGlobalDrill = useCallback(
    (focusTags: string[]) => {
      const ranked = tagStatsRef.current.slice().sort((a, b) => b.weaknessScore - a.weaknessScore);
      const requested = focusTags.length > 0 ? focusTags : ranked.slice(0, 2).map((s) => s.tag);
      const tags = requested.length > 0 ? requested : ['op:mul'];

      let source = resolveDrillSource(tags, snapshot.sessions);
      if (!source) {
        source =
          snapshot.sessions.slice().sort((a, b) => b.timestamp - a.timestamp).find((s) => !s.config.isWeaknessDrill)?.config
          ?? FALLBACK_CONFIGS.find((c) => tags.some((t) => tagSupportedByConfig(t, c)))
          ?? FALLBACK_CONFIGS[0];
      }

      let drillConfig = createDrillConfig(source, tags, tagStatsRef.current, {
        accuracy: 0,
        medianThinkingMs: 0,
        sampleSize: 0,
      });

      // Fallback bertahap: coba tag satu per satu.
      if (!drillConfig) {
        for (const tag of tags) {
          const src = resolveDrillSource([tag], snapshot.sessions) ?? FALLBACK_CONFIGS.find((c) => tagSupportedByConfig(tag, c)) ?? source;
          drillConfig = createDrillConfig(src, [tag], tagStatsRef.current, { accuracy: 0, medianThinkingMs: 0, sampleSize: 0 });
          if (drillConfig) break;
        }
      }

      // Fallback terakhir: mulai latihan dari konfigurasi sumber/preset.
      const finalConfig = drillConfig ?? makeConfig({ ...source, isWeaknessDrill: true, targetTags: tags.slice(0, 1), presetId: undefined, label: source.label || 'Latihan Fokus' });
      setConfig(finalConfig);
      setResult(null);
      setArenaKey((k) => k + 1);
      setScreen('arena');
    },
    [snapshot.sessions],
  );

  const handleOpenHistory = useCallback(() => setScreen('history'), []);
  const handleOpenHistoryDetail = useCallback((id: string) => { setDetailSessionId(id); setScreen('historyDetail'); }, []);
  const handleBackHome = useCallback(() => setScreen('home'), []);

  const handleDataChanged = useCallback(async () => {
    await refreshSnapshot();
    await syncPreferences();
  }, [refreshSnapshot, syncPreferences]);

  const handleRenameSession = useCallback(async (id: string, name: string) => {
    try {
      await renameSession(id, name, getDb());
      await refreshSnapshot();
    } catch (err) {
      console.warn('[numetron] gagal mengganti nama sesi', err);
    }
  }, [refreshSnapshot]);

  const handleDeleteSession = useCallback(async (id: string) => {
    try {
      const snap = await deleteSession(id, getDb());
      tagStatsRef.current = snap.tagStats;
      bestsRef.current = snap.bests;
      setSnapshot(snap);
    } catch (err) {
      console.warn('[numetron] gagal menghapus sesi', err);
      await refreshSnapshot();
    }
  }, [refreshSnapshot]);

  const handleDeleteSessions = useCallback(async (ids: string[]) => {
    try {
      const snap = await deleteSessions(ids, getDb());
      tagStatsRef.current = snap.tagStats;
      bestsRef.current = snap.bests;
      setSnapshot(snap);
    } catch (err) {
      console.warn('[numetron] gagal menghapus sesi', err);
      await refreshSnapshot();
    }
  }, [refreshSnapshot]);

  // Handler tombol Back hardware Android untuk layar non-arena.
  useEffect(() => {
    if (!Capacitor.isNativePlatform() || screen === 'arena') return;
    let disposed = false;
    let handle: PluginListenerHandle | null = null;
    void CapacitorApp.addListener('backButton', () => {
      if (dialogOpen) {
        closeDialog();
        return;
      }
      if (screen === 'home') {
        void CapacitorApp.exitApp().catch(() => {});
      } else if (screen === 'result') {
        handleHome();
      } else if (screen === 'historyDetail') {
        setScreen('history');
      } else {
        setScreen('home');
      }
    })
      .then((h) => {
        if (disposed) void h.remove();
        else handle = h;
      })
      .catch((err) => console.warn('[numetron] gagal mendaftarkan backButton', err));
    return () => {
      disposed = true;
      if (handle) void handle.remove().catch(() => {});
    };
  }, [screen, handleHome, dialogOpen, closeDialog]);

  if (!ready) {
    return (
      <div className="grid min-h-dvh place-items-center bg-app text-muted">
        <div className="flex flex-col items-center gap-3">
          <div className="grid h-12 w-12 animate-pulse place-items-center rounded-2xl bg-accent text-accent-ink">
            <LogoGlyph className="h-7 w-7" />
          </div>
          <p className="text-xs font-semibold">Memuat data lokal...</p>
        </div>
      </div>
    );
  }

  if (screen === 'arena' && config) {
    return (
      <>
      <div className="status-bar-shield fixed inset-x-0 top-0 z-40 bg-app" style={{ height: 'max(env(safe-area-inset-top, 0px), 28px)' }} aria-hidden="true" />
      <TestArenaPage
        key={arenaKey}
        config={config}
        appSettings={appSettings}
        onFinish={handleFinish}
        onExit={handleExit}
      />
      </>
    );
  }

  if (screen === 'result' && result) {
    return (
      <>
      <div className="status-bar-shield fixed inset-x-0 top-0 z-40 bg-app" style={{ height: 'max(env(safe-area-inset-top, 0px), 28px)' }} aria-hidden="true" />
      <ResultPage
        analysis={result.analysis}
        pb={result.pb}
        onRetry={handleRetry}
        onHome={handleHome}
        onDrill={handleDrill}
        onHistory={handleOpenHistory}
      />
      </>
    );
  }

  if (screen === 'setup') {
    return (
      <>
      <div className="status-bar-shield fixed inset-x-0 top-0 z-40 bg-app" style={{ height: 'max(env(safe-area-inset-top, 0px), 28px)' }} aria-hidden="true" />
      <SetupPage
        initialConfig={config}
        onStart={handleStart}
        onBack={handleBackHome}
      />
      </>
    );
  }

  const activeTab: NavTab = screen === 'history' || screen === 'historyDetail' ? 'history' : screen === 'settings' ? 'settings' : 'home';
  const detailSession = detailSessionId ? snapshot.sessions.find((s) => s.id === detailSessionId) ?? null : null;
  return (
    <>
      <div className="status-bar-shield fixed inset-x-0 top-0 z-40 bg-app" style={{ height: 'max(env(safe-area-inset-top, 0px), 28px)' }} aria-hidden="true" />
      {screen === 'historyDetail' && detailSession ? (
        <HistoryDetailPage
          session={detailSession}
          onBack={() => setScreen('history')}
          onStartDrill={handleStart}
        />
      ) : screen === 'history' ? (
        <HistoryPage
          snapshot={snapshot}
          onBack={handleBackHome}
          onDrill={handleGlobalDrill}
          onRenameSession={handleRenameSession}
          onDeleteSession={handleDeleteSession}
          onDeleteSessions={handleDeleteSessions}
          onOpenDetail={handleOpenHistoryDetail}
        />
      ) : screen === 'settings' ? (
        <SettingsPage onBack={handleBackHome} onDataChanged={handleDataChanged} />
      ) : (
        <HomePage
          snapshot={snapshot}
          onStart={handleStart}
          onEditPreset={(cfg) => { setConfig(cfg); setScreen('setup'); }}
          onOpenCustom={() => { setConfig(null); setScreen('setup'); }}
          onDrill={handleGlobalDrill}
        />
      )}
      <BottomNav active={activeTab} onChange={(tab) => setScreen(tab === 'home' ? 'home' : tab)} />
    </>
  );
}
