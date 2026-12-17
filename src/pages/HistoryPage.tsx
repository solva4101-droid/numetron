import { useEffect, useMemo, useRef, useState } from 'react';
import type { HistorySnapshot, SessionRecord } from '../types';
import { computeGlobalSummary, groupSessionsByConfig, topWeakTags } from '../engine/historyAnalytics';
import { selectFocusTags } from '../engine/weaknessAnalyzer';
import { formatClock, formatPercent, formatSeconds } from '../lib/format';
import { describeTag } from '../lib/tags';
import { cn } from '../lib/cn';
import TrendChart, { type TrendMetric } from '../components/TrendChart';
import WeaknessHeatmap from '../components/WeaknessHeatmap';
import { Segmented } from '../components/ui';
import { ArrowLeftIcon, BoltIcon, CheckIcon, PencilIcon, TrashIcon } from '../components/icons';

interface HistoryPageProps {
  snapshot: HistorySnapshot;
  onBack: () => void;
  onOpenSettings?: () => void;
  onDrill: (focusTags: string[]) => void;
  onRenameSession?: (id: string, name: string) => Promise<void> | void;
  onDeleteSession?: (id: string) => Promise<void> | void;
  onDeleteSessions?: (ids: string[]) => Promise<void> | void;
  onOpenDetail?: (id: string) => void;
}

function friendlyTime(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday = d.toDateString() === yesterday.toDateString();
  const time = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  if (sameDay) return `Hari ini, ${time}`;
  if (isYesterday) return `Kemarin, ${time}`;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function modeBadge(s: SessionRecord): string {
  if ((s.config.gameMode ?? 'questions') === 'time') {
    const mins = Math.round((s.config.durationSeconds ?? 60) / 60);
    return `${mins} Menit`;
  }
  return `${s.totalQuestions} Soal`;
}

export default function HistoryPage({ snapshot, onBack, onDrill, onRenameSession, onDeleteSession, onDeleteSessions, onOpenDetail }: HistoryPageProps) {
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const summary = useMemo(() => computeGlobalSummary(snapshot.sessions), [snapshot.sessions]);
  const weak = useMemo(() => topWeakTags(snapshot.tagStats, 5), [snapshot.tagStats]);
  const focusTags = useMemo(() => selectFocusTags(snapshot.tagStats, 2), [snapshot.tagStats]);
  const groups = useMemo(() => groupSessionsByConfig(snapshot.sessions, snapshot.bests), [snapshot.sessions, snapshot.bests]);
  const [selectedHash, setSelectedHash] = useState<string | null>(null);
  const [metric, setMetric] = useState<TrendMetric>('speed');
  const activeGroup = groups.find((g) => g.configHash === selectedHash) ?? groups[0] ?? null;


  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const renameCancelledRef = useRef(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  useEffect(() => {
    // Bersihkan pilihan saat pindah grup agar aksi hapus tidak membingungkan.
    setSelectedIds(new Set());
    setConfirmDeleteId(null);
    setEditingId(null);
  }, [activeGroup?.configHash]);

  const sessions = activeGroup?.sessions ?? [];

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const startRename = (s: SessionRecord) => {
    renameCancelledRef.current = false;
    setEditingId(s.id);
    setEditName(s.customName || s.config.label);
  };

  const saveRename = async (id: string) => {
    if (renameCancelledRef.current) {
      renameCancelledRef.current = false;
      setEditingId(null);
      return;
    }
    setEditingId(null);
    if (onRenameSession) await onRenameSession(id, editName);
  };

  const doDeleteOne = async (id: string) => {
    setConfirmDeleteId(null);
    setEditingId((cur) => (cur === id ? null : cur));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    if (onDeleteSession) await onDeleteSession(id);
  };

  const doDeleteMany = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    if (!confirm(`Hapus ${ids.length} sesi terpilih?`)) return;
    if (onDeleteSessions) await onDeleteSessions(ids);
    setSelectedIds(new Set());
    setConfirmDeleteId(null);
    setEditingId(null);
    setSelectMode(false);
  };

  return (
    <div className="min-h-dvh bg-app px-4 pt-5 pb-28">
      <div className="mx-auto max-w-lg">
        <header className="mb-4 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button type="button" onClick={onBack} className="grid h-10 w-10 place-items-center rounded-xl border border-line bg-panel text-muted hover:text-ink" aria-label="Kembali">
              <ArrowLeftIcon size={18} />
            </button>
            <div>
              <p className="field-label">Progres</p>
              <h1 className="text-2xl font-extrabold tracking-tight text-ink">Riwayat & Progres</h1>
            </div>
          </div>
        </header>

        <section className="grid grid-cols-3 gap-3">
          <div className="card p-3"><p className="field-label">Sesi</p><p className="tnum mt-2 text-2xl font-bold text-ink">{summary.totalSessions}</p></div>
          <div className="card p-3"><p className="field-label">Ketepatan</p><p className="tnum mt-2 text-2xl font-bold text-ink">{summary.totalSessions ? formatPercent(summary.overallAccuracy) : '-'}</p></div>
          <div className="card p-3"><p className="field-label">Waktu</p><p className="tnum mt-2 text-2xl font-bold text-ink">{formatClock(summary.totalPracticeMs)}</p></div>
        </section>

        {groups.length > 0 && (
          <section className="card mt-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="field-label">Tren Latihan</p>
                <p className="mt-1 text-xs text-muted">{activeGroup?.label ?? 'Pilih mode'}</p>
              </div>
              <Segmented<TrendMetric>
                value={metric}
                onChange={setMetric}
                ariaLabel="Metrik grafik tren"
                size="sm"
                options={[
                  { value: 'speed', label: 'Kecepatan' },
                  { value: 'accuracy', label: 'Ketepatan' },
                ]}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {groups.slice(0, 4).map((g) => (
                <button key={g.configHash} type="button" onClick={() => setSelectedHash(g.configHash)} className={cn('chip', (activeGroup?.configHash === g.configHash) && 'chip-active')}>
                  {g.label}
                </button>
              ))}
            </div>
            <div className="mt-3">
              <TrendChart sessions={activeGroup?.sessions ?? []} metric={metric} />
            </div>
          </section>
        )}

        <section className="card mt-4 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold tracking-tight text-ink">Peta Perkalian 1-10</h2>
            <span className="text-[11px] text-muted">Semakin hijau semakin cepat</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-3 text-[10px] text-muted">
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-good/70" />Cepat</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-warn/70" />Sedang</span>
            <span className="inline-flex items-center gap-1"><span className="h-2.5 w-2.5 rounded bg-bad/60" />Lambat</span>
          </div>
          <div className="mt-3">
            <WeaknessHeatmap cells={snapshot.mulCells} />
          </div>
        </section>

        {weak.length > 0 && (
          <section className="card mt-4 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-sm font-bold tracking-tight text-ink"><BoltIcon size={16} className="text-streak" /> Bagian yang Perlu Dilatih</h2>
              {focusTags.length > 0 && (
                <button type="button" onClick={() => onDrill(focusTags)} className="text-sm font-semibold text-accent">Latih</button>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {weak.map((s) => (
                <span key={s.tag} className="inline-flex items-center rounded-full bg-streak/12 px-3 py-1.5 text-xs font-semibold text-streak">{describeTag(s.tag)}</span>
              ))}
            </div>
          </section>
        )}

        <section className="mt-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-ink">{selectMode ? `${selectedIds.size} Sesi Dipilih` : 'Riwayat Latihan'}</h2>
            <div className="flex items-center gap-2">
              {sessions.length > 0 && (selectMode ? (
                <>
                  <button type="button" onClick={() => setSelectedIds(new Set(sessions.map((s) => s.id)))} className="text-sm font-semibold text-accent">Pilih Semua</button>
                  <button type="button" onClick={() => { setSelectMode(false); setSelectedIds(new Set()); }} className="text-sm font-semibold text-muted">Batal</button>
                </>
              ) : (
                <button type="button" onClick={() => setSelectMode(true)} className="text-sm font-semibold text-accent">Pilih</button>
              ))}
            </div>
          </div>

          {sessions.length === 0 ? (
            <div className="card p-5 text-sm text-muted">Belum ada riwayat. Mulai satu sesi dulu ya.</div>
          ) : (
            <div className="space-y-3">
              {sessions.map((s) => {
                const isEditing = editingId === s.id;
                const isConfirmDelete = confirmDeleteId === s.id;
                const checked = selectedIds.has(s.id);
                return (
                  <div key={s.id} className={cn('card p-4', selectMode && checked && 'border-accent ring-1 ring-accent/20', !selectMode && onOpenDetail && 'cursor-pointer hover:border-accent/40')}
  onClick={() => { if (!selectMode && !isEditing && !isConfirmDelete && onOpenDetail) onOpenDetail(s.id); }}
  role={!selectMode && onOpenDetail ? 'button' : undefined}
  tabIndex={!selectMode && onOpenDetail ? 0 : undefined}
  onKeyDown={(e) => { if (!selectMode && (e.key === 'Enter' || e.key === ' ') && onOpenDetail) { e.preventDefault(); onOpenDetail(s.id); } }}
>
                    <div className="flex items-start gap-3">
                      {selectMode && (
                        <button type="button" onClick={(e) => { e.stopPropagation(); toggleSelect(s.id); }} aria-label={checked ? 'Batalkan pilih' : 'Pilih sesi'} className={cn('mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-md border', checked ? 'border-accent bg-accent text-accent-ink' : 'border-line bg-panel2 text-transparent')}>
                          <CheckIcon size={14} />
                        </button>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {isEditing ? (
                            <input
                              value={editName}
                              onChange={(e) => { renameCancelledRef.current = false; setEditName(e.target.value); }}
                              onBlur={() => void saveRename(s.id)}
                              onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === 'Enter') { e.preventDefault(); void saveRename(s.id); }
                                if (e.key === 'Escape') { e.preventDefault(); renameCancelledRef.current = true; setEditingId(null); }
                              }}
                              onClick={(e) => e.stopPropagation()}
                              maxLength={40}
                              className="h-9 w-full max-w-[220px] rounded-lg border border-line bg-panel2 px-2 text-sm font-bold text-ink outline-none focus:border-accent"
                              autoFocus
                            />
                          ) : (
                            <p className="truncate text-sm font-bold text-ink">{s.customName || s.config.label}</p>
                          )}
                          <span className="chip chip-active">{modeBadge(s)}</span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted">{friendlyTime(s.timestamp)}</p>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
                          <span>Ketepatan <span className="tnum font-semibold text-ink">{formatPercent(s.accuracy)}</span></span>
                          <span>Kecepatan <span className="tnum font-semibold text-ink">{formatSeconds(s.medianTimeMs)}</span> dtk/soal</span>
                        </div>
                      </div>
                      {!selectMode && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button type="button" onClick={(e) => { e.stopPropagation(); startRename(s); }} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-panel2 hover:text-ink" aria-label="Ubah nama">
                            <PencilIcon size={16} />
                          </button>
                          <button type="button" onClick={(e) => { e.stopPropagation(); setConfirmDeleteId(isConfirmDelete ? null : s.id); }} className="grid h-9 w-9 place-items-center rounded-lg text-muted hover:bg-bad/10 hover:text-bad" aria-label="Hapus sesi">
                            <TrashIcon size={16} />
                          </button>
                        </div>
                      )}
                    </div>
                    {isConfirmDelete && !selectMode && (
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-xl bg-bad/10 px-3 py-2">
                        <p className="text-xs text-bad">Hapus sesi ini?</p>
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => setConfirmDeleteId(null)} className="text-xs font-semibold text-muted">Batal</button>
                          <button type="button" onClick={() => void doDeleteOne(s.id)} className="text-xs font-bold text-bad">Hapus</button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {selectMode && selectedIds.size > 0 && (
        <div className="fixed inset-x-0 z-20 px-4" style={{ bottom: 'calc(76px + 12px)' }}>
          <div className="mx-auto max-w-lg">
            <button type="button" onClick={() => void doDeleteMany()} className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-bad px-4 text-sm font-bold text-white shadow-lg">
              <TrashIcon size={16} /> Hapus {selectedIds.size} Sesi Terpilih
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
