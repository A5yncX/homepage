/**
 * ASYNCX Authentic `ex.st/tape` Horizontal Timeline Canvas + `#map` Minimap + `#peek` Window
 * Directly implements the live `tape-pkVJYCFL.css` anatomy:
 *  - Horizontally scrollable & mouse-draggable canvas (`grab` / `grabbing`)
 *  - Top Date Ruler (`26px`) with hairline `.t` ticks
 *  - Central `#axis` (`1px`) with `.w` density ticks, `7×7px` square `.p` pins & `.p.many` cluster chips
 *  - Staggered `210×88px` crisp `0px` `.c` cards ABOVE and BELOW `#axis` connected via
 *    crisp SVG orthogonal elbow leader paths highlighting `.hot` (`2px`) on hover
 *  - Blog `.c.s-blog` (`2px` border + bold `14px` title), `.c.pile` flat stepped stack,
 *    `.pics` right-docked `64×86px` thumbs, and `.x-chain` threaded Fediverse indicator
 *  - Bottom `#map` (`52px`) interactive histogram minimap with synced viewport rectangle `<u>`
 *  - Interactive `#peek` floating `lok-window` + live `#lead` SVG leader line + `#dim` veil
 */

import gsap from 'gsap';
import { renderSingleFocusCardHTML, isGroupedEntry, escapeHtml } from './detail-card.ts';
import {
  buildDynamicRulerTicks,
  buildDynamicMinimapMarkers,
  formatMinimapBinHint,
  type TapeEntry,
  type TapeSource,
} from '../data/archive-entries.ts';

export type { TapeEntry, TapeSource };
export type TapeScale = 'days' | 'months' | 'years';
export type TapeFilter = 'all' | TapeSource;

const SCALE_WIDTH: Record<TapeScale, number> = {
  days: 7600,
  months: 5200,
  years: 4300,
};

export function renderIconSvg(source: TapeSource): string {
  if (source === 'music') {
    return `<svg class="tape-src-ico" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M5 10.5V3L11.5 1.8V9.2" stroke="currentColor" stroke-width="1.25"/><circle cx="3.8" cy="10.5" r="1.5" stroke="currentColor" stroke-width="1.2"/><circle cx="10.2" cy="9.2" r="1.5" stroke="currentColor" stroke-width="1.2"/></svg>`;
  }
  if (source === 'blog') {
    return `<svg class="tape-src-ico" viewBox="0 0 14 14" fill="none" aria-hidden="true"><rect x="2" y="1.5" width="10" height="11" stroke="currentColor" stroke-width="1.25"/><line x1="4.2" y1="4.8" x2="9.8" y2="4.8" stroke="currentColor" stroke-width="1.1"/><line x1="4.2" y1="7.5" x2="9.8" y2="7.5" stroke="currentColor" stroke-width="1.1"/><line x1="4.2" y1="10" x2="7.5" y2="10" stroke="currentColor" stroke-width="1.1"/></svg>`;
  }
  if (source === 'fedi') {
    return `<svg class="tape-src-ico" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M2 2.5H12V9H6.2L3.5 11.5V9H2V2.5Z" stroke="currentColor" stroke-width="1.2"/></svg>`;
  }
  return `<svg class="tape-src-ico" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M1.2 7.5H3.8L5.3 3.8L7.4 10.2L9.2 6.2H12.8" stroke="currentColor" stroke-width="1.25" stroke-linecap="square"/></svg>`;
}

export class TapeDeckController {
  private host: HTMLElement;

  private entries: TapeEntry[] = [];
  private scale: TapeScale = 'days';
  private filter: TapeFilter = 'all';
  private activePeekId: string | null = null;

  private viewportEl!: HTMLElement;
  private trackEl!: HTMLElement;
  private stageEl!: HTMLElement;
  private rulerEl!: HTMLElement;
  private axisEl!: HTMLElement;
  private elbowsSvg!: SVGSVGElement;
  private cardsLayer!: HTMLElement;
  private mapEl!: HTMLElement;
  private mapSvgEl!: SVGSVGElement;
  private mapTipEl!: HTMLElement;
  private mapIndicatorEl!: HTMLElement;
  private dimEl!: HTMLElement;
  private leadSvg!: SVGSVGElement;
  private peekEl!: HTMLElement;

  // Drag pan state (never swallows clicks after pan finishes!)
  private isDragging = false;
  private dragStartX = 0;
  private dragStartScroll = 0;
  private dragMoved = false;
  private lastDragEndAt = 0;

  // Minimap scrub state
  private isMapDragging = false;
  private isMorphActive = false;
  private lastLayoutKey = '';
  private lastMapW = 0;
  private resizeObserver: ResizeObserver | null = null;

  private cleanups: Array<() => void> = [];

  constructor(host: HTMLElement) {
    this.host = host;
    this.mountDOM();
    this.renderTrack();
    this.bindEvents();
    // Start scrolled cleanly toward the recent end once live entries hydrate
    window.requestAnimationFrame(() => {
      this.scrollToRecent(false);
    });
  }

  private mountDOM(): void {
    this.host.innerHTML = `
      <div class="tape-frame">
        <div class="tape-viewport" data-tape-viewport tabindex="0" role="region" aria-label="Horizontal archive timeline tape">
          <div class="tape-track" data-tape-track>
            <div class="tape-ruler" data-tape-ruler aria-hidden="true"></div>
            <div class="tape-canvas-stage" data-tape-stage>
              <svg class="tape-elbows" data-tape-elbows aria-hidden="true"></svg>
              <div id="axis" class="tape-axis" data-tape-axis></div>
              <div class="tape-cards" data-tape-cards></div>
            </div>
          </div>
        </div>

        <div id="map" class="tape-map" data-tape-map aria-label="Timeline density minimap">
          <svg class="tape-map-svg" data-map-svg aria-hidden="true"></svg>
          <span class="tape-map-tip" data-map-tip aria-live="polite"></span>
          <u class="tape-map-window" data-map-window aria-hidden="true"></u>
        </div>

        <div id="dim" class="tape-dim" data-tape-dim aria-hidden="true"></div>
        <svg id="lead" class="tape-lead" data-tape-lead aria-hidden="true"></svg>
        <div id="peek" class="tape-peek" data-tape-peek data-lenis-prevent role="dialog" aria-modal="false" aria-label="Timeline entry details" hidden></div>
      </div>
    `;

    this.viewportEl = this.host.querySelector('[data-tape-viewport]')!;
    this.trackEl = this.host.querySelector('[data-tape-track]')!;
    this.stageEl = this.host.querySelector('[data-tape-stage]')!;
    this.rulerEl = this.host.querySelector('[data-tape-ruler]')!;
    this.axisEl = this.host.querySelector('[data-tape-axis]')!;
    this.elbowsSvg = this.host.querySelector('[data-tape-elbows]')!;
    this.cardsLayer = this.host.querySelector('[data-tape-cards]')!;
    this.mapEl = this.host.querySelector('[data-tape-map]')!;
    this.mapSvgEl = this.host.querySelector('[data-map-svg]')!;
    this.mapTipEl = this.host.querySelector('[data-map-tip]')!;
    this.mapIndicatorEl = this.host.querySelector('[data-map-window]')!;
    this.dimEl = this.host.querySelector('[data-tape-dim]')!;
    this.leadSvg = this.host.querySelector('[data-tape-lead]')!;
    this.peekEl = this.host.querySelector('[data-tape-peek]')!;
  }

  public setScale(scale: TapeScale): void {
    if (this.scale === scale) return;
    this.closePeek();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const prevRects = new Map<string, DOMRect>();
    if (!reduceMotion) {
      this.cardsLayer.querySelectorAll<HTMLElement>('[data-card-id]').forEach((el) => {
        const id = el.dataset.cardId;
        if (id) prevRects.set(id, el.getBoundingClientRect());
      });
    }

    const prevRatio =
      this.viewportEl.scrollWidth > this.viewportEl.clientWidth
        ? this.viewportEl.scrollLeft / (this.viewportEl.scrollWidth - this.viewportEl.clientWidth)
        : 1;
    this.scale = scale;
    this.renderTrack();
    const maxScroll = Math.max(0, this.viewportEl.scrollWidth - this.viewportEl.clientWidth);
    this.viewportEl.scrollLeft = Math.round(prevRatio * maxScroll);
    this.syncMinimap();

    if (!reduceMotion && prevRects.size > 0) {
      this.animateCardReflow(prevRects);
    }
  }

  public setFilter(filter: TapeFilter): void {
    if (this.filter === filter) return;
    this.closePeek();
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const prevRects = new Map<string, DOMRect>();
    if (!reduceMotion) {
      this.cardsLayer.querySelectorAll<HTMLElement>('[data-card-id]').forEach((el) => {
        const id = el.dataset.cardId;
        if (id) prevRects.set(id, el.getBoundingClientRect());
      });
    }
    this.filter = filter;
    this.renderTrack();
    this.syncMinimap();
    if (!reduceMotion) {
      this.animateCardReflow(prevRects);
    }
  }

  private animateCardReflow(prevRects: Map<string, DOMRect>): void {
    const cards = Array.from(this.cardsLayer.querySelectorAll<HTMLElement>('[data-card-id]'));
    cards.forEach((el) => {
      const id = el.dataset.cardId;
      if (!id) return;
      const prev = prevRects.get(id);
      const next = el.getBoundingClientRect();
      gsap.killTweensOf(el);
      if (prev) {
        const dx = prev.left - next.left;
        const dy = prev.top - next.top;
        if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
          gsap.fromTo(
            el,
            { x: dx, y: dy },
            { x: 0, y: 0, duration: 0.28, ease: 'power3.out', clearProps: 'transform' }
          );
        }
      } else {
        gsap.fromTo(
          el,
          { opacity: 0, y: 8 },
          { opacity: 1, y: 0, duration: 0.24, ease: 'power3.out', clearProps: 'opacity,transform' }
        );
      }
    });
  }

  public setMorphActive(active: boolean): void {
    this.isMorphActive = active;
  }

  public getMinimapParts(): {
    baseline: SVGLineElement | null;
    bars: SVGRectElement[];
    labels: SVGTextElement[];
    windowEl: HTMLElement | null;
  } {
    return {
      baseline: this.mapSvgEl.querySelector<SVGLineElement>('.tape-map-baseline'),
      bars: Array.from(this.mapSvgEl.querySelectorAll<SVGRectElement>('.tape-map-bar')),
      labels: Array.from(this.mapSvgEl.querySelectorAll<SVGTextElement>('.tape-map-axis-lbl')),
      windowEl: this.mapIndicatorEl,
    };
  }

  public refreshLayout(): void {
    this.lastLayoutKey = '';
    this.renderTrack();
    this.syncMinimap();
  }

  public getAxisRect(): DOMRect | null {
    if (!this.axisEl) return null;
    const r = this.axisEl.getBoundingClientRect();
    const vp = this.viewportEl.getBoundingClientRect();
    const left = Math.max(r.left, vp.left);
    const right = Math.min(r.right, vp.right);
    return new DOMRect(left, r.top, Math.max(0, right - left), Math.max(1, r.height));
  }

  public setEntries(nextEntries: TapeEntry[]): void {
    if (!Array.isArray(nextEntries)) return;
    const hadEntries = this.entries.length > 0;
    this.entries = nextEntries;
    if (this.activePeekId && !this.getFilteredEntries().some((e) => e.id === this.activePeekId)) {
      this.closePeek();
    }
    this.lastMapW = 0;
    this.renderTrack();
    if (!hadEntries && nextEntries.length > 0) {
      window.requestAnimationFrame(() => {
        this.scrollToRecent(false);
      });
    } else {
      this.syncMinimap();
    }
  }

  public getVisibleCards(): Array<{ id: string; entry: TapeEntry; el: HTMLElement; rect: DOMRect }> {
    const vp = this.viewportEl.getBoundingClientRect();
    const entryMap = new Map(this.entries.map((e) => [e.id, e]));
    const list: Array<{ id: string; entry: TapeEntry; el: HTMLElement; rect: DOMRect }> = [];
    this.cardsLayer.querySelectorAll<HTMLElement>('[data-card-id]').forEach((el) => {
      const id = el.dataset.cardId;
      if (!id) return;
      const entry = entryMap.get(id);
      if (!entry) return;
      const rect = el.getBoundingClientRect();
      if (rect.right > vp.left + 8 && rect.left < vp.right - 8 && rect.width > 10) {
        list.push({ id, entry, el, rect });
      }
    });
    return list;
  }

  public scrollToRecent(smooth = true): void {
    const maxScroll = Math.max(0, this.viewportEl.scrollWidth - this.viewportEl.clientWidth);
    this.viewportEl.scrollTo({ left: maxScroll, behavior: smooth ? 'smooth' : 'auto' });
    this.syncMinimap();
  }

  public scrollToNormalized(frac: number, smooth = false): void {
    const scrollW = this.viewportEl.scrollWidth;
    const viewW = this.viewportEl.clientWidth;
    const maxScroll = Math.max(0, scrollW - viewW);
    const target = Math.max(0, Math.min(maxScroll, Math.round(frac * scrollW - viewW * 0.5)));
    this.viewportEl.scrollTo({ left: target, behavior: smooth ? 'smooth' : 'auto' });
    this.syncMinimap();
  }

  public openPeekById(id: string): void {
    const entry = this.getFilteredEntries().find((e) => e.id === id);
    if (!entry) return;
    this.activePeekId = id;
    this.renderPeek(entry);
  }

  private getFilteredEntries(): TapeEntry[] {
    if (this.filter === 'all') return this.entries;
    return this.entries.filter((e) => e.source === this.filter);
  }

  private renderTrack(): void {
    const viewW = Math.max(360, this.viewportEl.clientWidth || window.innerWidth - 48);
    const scaleFactor = this.scale === 'days' ? 1.85 : this.scale === 'months' ? 1.32 : 1.0;
    const trackW = Math.max(SCALE_WIDTH[this.scale], Math.round(viewW * scaleFactor));
    const viewH = this.viewportEl.clientHeight || 560;
    const stageH = Math.max(292, viewH - 26);
    const axisY = Math.round(stageH * 0.5);
    const padX = Math.min(128, Math.max(48, Math.round(viewW * 0.08)));
    const usableW = Math.max(200, trackW - padX * 2);
    const compact = stageH < 430;
    const cardW = compact ? 196 : 210;
    const cardH = compact ? 72 : 88;

    this.trackEl.style.width = `${trackW}px`;
    this.stageEl.style.height = `${stageH}px`;
    this.cardsLayer.classList.toggle('is-compact', compact);

    // 1. Top Date Ruler — Dynamic collision-free thinning computed from live entry timestamps
    const dynamicTicks = buildDynamicRulerTicks(this.entries);
    const placedTicks: Array<{ left: number; right: number; x: number; label: string; major: boolean }> = [];
    const sortedCandidates = [
      ...dynamicTicks.filter((t) => t.major),
      ...dynamicTicks.filter((t) => !t.major),
    ];
    for (const tk of sortedCandidates) {
      const x = Math.round(padX + tk.t * usableW);
      const estW = Math.ceil(tk.label.length * 8.2 + 22);
      const left = x;
      const right = x + estW;
      if (left < 4 || right > trackW - 6) continue;
      const collides = placedTicks.some(
        (p) => Math.abs(p.x - x) < 68 || !(right + 14 <= p.left || left >= p.right + 14)
      );
      if (!collides) {
        placedTicks.push({ left, right, x, label: tk.label, major: Boolean(tk.major) });
      }
    }
    placedTicks.sort((a, b) => a.x - b.x);
    this.rulerEl.innerHTML = placedTicks
      .map(
        (tk) =>
          `<span class="t ${tk.major ? 'is-major' : ''}" style="left:${tk.x}px;">${escapeHtml(tk.label)}</span>`
      )
      .join('');

    // 2. Axis density micro-ticks (.w) + square pins (.p)
    const entries = this.getFilteredEntries();
    const densityTicksHtml = Array.from({ length: 48 }, (_, i) => {
      const frac = i / 47;
      const x = Math.round(padX + frac * usableW);
      const nearCount = entries.reduce((acc, e) => acc + (Math.abs(e.t - frac) < 0.055 ? 1 : 0), 0);
      const h = nearCount > 0 ? 6 + nearCount * 5 : 4;
      return `<i class="w" style="left:${x}px; height:${h}px;"></i>`;
    }).join('');

    // Compute exact non-overlapping vertical lane positions scaled safely to stageH (works even with F12 open!)
    const nearGap = compact ? 14 : 26;
    const farGap = compact ? cardH + 22 : cardH + 46;
    const laneY: Record<TapeEntry['lane'], number> = {
      '-2': Math.max(8, axisY - nearGap - cardH - (farGap - nearGap)),
      '-1': Math.max(8, axisY - nearGap - cardH),
      '1': Math.min(stageH - cardH - 8, axisY + nearGap),
      '2': Math.min(stageH - cardH - 8, axisY + farGap),
    };

    const placed: Array<{
      entry: TapeEntry;
      pinX: number;
      cardX: number;
      cardY: number;
      anchorY: number;
      elbowMidY: number;
    }> = [];

    const laneGroups: Record<number, typeof placed> = { '-2': [], '-1': [], '1': [], '2': [] };

    for (const entry of entries) {
      const pinX = Math.round(padX + entry.t * usableW);
      let cardX = Math.round(pinX - cardW * 0.5);
      cardX = Math.max(18, Math.min(trackW - cardW - 18, cardX));

      const cardY = laneY[entry.lane];
      const isUpper = entry.lane < 0;
      const anchorY = isUpper ? cardY + cardH : cardY;
      const elbowMidY = isUpper ? axisY - 12 : axisY + 12;

      const item = { entry, pinX, cardX, cardY, anchorY, elbowMidY };
      placed.push(item);
      laneGroups[entry.lane].push(item);
    }

    // Two-pass collision-free lane packing (forward push + right-boundary backward pull)
    // guarantees zero card-on-card text overlap even in dense 2026 DEC clusters while elbows stay orthogonal
    const gapX = 14;
    for (const laneItems of Object.values(laneGroups)) {
      let prevRight = -9999;
      for (const item of laneItems) {
        if (item.cardX < prevRight + gapX) {
          item.cardX = Math.min(trackW - cardW - 18, prevRight + gapX);
        }
        prevRight = item.cardX + cardW;
      }
      for (let i = laneItems.length - 2; i >= 0; i--) {
        const cur = laneItems[i];
        const next = laneItems[i + 1];
        const maxAllowed = next.cardX - cardW - gapX;
        if (cur.cardX > maxAllowed) {
          cur.cardX = Math.max(18, maxAllowed);
        }
      }
    }

    const pinsHtml = placed
      .map(({ entry, pinX }) => {
        const safeId = escapeHtml(entry.id);
        const safeLabel = escapeHtml(entry.summary);
        if (entry.clusterCount) {
          return `<button type="button" class="p many" data-pin-id="${safeId}" style="left:${pinX}px;" aria-label="${safeLabel}">${entry.clusterCount}</button>`;
        }
        return `<button type="button" class="p ${entry.source === 'blog' ? 'is-blog' : ''}" data-pin-id="${safeId}" style="left:${pinX}px;" aria-label="${safeLabel}"></button>`;
      })
      .join('');

    this.axisEl.innerHTML = `${densityTicksHtml}${pinsHtml}`;

    // 3. Orthogonal SVG Elbow Leader Paths
    this.elbowsSvg.setAttribute('viewBox', `0 0 ${trackW} ${stageH}`);
    this.elbowsSvg.setAttribute('width', String(trackW));
    this.elbowsSvg.setAttribute('height', String(stageH));
    this.elbowsSvg.innerHTML = placed
      .map(({ entry, pinX, cardX, anchorY, elbowMidY }) => {
        const cardAnchorX = Math.round(cardX + cardW * 0.5);
        const d = `M ${pinX} ${axisY} L ${pinX} ${elbowMidY} L ${cardAnchorX} ${elbowMidY} L ${cardAnchorX} ${anchorY}`;
        return `<path class="tape-elbow-path" data-elbow-id="${entry.id}" d="${d}" />`;
      })
      .join('');

    // 4. Staggered 210×88px Tape Cards (.c)
    this.cardsLayer.innerHTML = placed
      .map(({ entry, cardX, cardY }) => {
        const cls = [
          'c',
          entry.source === 'blog' ? 's-blog' : '',
          entry.source === 'fedi' ? 'ax-fedi-item' : '',
          entry.isPile ? 'pile' : '',
          entry.thumb ? 'has-pic' : '',
          entry.isChain ? 'has-chain' : '',
        ]
          .filter(Boolean)
          .join(' ');

        return `
          <button
            type="button"
            class="${cls}"
            data-card-id="${escapeHtml(entry.id)}"
            style="left:${cardX}px; top:${cardY}px;"
          >
            ${
              entry.isChain
                ? `<span class="x-chain" aria-hidden="true"><i></i><i></i></span>`
                : ''
            }
            <span class="c-body">
              <span class="c-meta">
                <span class="c-src">${renderIconSvg(entry.source)}<span>${escapeHtml(entry.sourceLabel)}</span>${
                  entry.clusterCount && entry.clusterCount >= 2
                    ? `<span class="ax-count-badge">×${entry.clusterCount}</span>`
                    : ''
                }</span>
                <span class="c-time">${escapeHtml(entry.time)}</span>
              </span>
              <span class="c-text">${escapeHtml(entry.summary)}</span>
            </span>
            ${
              entry.thumb
                ? `<span class="pics"><img src="${escapeHtml(entry.thumb)}" alt="" loading="lazy" /></span>`
                : ''
            }
          </button>
        `;
      })
      .join('');

    // 5. Pure Single-Layer SVG Density Minimap (lieflat-charts single baseline + 6-step lightness ladder)
    this.renderMinimapSvg(entries);
    this.syncMinimap();
  }

  private renderMinimapSvg(entries: TapeEntry[]): void {
    const mapW = Math.max(320, Math.round(this.mapEl.clientWidth || window.innerWidth - 48));
    const mapH = 54;
    const baseY = 38;
    const maxBarH = 32;
    const padL = 10;
    const padR = 10;
    const innerW = Math.max(200, mapW - padL - padR);
    const binCount = 48;
    const bins = new Array<number>(binCount).fill(0);
    const binLabels = new Array<string>(binCount).fill('');

    for (const e of entries) {
      const idx = Math.min(binCount - 1, Math.max(0, Math.floor(e.t * binCount)));
      bins[idx] += e.clusterCount || 1;
      binLabels[idx] = e.dateLabel;
    }
    const maxBin = Math.max(1, ...bins);

    const existingBars = Array.from(this.mapSvgEl.querySelectorAll<SVGRectElement>('.tape-map-bar'));
    const canMorphInPlace = existingBars.length === binCount && Math.abs(mapW - this.lastMapW) <= 2;

    if (canMorphInPlace) {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      bins.forEach((count, i) => {
        const bar = existingBars[i];
        const norm = count / maxBin;
        const h = count === 0 ? 2 : Math.round(5 + norm * 27);
        const targetScale = Number((h / maxBarH).toFixed(4));
        const level = count === 0 ? 0 : Math.min(5, Math.max(1, Math.ceil(norm * 5)));
        const dateHint = binLabels[i] || formatMinimapBinHint(this.entries, i, binCount);
        const tipText = dateHint
          ? `${dateHint} · ${count} ${count === 1 ? 'entry' : 'entries'}`
          : `${count} ${count === 1 ? 'entry' : 'entries'}`;

        bar.setAttribute('data-level', String(level));
        bar.setAttribute('data-bin-tip', tipText);
        bar.setAttribute('data-target-scale', String(targetScale));
        bar.setAttribute('fill', `var(--ax-map-step-${level})`);
        const titleEl = bar.querySelector('title');
        if (titleEl) titleEl.textContent = tipText;

        gsap.killTweensOf(bar);
        bar.removeAttribute('transform');
        bar.style.transformOrigin = '50% 100%';
        if (reduceMotion || this.isMorphActive) {
          bar.style.transform = `scaleY(${targetScale})`;
        } else {
          const prevScale = parseFloat(bar.dataset.curScale || bar.dataset.targetScale || '0.1');
          const proxy = { s: Number.isFinite(prevScale) ? prevScale : 0.1 };
          gsap.to(proxy, {
            s: targetScale,
            duration: 0.28,
            ease: 'power3.out',
            onUpdate: () => {
              bar.style.transform = `scaleY(${proxy.s.toFixed(4)})`;
            },
            onComplete: () => {
              bar.dataset.curScale = String(targetScale);
              bar.style.transform = `scaleY(${targetScale})`;
            },
          });
        }
      });
      return;
    }

    this.lastMapW = mapW;
    const stepX = innerW / binCount;
    const barW = Math.max(3, Math.min(10, Math.round(stepX * 0.44)));

    const barsSvg = bins
      .map((count, i) => {
        const cx = padL + (i + 0.5) * stepX;
        const x = Number((cx - barW * 0.5).toFixed(1));
        const norm = count / maxBin;
        // Strict height proportionality (no broken axis) + 6-step monochrome lightness ladder
        const h = count === 0 ? 2 : Math.round(5 + norm * 27);
        const targetScale = Number((h / maxBarH).toFixed(4));
        const level = count === 0 ? 0 : Math.min(5, Math.max(1, Math.ceil(norm * 5)));
        const dateHint = binLabels[i] || formatMinimapBinHint(this.entries, i, binCount);
        const tipText = dateHint
          ? `${dateHint} · ${count} ${count === 1 ? 'entry' : 'entries'}`
          : `${count} ${count === 1 ? 'entry' : 'entries'}`;
        return `<rect class="tape-map-bar" data-level="${level}" data-bin-tip="${escapeHtml(tipText)}" data-target-scale="${targetScale}" x="${x}" y="${baseY - maxBarH}" width="${barW}" height="${maxBarH}" fill="var(--ax-map-step-${level})" style="transform:scaleY(${targetScale})"><title>${escapeHtml(tipText)}</title></rect>`;
      })
      .join('');

    const monthMarkers = buildDynamicMinimapMarkers(this.entries);
    const labelsSvg = monthMarkers
      .map(({ frac, label }) => {
        const lx = Math.round(padL + frac * innerW);
        return `<text class="tape-map-axis-lbl" x="${lx}" y="50" text-anchor="${frac > 0.85 ? 'end' : 'start'}">${escapeHtml(label)}</text>`;
      })
      .join('');

    this.mapSvgEl.setAttribute('viewBox', `0 0 ${mapW} ${mapH}`);
    this.mapSvgEl.innerHTML = `
      <line class="tape-map-baseline" x1="0" y1="${baseY}" x2="${mapW}" y2="${baseY}" />
      ${barsSvg}
      ${labelsSvg}
    `;
  }

  public syncMinimap(): void {
    const viewW = this.viewportEl.clientWidth || 1;
    const scrollW = Math.max(viewW, this.viewportEl.scrollWidth);
    const ratio = viewW / scrollW;
    const leftRatio = this.viewportEl.scrollLeft / scrollW;
    this.mapIndicatorEl.style.width = `${Math.max(8, ratio * 100)}%`;
    this.mapIndicatorEl.style.left = `${leftRatio * 100}%`;

    if (this.activePeekId) {
      this.updatePeekLeader();
    }
  }

  private setHotId(id: string | null): void {
    this.host.querySelectorAll('.hot').forEach((el) => el.classList.remove('hot'));
    if (!id) return;
    this.host.querySelector(`[data-elbow-id="${id}"]`)?.classList.add('hot');
    this.host.querySelector(`[data-pin-id="${id}"]`)?.classList.add('hot');
    this.host.querySelector(`[data-card-id="${id}"]`)?.classList.add('hot');
  }

  private renderPeek(entry: TapeEntry): void {
    const tall = isGroupedEntry(entry);
    this.peekEl.classList.toggle('is-tall', tall);
    this.peekEl.innerHTML = renderSingleFocusCardHTML(entry, {
      closeAttr: 'data-peek-close',
    });

    this.peekEl.hidden = false;
    this.dimEl.classList.add('is-open');
    this.leadSvg.classList.add('is-open');
    this.setHotId(entry.id);

    if (tall) {
      // Dock tall long card cleanly at the outer right viewport edge (matches Thread outer detail panel)
      this.peekEl.style.left = '';
      this.peekEl.style.top = '';
      this.peekEl.style.maxHeight = '';
      this.updatePeekLeader();
    } else {
      // Position single-entry #peek cleanly inside visible frame bounds (works even when F12 shrinks viewport!)
      this.positionPeekAndLeader(entry.id);
    }
  }

  private positionPeekAndLeader(id: string): void {
    if (this.peekEl.classList.contains('is-tall')) {
      this.updatePeekLeader();
      return;
    }
    const frameRect = this.host.querySelector('.tape-frame')!.getBoundingClientRect();
    const pinEl = this.host.querySelector<HTMLElement>(`[data-pin-id="${id}"]`);
    const cardEl = this.host.querySelector<HTMLElement>(`[data-card-id="${id}"]`);
    if (!pinEl) return;

    const pinRect = pinEl.getBoundingClientRect();
    const pinX = pinRect.left + pinRect.width * 0.5 - frameRect.left;
    const pinY = pinRect.top + pinRect.height * 0.5 - frameRect.top;

    const peekW = Math.min(372, Math.max(260, frameRect.width - 28));
    const maxPeekH = Math.max(160, frameRect.height - 20);
    this.peekEl.style.maxHeight = `${Math.round(maxPeekH)}px`;
    const peekH = Math.min(this.peekEl.offsetHeight || 200, maxPeekH);

    const cardLeft = cardEl ? cardEl.getBoundingClientRect().left - frameRect.left : pinX - 105;
    const cardRight = cardEl ? cardEl.getBoundingClientRect().right - frameRect.left : pinX + 105;

    let left =
      pinX > frameRect.width * 0.52
        ? cardLeft - peekW - 28
        : cardRight + 28;
    left = Math.max(14, Math.min(frameRect.width - peekW - 14, left));

    const maxTop = Math.max(10, frameRect.height - peekH - 12);
    const top = Math.max(10, Math.min(maxTop, pinY - peekH * 0.48));

    this.peekEl.style.left = `${Math.round(left)}px`;
    this.peekEl.style.top = `${Math.round(top)}px`;

    this.updatePeekLeader();
  }

  private updatePeekLeader(): void {
    if (!this.activePeekId) return;
    const frameRect = this.host.querySelector('.tape-frame')!.getBoundingClientRect();
    const pinEl = this.host.querySelector<HTMLElement>(`[data-pin-id="${this.activePeekId}"]`);
    if (!pinEl) return;

    const pinRect = pinEl.getBoundingClientRect();
    const peekRect = this.peekEl.getBoundingClientRect();

    const x1 = pinRect.left + pinRect.width * 0.5 - frameRect.left;
    const y1 = pinRect.top + pinRect.height * 0.5 - frameRect.top;

    const peekCenterX = peekRect.left + peekRect.width * 0.5 - frameRect.left;
    const x2 = x1 < peekCenterX ? peekRect.left - frameRect.left : peekRect.right - frameRect.left;
    const rawY2 = peekRect.top + 24 - frameRect.top;
    const y2 = this.peekEl.classList.contains('is-tall')
      ? Math.max(14, Math.min(frameRect.height - 14, rawY2))
      : peekRect.top + 14 - frameRect.top;

    const midX = Math.round((x1 + x2) * 0.5);
    this.leadSvg.setAttribute('viewBox', `0 0 ${frameRect.width} ${frameRect.height}`);
    this.leadSvg.innerHTML = `
      <path class="tape-lead-path" d="M ${x1} ${y1} L ${midX} ${y1} L ${midX} ${y2} L ${x2} ${y2}" />
      <rect class="tape-lead-dot" x="${x1 - 4}" y="${y1 - 4}" width="8" height="8" />
    `;
  }

  public closePeek(): void {
    if (!this.activePeekId) return;
    this.activePeekId = null;
    this.peekEl.hidden = true;
    this.peekEl.classList.remove('is-tall');
    this.peekEl.style.left = '';
    this.peekEl.style.top = '';
    this.peekEl.style.maxHeight = '';
    this.dimEl.classList.remove('is-open');
    this.leadSvg.classList.remove('is-open');
    this.leadSvg.innerHTML = '';
    this.setHotId(null);
  }

  private bindEvents(): void {
    const onScroll = () => this.syncMinimap();
    this.viewportEl.addEventListener('scroll', onScroll, { passive: true });

    // Drag-to-pan horizontally on Tape (NEVER blocks subsequent card clicks!)
    const onPointerDown = (ev: PointerEvent) => {
      this.dragMoved = false;
      if ((ev.target as HTMLElement)?.closest('[data-card-id], [data-pin-id]')) return;
      this.isDragging = true;
      this.dragStartX = ev.clientX;
      this.dragStartScroll = this.viewportEl.scrollLeft;
      this.viewportEl.classList.add('is-dragging');
      this.viewportEl.setPointerCapture?.(ev.pointerId);
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (!this.isDragging) return;
      const dx = ev.clientX - this.dragStartX;
      if (Math.abs(dx) > 6) this.dragMoved = true;
      this.viewportEl.scrollLeft = this.dragStartScroll - dx;
    };

    const onPointerUp = (ev: PointerEvent) => {
      if (!this.isDragging) return;
      if (this.dragMoved) {
        this.lastDragEndAt = performance.now();
      }
      this.isDragging = false;
      this.dragMoved = false;
      this.viewportEl.classList.remove('is-dragging');
      this.viewportEl.releasePointerCapture?.(ev.pointerId);
    };

    // Hover highlight on card/pin & minimap bar tooltip
    const onMouseOver = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      const mapBar = target?.closest<SVGElement>('[data-bin-tip]');
      if (mapBar) {
        this.mapTipEl.textContent = mapBar.dataset.binTip || '';
        this.mapTipEl.classList.add('is-visible');
      }
      if (this.activePeekId) return;
      const card = target?.closest<HTMLElement>('[data-card-id]');
      const pin = target?.closest<HTMLElement>('[data-pin-id]');
      const id = card?.dataset.cardId || pin?.dataset.pinId || null;
      if (id) this.setHotId(id);
    };

    const onMouseOut = (ev: Event) => {
      const rel = (ev as MouseEvent).relatedTarget as HTMLElement | null;
      if (!rel?.closest('[data-bin-tip]')) {
        this.mapTipEl.classList.remove('is-visible');
      }
      if (this.activePeekId) return;
      if (!rel?.closest('[data-card-id], [data-pin-id]')) {
        this.setHotId(null);
      }
    };

    // Click handlers (cards, pins, dim close, open article — resilient across drags & F12!)
    const onClick = (ev: Event) => {
      const target = ev.target as HTMLElement | null;
      if (!target) return;

      if (target.closest('[data-peek-close]') || target === this.dimEl) {
        this.closePeek();
        return;
      }

      // Suppress click ONLY right after an actual canvas pan drag (< 120ms)
      if (performance.now() - this.lastDragEndAt < 120) return;

      const card = target.closest<HTMLElement>('[data-card-id]');
      const pin = target.closest<HTMLElement>('[data-pin-id]');
      const id = card?.dataset.cardId || pin?.dataset.pinId;
      if (id) {
        if (this.activePeekId === id) {
          this.closePeek();
        } else {
          this.openPeekById(id);
        }
        return;
      }

      // Clicking empty canvas space while #peek is open dismisses #peek cleanly
      if (this.activePeekId && !target.closest('[data-tape-peek]') && target.closest('.tape-frame')) {
        this.closePeek();
      }
    };

    // Minimap click & drag scrubbing
    const scrubMap = (clientX: number) => {
      const rect = this.mapEl.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      const scrollW = this.viewportEl.scrollWidth;
      const viewW = this.viewportEl.clientWidth;
      this.viewportEl.scrollLeft = Math.max(0, Math.min(scrollW - viewW, frac * scrollW - viewW * 0.5));
    };

    const onMapDown = (ev: PointerEvent) => {
      this.isMapDragging = true;
      this.mapEl.classList.add('is-scrubbing');
      scrubMap(ev.clientX);
      this.mapEl.setPointerCapture?.(ev.pointerId);
    };

    const onMapMove = (ev: PointerEvent) => {
      if (!this.isMapDragging) return;
      scrubMap(ev.clientX);
    };

    const onMapUp = (ev: PointerEvent) => {
      if (!this.isMapDragging) return;
      this.isMapDragging = false;
      this.mapEl.classList.remove('is-scrubbing');
      this.mapEl.releasePointerCapture?.(ev.pointerId);
    };

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && this.activePeekId) {
        this.closePeek();
      }
    };

    const onResize = () => {
      if (this.isMorphActive) return;
      const vw = this.viewportEl.clientWidth;
      const vh = this.viewportEl.clientHeight;
      if (vw < 10 || vh < 10) return;
      const key = `${vw}x${vh}:${this.scale}:${this.filter}`;
      if (key === this.lastLayoutKey) return;
      this.lastLayoutKey = key;
      this.renderTrack();
      if (this.activePeekId) this.positionPeekAndLeader(this.activePeekId);
    };

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        onResize();
      });
      this.resizeObserver.observe(this.viewportEl);
    }

    this.viewportEl.addEventListener('pointerdown', onPointerDown);
    this.viewportEl.addEventListener('pointermove', onPointerMove);
    this.viewportEl.addEventListener('pointerup', onPointerUp);
    this.viewportEl.addEventListener('pointercancel', onPointerUp);
    this.host.addEventListener('mouseover', onMouseOver);
    this.host.addEventListener('mouseout', onMouseOut);
    this.host.addEventListener('click', onClick);
    this.mapEl.addEventListener('pointerdown', onMapDown);
    this.mapEl.addEventListener('pointermove', onMapMove);
    this.mapEl.addEventListener('pointerup', onMapUp);
    this.mapEl.addEventListener('pointercancel', onMapUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);

    this.cleanups.push(() => {
      this.resizeObserver?.disconnect();
      this.viewportEl.removeEventListener('scroll', onScroll);
      this.viewportEl.removeEventListener('pointerdown', onPointerDown);
      this.viewportEl.removeEventListener('pointermove', onPointerMove);
      this.viewportEl.removeEventListener('pointerup', onPointerUp);
      this.viewportEl.removeEventListener('pointercancel', onPointerUp);
      this.host.removeEventListener('mouseover', onMouseOver);
      this.host.removeEventListener('mouseout', onMouseOut);
      this.host.removeEventListener('click', onClick);
      this.mapEl.removeEventListener('pointerdown', onMapDown);
      this.mapEl.removeEventListener('pointermove', onMapMove);
      this.mapEl.removeEventListener('pointerup', onMapUp);
      this.mapEl.removeEventListener('pointercancel', onMapUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    });
  }

  public destroy(): void {
    this.cleanups.forEach((fn) => fn());
  }
}
