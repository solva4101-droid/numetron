import { useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  Filler,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import type { SessionRecord } from '../types';
import { buildTrendSeries } from '../engine/historyAnalytics';
import { useTheme } from '../theme';
import { formatDateTime, formatPercent, formatSeconds, formatShortDate } from '../lib/format';

ChartJS.register(
  CategoryScale,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Filler,
  Tooltip,
);

export type TrendMetric = 'speed' | 'accuracy';

interface TrendChartProps {
  sessions: SessionRecord[];
  metric: TrendMetric;
  height?: number;
}

interface ChartPalette {
  accent: string;
  accentSoft: string;
  good: string;
  muted: string;
  grid: string;
  tooltipBg: string;
  tooltipText: string;
}

const PALETTES: Record<'light' | 'dark', ChartPalette> = {
  light: {
    accent: '#0d9488',
    accentSoft: 'rgba(13, 148, 136, 0.12)',
    good: '#15803d',
    muted: '#5f6f83',
    grid: 'rgba(95, 111, 131, 0.14)',
    tooltipBg: '#0b1220',
    tooltipText: '#f8fafc',
  },
  dark: {
    accent: '#2dd4bf',
    accentSoft: 'rgba(45, 212, 191, 0.14)',
    good: '#4ade80',
    muted: '#90a3b8',
    grid: 'rgba(144, 163, 184, 0.14)',
    tooltipBg: '#16212d',
    tooltipText: '#eaf1f8',
  },
};

/**
 * Grafik garis tren per konfigurasi.
 * - `speed`: median detik per soal (lebih rendah lebih baik).
 * - `accuracy`: persentase akurasi (lebih tinggi lebih baik).
 * Titik hijau menandai sesi Personal Best.
 */
export default function TrendChart({ sessions, metric, height = 200 }: TrendChartProps) {
  const { resolved } = useTheme();
  const points = useMemo(() => buildTrendSeries(sessions), [sessions]);
  const palette = PALETTES[resolved];
  const isSpeed = metric === 'speed';

  const data = useMemo<ChartData<'line'>>(() => {
    const values = points.map((p) => (isSpeed ? p.speedSeconds : p.accuracyPct));
    const pointColors = points.map((p) => (p.isPersonalBest ? palette.good : palette.accent));
    return {
      labels: points.map((p) => formatShortDate(p.timestamp)),
      datasets: [
        {
          label: isSpeed ? 'Median detik / soal' : 'Akurasi (%)',
          data: values,
          borderColor: palette.accent,
          backgroundColor: palette.accentSoft,
          pointBackgroundColor: pointColors,
          pointBorderColor: pointColors,
          pointRadius: points.length > 30 ? 2 : 3.5,
          pointHoverRadius: 6,
          pointHitRadius: 14,
          borderWidth: 2.5,
          tension: 0.32,
          fill: true,
        },
      ],
    };
  }, [points, palette, isSpeed]);

  const options = useMemo<ChartOptions<'line'>>(() => {
    return {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 350 },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: palette.tooltipBg,
          titleColor: palette.tooltipText,
          bodyColor: palette.tooltipText,
          padding: 10,
          cornerRadius: 10,
          displayColors: false,
          callbacks: {
            title: (items) => {
              const p = points[items[0]?.dataIndex ?? 0];
              return p ? formatDateTime(p.timestamp) : '';
            },
            label: (item) => {
              const p = points[item.dataIndex];
              if (!p) return '';
              if (isSpeed) {
                return `Median ${formatSeconds(p.medianTimeMs)} dtk · ${p.speedPerMinute} soal/mnt`;
              }
              return `Akurasi ${formatPercent(p.accuracy)} · ${Math.round(p.accuracy * p.totalQuestions)}/${p.totalQuestions} benar`;
            },
            afterLabel: (item) => {
              const p = points[item.dataIndex];
              if (!p || !p.isPersonalBest) return '';
              return '★ Personal Best';
            },
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: palette.muted,
            font: { size: 10 },
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 6,
          },
        },
        y: isSpeed
          ? {
              beginAtZero: false,
              grace: '15%',
              grid: { color: palette.grid },
              border: { display: false },
              ticks: {
                color: palette.muted,
                font: { size: 10 },
                maxTicksLimit: 5,
                callback: (value) =>
                  `${Number(value).toLocaleString('id-ID', { maximumFractionDigits: 1 })} dtk`,
              },
            }
          : {
              min: 0,
              max: 100,
              grace: '8%',
              grid: { color: palette.grid },
              border: { display: false },
              ticks: {
                color: palette.muted,
                font: { size: 10 },
                stepSize: 25,
                callback: (value) => `${value}%`,
              },
            },
      },
    };
  }, [palette, points, isSpeed]);

  if (points.length === 0) {
    return (
      <div
        className="grid place-items-center rounded-xl border border-dashed border-line text-xs text-muted"
        style={{ height }}
      >
        Belum ada data untuk grafik.
      </div>
    );
  }

  return (
    <div style={{ height }} aria-label="Grafik tren performa" role="img">
      <Line key={`${resolved}-${metric}-${points.length}`} data={data} options={options} />
    </div>
  );
}
