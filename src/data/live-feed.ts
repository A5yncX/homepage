/**
 * Non-Blocking Progressive Hydration Hook (`asyncx-now-worker` schemaVersion: 2)
 *
 * - Built-in 74-entry 24-month archive dataset renders instantaneously with 0 network wait.
 * - Defaults to `https://now-api.asyncx.top` (`GET /api/latest.json`), overridable via
 *   `VITE_NOW_DATA_BASE_URL` (use `'off'` to disable).
 * - Validates `schemaVersion === 2`, maps real Apple Music / Blog / Fedi / Garmin / Focus /
 *   NeoDB entries into `TapeEntry` items, and merges them cleanly with the built-in archive.
 * - Degrades silently with zero console/CORS errors if unreachable or malformed.
 */

import { TAPE_ENTRIES, type TapeEntry, type TapeSource } from './archive-entries.ts';

interface NowMusicPlay {
  id?: number;
  trackId?: string;
  playedAt?: string;
  title?: string;
  artist?: string;
  album?: string;
  durationMs?: number;
  appleUrl?: string | null;
  artworkUrl?: string | null;
}

interface NowNeoDbItem {
  uuid?: string;
  category?: string;
  shelfType?: string;
  title?: string;
  subtitle?: string;
  rating?: number | null;
  comment?: string;
  externalUrl?: string | null;
  coverUrl?: string | null;
  createdTime?: string;
}

interface NowGarminWorkout {
  activityId?: string;
  startedAt?: string;
  sportType?: string;
  name?: string;
  distanceM?: number;
  durationSec?: number;
  avgHr?: number | null;
}

interface NowGarminDaily {
  day?: string;
  steps?: number;
  rhrBpm?: number | null;
  sleepSec?: number | null;
}

interface NowSignal {
  id?: string;
  source?: 'fedi' | 'blog' | 'focus';
  occurredAt?: string;
  title?: string;
  excerpt?: string;
  url?: string | null;
  meta?: Record<string, unknown>;
}

interface LatestFeedV2 {
  schemaVersion?: number;
  music?: { recentPlays?: NowMusicPlay[] };
  neodb?: { recentItems?: NowNeoDbItem[] };
  garmin?: { daily90d?: NowGarminDaily[]; recentWorkouts?: NowGarminWorkout[] };
  signals?: { recent?: NowSignal[] };
}

const DEFAULT_NOW_API_BASE = 'https://now-api.asyncx.top';
const LANES: Array<-2 | -1 | 1 | 2> = [-1, 1, -2, 2];
const BASE_START_MS = Date.UTC(2025, 0, 1);
const BASE_END_MS = Date.UTC(2026, 11, 31, 23, 59);

function resolveLatestEndpoint(rawBase: string): string {
  const base = rawBase.replace(/\/+$/, '');
  if (base.endsWith('.json')) return base;
  if (base.endsWith('/api')) return `${base}/latest.json`;
  try {
    const u = new URL(base);
    if (u.hostname === 'now-api.asyncx.top' || u.hostname.startsWith('now-api.')) {
      return `${base}/api/latest.json`;
    }
  } catch {
    // Fallback below for relative or non-standard base URLs
  }
  return `${base}/feed/latest.json`;
}

function safeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed;
  }
  return undefined;
}

function parseIsoToLocalDateTime(iso: unknown): { dateLabel: string; time: string; ms: number } | null {
  if (typeof iso !== 'string' || !iso.trim()) return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  // Format in Asia/Shanghai (UTC+8) consistently with archive entries
  const local = new Date(ms + 8 * 3_600_000);
  const y = local.getUTCFullYear();
  const m = String(local.getUTCMonth() + 1).padStart(2, '0');
  const d = String(local.getUTCDate()).padStart(2, '0');
  const hh = String(local.getUTCHours()).padStart(2, '0');
  const mm = String(local.getUTCMinutes()).padStart(2, '0');
  return { dateLabel: `${y}-${m}-${d}`, time: `${hh}:${mm}`, ms };
}

function formatDurationMs(ms: number | undefined): string {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return '';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatDurationSec(sec: number | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '';
  const mins = Math.floor(sec / 60);
  const remSec = Math.round(sec % 60);
  return `${mins}:${String(remSec).padStart(2, '0')}`;
}

function mapSnapshotToEntries(snapshot: LatestFeedV2): Array<Omit<TapeEntry, 't' | 'lane'>> {
  const out: Array<Omit<TapeEntry, 't' | 'lane'>> = [];

  // 1. Apple Music recent plays (capped to top 16 fresh items)
  const plays = Array.isArray(snapshot.music?.recentPlays) ? snapshot.music.recentPlays.slice(0, 16) : [];
  for (const play of plays) {
    const dt = parseIsoToLocalDateTime(play.playedAt);
    const title = (play.title || '').trim();
    const artist = (play.artist || '').trim();
    if (!dt || !title || !artist) continue;
    const album = (play.album || '').trim();
    const dur = formatDurationMs(play.durationMs);
    out.push({
      id: `live-music-${play.id ?? play.trackId ?? dt.ms}`,
      source: 'music',
      sourceLabel: 'APPLE MUSIC',
      dateLabel: dt.dateLabel,
      time: dt.time,
      summary: album ? `${artist} — ${title} (${album})` : `${artist} — ${title}`,
      thumb: safeHttpUrl(play.artworkUrl),
      externalUrl: safeHttpUrl(play.appleUrl),
      peekTitle: `${title} — ${artist}`,
      peekBody: album ? `Apple Music · ${album}` : 'Apple Music recent playback.',
      peekMeta: dur ? ['APPLE MUSIC', dur] : ['APPLE MUSIC', dt.dateLabel],
    });
  }

  // 2. Signals: Blog, Fedi, Focus (include all live recent items up to 48 so both Blog & Fedi hydrate)
  const signals = Array.isArray(snapshot.signals?.recent) ? snapshot.signals.recent.slice(0, 48) : [];
  for (const sig of signals) {
    const dt = parseIsoToLocalDateTime(sig.occurredAt);
    if (!dt || !sig.source) continue;
    const title = (sig.title || '').trim();
    const excerpt = (sig.excerpt || '').trim();
    const url = safeHttpUrl(sig.url);

    if (sig.source === 'blog') {
      const headline = title || excerpt;
      if (!headline) continue;
      out.push({
        id: `live-blog-${sig.id ?? dt.ms}`,
        source: 'blog',
        sourceLabel: 'BLOG',
        dateLabel: dt.dateLabel,
        time: dt.time,
        summary: headline,
        externalUrl: url,
        peekTitle: headline,
        peekBody: excerpt || headline,
        peekMeta: ['BLOG', dt.dateLabel],
      });
    } else if (sig.source === 'fedi') {
      const body = excerpt || title;
      if (!body) continue;
      out.push({
        id: `live-fedi-${sig.id ?? dt.ms}`,
        source: 'fedi',
        sourceLabel: 'FEDI',
        dateLabel: dt.dateLabel,
        time: dt.time,
        summary: body,
        externalUrl: url,
        peekTitle: '@i@a-x.fyi',
        peekBody: body,
        peekMeta: ['FEDI', dt.dateLabel],
      });
    } else if (sig.source === 'focus') {
      const mins =
        typeof sig.meta?.focusMinutes === 'number' && Number.isFinite(sig.meta.focusMinutes)
          ? Math.round(sig.meta.focusMinutes)
          : null;
      const modeText = title || 'iOS Focus';
      out.push({
        id: `live-focus-${sig.id ?? dt.ms}`,
        source: 'garmin',
        sourceLabel: 'FOCUS',
        dateLabel: dt.dateLabel,
        time: dt.time,
        metricValue: mins !== null ? String(mins) : modeText,
        metricUnit: mins !== null ? 'min' : undefined,
        metricCaption: excerpt || `${modeText} · iOS Focus`,
        summary: mins !== null ? `${mins} min Deep Work · ${modeText}` : `${modeText} · ${excerpt || 'iOS Focus'}`,
        peekTitle: modeText,
        peekBody: excerpt || `iOS Focus session (${modeText}).`,
        peekMeta: ['FOCUS', dt.dateLabel],
      });
    }
  }

  // 3. Garmin recent workouts (capped to top 10)
  const workouts = Array.isArray(snapshot.garmin?.recentWorkouts)
    ? snapshot.garmin.recentWorkouts.slice(0, 10)
    : [];
  for (const w of workouts) {
    const dt = parseIsoToLocalDateTime(w.startedAt);
    if (!dt) continue;
    const km = typeof w.distanceM === 'number' && w.distanceM > 0 ? (w.distanceM / 1000).toFixed(1) : null;
    const durStr = formatDurationSec(w.durationSec);
    const hrStr = typeof w.avgHr === 'number' && w.avgHr > 0 ? `${Math.round(w.avgHr)} bpm avg` : '';
    const sport = (w.name || w.sportType || 'Workout').trim();
    const parts = [durStr, hrStr, sport].filter(Boolean).join(' · ');
    out.push({
      id: `live-garmin-w-${w.activityId ?? dt.ms}`,
      source: 'garmin',
      sourceLabel: 'GARMIN',
      dateLabel: dt.dateLabel,
      time: dt.time,
      metricValue: km ?? (durStr || '1'),
      metricUnit: km ? 'km' : undefined,
      metricCaption: parts || sport,
      summary: km ? `${km} km ${sport}${durStr ? ` · ${durStr}` : ''}` : `${sport}${durStr ? ` · ${durStr}` : ''}`,
      peekTitle: `Garmin · ${sport}`,
      peekBody: parts || sport,
      peekMeta: ['GARMIN', dt.dateLabel],
    });
  }

  // 4. Latest Garmin daily steps summary (top 3 most recent non-zero days)
  const dailies = Array.isArray(snapshot.garmin?.daily90d) ? snapshot.garmin.daily90d : [];
  const latestDailies = [...dailies]
    .filter((d) => typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day) && typeof d.steps === 'number' && d.steps > 0)
    .sort((a, b) => (b.day || '').localeCompare(a.day || ''))
    .slice(0, 3);
  for (const d of latestDailies) {
    const day = d.day!;
    const stepsFmt = d.steps!.toLocaleString('en-US');
    const sleepH =
      typeof d.sleepSec === 'number' && d.sleepSec > 0
        ? `${Math.floor(d.sleepSec / 3600)}h ${String(Math.round((d.sleepSec % 3600) / 60)).padStart(2, '0')}m sleep`
        : '';
    const rhr = typeof d.rhrBpm === 'number' && d.rhrBpm > 0 ? `${Math.round(d.rhrBpm)} bpm RHR` : '';
    const caption = [sleepH, rhr].filter(Boolean).join(' · ') || 'Garmin Daily Telemetry';
    out.push({
      id: `live-garmin-d-${day}`,
      source: 'garmin',
      sourceLabel: 'GARMIN',
      dateLabel: day,
      time: '21:00',
      metricValue: stepsFmt,
      metricUnit: 'steps',
      metricCaption: caption,
      summary: `${stepsFmt} steps${sleepH ? ` · ${sleepH}` : ''}`,
      peekTitle: `Garmin Daily · ${day}`,
      peekBody: `${stepsFmt} steps · ${caption}`,
      peekMeta: ['GARMIN', day],
    });
  }

  // 5. NeoDB recent cultural logs (capped to top 8, mapped cleanly to music/fedi filters)
  const neodbItems = Array.isArray(snapshot.neodb?.recentItems) ? snapshot.neodb.recentItems.slice(0, 8) : [];
  for (const item of neodbItems) {
    const dt = parseIsoToLocalDateTime(item.createdTime);
    const title = (item.title || '').trim();
    if (!dt || !title) continue;
    const source: TapeSource = item.category === 'music' ? 'music' : 'fedi';
    const cat = (item.category || 'log').toUpperCase();
    const ratingStr = typeof item.rating === 'number' ? ` · ${item.rating}/10` : '';
    out.push({
      id: `live-neodb-${item.uuid ?? dt.ms}`,
      source,
      sourceLabel: 'NEODB',
      dateLabel: dt.dateLabel,
      time: dt.time,
      summary: `${cat} · ${title}${ratingStr}`,
      thumb: safeHttpUrl(item.coverUrl),
      externalUrl: safeHttpUrl(item.externalUrl),
      peekTitle: title,
      peekBody: (item.comment || item.subtitle || `${cat}${ratingStr}`).trim(),
      peekMeta: ['NEODB', dt.dateLabel],
    });
  }

  return out;
}

function entryDateMs(dateLabel: string, time: string): number {
  const [y, m, d] = dateLabel.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return Date.UTC(y || 2026, (m || 1) - 1, d || 1, hh || 12, mm || 0);
}

function mergeWithArchive(liveRaw: Array<Omit<TapeEntry, 't' | 'lane'>>): TapeEntry[] {
  if (liveRaw.length === 0) return TAPE_ENTRIES;

  const existingIds = new Set(TAPE_ENTRIES.map((e) => e.id));
  const uniqueLive = liveRaw.filter((e) => !existingIds.has(e.id));
  if (uniqueLive.length === 0) return TAPE_ENTRIES;

  const combinedRaw: Array<Omit<TapeEntry, 't' | 'lane'> & { lane?: TapeEntry['lane'] }> = [
    ...TAPE_ENTRIES,
    ...uniqueLive,
  ];

  let minMs = BASE_START_MS;
  let maxMs = BASE_END_MS;
  for (const e of combinedRaw) {
    const ms = entryDateMs(e.dateLabel, e.time);
    if (ms < minMs) minMs = ms;
    if (ms > maxMs) maxMs = ms;
  }
  const span = Math.max(86_400_000, maxMs - minMs);

  return combinedRaw
    .sort((a, b) => entryDateMs(a.dateLabel, a.time) - entryDateMs(b.dateLabel, b.time))
    .map((raw, idx) => {
      const ms = entryDateMs(raw.dateLabel, raw.time);
      const norm = Math.max(0, Math.min(1, (ms - minMs) / span));
      return {
        ...raw,
        t: Number((0.02 + norm * 0.96).toFixed(4)),
        lane: raw.lane ?? LANES[idx % LANES.length],
      };
    });
}

/**
 * Fetches live `schemaVersion: 2` snapshot (`https://now-api.asyncx.top/api/latest.json` by default)
 * without blocking initial paint or triggering CORS preflight requests.
 * Returns merged entries if live data contains fresh records, else `null`.
 */
export async function fetchProgressiveArchiveEntries(signal?: AbortSignal): Promise<TapeEntry[] | null> {
  const envBase = import.meta.env.VITE_NOW_DATA_BASE_URL?.trim();
  if (envBase && (envBase.toLowerCase() === 'off' || envBase.toLowerCase() === 'none')) {
    return null;
  }
  const rawBase = envBase || DEFAULT_NOW_API_BASE;
  const endpoint = resolveLatestEndpoint(rawBase);

  const timeoutCtrl = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutCtrl.abort(), 5000);

  const onParentAbort = () => timeoutCtrl.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    // Simple CORS GET (no non-safelisted headers / no-cache preflight) -> zero OPTIONS, zero CORS errors
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: timeoutCtrl.signal,
    });
    if (!res.ok) return null;

    const json = (await res.json()) as LatestFeedV2;
    if (!json || json.schemaVersion !== 2) return null;

    const liveEntries = mapSnapshotToEntries(json);
    if (liveEntries.length === 0) return null;

    return mergeWithArchive(liveEntries);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}
