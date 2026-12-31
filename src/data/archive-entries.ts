/**
 * ASYNCX Timeline Data Types & Dynamic Scale Helpers
 * Zero hardcoded or mock entries — all timeline data is hydrated live from
 * `https://now-api.asyncx.top/api/latest.json` via `src/data/live-feed.ts`.
 */

export type TapeSource = 'music' | 'blog' | 'fedi' | 'garmin';
export type AggregateKind = 'music' | 'blog' | 'fedi' | 'neodb' | 'garmin';

export interface DailyGarminSummary {
  steps?: number;
  distanceKm?: string;
  activeKcal?: number;
  sleepText?: string;
  rhrBpm?: number;
}

export interface DailyChildItem {
  id: string;
  kind: AggregateKind | 'garmin-workout' | 'garmin-daily' | 'focus';
  time: string;
  timestampMs: number;
  title: string;
  subtitle?: string;
  meta?: string;
  thumb?: string;
  externalUrl?: string;
  linkLabel?: string;
}

export interface TapeEntry {
  id: string;
  source: TapeSource;
  groupKind?: AggregateKind;
  sourceLabel: string;
  dateLabel: string;
  time: string;
  /** Exact UTC epoch timestamp (ms) for deterministic sorting and dynamic scale placement */
  timestampMs: number;
  /** Normalized position [0.02..0.98] along the chronological tape */
  t: number;
  /** Lane: -2 far top, -1 near top, 1 near bottom, 2 far bottom */
  lane: -2 | -1 | 1 | 2;
  summary: string;
  thumb?: string;
  isPile?: boolean;
  clusterCount?: number;
  isChain?: boolean;
  externalUrl?: string;
  metricValue?: string;
  metricUnit?: string;
  metricCaption?: string;
  peekTitle: string;
  peekBody: string;
  peekMeta: string[];
  peekThread?: string[];
  /** Individual same-day items (newest-first) when this card represents a daily merged group */
  children?: DailyChildItem[];
  /** Structured daily Garmin summary metrics when available for this day */
  garminDaily?: DailyGarminSummary;
}

export interface RulerTick {
  t: number;
  label: string;
  major?: boolean;
}

export interface MinimapMarker {
  frac: number;
  label: string;
}

const MONTH_UPPER = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TZ_OFFSET_MS = 8 * 3_600_000; // Asia/Shanghai (UTC+8)

export function getEntriesTimeBounds(entries: TapeEntry[]): { minMs: number; maxMs: number; spanMs: number } | null {
  if (entries.length === 0) return null;
  let minMs = entries[0].timestampMs;
  let maxMs = entries[0].timestampMs;
  for (let i = 1; i < entries.length; i++) {
    const ms = entries[i].timestampMs;
    if (ms < minMs) minMs = ms;
    if (ms > maxMs) maxMs = ms;
  }
  return { minMs, maxMs, spanMs: Math.max(86_400_000, maxMs - minMs) };
}

function msToT(ms: number, minMs: number, spanMs: number): number {
  const norm = Math.max(0, Math.min(1, (ms - minMs) / spanMs));
  return Number((0.02 + norm * 0.96).toFixed(4));
}

/**
 * Generates dynamic chronological ruler ticks directly from the hydrated real entry timestamps.
 */
export function buildDynamicRulerTicks(entries: TapeEntry[]): RulerTick[] {
  const bounds = getEntriesTimeBounds(entries);
  if (!bounds) return [];

  const { minMs, maxMs, spanMs } = bounds;
  const startLocal = new Date(minMs + TZ_OFFSET_MS);
  const endLocal = new Date(maxMs + TZ_OFFSET_MS);

  const ticks: RulerTick[] = [];
  let y = startLocal.getUTCFullYear();
  let m = startLocal.getUTCMonth();
  const endY = endLocal.getUTCFullYear();
  const endM = endLocal.getUTCMonth();

  let guard = 0;
  while ((y < endY || (y === endY && m <= endM)) && guard < 120) {
    guard++;
    const tickMs = Date.UTC(y, m, 1, 0, 0) - TZ_OFFSET_MS;
    if (tickMs >= minMs - 15 * 86_400_000 && tickMs <= maxMs + 86_400_000) {
      const isQuarter = m % 3 === 0;
      const mon = MONTH_UPPER[m] ?? String(m + 1);
      ticks.push({
        t: msToT(Math.max(minMs, Math.min(maxMs, tickMs)), minMs, spanMs),
        label: isQuarter ? `${y} ${mon}` : mon,
        major: isQuarter,
      });
    }
    m++;
    if (m > 11) {
      m = 0;
      y++;
    }
  }

  const dd = String(endLocal.getUTCDate()).padStart(2, '0');
  const wd = DAY_SHORT[endLocal.getUTCDay()] ?? '';
  ticks.push({
    t: 0.98,
    label: `${dd} ${wd}`,
    major: true,
  });

  return ticks;
}

/**
 * Generates dynamic minimap axis date markers directly from the hydrated real entry time span.
 */
export function buildDynamicMinimapMarkers(entries: TapeEntry[]): MinimapMarker[] {
  const bounds = getEntriesTimeBounds(entries);
  if (!bounds) return [];

  const { minMs, spanMs } = bounds;
  const fracs = [0.03, 0.27, 0.51, 0.75, 0.97];
  const out: MinimapMarker[] = [];
  let prevLabel = '';

  for (const frac of fracs) {
    const ms = minMs + ((frac - 0.02) / 0.96) * spanMs;
    const local = new Date(ms + TZ_OFFSET_MS);
    const label = `${local.getUTCFullYear()} ${MONTH_UPPER[local.getUTCMonth()] ?? ''}`.trim();
    if (label !== prevLabel || frac === 0.97) {
      out.push({ frac, label });
      prevLabel = label;
    }
  }
  return out;
}

/**
 * Formats an approximate YYYY-MM hint for empty minimap bins based on the live entry time span.
 */
export function formatMinimapBinHint(entries: TapeEntry[], binIndex: number, binCount: number): string {
  const bounds = getEntriesTimeBounds(entries);
  if (!bounds) return '';
  const frac = (binIndex + 0.5) / Math.max(1, binCount);
  const ms = bounds.minMs + frac * bounds.spanMs;
  const local = new Date(ms + TZ_OFFSET_MS);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}
