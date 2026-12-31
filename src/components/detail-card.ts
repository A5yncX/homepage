/**
 * ASYNCX Single-Focus Detail Card Renderer
 * Shared by Tape `#peek` floating card and Thread right-side outer detail panel.
 * Escapes all dynamic text via `escapeHtml` before HTML interpolation and routes
 * Blog / Fediverse actions directly to real external URLs with `noopener noreferrer`.
 */

import type { TapeEntry } from './tape-deck.ts';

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

export function renderSingleFocusCardHTML(
  entry: TapeEntry,
  options: { closeAttr: string }
): string {
  const { closeAttr } = options;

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

  // Archetype 1: Garmin / Focus -> Single monumental KPI + 1 minimalist caption line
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

  // Archetype 2: Music -> Crisp cover artwork -> Track title + short note + optional Apple Music / NeoDB link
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
