/**
 * ASYNCX Centered Alternating `ex.st/thread` Chronological Stream + Outer-Edge Detail Card
 * Iteration 8 (D26):
 *  - 1px vertical spine centered precisely at 50% of the viewport/canvas
 *  - Entries alternate left & right off the central spine with short 1px horizontal leaders,
 *    gracefully collapsing to a left-spine single column on narrow viewports (<= 820px)
 *  - Clicking an entry smoothly shifts the centered thread left via GPU transform (280ms power3.out)
 *    while the Single-Focus Detail Card slides in cleanly from the outer right edge of the body
 *  - Symmetric exit on `×`, `Escape`, or empty whitespace click glides the thread back to 50% center
 *  - Pixel-exact spine sync (`diffPx: 0.000px`) updated on every animation frame
 *  - Interruptible GSAP Flip filter transitions & exposed geometry snapshots for Thread ⇄ Tape morph
 */

import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
import {
  renderIconSvg,
  type TapeEntry,
  type TapeFilter,
} from './tape-deck.ts';
import {
  renderOdometerHTML,
  enhanceTelemetryNumbersHTML,
  rollOdometers,
} from '../motion/odometer.ts';
import { renderSingleFocusCardHTML, isGroupedEntry, escapeHtml } from './detail-card.ts';

gsap.registerPlugin(Flip);

export interface ThreadStreamCallbacks {
  onQuietChange: (isQuiet: boolean) => void;
  onSpineMove: () => void;
  onRetry?: () => void;
}

export interface ThreadRowSnapshot {
  id: string;
  entry: TapeEntry;
  rect: DOMRect;
  side: 'left' | 'right';
}

interface DayGroup {
  monthKey: string;
  yearStr: string;
  monthShort: string;
  dayKey: string;
  dayNum: string;
  weekday: string;
  entries: TapeEntry[];
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseDateMeta(isoDate: string): {
  monthKey: string;
  yearStr: string;
  monthShort: string;
  dayNum: string;
  weekday: string;
} {
  const [yStr, mStr, dStr] = isoDate.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return {
    monthKey: `${yStr}-${mStr}`,
    yearStr: yStr,
    monthShort: MONTH_NAMES[m - 1] ?? mStr,
    dayNum: String(d).padStart(2, '0'),
    weekday: DAY_NAMES[dt.getUTCDay()] ?? '',
  };
}

function sortNewestFirst(entries: TapeEntry[]): TapeEntry[] {
  return [...entries].sort((a, b) => {
    if (b.timestampMs !== a.timestampMs) return b.timestampMs - a.timestampMs;
    const ka = `${a.dateLabel} ${a.time}`;
    const kb = `${b.dateLabel} ${b.time}`;
    return kb.localeCompare(ka);
  });
}

function groupByDateNewestFirst(entries: TapeEntry[]): DayGroup[] {
  const sorted = sortNewestFirst(entries);
  const groups: DayGroup[] = [];
  const map = new Map<string, DayGroup>();

  for (const entry of sorted) {
    let g = map.get(entry.dateLabel);
    if (!g) {
      const meta = parseDateMeta(entry.dateLabel);
      g = {
        monthKey: meta.monthKey,
        yearStr: meta.yearStr,
        monthShort: meta.monthShort,
        dayKey: entry.dateLabel,
        dayNum: meta.dayNum,
        weekday: meta.weekday,
        entries: [],
      };
      map.set(entry.dateLabel, g);
      groups.push(g);
    }
    g.entries.push(entry);
  }
  return groups;
}

export class ThreadStreamController {
  private host: HTMLElement;
  private callbacks: ThreadStreamCallbacks;
  private entries: TapeEntry[] = [];
  private feedStatus: 'loading' | 'ready' | 'error' = 'loading';
  private errorReason = '';
  private filter: TapeFilter = 'all';
  private activeId: string | null = null;
  private hasRolledOnce = false;
  private resizeObserver: ResizeObserver | null = null;
  private detailTween: gsap.core.Timeline | null = null;
  private cleanupFns: Array<() => void> = [];

  constructor(host: HTMLElement, callbacks: ThreadStreamCallbacks) {
    this.host = host;
    this.callbacks = callbacks;
    this.render();
    rollOdometers(this.host, true);
    this.bindEvents();
    this.observeSpine();
  }

  /**
   * Measures the EXACT rendered center X of the `1px` CSS `.ax-thread-spine`
   * relative to the fixed WebGL2 canvas rect (immune to scrollbar width / DPR!).
   */
  public getSpineMetrics(canvasEl?: HTMLCanvasElement | null): {
    spineCenterX: number;
    canvasLeft: number;
    canvasWidth: number;
    spineXNorm: number;
  } {
    const spineEl = this.host.querySelector<HTMLElement>('[data-thread-spine]');
    const canvasRect = canvasEl
      ? canvasEl.getBoundingClientRect()
      : { left: 0, width: document.documentElement.clientWidth || window.innerWidth };
    const cWidth = Math.max(1, canvasRect.width);

    if (!spineEl) {
      const fallbackX = canvasRect.left + cWidth * 0.5;
      return {
        spineCenterX: fallbackX,
        canvasLeft: canvasRect.left,
        canvasWidth: cWidth,
        spineXNorm: 0.5,
      };
    }

    const r = spineEl.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      const fallbackX = canvasRect.left + cWidth * 0.5;
      return {
        spineCenterX: fallbackX,
        canvasLeft: canvasRect.left,
        canvasWidth: cWidth,
        spineXNorm: 0.5,
      };
    }
    const spineCenterX = r.left + r.width * 0.5;
    const spineXNorm = Math.max(0.02, Math.min(0.98, (spineCenterX - canvasRect.left) / cWidth));
    return {
      spineCenterX,
      canvasLeft: canvasRect.left,
      canvasWidth: cWidth,
      spineXNorm,
    };
  }

  public getSpineElement(): HTMLElement | null {
    return this.host.querySelector<HTMLElement>('[data-thread-spine]');
  }

  public setFeedStatus(status: 'loading' | 'error', reason = ''): void {
    this.feedStatus = status;
    this.errorReason = reason;
    if (status === 'error' && this.entries.length === 0) {
      this.activeId = null;
      this.callbacks.onQuietChange(false);
    }
    this.render();
    this.observeSpine();
    this.callbacks.onSpineMove();
  }

  public setEntries(nextEntries: TapeEntry[]): void {
    if (!Array.isArray(nextEntries)) return;
    this.entries = nextEntries;
    this.feedStatus = 'ready';
    this.errorReason = '';
    if (this.activeId && !this.getFilteredSorted().some((e) => e.id === this.activeId)) {
      this.activeId = null;
      this.callbacks.onQuietChange(false);
    }
    this.render();
    rollOdometers(this.host, true);
    this.observeSpine();
    if (this.activeId) {
      const col = this.host.querySelector<HTMLElement>('[data-thread-col]');
      const panel = this.host.querySelector<HTMLElement>('[data-side-detail]');
      if (col) gsap.set(col, { x: this.computeColumnShiftPx() });
      if (panel) {
        panel.hidden = false;
        gsap.set(panel, { x: 0, xPercent: 0, yPercent: -50, opacity: 1 });
      }
    }
    this.callbacks.onSpineMove();
  }

  /**
   * Captures current rendered rects of Thread rows for seamless Thread ⇄ Tape morphing.
   */
  public getRowSnapshots(): ThreadRowSnapshot[] {
    const entryMap = new Map(this.entries.map((e) => [e.id, e]));
    const snaps: ThreadRowSnapshot[] = [];
    this.host.querySelectorAll<HTMLElement>('[data-trace-id]').forEach((itemEl) => {
      const id = itemEl.dataset.traceId;
      if (!id) return;
      const entry = entryMap.get(id);
      if (!entry) return;
      const rowBtn = itemEl.querySelector<HTMLElement>('[data-trace-toggle]') || itemEl;
      const rect = rowBtn.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const side: 'left' | 'right' = itemEl.classList.contains('is-left') ? 'left' : 'right';
      snaps.push({ id, entry, rect, side });
    });
    return snaps;
  }

  public triggerOdometerRoll(): void {
    if (this.hasRolledOnce || this.entries.length === 0) return;
    this.hasRolledOnce = true;
    rollOdometers(this.host, false);
  }

  public getActiveId(): string | null {
    return this.activeId;
  }

  public isReadingQuiet(): boolean {
    return this.activeId !== null;
  }

  /** Compute symmetric GPU horizontal shift for `.ax-thread-column` when outer detail opens */
  private computeColumnShiftPx(): number {
    const vw = window.innerWidth;
    if (vw < 980) return 0;
    const panelW = Math.min(420, Math.max(336, vw * 0.27));
    return -Math.round(panelW * 0.5);
  }

  public setFilter(filter: TapeFilter): void {
    if (this.filter === filter) return;
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const flipTargets = this.host.querySelectorAll('.ax-trace-day-group, .ax-trace-item, .ax-trace-month-row');
    const state = !reduceMotion && flipTargets.length > 0 ? Flip.getState(flipTargets) : null;

    const wasDetailOpen = this.activeId !== null;
    this.filter = filter;
    const filteredList = this.getFilteredSorted();
    let detailSwitched = false;

    if (wasDetailOpen) {
      if (filteredList.length === 0) {
        this.activeId = null;
        this.callbacks.onQuietChange(false);
      } else if (!filteredList.some((e) => e.id === this.activeId)) {
        this.activeId = filteredList[0].id;
        detailSwitched = true;
      }
    }

    this.render();
    rollOdometers(this.host, true);
    this.observeSpine();

    // Preserve shifted column offset cleanly if detail remains open
    const col = this.host.querySelector<HTMLElement>('[data-thread-col]');
    const panel = this.host.querySelector<HTMLElement>('[data-side-detail]');
    if (this.activeId) {
      if (col) gsap.set(col, { x: this.computeColumnShiftPx() });
      if (panel) {
        panel.hidden = false;
        gsap.set(panel, { x: 0, xPercent: 0, yPercent: -50, opacity: 1 });
      }
      if (detailSwitched && !reduceMotion) {
        this.animateSideContentSwitch(1);
      }
    }

    if (state) {
      Flip.from(state, {
        duration: 0.32,
        ease: 'power3.out',
        nested: true,
        prune: true,
        absoluteOnLeave: true,
        onUpdate: () => this.callbacks.onSpineMove(),
        onComplete: () => this.callbacks.onSpineMove(),
        onEnter: (els) =>
          gsap.fromTo(els, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.22, ease: 'power3.out' }),
        onLeave: (els) =>
          gsap.to(els, { opacity: 0, duration: 0.16, ease: 'power2.out' }),
      });
    } else {
      this.callbacks.onSpineMove();
    }
  }

  private animateSideContentSwitch(direction = 1): void {
    const card = this.host.querySelector<HTMLElement>('[data-side-detail] .ax-focus-card');
    if (!card) return;
    gsap.killTweensOf(card);
    gsap.fromTo(
      card,
      { opacity: 0, y: direction * 10 },
      {
        opacity: 1,
        y: 0,
        duration: 0.20,
        ease: 'power3.out',
        overwrite: 'auto',
        clearProps: 'opacity,transform',
      }
    );
  }

  public selectEntry(id: string | null, instant = false): boolean {
    const prevId = this.activeId;
    const nextId = id === this.activeId ? null : id;
    const wasOpen = prevId !== null;
    const willBeOpen = nextId !== null;
    const layoutChanging = wasOpen !== willBeOpen;

    let direction = 1;
    if (wasOpen && willBeOpen && prevId && nextId) {
      const list = this.getFilteredSorted();
      const prevIdx = list.findIndex((e) => e.id === prevId);
      const nextIdx = list.findIndex((e) => e.id === nextId);
      direction = nextIdx >= prevIdx ? 1 : -1;
    }

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches || instant;
    const col = this.host.querySelector<HTMLElement>('[data-thread-col]');
    const panel = this.host.querySelector<HTMLElement>('[data-side-detail]');

    this.detailTween?.kill();
    this.detailTween = null;

    this.activeId = nextId;
    this.syncSideDetailClass(willBeOpen);
    this.syncActiveRowStates();

    if (willBeOpen) {
      this.renderSideDetail();
      if (reduceMotion) {
        if (col) gsap.set(col, { x: this.computeColumnShiftPx() });
        if (panel) {
          panel.hidden = false;
          gsap.set(panel, { x: 0, xPercent: 0, yPercent: -50, opacity: 1 });
        }
        this.callbacks.onSpineMove();
      } else if (wasOpen) {
        // Already open: directional cross-slide inside the outer card (200ms, interruptible)
        this.animateSideContentSwitch(direction);
        if (col) {
          gsap.to(col, {
            x: this.computeColumnShiftPx(),
            duration: 0.24,
            ease: 'power3.out',
            onUpdate: () => this.callbacks.onSpineMove(),
            onComplete: () => this.callbacks.onSpineMove(),
          });
        }
      } else {
        // Opening: centered thread glides smoothly left while outer-edge card slides in from body right edge
        const tl = gsap.timeline({
          onUpdate: () => this.callbacks.onSpineMove(),
          onComplete: () => {
            this.detailTween = null;
            this.callbacks.onSpineMove();
          },
        });
        this.detailTween = tl;
        if (col) {
          tl.to(
            col,
            {
              x: this.computeColumnShiftPx(),
              duration: 0.28,
              ease: 'power3.out',
            },
            0
          );
        }
        if (panel) {
          panel.hidden = false;
          tl.fromTo(
            panel,
            { x: 0, xPercent: 100, yPercent: -50, opacity: 0 },
            {
              x: 0,
              xPercent: 0,
              yPercent: -50,
              opacity: 1,
              duration: 0.28,
              ease: 'power3.out',
            },
            0
          );
        }
      }
    } else if (layoutChanging) {
      // Symmetric close: card slides cleanly off body right edge while thread glides back to 50% center
      if (reduceMotion) {
        if (col) gsap.set(col, { x: 0 });
        if (panel) {
          panel.hidden = true;
          panel.innerHTML = '';
        }
        this.callbacks.onSpineMove();
      } else {
        const tl = gsap.timeline({
          onUpdate: () => this.callbacks.onSpineMove(),
          onComplete: () => {
            this.detailTween = null;
            if (panel && !this.activeId) {
              panel.hidden = true;
              panel.innerHTML = '';
            }
            this.callbacks.onSpineMove();
          },
        });
        this.detailTween = tl;
        if (panel && !panel.hidden) {
          tl.to(
            panel,
            {
              x: 0,
              xPercent: 100,
              yPercent: -50,
              opacity: 0,
              duration: 0.24,
              ease: 'power3.out',
            },
            0
          );
        }
        if (col) {
          tl.to(
            col,
            {
              x: 0,
              duration: 0.26,
              ease: 'power3.out',
            },
            0
          );
        }
      }
    }

    this.callbacks.onQuietChange(willBeOpen);
    return willBeOpen;
  }

  public closeDetail(instant = false): void {
    if (this.activeId !== null) {
      this.selectEntry(null, instant);
    }
  }

  private syncSideDetailClass(open: boolean): void {
    const section = this.host.closest<HTMLElement>('.ax-stream-section');
    const layout = this.host.querySelector<HTMLElement>('[data-thread-layout]');
    if (section) section.classList.toggle('has-side-detail', open);
    if (layout) layout.classList.toggle('has-side-detail', open);
  }

  private syncActiveRowStates(): void {
    this.host.querySelectorAll<HTMLElement>('[data-trace-id]').forEach((itemEl) => {
      const isActive = itemEl.dataset.traceId === this.activeId;
      itemEl.classList.toggle('is-selected', isActive);
      const btn = itemEl.querySelector<HTMLButtonElement>('[data-trace-toggle]');
      if (btn) btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  private getFilteredSorted(): TapeEntry[] {
    const list =
      this.filter === 'all'
        ? this.entries
        : this.entries.filter((e) => e.source === this.filter);
    return sortNewestFirst(list);
  }

  private renderSideDetail(): void {
    const panel = this.host.querySelector<HTMLElement>('[data-side-detail]');
    if (!panel) return;

    if (!this.activeId) {
      panel.hidden = true;
      panel.classList.remove('is-tall');
      panel.innerHTML = '';
      return;
    }

    const list = this.getFilteredSorted();
    const idx = list.findIndex((e) => e.id === this.activeId);
    if (idx === -1) {
      panel.hidden = true;
      panel.classList.remove('is-tall');
      panel.innerHTML = '';
      return;
    }

    const entry = list[idx];
    panel.hidden = false;
    panel.classList.toggle('is-tall', isGroupedEntry(entry));
    panel.innerHTML = renderSingleFocusCardHTML(entry, {
      closeAttr: 'data-side-close',
    });
  }

  private render(): void {
    const filtered = this.getFilteredSorted();
    let html = '';

    if (this.feedStatus === 'loading' && this.entries.length === 0) {
      html = `
        <div class="ax-thread-status" role="status" aria-live="polite" data-feed-state="loading">
          <span class="ax-thread-status-label">SYNCING LIVE TELEMETRY...</span>
        </div>
      `;
    } else if (this.feedStatus === 'error' && this.entries.length === 0) {
      const detail = this.errorReason ? ` (${escapeHtml(this.errorReason)})` : '';
      html = `
        <div class="ax-thread-status" role="status" aria-live="polite" data-feed-state="error">
          <span class="ax-thread-status-label">LIVE FEED OFFLINE${detail}</span>
          <button type="button" class="ax-inline-tab ax-thread-retry" data-feed-retry>RETRY</button>
        </div>
      `;
    } else if (filtered.length === 0) {
      html = `
        <div class="ax-thread-status" role="status" aria-live="polite" data-feed-state="empty">
          <span class="ax-thread-status-label">NO LIVE ENTRIES</span>
        </div>
      `;
    } else {
      const groups = groupByDateNewestFirst(filtered);
      let lastMonthKey = '';
      let globalIndex = 0;

      // Limit 10-row mechanical odometer drums to top Page 2 viewport items
      const ODOMETER_ENTRY_LIMIT = 10;

      html = groups
        .map((group, groupIdx) => {
          const showMonth = group.monthKey !== lastMonthKey;
          lastMonthKey = group.monthKey;
          const useHeaderDrums = groupIdx < 3;

          const yearHtml = useHeaderDrums
            ? renderOdometerHTML(group.yearStr)
            : `<span class="ax-odo-plain">${escapeHtml(group.yearStr)}</span>`;
          const dayNumHtml = useHeaderDrums
            ? renderOdometerHTML(group.dayNum)
            : `<span class="ax-odo-plain">${escapeHtml(group.dayNum)}</span>`;

          const monthHtml = showMonth
            ? `
              <div class="ax-trace-month-row" data-flip-id="m-${escapeHtml(group.monthKey)}">
                <span class="ax-trace-month-label">${yearHtml} ${escapeHtml(group.monthShort)}</span>
              </div>
            `
            : '';

          const itemsHtml = group.entries
            .map((entry) => {
              const isBlog = entry.source === 'blog';
              const isSelected = this.activeId === entry.id;
              const sideClass = globalIndex % 2 === 0 ? 'is-right' : 'is-left';
              const useEntryDrums = globalIndex < ODOMETER_ENTRY_LIMIT;
              globalIndex += 1;

              const itemClasses = [
                'ax-trace-item',
                sideClass,
                isBlog ? 's-blog' : '',
                entry.source === 'fedi' ? 'ax-fedi-item' : '',
                isSelected ? 'is-selected' : '',
              ]
                .filter(Boolean)
                .join(' ');

              const safeSummary = escapeHtml(entry.summary);
              const summaryHtml =
                entry.source === 'garmin' && useEntryDrums
                  ? enhanceTelemetryNumbersHTML(entry.summary)
                  : safeSummary;
              const timeHtml = useEntryDrums
                ? renderOdometerHTML(entry.time)
                : `<span class="ax-odo-plain">${escapeHtml(entry.time)}</span>`;

              return `
                <article class="${itemClasses}" data-trace-id="${escapeHtml(entry.id)}" data-flip-id="item-${escapeHtml(entry.id)}">
                  <span class="ax-trace-axis-cell" aria-hidden="true">
                    <span class="ax-trace-leader"></span>
                    <span class="ax-trace-node"></span>
                  </span>
                  <button
                    type="button"
                    class="ax-trace-row"
                    data-trace-toggle="${escapeHtml(entry.id)}"
                    aria-pressed="${isSelected ? 'true' : 'false'}"
                  >
                    ${
                      entry.thumb
                        ? `<img class="ax-trace-thumb" src="${escapeHtml(entry.thumb)}" alt="" loading="lazy" />`
                        : ''
                    }
                    <span class="ax-trace-content">
                      <span class="ax-trace-summary">${summaryHtml}</span>
                      <span class="ax-trace-meta">
                        <span class="ax-trace-time">${timeHtml}</span>
                        <span class="ax-trace-meta-dot" aria-hidden="true">·</span>
                        <span class="ax-trace-source">
                          ${renderIconSvg(entry.source)}
                          <span class="ax-trace-source-text">${escapeHtml(entry.sourceLabel)}</span>
                          ${
                            entry.clusterCount && entry.clusterCount >= 2
                              ? `<span class="ax-count-badge" aria-label="${entry.clusterCount} items">×${entry.clusterCount}</span>`
                              : ''
                          }
                          ${isBlog && !(entry.clusterCount && entry.clusterCount >= 2) ? '<span class="ax-trace-source-arrow" aria-hidden="true">↗</span>' : ''}
                        </span>
                      </span>
                    </span>
                  </button>
                </article>
              `;
            })
            .join('');

          return `
            ${monthHtml}
            <div class="ax-trace-day-group" data-day="${escapeHtml(group.dayKey)}" data-flip-id="day-${escapeHtml(group.dayKey)}">
              <div class="ax-trace-day-marker">
                <span class="ax-trace-day-label">${dayNumHtml} ${escapeHtml(group.weekday)}</span>
              </div>
              <div class="ax-trace-entries">${itemsHtml}</div>
            </div>
          `;
        })
        .join('');
    }

    this.host.innerHTML = `
      <div class="ax-thread-layout ${this.activeId ? 'has-side-detail' : ''}" data-thread-layout>
        <div class="ax-thread-column" data-thread-col data-flip-id="thread-col">
          <div class="ax-thread-timeline" role="feed" aria-label="Chronological activity thread">
            <span class="ax-thread-spine" data-thread-spine aria-hidden="true"></span>
            ${html}
            <div class="ax-thread-end" aria-hidden="true">
              <span class="ax-thread-end-tick"></span>
            </div>
          </div>
        </div>
        <aside class="ax-side-detail" data-side-detail data-lenis-prevent role="dialog" aria-modal="false" aria-label="Entry detail panel" hidden></aside>
      </div>
    `;

    this.renderSideDetail();
    this.syncSideDetailClass(this.activeId !== null);
  }

  private observeSpine(): void {
    this.resizeObserver?.disconnect();
    const spineEl = this.getSpineElement();
    if (typeof ResizeObserver !== 'undefined' && spineEl) {
      this.resizeObserver = new ResizeObserver(() => {
        if (this.activeId) {
          const col = this.host.querySelector<HTMLElement>('[data-thread-col]');
          if (col && !this.detailTween) {
            gsap.set(col, { x: this.computeColumnShiftPx() });
          }
        }
        this.callbacks.onSpineMove();
      });
      this.resizeObserver.observe(spineEl);
      this.resizeObserver.observe(this.host);
    }
  }

  private bindEvents(): void {
    const onClick = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;

      if (target.closest('[data-feed-retry]')) {
        this.callbacks.onRetry?.();
        return;
      }

      if (target.closest('[data-side-close]')) {
        this.closeDetail();
        return;
      }

      const toggleBtn = target.closest<HTMLElement>('[data-trace-toggle]');
      if (toggleBtn && toggleBtn.dataset.traceToggle) {
        this.selectEntry(toggleBtn.dataset.traceToggle);
        return;
      }

      // Clicking empty whitespace inside the Thread area dismisses the outer detail card symmetrically
      if (this.activeId && !target.closest('[data-side-detail]')) {
        this.closeDetail();
      }
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && this.activeId !== null) {
        this.closeDetail();
      }
    };

    this.host.addEventListener('click', onClick);
    window.addEventListener('keydown', onKeyDown);
    this.cleanupFns.push(() => {
      this.host.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKeyDown);
    });
  }

  public destroy(): void {
    this.detailTween?.kill();
    this.resizeObserver?.disconnect();
    this.cleanupFns.forEach((fn) => fn());
  }
}
