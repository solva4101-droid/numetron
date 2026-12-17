// ---------------------------------------------------------------------------
// Numetron - Model Data Inti
// ---------------------------------------------------------------------------

/** Operasi aritmatika yang didukung generator. */
export type Operation = 'add' | 'mul' | 'pow' | 'sub' | 'div';

/** Instant Flash: kilatan hijau/merah 150ms. Exam: tanpa umpan balik sampai selesai. */
export type FeedbackMode = 'instant' | 'exam';

/** Mode permainan: target jumlah soal atau serangan waktu. */
export type GameMode = 'questions' | 'time';

/** Cara memilih angka soal. */
export type NumberMode = 'random' | 'range' | 'pick';

/** Rentang inklusif [min, max]. */
export interface Range {
  min: number;
  max: number;
}

/** Angka spesifik yang dipilih pengguna per operasi (opsional). */
export interface PickedNumbers {
  add?: number[];
  sub?: number[];
  mulLeft?: number[];
  mulRight?: number[];
  divDivisor?: number[];
  divQuotient?: number[];
  powBase?: number[];
  powExp?: number[];
}

/** Konfigurasi satu sesi latihan. `configHash` dihitung deterministik dari parameter kesulitan. */
export interface SessionConfig {
  configHash: string;
  label: string;
  presetId?: string;
  operations: Operation[];
  addRange: Range;
  subRange: Range;
  mulLeftRange: Range;
  mulRightRange: Range;
  divDivisorRange: Range;
  divQuotientRange: Range;
  powBaseRange: Range;
  powExpRange: Range;
  /** Jumlah operasi per soal: 1 = tunggal, 2-3 = multi-operasi (KABATAKU/PEMDAS). */
  opsPerQuestion: number;
  /** Jumlah soal target (dipakai saat gameMode questions). */
  totalQuestions: number;
  /** Durasi dalam detik (dipakai saat gameMode time). */
  durationSeconds?: number;
  gameMode?: GameMode;
  numberMode?: NumberMode;
  /** Angka spesifik pilihan pengguna saat numberMode = pick. */
  pickedNumbers?: PickedNumbers;
  allowNegative: boolean;
  feedbackMode: FeedbackMode;
  /** Diisi saat sesi merupakan sesi latihan tertarget "Perkuat Bagian Ini". */
  isWeaknessDrill?: boolean;
  targetTags?: string[];
  drill?: DrillMeta;
}

/** Metadata sesi drill untuk membandingkan progres sebelum vs sesudah latihan. */
export interface DrillMeta {
  /** configHash sesi sumber (konfigurasi asal tempat kelemahan terdeteksi). */
  sourceConfigHash: string;
  sourceLabel: string;
  tags: string[];
  /** Ringkasan performa sebelum drill (dari WeaknessTagStats / sesi sumber). */
  before: {
    accuracy: number;
    medianThinkingMs: number;
    sampleSize: number;
  };
  /** Timestamp sesi drill dibuat. */
  createdAt: number;
}

/** Soal yang dihasilkan generator (belum dikerjakan). */
export interface GeneratedQuestion {
  /** Teks soal dengan simbol ASCII/Unicode standar: `12 x 7`, `(3 + 4) x 5`, `12^2`. */
  text: string;
  /** Jawaban benar (selalu bilangan bulat). */
  answer: number;
  /** Tag pola otomatis untuk analisis kelemahan. */
  tags: string[];
  /** Kunci normalisasi untuk deteksi duplikat. */
  signature: string;
}

/** Catatan satu butir soal yang dikerjakan pengguna. */
export interface QuestionAttempt {
  questionText: string;
  correctAnswer: number;
  userAnswer: number | null;
  isCorrect: boolean;
  /** Soal tampil -> digit pertama ditekan. */
  thinkingTimeMs: number;
  /** Digit pertama -> OK ditekan. */
  typingTimeMs: number;
  /** Soal tampil -> OK ditekan. */
  totalTimeMs: number;
  backspaceCount: number;
  isOutlier: boolean;
  tags: string[];
}

/** Catatan sementara satu butir soal sebelum outlier & analisis dihitung. */
export type AttemptDraft = Omit<QuestionAttempt, 'isOutlier'>;

/** Hasil mentah satu sesi yang dikirim Arena ke halaman hasil / penyimpanan. */
export interface SessionRun {
  config: SessionConfig;
  attempts: AttemptDraft[];
  totalTimeMs: number;
  startedAt: number;
  finishedAt: number;
}

/** Rekaman satu sesi latihan yang disimpan permanen (ringkasan). */
export interface SessionRecord {
  id: string;
  configHash: string;
  config: SessionConfig;
  timestamp: number;
  accuracy: number;
  correctCount: number;
  totalQuestions: number;
  medianTimeMs: number;
  avgTimeMs: number;
  medianThinkingMs: number;
  totalTimeMs: number;
  isPersonalBest: boolean;
  isDrill?: boolean;
  /** Nama custom yang bisa diedit pengguna (opsional, kompatibel dengan data lama). */
  customName?: string;
  /** true jika array `attempts` detail sudah dihapus untuk menghemat ruang (auto-rollup). */
  isRolledUp?: boolean;
  attempts: QuestionAttempt[];
}

/** Agregat ringan profil kelemahan per tag pola (diperbarui tiap selesai sesi). */
export interface WeaknessTagStats {
  tag: string;
  totalAttempts: number;
  wrongCount: number;
  outlierCount: number;
  /** Median thinking time dari 20 sampel terbaru (ms). */
  medianThinkingMs: number;
  /** Baseline digit-normalized sebagai pembanding ambang "lambat" (ms). */
  baselineThinkingMs: number;
  /** Window kecil (maks. 20) sampel thinking time terbaru untuk tren. */
  recentThinkingMs: number[];
  /** Skor kelemahan terkalibrasi (0-100, makin tinggi makin lambat/sering salah). */
  weaknessScore: number;
  updatedAt: number;
}

/** Preferensi pengguna yang tersimpan lokal. */
export type ThemePreference = 'system' | 'light' | 'dark';

export type ArenaKeypadSize = 'normal' | 'big' | 'xl';
export type ArenaSubmitPosition = 'bottom' | 'top';
export type ArenaLayoutSlot = 1 | 2;

export interface ArenaLayoutProfile {
  submitPosition: ArenaSubmitPosition;
  keypadSize: ArenaKeypadSize;
}

export interface AppSettings {
  theme: ThemePreference;
  hapticsEnabled: boolean;
  soundEnabled: boolean;
  arenaLayoutSlot: ArenaLayoutSlot;
  arenaLayouts: {
    1: ArenaLayoutProfile;
    2: ArenaLayoutProfile;
  };
  lastUpdateCheckAt?: number;
  autoUpdateCheck?: boolean;
}

export const DEFAULT_ARENA_LAYOUT: ArenaLayoutProfile = {
  submitPosition: 'top',
  keypadSize: 'xl',
};

/** Ringkasan personal best per configHash. */
export interface PersonalBest {
  configHash: string;
  bestAccuracy: number;
  bestMedianTimeMs: number;
  achievedAt: number;
  sessionId: string;
}

// ---------------------------------------------------------------------------
// Hasil analisis diagnostik satu sesi (v0.2+)
// ---------------------------------------------------------------------------

export interface DigitBaseline {
  count: number;
  medianMs: number;
}

/** Baseline median thinking time per panjang digit jawaban (kunci: "1", "2", ...). */
export type DigitBaselineMap = Record<string, DigitBaseline>;

export interface SessionMetrics {
  totalQuestions: number;
  correctCount: number;
  wrongCount: number;
  accuracy: number;
  /** Median totalTimeMs seluruh soal (robust terhadap distraksi). */
  medianTimeMs: number;
  /** Rata-rata totalTimeMs; outlier dikeluarkan bila ada sampel non-outlier. */
  avgTimeMs: number;
  medianThinkingMs: number;
  avgThinkingMs: number;
  medianTypingMs: number;
  /** Total waktu sesi (dinding, hanya segmen berjalan). */
  totalTimeMs: number;
  outlierCount: number;
  /** Soal per menit berdasarkan total waktu sesi. */
  speedPerMinute: number;
}

export interface DiagnosisQuestion {
  attempt: QuestionAttempt;
  label: 'wrong' | 'slow';
}

export interface SessionAnalysis {
  run: SessionRun;
  /** Attempts dengan flag isOutlier terisi. */
  attempts: QuestionAttempt[];
  metrics: SessionMetrics;
  digitBaselines: DigitBaselineMap;
  /** Baris WeaknessTagStats yang diperbarui oleh sesi ini (untuk ditulis ke DB). */
  updatedTagStats: WeaknessTagStats[];
  /** Tag terlemah (gabungan statistik historis + sesi ini), terurut skor menurun. */
  weakTags: WeaknessTagStats[];
  /** 3-5 soal paling salah / lambat untuk kartu diagnosis. */
  diagnosisQuestions: DiagnosisQuestion[];
  /** Tag fokus untuk sesi "Perkuat Bagian Ini". */
  focusTags: string[];
}

export interface PersonalBestCheck {
  isPersonalBest: boolean;
  isSpeedPb: boolean;
  isAccuracyPb: boolean;
  /** true bila ini sesi pertama untuk configHash (belum ada rekor sebelumnya). */
  isFirstRecord: boolean;
  /** Rekor terbaru setelah sesi ini (atau rekor lama bila tidak terpecahkan). */
  best: PersonalBest;
}

/** Perbandingan sebelum vs sesudah untuk sesi drill tertarget (v1.0). */
export interface DrillProgress {
  tags: string[];
  beforeMedianMs: number;
  afterMedianMs: number;
  beforeAccuracy: number;
  afterAccuracy: number;
  sampleBefore: number;
  sampleAfter: number;
}

/** Agregat sel perkalian dasar (a x b, 1-10) untuk heatmap kelemahan. */
export interface MulCellStats {
  /** Kunci kanonik `axb` dengan a ≤ b. */
  key: string;
  a: number;
  b: number;
  totalAttempts: number;
  wrongCount: number;
  outlierCount: number;
  /** Window sampel thinking time terbaru (non-outlier, maks. 20). */
  recentThinkingMs: number[];
  medianThinkingMs: number;
  updatedAt: number;
}

/** Isi file backup JSON (Export / Import). */
export interface BackupData {
  app: 'tuno' | 'numetron';
  schemaVersion: number;
  exportedAt: number;
  sessions: SessionRecord[];
  tagStats: WeaknessTagStats[];
  personalBests: PersonalBest[];
  mulCells: MulCellStats[];
  settings?: AppSettings;
}

/** Potret data lokal yang dipakai halaman Riwayat/Progres & App. */
export interface HistorySnapshot {
  /** Terbaru lebih dulu. */
  sessions: SessionRecord[];
  tagStats: WeaknessTagStats[];
  bests: Record<string, PersonalBest>;
  mulCells: MulCellStats[];
}
