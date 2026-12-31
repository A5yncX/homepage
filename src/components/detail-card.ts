/**
 * ASYNCX Single-Focus Detail Card Renderer
 * Shared by Tape `#peek` floating/docked card and Thread right-side outer detail panel.
 * Supports both concise single-entry detail cards and tall scrollable daily aggregated long cards.
 * Escapes all dynamic text via `escapeHtml` before HTML interpolation and routes
 * external actions directly to real URLs with `noopener noreferrer`.
 */

import type { DailyChildItem, DailyGarminSummary, TapeEntry } from '../data/archive-entries.ts';

export const EXTERNAL_URLS = {
  blog: 'https://blog.asyncx.top',
  now: 'https://now.asyncx.top',
  github: 'https://github.com/A5yncX',
  fediverse: 'https://fedi.a-x.fyi/@i',
} as const;

export function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isGroupedEntry(entry: TapeEntry): boolean {
  return Array.isArray(entry.children) && entry.children.length >= 2;
}

function renderOfflineMonoSleeveSvg(title: string, subtitle: string): string {
  const safeTitle = escapeHtml(title.slice(0, 28));
  const safeSub = escapeHtml(subtitle.slice(0, 14));
  return `
    <div class="ax-detail-sleeve" aria-hidden="true">
      <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice">
        <rect width="320" height="180" fill="var(--ax-surface-raised)" />
        <line x1="20" y1="20" x2="300" y2="20" stroke="var(--line-inner)" stroke-width="1" />
        <line x1="20" y1="160" x2="300" y2="160" stroke="var(--line-inner)" stroke-width="1" />
        <circle cx="160" cy="90" r="46" fill="none" stroke="var(--line-outer)" stroke-width="1" />
        <circle cx="160" cy="90" r="14" fill="none" stroke="var(--ax-accent)" stroke-width="1.2" />
        <circle cx="160" cy="90" r="2.5" fill="var(--ax-ink)" />
        <text x="24" y="38" fill="var(--ax-ink-muted)" font-size="9" font-family="Share Tech Mono, monospace" letter-spacing="1.4">ARCHIVE AUDIO</text>
        <text x="24" y="148" fill="var(--ax-ink-secondary)" font-size="10" font-family="Share Tech Mono, monospace">${safeTitle}</text>
        <text x="296" y="148" text-anchor="end" fill="var(--ax-ink-muted)" font-size="9" font-family="Share Tech Mono, monospace">${safeSub}</text>
      </svg>
    </div>
  `;
}

function renderGarminDailyStrip(daily: DailyGarminSummary): string {
  const cells: Array<{ label: string; value: string }> = [];
  if (typeof daily.steps === 'number' && daily.steps > 0) {
    cells.push({ label: 'STEPS', value: daily.steps.toLocaleString('en-US') });
  }
  if (daily.distanceKm) {
    cells.push({ label: 'DIST', value: `${daily.distanceKm} km` });
  }
  if (typeof daily.activeKcal === 'number' && daily.activeKcal > 0) {
    cells.push({ label: 'ACTIVE', value: `${daily.activeKcal} kcal` });
  }
  if (typeof daily.rhrBpm === 'number' && daily.rhrBpm > 0) {
    cells.push({ label: 'RHR', value: `${daily.rhrBpm} bpm` });
  }
  if (cells.length === 0 && !daily.sleepText) return '';

  const cellsHtml = cells
    .map(
      (c) => `
      <div class="ax-long-kpi-cell">
        <span class="ax-long-kpi-val">${escapeHtml(c.value)}</span>
        <span class="ax-long-kpi-lbl">${escapeHtml(c.label)}</span>
      </div>
    `
    )
    .join('');

  const sleepHtml = daily.sleepText
    ? `<div class="ax-long-kpi-sub">${escapeHtml(daily.sleepText)}</div>`
    : '';

  return `
    <div class="ax-long-garmin-strip">
      <div class="ax-long-kpi-grid">${cellsHtml}</div>
      ${sleepHtml}
    </div>
  `;
}

function renderLongListItem(item: DailyChildItem): string {
  const thumbCls = item.kind === 'neodb' ? 'ax-long-thumb ax-long-thumb--poster' : 'ax-long-thumb';
  const thumbHtml = item.thumb
    ? `<img class="${thumbCls}" src="${escapeHtml(item.thumb)}" alt="" loading="lazy" />`
    : '';

  const metaParts = [item.time, item.meta].filter(Boolean).map((p) => escapeHtml(p!));
  const metaHtml = metaParts.length > 0 ? `<span class="ax-long-item-meta">${metaParts.join(' · ')}</span>` : '';

  const subtitleHtml = item.subtitle
    ? `<p class="ax-long-item-sub">${escapeHtml(item.subtitle)}</p>`
    : '';

  const linkHtml = item.externalUrl
    ? `<a href="${escapeHtml(item.externalUrl)}" target="_blank" rel="noopener noreferrer" class="ax-long-item-link obys-link">${escapeHtml(item.linkLabel || 'OPEN ↗')}</a>`
    : '';

  const titleInner = item.externalUrl && (item.kind === 'music' || item.kind === 'neodb')
    ? `<a href="${escapeHtml(item.externalUrl)}" target="_blank" rel="noopener noreferrer" class="ax-long-item-title-link">${escapeHtml(item.title)}</a>`
    : escapeHtml(item.title);

  const footerRow =
    metaHtml || linkHtml
      ? `<div class="ax-long-item-foot">${metaHtml}${linkHtml}</div>`
      : '';

  return `
    <article class="ax-long-item ax-long-item--${escapeHtml(item.kind)}" role="listitem" data-child-id="${escapeHtml(item.id)}">
      ${thumbHtml}
      <div class="ax-long-item-body">
        <div class="ax-long-item-title">${titleInner}</div>
        ${subtitleHtml}
        ${footerRow}
      </div>
    </article>
  `;
}

function renderTallGroupCardHTML(entry: TapeEntry, closeAttr: string): string {
  const allChildren = entry.children ?? [];
  const totalCount = entry.clusterCount ?? allChildren.length;
  const headerMeta = escapeHtml(`${entry.dateLabel} · ${entry.sourceLabel} · ×${totalCount}`);

  // When a Garmin day card displays the dedicated daily summary strip at top,
  // avoid repeating the daily summary row inside the workout list below.
  const hasGarminStrip = entry.groupKind === 'garmin' && Boolean(entry.garminDaily);
  const visibleRows = hasGarminStrip
    ? allChildren.filter((c) => c.kind !== 'garmin-daily')
    : allChildren;
  const garminStripHtml =
    hasGarminStrip && entry.garminDaily ? renderGarminDailyStrip(entry.garminDaily) : '';

  const rowsHtml = visibleRows.map(renderLongListItem).join('');

  return `
    <div class="ax-focus-card ax-focus-card--tall" data-tall-card>
      <div class="ax-focus-tall-head">
        <header class="ax-focus-head">
          <span class="ax-focus-kicker">${headerMeta}</span>
          <button type="button" class="ax-focus-close" ${closeAttr} aria-label="Close detail">×</button>
        </header>
        <h3 class="ax-focus-title">${escapeHtml(entry.peekTitle)}</h3>
        ${garminStripHtml}
      </div>
      <div class="ax-long-list" data-lenis-prevent role="list" aria-label="${escapeHtml(entry.peekTitle)}">
        ${rowsHtml}
      </div>
    </div>
  `;
}

export function renderSingleFocusCardHTML(
  entry: TapeEntry,
  options: { closeAttr: string }
): string {
  const { closeAttr } = options;

  // Aggregated daily card -> Tall scrollable long card ("高 height 长卡片")
  if (isGroupedEntry(entry)) {
    return renderTallGroupCardHTML(entry, closeAttr);
  }

  const headerMeta = escapeHtml(
    entry.source === 'music'
      ? `${entry.sourceLabel} · ${entry.time}`
      : `${entry.sourceLabel} · ${entry.dateLabel}`
  );

  const headerHtml = `
    <header class="ax-focus-head">
      <span class="ax-focus-kicker">${headerMeta}</span>
      <button type="button" class="ax-focus-close" ${closeAttr} aria-label="Close detail">×</button>
    </header>
  `;

  // Archetype 1: Garmin / Focus -> Single monumental KPI + minimalist caption line
  if (entry.source === 'garmin') {
    const bigVal = escapeHtml(entry.metricValue || '—');
    const bigUnit = entry.metricUnit
      ? `<span class="ax-focus-unit">${escapeHtml(entry.metricUnit)}</span>`
      : '';
    const caption = escapeHtml(entry.metricCaption || entry.summary);
    const ariaVal = escapeHtml(`${entry.metricValue || '—'} ${entry.metricUnit || ''}`.trim());
    return `
      <div class="ax-focus-card ax-focus-card--metric">
        ${headerHtml}
        <div class="ax-focus-kpi" aria-label="${ariaVal}">
          <span class="ax-focus-kpi-num">${bigVal}</span>${bigUnit}
        </div>
        <p class="ax-focus-caption">${caption}</p>
      </div>
    `;
  }

  // Archetype 2: Music -> Crisp cover artwork -> Track title + short note + optional link
  if (entry.source === 'music') {
    const coverHtml = entry.thumb
      ? `<div class="ax-focus-cover"><img src="${escapeHtml(entry.thumb)}" alt="${escapeHtml(entry.peekTitle)}" /></div>`
      : renderOfflineMonoSleeveSvg(entry.peekTitle, entry.peekMeta[1] || entry.time);

    const musicActionHtml = entry.externalUrl
      ? `
      <div class="ax-focus-action">
        <a href="${escapeHtml(entry.externalUrl)}" target="_blank" rel="noopener noreferrer" class="ax-focus-read-link obys-link" data-external-music>${entry.sourceLabel === 'NEODB' ? 'NEODB ↗' : 'APPLE MUSIC ↗'}</a>
      </div>
    `
      : '';

    return `
      <div class="ax-focus-card ax-focus-card--media">
        ${headerHtml}
        ${coverHtml}
        <h3 class="ax-focus-title">${escapeHtml(entry.peekTitle)}</h3>
        <p class="ax-focus-note">${escapeHtml(entry.peekBody)}</p>
        ${musicActionHtml}
      </div>
    `;
  }

  // Archetype 3: Blog / Fedi / NeoDB -> Optional cover -> Crisp title -> clean prose + external link
  const threadHtml = entry.peekThread
    ? `<ol class="ax-focus-subthread">${entry.peekThread.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ol>`
    : '';

  const coverHtml = entry.thumb
    ? `<div class="ax-focus-cover"><img src="${escapeHtml(entry.thumb)}" alt="${escapeHtml(entry.peekTitle)}" /></div>`
    : '';

  const blogTitle = escapeHtml(entry.source === 'blog' ? entry.summary : entry.peekTitle);
  let externalActionHtml = '';
  if (entry.source === 'blog') {
    const href = entry.externalUrl ? escapeHtml(entry.externalUrl) : EXTERNAL_URLS.blog;
    externalActionHtml = `
      <div class="ax-focus-action">
        <a href="${href}" target="_blank" rel="noopener noreferrer" class="ax-focus-read-link obys-link" data-external-article>READ ARTICLE →</a>
      </div>
    `;
  } else if (entry.source === 'fedi') {
    const href = entry.externalUrl ? escapeHtml(entry.externalUrl) : EXTERNAL_URLS.fediverse;
    const label = entry.sourceLabel === 'NEODB' ? 'NEODB ↗' : '@i@a-x.fyi ↗';
    externalActionHtml = `
      <div class="ax-focus-action">
        <a href="${href}" target="_blank" rel="noopener noreferrer" class="ax-focus-read-link obys-link" data-external-fedi>${label}</a>
      </div>
    `;
  }

  return `
    <div class="ax-focus-card ax-focus-card--text">
      ${headerHtml}
      ${coverHtml}
      <h3 class="ax-focus-title">${blogTitle}</h3>
      <p class="ax-focus-prose">${escapeHtml(entry.peekBody)}</p>
      ${threadHtml}
      ${externalActionHtml}
    </div>
  `;
}
