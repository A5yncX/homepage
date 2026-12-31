/**
 * Pure Live Hydration & Same-Day `(day, source)` Aggregation Loader
 * (`asyncx-now-worker` schemaVersion: 2)
 *
 * - Fetches 100% live data from `https://now-api.asyncx.top/api/latest.json`
 *   (overridable via `VITE_NOW_DATA_BASE_URL`).
 * - Collapses multiple same-day items of the same source into ONE compact card per `(day, source)`:
 *     1. Apple Music (`music`): >= 2 plays on a day -> 1 card with `clusterCount`, lead cover, `children[]`
 *     2. Garmin (`garmin`): merges a day's daily summary (`steps / km / kcal / sleep / rhr`) and any
 *        same-day workouts/focus blocks into ONE card per day
 *     3. NeoDB (`neodb`), Fedi (`fedi`), Blog (`blog`): >= 2 items on a day -> 1 card with `clusterCount`
 *        and `children[]`; single-item days remain crisp single cards
 * - ZERO mock entries, ZERO seed arrays, ZERO fallback to fake articles/records.
 */

import type {
  DailyChildItem,
  DailyGarminSummary,
  TapeEntry,
  TapeSource,
} from './archive-entries.ts';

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
  distanceM?: number | null;
  activeKcal?: number | null;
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

export interface GroupedSourceCounts {
  blog: number;
  fedi: number;
  music: number;
  neodb: number;
  garmin: number;
  total: number;
}

export type LiveFeedResult =
  | {
      status: 'ok';
      entries: TapeEntry[];
      generatedAt?: string;
      counts: LiveSourceCounts;
      groupedCounts: GroupedSourceCounts;
    }
  | { status: 'error'; reason: string };

type RawEntry = Omit<TapeEntry, 't' | 'lane'>;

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

function safeMediaUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://')
  ) {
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

function formatSleepSec(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec) || sec <= 0) return '';
  const h = Math.floor(sec / 3600);
  const m = Math.round((sec % 3600) / 60);
  return `${h}h ${String(m).padStart(2, '0')}m sleep`;
}

function buildGarminDailySummary(d: NowGarminDaily): DailyGarminSummary {
  const steps = typeof d.steps === 'number' && d.steps > 0 ? Math.round(d.steps) : undefined;
  const distanceKm =
    typeof d.distanceM === 'number' && d.distanceM > 0
      ? (d.distanceM / 1000).toFixed(d.distanceM >= 10_000 ? 1 : 2)
      : undefined;
  const activeKcal =
    typeof d.activeKcal === 'number' && d.activeKcal > 0 ? Math.round(d.activeKcal) : undefined;
  const sleepText = formatSleepSec(d.sleepSec) || undefined;
  const rhrBpm = typeof d.rhrBpm === 'number' && d.rhrBpm > 0 ? Math.round(d.rhrBpm) : undefined;
  return { steps, distanceKm, activeKcal, sleepText, rhrBpm };
}

function formatGarminDailyCaption(s: DailyGarminSummary): string {
  const parts: string[] = [];
  if (s.distanceKm) parts.push(`${s.distanceKm} km`);
  if (s.activeKcal) parts.push(`${s.activeKcal} kcal`);
  if (s.sleepText) parts.push(s.sleepText);
  if (s.rhrBpm) parts.push(`${s.rhrBpm} bpm RHR`);
  return parts.join(' · ') || 'Garmin Daily Telemetry';
}

function computeGarminDayTime(day: string, snapshotNowMs: number): { ms: number; time: string } {
  const [y, m, dd] = day.split('-').map(Number);
  const eveningMs = Date.UTC(y, m - 1, dd, 13, 0, 0); // 21:00 UTC+8
  const dayMs = Math.min(eveningMs, snapshotNowMs);
  const dt = parseIsoToLocalDateTime(new Date(dayMs).toISOString());
  return {
    ms: dayMs,
    time: dt && dt.dateLabel === day ? dt.time : '21:00',
  };
}

function mapSnapshotToGroupedEntries(snapshot: LatestFeedV2): {
  entries: RawEntry[];
  rawCounts: LiveSourceCounts;
  groupedCounts: GroupedSourceCounts;
} {
  const rawCounts: LiveSourceCounts = {
    blog: 0,
    fedi: 0,
    music: 0,
    neodb: 0,
    garminWorkouts: 0,
    garminDaily: 0,
    focus: 0,
    total: 0,
  };

  const groupedCounts: GroupedSourceCounts = {
    blog: 0,
    fedi: 0,
    music: 0,
    neodb: 0,
    garmin: 0,
    total: 0,
  };

  const snapshotNowMs =
    typeof snapshot.generatedAt === 'string' && Number.isFinite(Date.parse(snapshot.generatedAt))
      ? Date.parse(snapshot.generatedAt)
      : Date.now();

  const out: RawEntry[] = [];

  // =========================================================================
  // 1. APPLE MUSIC (`music.recentPlays`) — deduplicated & grouped by calendarDay
  // =========================================================================
  interface NormalizedPlay {
    id: string;
    dateLabel: string;
    time: string;
    ms: number;
    title: string;
    artist: string;
    album: string;
    dur: string;
    thumb?: string;
    externalUrl?: string;
  }

  const playsByDay = new Map<string, NormalizedPlay[]>();
  const rawPlays = Array.isArray(snapshot.music?.recentPlays) ? snapshot.music.recentPlays : [];
  const lastTrackSeenMs = new Map<string, number>();
  const seenMusicIds = new Set<string>();

  for (const play of rawPlays) {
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

    const id = `live-music-${play.id ?? `${trackKey}-${dt.ms}`}`;
    if (seenMusicIds.has(id)) continue;
    seenMusicIds.add(id);

    rawCounts.music++;
    const item: NormalizedPlay = {
      id,
      dateLabel: dt.dateLabel,
      time: dt.time,
      ms: dt.ms,
      title,
      artist,
      album: (play.album || '').trim(),
      dur: formatDurationMs(play.durationMs),
      thumb: safeMediaUrl(play.artworkUrl),
      externalUrl: safeHttpUrl(play.appleUrl),
    };
    const list = playsByDay.get(dt.dateLabel) ?? [];
    list.push(item);
    playsByDay.set(dt.dateLabel, list);
  }

  for (const [day, list] of playsByDay.entries()) {
    list.sort((a, b) => b.ms - a.ms);
    const lead = list[0];
    groupedCounts.music++;

    if (list.length === 1) {
      out.push({
        id: lead.id,
        source: 'music',
        groupKind: 'music',
        sourceLabel: 'APPLE MUSIC',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        summary: lead.album ? `${lead.artist} — ${lead.title} (${lead.album})` : `${lead.artist} — ${lead.title}`,
        thumb: lead.thumb,
        externalUrl: lead.externalUrl,
        peekTitle: `${lead.title} — ${lead.artist}`,
        peekBody: lead.album ? `Apple Music · ${lead.album}` : 'Apple Music recent playback.',
        peekMeta: lead.dur ? ['APPLE MUSIC', lead.dur] : ['APPLE MUSIC', day],
      });
    } else {
      const uniqueArtists: string[] = [];
      for (const p of list) {
        if (!uniqueArtists.includes(p.artist)) uniqueArtists.push(p.artist);
        if (uniqueArtists.length >= 3) break;
      }
      const artistTail =
        uniqueArtists.length > 1
          ? uniqueArtists.join(' / ')
          : lead.artist;
      const children: DailyChildItem[] = list.map((p) => ({
        id: p.id,
        kind: 'music',
        time: p.time,
        timestampMs: p.ms,
        title: p.title,
        subtitle: p.album ? `${p.artist} · ${p.album}` : p.artist,
        meta: p.dur || undefined,
        thumb: p.thumb,
        externalUrl: p.externalUrl,
        linkLabel: p.externalUrl ? 'APPLE MUSIC ↗' : undefined,
      }));

      out.push({
        id: `live-music-day-${day}`,
        source: 'music',
        groupKind: 'music',
        sourceLabel: 'APPLE MUSIC',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        isPile: true,
        clusterCount: list.length,
        summary: `${lead.title} — ${artistTail}`,
        thumb: lead.thumb ?? list.find((p) => p.thumb)?.thumb,
        externalUrl: lead.externalUrl,
        peekTitle: `${list.length} 首听歌记录`,
        peekBody: `${day} · ${artistTail}`,
        peekMeta: ['APPLE MUSIC', `${list.length} TRACKS`],
        children,
      });
    }
  }

  // =========================================================================
  // 2. SIGNALS: Blog, Fedi, Focus — grouped by `(calendarDay, source)`
  // =========================================================================
  interface NormalizedSignal {
    id: string;
    source: 'blog' | 'fedi' | 'focus';
    dateLabel: string;
    time: string;
    ms: number;
    headline: string;
    body: string;
    externalUrl?: string;
    focusMins?: number | null;
  }

  const blogByDay = new Map<string, NormalizedSignal[]>();
  const fediByDay = new Map<string, NormalizedSignal[]>();
  const focusByDay = new Map<string, NormalizedSignal[]>();
  const seenSigIds = new Set<string>();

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
      const id = `live-blog-${sig.id ?? dt.ms}`;
      if (seenSigIds.has(id)) continue;
      seenSigIds.add(id);
      rawCounts.blog++;
      const list = blogByDay.get(dt.dateLabel) ?? [];
      list.push({
        id,
        source: 'blog',
        dateLabel: dt.dateLabel,
        time: dt.time,
        ms: dt.ms,
        headline,
        body: excerpt || headline,
        externalUrl: url,
      });
      blogByDay.set(dt.dateLabel, list);
    } else if (sig.source === 'fedi') {
      const body = excerpt || title;
      if (!body) continue;
      const id = `live-fedi-${sig.id ?? dt.ms}`;
      if (seenSigIds.has(id)) continue;
      seenSigIds.add(id);
      rawCounts.fedi++;
      const list = fediByDay.get(dt.dateLabel) ?? [];
      list.push({
        id,
        source: 'fedi',
        dateLabel: dt.dateLabel,
        time: dt.time,
        ms: dt.ms,
        headline: '@i@a-x.fyi',
        body,
        externalUrl: url,
      });
      fediByDay.set(dt.dateLabel, list);
    } else if (sig.source === 'focus') {
      const mins =
        typeof sig.meta?.focusMinutes === 'number' && Number.isFinite(sig.meta.focusMinutes)
          ? Math.round(sig.meta.focusMinutes)
          : null;
      const modeText = title || 'iOS Focus';
      const id = `live-focus-${sig.id ?? dt.ms}`;
      if (seenSigIds.has(id)) continue;
      seenSigIds.add(id);
      rawCounts.focus++;
      const list = focusByDay.get(dt.dateLabel) ?? [];
      list.push({
        id,
        source: 'focus',
        dateLabel: dt.dateLabel,
        time: dt.time,
        ms: dt.ms,
        headline: modeText,
        body: excerpt || `iOS Focus session (${modeText}).`,
        focusMins: mins,
      });
      focusByDay.set(dt.dateLabel, list);
    }
  }

  // Emit Blog cards (single or merged daily)
  for (const [day, list] of blogByDay.entries()) {
    list.sort((a, b) => b.ms - a.ms);
    const lead = list[0];
    groupedCounts.blog++;

    if (list.length === 1) {
      out.push({
        id: lead.id,
        source: 'blog',
        groupKind: 'blog',
        sourceLabel: 'BLOG',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        summary: lead.headline,
        externalUrl: lead.externalUrl,
        peekTitle: lead.headline,
        peekBody: lead.body,
        peekMeta: ['BLOG', day],
      });
    } else {
      const children: DailyChildItem[] = list.map((b) => ({
        id: b.id,
        kind: 'blog',
        time: b.time,
        timestampMs: b.ms,
        title: b.headline,
        subtitle: b.body !== b.headline ? b.body : undefined,
        externalUrl: b.externalUrl,
        linkLabel: 'READ ARTICLE →',
      }));
      out.push({
        id: `live-blog-day-${day}`,
        source: 'blog',
        groupKind: 'blog',
        sourceLabel: 'BLOG',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        isPile: true,
        clusterCount: list.length,
        summary: lead.headline,
        externalUrl: lead.externalUrl,
        peekTitle: `${list.length} 篇博客日志`,
        peekBody: lead.body,
        peekMeta: ['BLOG', `${list.length} POSTS`],
        children,
      });
    }
  }

  // Emit Fedi cards (single or merged daily)
  for (const [day, list] of fediByDay.entries()) {
    list.sort((a, b) => b.ms - a.ms);
    const lead = list[0];
    groupedCounts.fedi++;

    if (list.length === 1) {
      out.push({
        id: lead.id,
        source: 'fedi',
        groupKind: 'fedi',
        sourceLabel: 'FEDI',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        summary: lead.body,
        externalUrl: lead.externalUrl,
        peekTitle: '@i@a-x.fyi',
        peekBody: lead.body,
        peekMeta: ['FEDI', day],
      });
    } else {
      const children: DailyChildItem[] = list.map((f) => ({
        id: f.id,
        kind: 'fedi',
        time: f.time,
        timestampMs: f.ms,
        title: f.body,
        externalUrl: f.externalUrl,
        linkLabel: '@i@a-x.fyi ↗',
      }));
      out.push({
        id: `live-fedi-day-${day}`,
        source: 'fedi',
        groupKind: 'fedi',
        sourceLabel: 'FEDI',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        isPile: true,
        isChain: true,
        clusterCount: list.length,
        summary: lead.body,
        externalUrl: lead.externalUrl,
        peekTitle: `${list.length} 条动态`,
        peekBody: lead.body,
        peekMeta: ['FEDI', `${list.length} NOTES`],
        children,
      });
    }
  }

  // =========================================================================
  // 3. GARMIN (`garmin.recentWorkouts` + `garmin.daily90d` + `focus`)
  //    Always merge a day's daily summary and any same-day workouts into ONE card!
  // =========================================================================
  interface NormalizedWorkout {
    id: string;
    dateLabel: string;
    time: string;
    ms: number;
    sport: string;
    km: string | null;
    durStr: string;
    hrStr: string;
    kcalStr: string;
    metricValue: string;
    metricUnit?: string;
    parts: string;
    summary: string;
  }

  const workoutsByDay = new Map<string, NormalizedWorkout[]>();
  const seenWorkoutIds = new Set<string>();
  const workouts = Array.isArray(snapshot.garmin?.recentWorkouts)
    ? snapshot.garmin.recentWorkouts.slice(0, 30)
    : [];

  for (const w of workouts) {
    const dt = parseIsoToLocalDateTime(w.startedAt);
    if (!dt) continue;
    const id = `live-garmin-w-${w.activityId ?? dt.ms}`;
    if (seenWorkoutIds.has(id)) continue;
    seenWorkoutIds.add(id);

    rawCounts.garminWorkouts++;
    const km = typeof w.distanceM === 'number' && w.distanceM > 0 ? (w.distanceM / 1000).toFixed(1) : null;
    const durStr = formatDurationSec(w.durationSec);
    const hrStr = typeof w.avgHr === 'number' && w.avgHr > 0 ? `${Math.round(w.avgHr)} bpm avg` : '';
    const kcalStr = typeof w.calories === 'number' && w.calories > 0 ? `${Math.round(w.calories)} kcal` : '';
    const sport = (w.name || w.sportType || 'Workout').trim();
    const parts = [durStr, km ? `${km} km` : '', hrStr, kcalStr].filter(Boolean).join(' · ');

    let metricValue = km ?? durStr;
    let metricUnit: string | undefined = km ? 'km' : undefined;
    if (!metricValue && typeof w.calories === 'number' && w.calories > 0) {
      metricValue = String(Math.round(w.calories));
      metricUnit = 'kcal';
    }
    if (!metricValue) metricValue = sport;

    const summary = km
      ? `${km} km ${sport}${durStr ? ` · ${durStr}` : ''}`
      : `${sport}${durStr ? ` · ${durStr}` : ''}${hrStr ? ` · ${hrStr}` : ''}`;

    const list = workoutsByDay.get(dt.dateLabel) ?? [];
    list.push({
      id,
      dateLabel: dt.dateLabel,
      time: dt.time,
      ms: dt.ms,
      sport,
      km,
      durStr,
      hrStr,
      kcalStr,
      metricValue,
      metricUnit,
      parts: parts || sport,
      summary,
    });
    workoutsByDay.set(dt.dateLabel, list);
  }

  // Index all valid non-zero daily rows so every workout day can attach its full daily summary,
  // AND select top 5 most recent active daily days so recent non-workout days still appear cleanly.
  const rawDailies = Array.isArray(snapshot.garmin?.daily90d)
    ? snapshot.garmin.daily90d
    : Array.isArray(snapshot.garmin?.daily)
      ? snapshot.garmin.daily
      : [];
  const validDailies = [...rawDailies]
    .filter((d) => typeof d.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.day) && typeof d.steps === 'number' && d.steps > 0)
    .sort((a, b) => (b.day || '').localeCompare(a.day || ''));

  const dailyByDay = new Map<string, NowGarminDaily>();
  for (const d of validDailies) {
    if (d.day && !dailyByDay.has(d.day)) {
      dailyByDay.set(d.day, d);
    }
  }

  const recentDailyDays = new Set(validDailies.slice(0, 5).map((d) => d.day!));
  const garminDays = new Set<string>([
    ...workoutsByDay.keys(),
    ...focusByDay.keys(),
    ...recentDailyDays,
  ]);

  for (const day of garminDays) {
    const dayWorkouts = (workoutsByDay.get(day) ?? []).sort((a, b) => b.ms - a.ms);
    const dayFocus = (focusByDay.get(day) ?? []).sort((a, b) => b.ms - a.ms);
    const dayDailyRaw = dailyByDay.get(day);
    const dailySummary = dayDailyRaw ? buildGarminDailySummary(dayDailyRaw) : undefined;
    if (dayDailyRaw) rawCounts.garminDaily++;

    const totalItems = dayWorkouts.length + dayFocus.length + (dailySummary ? 1 : 0);
    if (totalItems === 0) continue;

    groupedCounts.garmin++;
    const dayAnchor = computeGarminDayTime(day, snapshotNowMs);

    // Case A: Single daily summary only (no workouts or focus sessions on that day)
    if (dailySummary && dayWorkouts.length === 0 && dayFocus.length === 0) {
      const stepsFmt = (dailySummary.steps ?? 0).toLocaleString('en-US');
      const caption = formatGarminDailyCaption(dailySummary);
      out.push({
        id: `live-garmin-d-${day}`,
        source: 'garmin',
        groupKind: 'garmin',
        sourceLabel: 'GARMIN',
        dateLabel: day,
        time: dayAnchor.time,
        timestampMs: dayAnchor.ms,
        metricValue: stepsFmt,
        metricUnit: 'steps',
        metricCaption: caption,
        summary: `${stepsFmt} steps${dailySummary.distanceKm ? ` · ${dailySummary.distanceKm} km` : ''}${dailySummary.rhrBpm ? ` · ${dailySummary.rhrBpm} bpm RHR` : ''}`,
        peekTitle: `Garmin Daily · ${day}`,
        peekBody: `${stepsFmt} steps · ${caption}`,
        peekMeta: ['GARMIN', day],
        garminDaily: dailySummary,
      });
      continue;
    }

    // Case B: Single workout only (no daily summary row in daily90d for that older date)
    if (!dailySummary && dayWorkouts.length === 1 && dayFocus.length === 0) {
      const w = dayWorkouts[0];
      out.push({
        id: w.id,
        source: 'garmin',
        groupKind: 'garmin',
        sourceLabel: 'GARMIN',
        dateLabel: day,
        time: w.time,
        timestampMs: w.ms,
        metricValue: w.metricValue,
        metricUnit: w.metricUnit,
        metricCaption: `${w.parts} · ${w.sport}`,
        summary: w.summary,
        peekTitle: `Garmin · ${w.sport}`,
        peekBody: w.parts,
        peekMeta: ['GARMIN', day],
      });
      continue;
    }

    // Case C: Single focus session only
    if (!dailySummary && dayWorkouts.length === 0 && dayFocus.length === 1) {
      const f = dayFocus[0];
      out.push({
        id: f.id,
        source: 'garmin',
        groupKind: 'garmin',
        sourceLabel: 'FOCUS',
        dateLabel: day,
        time: f.time,
        timestampMs: f.ms,
        metricValue: f.focusMins != null ? String(f.focusMins) : f.headline,
        metricUnit: f.focusMins != null ? 'min' : undefined,
        metricCaption: f.body,
        summary: f.focusMins != null ? `${f.focusMins} min Deep Work · ${f.headline}` : `${f.headline} · ${f.body}`,
        peekTitle: f.headline,
        peekBody: f.body,
        peekMeta: ['FOCUS', day],
      });
      continue;
    }

    // Case D: Merged Garmin day (daily summary + workout(s) and/or >= 2 workouts/focus blocks)
    const children: DailyChildItem[] = [];
    for (const w of dayWorkouts) {
      children.push({
        id: w.id,
        kind: 'garmin-workout',
        time: w.time,
        timestampMs: w.ms,
        title: w.km ? `${w.sport} · ${w.km} km` : w.sport,
        subtitle: w.parts,
        meta: w.durStr || undefined,
      });
    }
    for (const f of dayFocus) {
      children.push({
        id: f.id,
        kind: 'focus',
        time: f.time,
        timestampMs: f.ms,
        title: f.focusMins != null ? `${f.headline} · ${f.focusMins} min` : f.headline,
        subtitle: f.body,
      });
    }
    if (dailySummary) {
      const stepsFmt = (dailySummary.steps ?? 0).toLocaleString('en-US');
      children.push({
        id: `live-garmin-d-${day}`,
        kind: 'garmin-daily',
        time: dayAnchor.time,
        timestampMs: dayAnchor.ms,
        title: `每日健康 · ${stepsFmt} steps`,
        subtitle: formatGarminDailyCaption(dailySummary),
      });
    }
    children.sort((a, b) => b.timestampMs - a.timestampMs);

    const leadWorkout = dayWorkouts[0];
    const leadTs = Math.max(
      leadWorkout ? leadWorkout.ms : 0,
      dayFocus[0] ? dayFocus[0].ms : 0,
      dailySummary ? dayAnchor.ms : 0
    );
    const leadDt = parseIsoToLocalDateTime(new Date(leadTs).toISOString());
    const leadTime = leadWorkout?.time ?? dayFocus[0]?.time ?? leadDt?.time ?? dayAnchor.time;

    const stepsTag = dailySummary?.steps ? `${dailySummary.steps.toLocaleString('en-US')} steps` : '';
    const leadSummary = leadWorkout
      ? [leadWorkout.summary, stepsTag].filter(Boolean).join(' · ')
      : [stepsTag, dayFocus[0]?.headline].filter(Boolean).join(' · ');

    const headerTitle =
      dayWorkouts.length > 0 && dailySummary
        ? `${dayWorkouts.length} 次训练 · 每日健康`
        : dayWorkouts.length > 1
          ? `${dayWorkouts.length} 次训练记录`
          : `${totalItems} 条健康与专注记录`;

    out.push({
      id: `live-garmin-day-${day}`,
      source: 'garmin',
      groupKind: 'garmin',
      sourceLabel: 'GARMIN',
      dateLabel: day,
      time: leadTime,
      timestampMs: leadTs,
      isPile: true,
      clusterCount: totalItems,
      metricValue: leadWorkout ? leadWorkout.metricValue : dailySummary?.steps?.toLocaleString('en-US'),
      metricUnit: leadWorkout ? leadWorkout.metricUnit : dailySummary?.steps ? 'steps' : undefined,
      metricCaption: dailySummary ? formatGarminDailyCaption(dailySummary) : leadWorkout?.parts,
      summary: leadSummary,
      peekTitle: headerTitle,
      peekBody: dailySummary ? formatGarminDailyCaption(dailySummary) : leadWorkout?.parts || day,
      peekMeta: ['GARMIN', `${totalItems} RECORDS`],
      children,
      garminDaily: dailySummary,
    });
  }

  // =========================================================================
  // 4. NEODB (`neodb.recentItems` / `neodb.recent`) — grouped by calendarDay
  // =========================================================================
  interface NormalizedNeoDb {
    id: string;
    dateLabel: string;
    time: string;
    ms: number;
    category: string;
    catUpper: string;
    shelf: string;
    ratingStr: string;
    title: string;
    body: string;
    thumb?: string;
    externalUrl?: string;
  }

  const neodbByDay = new Map<string, NormalizedNeoDb[]>();
  const seenNeoDbIds = new Set<string>();
  const neodbRaw = Array.isArray(snapshot.neodb?.recentItems)
    ? snapshot.neodb.recentItems
    : Array.isArray(snapshot.neodb?.recent)
      ? snapshot.neodb.recent
      : [];

  for (const item of neodbRaw.slice(0, 60)) {
    const dt = parseIsoToLocalDateTime(item.createdTime);
    const title = (item.title || '').trim();
    if (!dt || !title) continue;
    const id = `live-neodb-${item.uuid ?? dt.ms}`;
    if (seenNeoDbIds.has(id)) continue;
    seenNeoDbIds.add(id);

    rawCounts.neodb++;
    const category = (item.category || 'log').trim().toLowerCase();
    const catUpper = category.toUpperCase();
    const shelf = (item.shelfType || '').trim().toUpperCase();
    const ratingStr = formatNeoDbRating(item.rating);
    const subtitleClean = (item.subtitle || '').replace(/\s+/g, ' ').trim();
    const body = (item.comment || subtitleClean || [catUpper, shelf, ratingStr].filter(Boolean).join(' · ')).trim();

    const list = neodbByDay.get(dt.dateLabel) ?? [];
    list.push({
      id,
      dateLabel: dt.dateLabel,
      time: dt.time,
      ms: dt.ms,
      category,
      catUpper,
      shelf,
      ratingStr,
      title,
      body,
      thumb: safeMediaUrl(item.coverUrl),
      externalUrl: safeHttpUrl(item.externalUrl),
    });
    neodbByDay.set(dt.dateLabel, list);
  }

  for (const [day, list] of neodbByDay.entries()) {
    list.sort((a, b) => b.ms - a.ms);
    const lead = list[0];
    groupedCounts.neodb++;

    // Keep source filter mapping compatible with All / Music / Blog / Fedi / Garmin
    const source: TapeSource = list.every((i) => i.category === 'music') ? 'music' : 'fedi';

    if (list.length === 1) {
      const ratingSuffix = lead.ratingStr ? ` · ${lead.ratingStr}` : '';
      out.push({
        id: lead.id,
        source,
        groupKind: 'neodb',
        sourceLabel: 'NEODB',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        summary: `${lead.catUpper} · ${lead.title}${ratingSuffix}`,
        thumb: lead.thumb,
        externalUrl: lead.externalUrl,
        peekTitle: lead.title,
        peekBody: lead.body,
        peekMeta: ['NEODB', [lead.catUpper, lead.shelf, lead.ratingStr].filter(Boolean).join(' · ') || day],
      });
    } else {
      const uniqueCats: string[] = [];
      for (const n of list) {
        if (!uniqueCats.includes(n.catUpper)) uniqueCats.push(n.catUpper);
      }
      const children: DailyChildItem[] = list.map((n) => ({
        id: n.id,
        kind: 'neodb',
        time: n.time,
        timestampMs: n.ms,
        title: n.title,
        subtitle: n.body,
        meta: [n.catUpper, n.shelf, n.ratingStr].filter(Boolean).join(' · '),
        thumb: n.thumb,
        externalUrl: n.externalUrl,
        linkLabel: n.externalUrl ? 'NEODB ↗' : undefined,
      }));

      out.push({
        id: `live-neodb-day-${day}`,
        source,
        groupKind: 'neodb',
        sourceLabel: 'NEODB',
        dateLabel: day,
        time: lead.time,
        timestampMs: lead.ms,
        isPile: true,
        clusterCount: list.length,
        summary: `${lead.catUpper} · ${lead.title}`,
        thumb: lead.thumb ?? list.find((n) => n.thumb)?.thumb,
        externalUrl: lead.externalUrl,
        peekTitle: `${list.length} 条书影音记录`,
        peekBody: `${day} · ${uniqueCats.join(' / ')}`,
        peekMeta: ['NEODB', `${list.length} ITEMS`],
        children,
      });
    }
  }

  rawCounts.total =
    rawCounts.blog +
    rawCounts.fedi +
    rawCounts.music +
    rawCounts.neodb +
    rawCounts.garminWorkouts +
    rawCounts.garminDaily +
    rawCounts.focus;

  groupedCounts.total = out.length;
  return { entries: out, rawCounts, groupedCounts };
}

function finalizeLiveEntries(rawList: RawEntry[]): TapeEntry[] {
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
 * and groups same-day items per `(calendarDay, source)` with zero mock entries or fallbacks.
 */
export async function fetchLiveArchiveEntries(signal?: AbortSignal): Promise<LiveFeedResult> {
  // Offline single-file preview embeds a freshly fetched real `now-api.asyncx.top` snapshot (zero mock data, zero network calls)
  const embeddedSnapshot = (window as unknown as { __AX_OFFLINE_SNAPSHOT__?: LatestFeedV2 })
    .__AX_OFFLINE_SNAPSHOT__;
  if (embeddedSnapshot && embeddedSnapshot.schemaVersion === 2) {
    const { entries: groupedRaw, rawCounts, groupedCounts } = mapSnapshotToGroupedEntries(embeddedSnapshot);
    const entries = finalizeLiveEntries(groupedRaw);
    return {
      status: 'ok',
      entries,
      generatedAt: embeddedSnapshot.generatedAt,
      counts: rawCounts,
      groupedCounts,
    };
  }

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

    const { entries: groupedRaw, rawCounts, groupedCounts } = mapSnapshotToGroupedEntries(json);
    const entries = finalizeLiveEntries(groupedRaw);
    return {
      status: 'ok',
      entries,
      generatedAt: json.generatedAt,
      counts: rawCounts,
      groupedCounts,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Network unavailable';
    return { status: 'error', reason: message };
  } finally {
    window.clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}
