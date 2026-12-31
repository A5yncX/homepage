/**
 * Pure Live Hydration Loader (`asyncx-now-worker` schemaVersion: 2)
 *
 * - Fetches 100% live data from `https://now-api.asyncx.top/api/latest.json`
 *   (overridable via `VITE_NOW_DATA_BASE_URL`).
 * - Maps ALL 5 real live streams into chronological `TapeEntry` items:
 *     1. `signals.recent` (`blog`, `fedi`, optional `focus`)
 *     2. `music.recentPlays` (Apple Music CN recent plays, deduplicated)
 *     3. `neodb.recentItems` / `neodb.recent` (books/movies/TV/games/podcasts/music)
 *     4. `garmin.recentWorkouts` (real Garmin workout sessions)
 *     5. `garmin.daily90d` / `garmin.daily` (recent active non-zero step days)
 * - ZERO mock entries, ZERO seed arrays, ZERO fallback to fake articles/records.
 */

import type { TapeEntry, TapeSource } from './archive-entries.ts';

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
  calories?: number | null;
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
  generatedAt?: string;
  music?: { recentPlays?: NowMusicPlay[] };
  neodb?: { recentItems?: NowNeoDbItem[]; recent?: NowNeoDbItem[] };
  garmin?: {
    daily90d?: NowGarminDaily[];
    daily?: NowGarminDaily[];
    recentWorkouts?: NowGarminWorkout[];
  };
  signals?: { recent?: NowSignal[] };
}

export interface LiveSourceCounts {
  blog: number;
  fedi: number;
  music: number;
  neodb: number;
  garminWorkouts: number;
  garminDaily: number;
  focus: number;
  total: number;
}

export type LiveFeedResult =
  | { status: 'ok'; entries: TapeEntry[]; generatedAt?: string; counts: LiveSourceCounts }
  | { status: 'error'; reason: string };

const DEFAULT_NOW_API_BASE = 'https://now-api.asyncx.top';
const LANES: Array<-2 | -1 | 1 | 2> = [-1, 1, -2, 2];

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
  // Format consistently in Asia/Shanghai (UTC+8)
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
  const rounded = Math.round(sec);
  if (rounded >= 3600) {
    const hrs = Math.floor(rounded / 3600);
    const remMin = Math.round((rounded % 3600) / 60);
    return remMin > 0 ? `${hrs}h ${String(remMin).padStart(2, '0')}m` : `${hrs}h`;
  }
  const mins = Math.floor(rounded / 60);
  const remSec = rounded % 60;
  return `${mins}:${String(remSec).padStart(2, '0')}`;
}

function formatNeoDbRating(rating: number | null | undefined): string {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating <= 0) return '';
  return rating <= 5 ? `${rating}/5` : `${rating}/10`;
}

function mapSnapshotToEntries(snapshot: LatestFeedV2): {
  entries: Array<Omit<TapeEntry, 't' | 'lane'>>;
  counts: LiveSourceCounts;
} {
  const byId = new Map<string, Omit<TapeEntry, 't' | 'lane'>>();
  const counts: LiveSourceCounts = {
    blog: 0,
    fedi: 0,
    music: 0,
    neodb: 0,
    garminWorkouts: 0,
    garminDaily: 0,
    focus: 0,
    total: 0,
  };

  const addUnique = (entry: Omit<TapeEntry, 't' | 'lane'>): boolean => {
    if (byId.has(entry.id)) return false;
    byId.set(entry.id, entry);
    return true;
  };

  // 1. Apple Music recent plays (deduplicate near-simultaneous same-track re-sync rows within 120s)
  const rawPlays = Array.isArray(snapshot.music?.recentPlays) ? snapshot.music.recentPlays : [];
  const lastTrackSeenMs = new Map<string, number>();
  let musicKept = 0;
  for (const play of rawPlays) {
    if (musicKept >= 32) break;
    const dt = parseIsoToLocalDateTime(play.playedAt);
    const title = (play.title || '').trim();
    const artist = (play.artist || '').trim();
    if (!dt || !title || !artist) continue;

    const trackKey = (play.trackId || `${artist}|${title}`).trim();
    const prevMs = lastTrackSeenMs.get(trackKey);
    if (prevMs !== undefined && Math.abs(prevMs - dt.ms) < 120_000) {
      continue;
    }
    lastTrackSeenMs.set(trackKey, dt.ms);

    const album = (play.album || '').trim();
    const dur = formatDurationMs(play.durationMs);
    const stableId = `live-music-${play.id ?? `${trackKey}-${dt.ms}`}`;
    const added = addUnique({
      id: stableId,
      source: 'music',
      sourceLabel: 'APPLE MUSIC',
      dateLabel: dt.dateLabel,
      time: dt.time,
      timestampMs: dt.ms,
      summary: album ? `${artist} — ${title} (${album})` : `${artist} — ${title}`,
      thumb: safeHttpUrl(play.artworkUrl),
      externalUrl: safeHttpUrl(play.appleUrl),
      peekTitle: `${title} — ${artist}`,
      peekBody: album ? `Apple Music · ${album}` : 'Apple Music recent playback.',
      peekMeta: dur ? ['APPLE MUSIC', dur] : ['APPLE MUSIC', dt.dateLabel],
    });
    if (added) {
      musicKept++;
      counts.music++;
    }
  }

  // 2. Signals: Blog, Fedi, Focus
  const signals = Array.isArray(snapshot.signals?.recent) ? snapshot.signals.recent : [];
  for (const sig of signals) {
    const dt = parseIsoToLocalDateTime(sig.occurredAt);
    if (!dt || !sig.source) continue;
    const title = (sig.title || '').trim();
    const excerpt = (sig.excerpt || '').trim();
    const url = safeHttpUrl(sig.url);

    if (sig.source === 'blog') {
      const headline = title || excerpt;
      if (!headline) continue;
      const added = addUnique({
        id: `live-blog-${sig.id ?? dt.ms}`,
        source: 'blog',
        sourceLabel: 'BLOG',
        dateLabel: dt.dateLabel,
        time: dt.time,
        timestampMs: dt.ms,
        summary: headline,
        externalUrl: url,
        peekTitle: headline,
        peekBody: excerpt || headline,
        peekMeta: ['BLOG', dt.dateLabel],
      });
      if (added) counts.blog++;
    } else if (sig.source === 'fedi') {
      const body = excerpt || title;
      if (!body) continue;
      const added = addUnique({
        id: `live-fedi-${sig.id ?? dt.ms}`,
        source: 'fedi',
        sourceLabel: 'FEDI',
        dateLabel: dt.dateLabel,
        time: dt.time,
        timestampMs: dt.ms,
        summary: body,
        externalUrl: url,
        peekTitle: '@i@a-x.fyi',
        peekBody: body,
        peekMeta: ['FEDI', dt.dateLabel],
      });
      if (added) counts.fedi++;
    } else if (sig.source === 'focus') {
      const mins =
        typeof sig.meta?.focusMinutes === 'number' && Number.isFinite(sig.meta.focusMinutes)
          ? Math.round(sig.meta.focusMinutes)
          : null;
      const modeText = title || 'iOS Focus';
      const added = addUnique({
        id: `live-focus-${sig.id ?? dt.ms}`,
        source: 'garmin',
        sourceLabel: 'FOCUS',
        dateLabel: dt.dateLabel,
        time: dt.time,
        timestampMs: dt.ms,
        metricValue: mins !== null ? String(mins) : modeText,
        metricUnit: mins !== null ? 'min' : undefined,
        metricCaption: excerpt || `${modeText} · iOS Focus`,
        summary: mins !== null ? `${mins} min Deep Work · ${modeText}` : `${modeText} · ${excerpt || 'iOS Focus'}`,
        peekTitle: modeText,
        peekBody: excerpt || `iOS Focus session (${modeText}).`,
        peekMeta: ['FOCUS', dt.dateLabel],
      });
      if (added) counts.focus++;
    }
  }

  // 3. Garmin recent workouts
  const workouts = Array.isArray(snapshot.garmin?.recentWorkouts)
    ? snapshot.garmin.recentWorkouts.slice(0, 30)
    : [];
  for (const w of workouts) {
    const dt = parseIsoToLocalDateTime(w.startedAt);
    if (!dt) continue;
    const km = typeof w.distanceM === 'number' && w.distanceM > 0 ? (w.distanceM / 1000).toFixed(1) : null;
    const durStr = formatDurationSec(w.durationSec);
    const hrStr = typeof w.avgHr === 'number' && w.avgHr > 0 ? `${Math.round(w.avgHr)} bpm avg` : '';
    const kcalStr = typeof w.calories === 'number' && w.calories > 0 ? `${Math.round(w.calories)} kcal` : '';
    const sport = (w.name || w.sportType || 'Workout').trim();
    const parts = [durStr, hrStr, kcalStr, sport].filter(Boolean).join(' · ');

    let metricValue = km ?? durStr;
    let metricUnit: string | undefined = km ? 'km' : undefined;
    if (!metricValue && typeof w.calories === 'number' && w.calories > 0) {
      metricValue = String(Math.round(w.calories));
      metricUnit = 'kcal';
    }
    if (!metricValue) {
      metricValue = sport;
    }

    const added = addUnique({
      id: `live-garmin-w-${w.activityId ?? dt.ms}`,
      source: 'garmin',
      sourceLabel: 'GARMIN',
      dateLabel: dt.dateLabel,
      time: dt.time,
      timestampMs: dt.ms,
      metricValue,
      metricUnit,
      metricCaption: parts || sport,
      summary: km
        ? `${km} km ${sport}${durStr ? ` · ${durStr}` : ''}`
        : `${sport}${durStr ? ` · ${durStr}` : ''}${hrStr ? ` · ${hrStr}` : ''}`,
      peekTitle: `Garmin · ${sport}`,
      peekBody: parts || sport,
      peekMeta: ['GARMIN', dt.dateLabel],
    });
    if (added) counts.garminWorkouts++;
  }

  // 4. Garmin active daily summaries (top 5 most recent non-zero step days — avoids flooding with empty/old daily rows)
  const snapshotNowMs =
    typeof snapshot.generatedAt === 'string' && Number.isFinite(Date.parse(snapshot.generatedAt))
      ? Date.parse(snapshot.generatedAt)
      : Date.now();
  const rawDailies = Array.isArray(snapshot.garmin?.daily90d)
    ? snapshot.garmin.daily90d
    : Array.isArray(snapshot.garmin?.daily)
      ? snapshot.garmin.daily
      : [];
  const latestDailies = [...rawDailies]
    .filter((d) => typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day) && typeof d.steps === 'number' && d.steps > 0)
    .sort((a, b) => (b.day || '').localeCompare(a.day || ''))
    .slice(0, 5);
  for (const d of latestDailies) {
    const day = d.day!;
    const [y, m, dd] = day.split('-').map(Number);
    // Anchor completed past days at 21:00 UTC+8 (13:00 UTC); clamp current day to snapshot time so it never appears in the future
    const eveningMs = Date.UTC(y, m - 1, dd, 13, 0, 0);
    const dayMs = Math.min(eveningMs, snapshotNowMs);
    const dt = parseIsoToLocalDateTime(new Date(dayMs).toISOString());
    const timeStr = dt && dt.dateLabel === day ? dt.time : '21:00';
    const stepsFmt = d.steps!.toLocaleString('en-US');
    const sleepH =
      typeof d.sleepSec === 'number' && d.sleepSec > 0
        ? `${Math.floor(d.sleepSec / 3600)}h ${String(Math.round((d.sleepSec % 3600) / 60)).padStart(2, '0')}m sleep`
        : '';
    const rhr = typeof d.rhrBpm === 'number' && d.rhrBpm > 0 ? `${Math.round(d.rhrBpm)} bpm RHR` : '';
    const caption = [sleepH, rhr].filter(Boolean).join(' · ') || 'Garmin Daily Telemetry';
    const added = addUnique({
      id: `live-garmin-d-${day}`,
      source: 'garmin',
      sourceLabel: 'GARMIN',
      dateLabel: day,
      time: timeStr,
      timestampMs: dayMs,
      metricValue: stepsFmt,
      metricUnit: 'steps',
      metricCaption: caption,
      summary: `${stepsFmt} steps${sleepH ? ` · ${sleepH}` : ''}${rhr ? ` · ${rhr}` : ''}`,
      peekTitle: `Garmin Daily · ${day}`,
      peekBody: `${stepsFmt} steps · ${caption}`,
      peekMeta: ['GARMIN', day],
    });
    if (added) counts.garminDaily++;
  }

  // 5. NeoDB recent cultural logs (books/movies/TV/games/podcasts/music)
  const neodbRaw = Array.isArray(snapshot.neodb?.recentItems)
    ? snapshot.neodb.recentItems
    : Array.isArray(snapshot.neodb?.recent)
      ? snapshot.neodb.recent
      : [];
  for (const item of neodbRaw.slice(0, 40)) {
    const dt = parseIsoToLocalDateTime(item.createdTime);
    const title = (item.title || '').trim();
    if (!dt || !title) continue;
    const source: TapeSource = item.category === 'music' ? 'music' : 'fedi';
    const cat = (item.category || 'log').toUpperCase();
    const shelf = (item.shelfType || '').trim().toUpperCase();
    const ratingStr = formatNeoDbRating(item.rating);
    const ratingSuffix = ratingStr ? ` · ${ratingStr}` : '';
    const subtitleClean = (item.subtitle || '').replace(/\s+/g, ' ').trim();
    const body = (item.comment || subtitleClean || [cat, shelf, ratingStr].filter(Boolean).join(' · ')).trim();
    const added = addUnique({
      id: `live-neodb-${item.uuid ?? dt.ms}`,
      source,
      sourceLabel: 'NEODB',
      dateLabel: dt.dateLabel,
      time: dt.time,
      timestampMs: dt.ms,
      summary: `${cat} · ${title}${ratingSuffix}`,
      thumb: safeHttpUrl(item.coverUrl),
      externalUrl: safeHttpUrl(item.externalUrl),
      peekTitle: title,
      peekBody: body,
      peekMeta: ['NEODB', [cat, shelf, ratingStr].filter(Boolean).join(' · ') || dt.dateLabel],
    });
    if (added) counts.neodb++;
  }

  const entries = Array.from(byId.values());
  counts.total = entries.length;
  return { entries, counts };
}

function finalizeLiveEntries(rawList: Array<Omit<TapeEntry, 't' | 'lane'>>): TapeEntry[] {
  if (rawList.length === 0) return [];

  // Sort chronologically ascending for Tape layout & normalized `t` assignment
  const sortedAsc = [...rawList].sort((a, b) => a.timestampMs - b.timestampMs);
  const minMs = sortedAsc[0].timestampMs;
  const maxMs = sortedAsc[sortedAsc.length - 1].timestampMs;
  const spanMs = Math.max(86_400_000, maxMs - minMs);

  return sortedAsc.map((raw, idx) => {
    const norm = Math.max(0, Math.min(1, (raw.timestampMs - minMs) / spanMs));
    return {
      ...raw,
      t: Number((0.02 + norm * 0.96).toFixed(4)),
      lane: LANES[idx % LANES.length],
    };
  });
}

/**
 * Fetches 100% live `schemaVersion: 2` snapshot from `https://now-api.asyncx.top/api/latest.json`
 * using a simple CORS GET (zero preflight, zero fallback to fake/mock entries).
 */
export async function fetchLiveArchiveEntries(signal?: AbortSignal): Promise<LiveFeedResult> {
  const envBase = import.meta.env.VITE_NOW_DATA_BASE_URL?.trim();
  if (envBase && (envBase.toLowerCase() === 'off' || envBase.toLowerCase() === 'none')) {
    return { status: 'error', reason: 'Live feed disabled by configuration.' };
  }
  const rawBase = envBase || DEFAULT_NOW_API_BASE;
  const endpoint = resolveLatestEndpoint(rawBase);

  const timeoutCtrl = new AbortController();
  const timeoutId = window.setTimeout(() => timeoutCtrl.abort(), 10_000);

  const onParentAbort = () => timeoutCtrl.abort();
  signal?.addEventListener('abort', onParentAbort, { once: true });

  try {
    // Simple CORS GET (no non-safelisted headers) -> zero OPTIONS preflight, zero CORS errors
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: timeoutCtrl.signal,
    });
    if (!res.ok) {
      return { status: 'error', reason: `HTTP ${res.status}` };
    }

    const json = (await res.json()) as LatestFeedV2;
    if (!json || json.schemaVersion !== 2) {
      return { status: 'error', reason: 'Unsupported feed schema version.' };
    }

    const { entries: rawEntries, counts } = mapSnapshotToEntries(json);
    const entries = finalizeLiveEntries(rawEntries);
    return {
      status: 'ok',
      entries,
      generatedAt: json.generatedAt,
      counts,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network unavailable';
    return { status: 'error', reason: message };
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}
