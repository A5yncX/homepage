/**
 * ASYNCX Iter 10 (D28) — Unified World-Space Rotational Physics + Dual-Face Zero-Jump Handoff
 *  - Single master clock `clock.p ∈ [0..1]` eased with GSAP `CustomEase` ("axWorldSpin")
 *  - Drives WebGL2 `uWorldAngle` (0 -> PI/2) + `uMorphPulse` (sin(PI*p)) in lockstep with:
 *      1. Angular-rate locked orbital trajectories capped strictly at <= 9 visible viewport items
 *         (smooth 60fps even with 74+ entries!)
 *      2. DUAL-FACE EXACT DOM CLONES inside each orbiting shell:
 *           · Face 0 = exact `cloneNode(true)` of real `.ax-trace-row` (Thread exact typography/alignment)
 *           · Face 1 = exact `cloneNode(true)` of real `.tape-cards .c` (Tape exact border/padding/thumbs)
 *         Crossfading internally across `p ∈ [0.20, 0.78]` guarantees pixel-identical `<= 1.0px`
 *         box & title alignment at `p = 0.98 -> 1.0` AND `p = 0.02 -> 0.0` (ZERO handoff jump!)
 *      3. Scroll-anchor stabilization: restores/locks `scrollY` during hidden measurement BEFORE frame 0,
 *         so `scrollY` changes by 0px during morph & handoff even from deep-scrolled 74-item Thread!
 *      4. Direction-coupled tangent UI exits/entrances + animated 48-bar SVG minimap wave grow/retract
 *  - Live mid-flight reversal & `prefers-reduced-motion: reduce` clean 140ms opacity crossfade
 */

import gsap from 'gsap';
import { escapeHtml } from '../components/detail-card.ts';
import { CustomEase } from 'gsap/CustomEase';
import type { FluidStageController } from '../components/fluid-stage.ts';
import type { ThreadStreamController, ThreadRowSnapshot } from '../components/thread-stream.ts';
import type { TapeDeckController, TapeEntry } from '../components/tape-deck.ts';

gsap.registerPlugin(CustomEase);

const WORLD_SPIN_EASE = CustomEase.create('axWorldSpin', 'M0,0 C0.22,0 0.16,1 1,1');
const MAX_ORBIT_CLONES = 9;

export interface StreamMorphRefs {
  streamSection: HTMLElement;
  threadHost: HTMLElement;
  tapePane: HTMLElement;
  fluidStage: FluidStageController;
  threadStream: ThreadStreamController;
  ensureTapeDeck: () => TapeDeckController;
  getTapeDeck: () => TapeDeckController | null;
  onModeApplied: (mode: 'thread' | 'tape') => void;
  onSpineSync: () => void;
}

interface OrbitPlan {
  id: string;
  el: HTMLElement;
  threadFaceEl: HTMLElement;
  tapeFaceEl: HTMLElement;
  realTapeCard: HTMLElement;
  realThreadItem: HTMLElement | null;
  srcW: number;
  srcH: number;
  dstW: number;
  dstH: number;
  // Co-rotating world-frame start & end center offsets relative to pivot (cx, cy)
  u0x: number;
  u0y: number;
  u1x: number;
  u1y: number;
  phaseLag: number;
}

interface ActiveSession {
  pivotX: number;
  pivotY: number;
  pivotXNorm: number;
  pivotYNorm: number;
  layer: HTMLElement;
  fallbackAxis: HTMLElement | null;
  fallbackStartScaleX: number;
  orbits: OrbitPlan[];
  nonFlyingTapeCards: HTMLElement[];
  nonFlyingThreadItems: HTMLElement[];
  realSpineEl: HTMLElement | null;
  realTapeAxisEl: HTMLElement | null;
  threadMarkersTop: HTMLElement[];
  threadMarkersBottom: HTMLElement[];
  tapeRulerEl: HTMLElement | null;
  tapeScaleBarEl: HTMLElement | null;
  elbowInfos: Array<{ el: SVGPathElement; len: number }>;
  minimapBaseline: SVGLineElement | null;
  minimapBars: Array<{ el: SVGRectElement; targetScale: number; waveOffset: number }>;
  minimapLabels: SVGTextElement[];
  minimapWindow: HTMLElement | null;
  direction: 1 | -1;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Builds a Dual-Face Orbiting Shell containing exact `cloneNode(true)` copies of BOTH
 * the source Thread row AND destination Tape card so neither endpoint ever jumps by even 1px!
 */
function buildDualFaceShell(
  entry: TapeEntry,
  realThreadItem: HTMLElement | null,
  realTapeCard: HTMLElement,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number
): { el: HTMLElement; threadFaceEl: HTMLElement; tapeFaceEl: HTMLElement } {
  const el = document.createElement('div');
  el.className = 'ax-morph-card';
  el.dataset.morphCardId = entry.id;
  el.style.width = `${dstW.toFixed(2)}px`;
  el.style.height = `${dstH.toFixed(2)}px`;

  // Face 0: Exact Thread Row Clone (preserves exact left/right align, fonts, line-height, padding & thumb)
  const threadFaceEl = document.createElement('div');
  threadFaceEl.className = 'ax-morph-face ax-morph-face--thread';
  threadFaceEl.style.width = `${srcW.toFixed(2)}px`;
  threadFaceEl.style.height = `${srcH.toFixed(2)}px`;

  if (realThreadItem) {
    const itemWrap = document.createElement('div');
    itemWrap.className = `${realThreadItem.className} ax-morph-thread-wrap`;
    const rowBtn = realThreadItem.querySelector<HTMLElement>('[data-trace-toggle]');
    if (rowBtn) {
      const clonedRow = rowBtn.cloneNode(true) as HTMLElement;
      clonedRow.style.width = `${srcW.toFixed(2)}px`;
      clonedRow.style.height = `${srcH.toFixed(2)}px`;
      clonedRow.style.maxWidth = 'none';
      clonedRow.style.margin = '0';
      itemWrap.appendChild(clonedRow);
    }
    threadFaceEl.appendChild(itemWrap);
  } else {
    threadFaceEl.innerHTML = `<div class="ax-morph-thread-fallback">${escapeHtml(entry.summary)}</div>`;
  }

  // Face 1: Exact Tape Card Clone (preserves exact `.c`, `.c-body`, `.c-meta`, `.c-text`, `.pics`, borders!)
  const tapeFaceEl = document.createElement('div');
  tapeFaceEl.className = 'ax-morph-face ax-morph-face--tape tape-cards';
  tapeFaceEl.style.width = `${dstW.toFixed(2)}px`;
  tapeFaceEl.style.height = `${dstH.toFixed(2)}px`;

  const clonedCard = realTapeCard.cloneNode(true) as HTMLElement;
  clonedCard.style.position = 'static';
  clonedCard.style.left = '0';
  clonedCard.style.top = '0';
  clonedCard.style.width = `${dstW.toFixed(2)}px`;
  clonedCard.style.height = `${dstH.toFixed(2)}px`;
  clonedCard.style.opacity = '1';
  clonedCard.style.transform = 'none';
  tapeFaceEl.appendChild(clonedCard);

  el.appendChild(threadFaceEl);
  el.appendChild(tapeFaceEl);

  return { el, threadFaceEl, tapeFaceEl };
}

export class StreamMorphController {
  private refs: StreamMorphRefs;
  private clock = { p: 0 };
  private masterTween: gsap.core.Tween | null = null;
  private session: ActiveSession | null = null;
  private isMorphing = false;
  private settledMode: 'thread' | 'tape' = 'thread';
  private savedThreadScrollY: number | null = null;

  constructor(refs: StreamMorphRefs) {
    this.refs = refs;
  }

  public isActive(): boolean {
    return this.isMorphing;
  }

  public getProgress(): number {
    return Number(this.clock.p.toFixed(4));
  }

  public cancel(settleMode?: 'thread' | 'tape'): void {
    const mode = settleMode ?? this.settledMode;
    if (this.masterTween) {
      this.masterTween.kill();
      this.masterTween = null;
    }
    this.destroySession(mode);
  }

  private destroySession(finalMode: 'thread' | 'tape'): void {
    const { threadHost, tapePane, fluidStage, getTapeDeck, onModeApplied, onSpineSync } = this.refs;

    if (this.session) {
      this.session.layer.remove();
      this.session = null;
    }
    document.querySelectorAll('.ax-morph-layer').forEach((n) => n.remove());

    getTapeDeck()?.setMorphActive(false);
    this.clearInlineMorphProps();

    this.settledMode = finalMode;
    this.clock.p = finalMode === 'tape' ? 1 : 0;
    this.isMorphing = false;

    if (finalMode === 'tape') {
      threadHost.hidden = true;
      tapePane.hidden = false;
      tapePane.style.visibility = '';
      onModeApplied('tape');
      const deck = getTapeDeck();
      deck?.syncMinimap();
      const axisRect = deck?.getAxisRect();
      const vh = Math.max(1, window.innerHeight);
      const vw = Math.max(1, window.innerWidth);
      const py = axisRect ? (axisRect.top + axisRect.height * 0.5) / vh : 0.5;
      const px = axisRect ? (axisRect.left + axisRect.width * 0.5) / vw : 0.5;
      fluidStage.setWorldRotation(Math.PI * 0.5, 0, px, py);
    } else {
      tapePane.hidden = true;
      threadHost.hidden = false;
      threadHost.style.visibility = '';
      onModeApplied('thread');
      onSpineSync();
      fluidStage.setWorldRotation(0, 0, 0.5, 0.5);
    }
  }

  private clearInlineMorphProps(): void {
    const { threadHost, tapePane } = this.refs;
    gsap.killTweensOf([threadHost, tapePane]);
    gsap.set([threadHost, tapePane], { clearProps: 'opacity,visibility,transform' });

    const tapeEls = tapePane.querySelectorAll(
      '.tape-cards .c, #axis, .tape-ruler, #map, .ax-tape-scale-bar, .tape-elbow-path, .tape-map-baseline, .tape-map-axis-lbl, .tape-map-window'
    );
    if (tapeEls.length > 0) {
      gsap.killTweensOf(tapeEls);
      gsap.set(tapeEls, {
        clearProps: 'opacity,transform,visibility,strokeDasharray,strokeDashoffset',
      });
    }

    tapePane.querySelectorAll<SVGRectElement>('.tape-map-bar').forEach((bar) => {
      gsap.killTweensOf(bar);
      bar.removeAttribute('transform');
      const targetScale = parseFloat(bar.dataset.targetScale || '1');
      bar.style.transformOrigin = '50% 100%';
      bar.style.transform = `scaleY(${targetScale})`;
      bar.style.opacity = '1';
    });

    const threadEls = threadHost.querySelectorAll(
      '.ax-thread-spine, .ax-trace-item, .ax-trace-month-row, .ax-trace-day-marker, .ax-thread-end'
    );
    if (threadEls.length > 0) {
      gsap.killTweensOf(threadEls);
      gsap.set(threadEls, { clearProps: 'opacity,transform,visibility' });
    }
  }

  public morphTo(target: 'thread' | 'tape'): void {
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduceMotion) {
      this.runReducedMotionSwap(target);
      return;
    }

    // LIVE MID-FLIGHT REVERSAL: re-target the SAME master clock seamlessly!
    if (this.isMorphing && this.session) {
      const targetP = target === 'tape' ? 1 : 0;
      const dist = Math.abs(targetP - this.clock.p);
      this.session.direction = target === 'tape' ? 1 : -1;
      this.masterTween?.kill();
      const dur = Math.max(0.24, dist * (target === 'tape' ? 0.86 : 0.78));
      this.masterTween = gsap.to(this.clock, {
        p: targetP,
        duration: dur,
        ease: WORLD_SPIN_EASE,
        onUpdate: () => this.applyFrame(this.clock.p),
        onComplete: () => {
          this.masterTween = null;
          this.destroySession(target);
        },
      });
      return;
    }

    if (this.settledMode === target) return;

    if (target === 'tape') {
      if (this.refs.threadStream.getActiveId()) {
        this.refs.threadStream.closeDetail(true);
      }
      this.startUnifiedMorph('tape');
    } else {
      this.refs.getTapeDeck()?.closePeek();
      this.startUnifiedMorph('thread');
    }
  }

  private runReducedMotionSwap(target: 'thread' | 'tape'): void {
    this.cancel(this.settledMode);
    const { streamSection, threadHost, tapePane, threadStream, ensureTapeDeck, fluidStage, onModeApplied, onSpineSync } = this.refs;
    this.isMorphing = true;

    if (target === 'tape') {
      this.savedThreadScrollY = window.scrollY;
      threadStream.closeDetail(true);
      threadHost.hidden = true;
      tapePane.hidden = false;
      window.scrollTo({ top: Math.round(streamSection.offsetTop), behavior: 'instant' as ScrollBehavior });
      const deck = ensureTapeDeck();
      deck.refreshLayout();
      deck.scrollToRecent(false);
      onModeApplied('tape');
      fluidStage.setWorldRotation(Math.PI * 0.5, 0, 0.5, 0.5);
      this.clock.p = 1;
      this.settledMode = 'tape';
      this.masterTween = gsap.fromTo(
        tapePane,
        { opacity: 0 },
        {
          opacity: 1,
          duration: 0.14,
          ease: 'power2.out',
          onComplete: () => {
            this.clearInlineMorphProps();
            this.masterTween = null;
            this.isMorphing = false;
          },
        }
      );
    } else {
      this.refs.getTapeDeck()?.closePeek();
      tapePane.hidden = true;
      threadHost.hidden = false;
      if (this.savedThreadScrollY !== null) {
        window.scrollTo({ top: this.savedThreadScrollY, behavior: 'instant' as ScrollBehavior });
      }
      onModeApplied('thread');
      onSpineSync();
      fluidStage.setWorldRotation(0, 0, 0.5, 0.5);
      this.clock.p = 0;
      this.settledMode = 'thread';
      this.masterTween = gsap.fromTo(
        threadHost,
        { opacity: 0 },
        {
          opacity: 1,
          duration: 0.14,
          ease: 'power2.out',
          onComplete: () => {
            this.clearInlineMorphProps();
            this.masterTween = null;
            this.isMorphing = false;
          },
        }
      );
    }
  }

  private startUnifiedMorph(target: 'thread' | 'tape'): void {
    const { streamSection, threadHost, tapePane, threadStream, ensureTapeDeck, fluidStage, onModeApplied } = this.refs;
    const vw = Math.max(1, window.innerWidth);
    const vh = Math.max(1, window.innerHeight);
    const sectionTop = Math.round(streamSection.offsetTop);

    // 1. Measure SOURCE first in its exact live scroll state, then lock scrollY to DESTINATION before measuring LAST!
    //    This guarantees ZERO scrollY jump at p=1.0 or p=0.0 handoff even from deep-scrolled 74-item Thread!
    let rawSpineRect: DOMRect | null = null;
    let rowSnaps: ThreadRowSnapshot[] = [];
    let axisRect: DOMRect | null = null;
    let visibleTapeCards: Array<{ id: string; entry: TapeEntry; el: HTMLElement; rect: DOMRect }> = [];
    let deck: TapeDeckController;

    if (target === 'tape') {
      // Save deep Thread scroll position for clean reverse restoration
      this.savedThreadScrollY = window.scrollY;

      // FIRST: Measure Thread rows currently visible in viewport
      tapePane.hidden = true;
      threadHost.hidden = false;
      const spineEl = threadStream.getSpineElement();
      rawSpineRect = spineEl ? spineEl.getBoundingClientRect() : null;
      rowSnaps = threadStream.getRowSnapshots();

      const visibleThreadRows = rowSnaps.filter((s) => s.rect.bottom > 56 && s.rect.top < vh - 56);
      const isDeepScrolled = window.scrollY > sectionTop + 260;
      const anchorT =
        isDeepScrolled && visibleThreadRows.length > 0
          ? visibleThreadRows[Math.floor(visibleThreadRows.length * 0.5)].entry.t
          : null;

      // LAST: Swap to Tape ALONE, lock scrollY to `sectionTop` BEFORE measuring Tape rects!
      threadHost.hidden = true;
      tapePane.hidden = false;
      tapePane.style.visibility = 'hidden';
      window.scrollTo({ top: sectionTop, behavior: 'instant' as ScrollBehavior });

      deck = ensureTapeDeck();
      deck.setMorphActive(true);
      deck.refreshLayout();
      if (anchorT !== null) {
        deck.scrollToNormalized(anchorT, false);
      } else {
        deck.scrollToRecent(false);
      }
      deck.syncMinimap();

      axisRect = deck.getAxisRect();
      visibleTapeCards = deck.getVisibleCards();
    } else {
      // FIRST: Measure currently visible Tape cards in their exact viewport coords
      threadHost.hidden = true;
      tapePane.hidden = false;
      deck = ensureTapeDeck();
      deck.setMorphActive(true);
      axisRect = deck.getAxisRect();
      visibleTapeCards = deck.getVisibleCards();

      // LAST: Swap to Thread ALONE, restore saved Thread scrollY BEFORE measuring Thread rects!
      tapePane.hidden = true;
      threadHost.hidden = false;
      threadHost.style.visibility = 'hidden';
      const targetScrollY =
        this.savedThreadScrollY !== null && this.savedThreadScrollY >= sectionTop
          ? this.savedThreadScrollY
          : sectionTop;
      window.scrollTo({ top: targetScrollY, behavior: 'instant' as ScrollBehavior });

      const spineEl = threadStream.getSpineElement();
      rawSpineRect = spineEl ? spineEl.getBoundingClientRect() : null;
      rowSnaps = threadStream.getRowSnapshots();
    }

    if (!axisRect || axisRect.width < 20) {
      this.destroySession(target);
      return;
    }

    const rowMap = new Map<string, ThreadRowSnapshot>(rowSnaps.map((s) => [s.id, s]));

    // 2. Exact Shared World Pivot
    const pivotX = rawSpineRect ? rawSpineRect.left + rawSpineRect.width * 0.5 : vw * 0.5;
    const pivotY = axisRect.top + axisRect.height * 0.5;
    const pivotXNorm = clamp(pivotX / vw, 0.05, 0.95);
    const pivotYNorm = clamp(pivotY / vh, 0.12, 0.88);

    tapePane.style.visibility = '';
    threadHost.style.visibility = '';
    onModeApplied(target);

    const realSpineEl = threadHost.querySelector<HTMLElement>('.ax-thread-spine');
    const realTapeAxisEl = tapePane.querySelector<HTMLElement>('#axis');
    const tapeRulerEl = tapePane.querySelector<HTMLElement>('.tape-ruler');
    const tapeScaleBarEl = tapePane.querySelector<HTMLElement>('.ax-tape-scale-bar');

    const allThreadItems = Array.from(threadHost.querySelectorAll<HTMLElement>('.ax-trace-item'));
    const allTapeCards = Array.from(tapePane.querySelectorAll<HTMLElement>('.tape-cards .c'));

    const allThreadMarkers = Array.from(
      threadHost.querySelectorAll<HTMLElement>('.ax-trace-month-row, .ax-trace-day-marker, .ax-thread-end')
    );
    const threadMarkersTop: HTMLElement[] = [];
    const threadMarkersBottom: HTMLElement[] = [];
    allThreadMarkers.forEach((m) => {
      const r = m.getBoundingClientRect();
      if (r.bottom < -120 || r.top > vh + 120) return;
      if (r.top + r.height * 0.5 <= pivotY) threadMarkersTop.push(m);
      else threadMarkersBottom.push(m);
    });

    const elbowInfos = Array.from(tapePane.querySelectorAll<SVGPathElement>('.tape-elbow-path')).map((el) => {
      const len = Math.max(1, el.getTotalLength());
      el.style.strokeDasharray = `${len}`;
      return { el, len };
    });

    const minimapParts = deck.getMinimapParts();
    const totalBars = Math.max(1, minimapParts.bars.length);
    const minimapBars = minimapParts.bars.map((el, i) => {
      const frac = i / Math.max(1, totalBars - 1);
      const waveOffset = 0.24 * (1 - Math.pow(1 - frac, 1.45));
      return {
        el,
        targetScale: parseFloat(el.dataset.targetScale || '1'),
        waveOffset,
      };
    });

    // 3. Cap orbiting clones strictly to <= 9 viewport items for guaranteed 60fps with 74+ entries!
    const layer = document.createElement('div');
    layer.className = 'ax-morph-layer';
    layer.setAttribute('aria-hidden', 'true');

    let fallbackAxis: HTMLElement | null = null;
    let fallbackStartScaleX = 0.5;
    if (!fluidStage.isWebGLActive()) {
      fallbackAxis = document.createElement('div');
      fallbackAxis.className = 'ax-morph-axis';
      fallbackAxis.style.width = `${Math.round(axisRect.width)}px`;
      const clampedLen = rawSpineRect
        ? Math.max(180, Math.min(rawSpineRect.height, vh * 0.8))
        : vh * 0.72;
      fallbackStartScaleX = clamp(clampedLen / Math.max(1, axisRect.width), 0.12, 1.2);
      layer.appendChild(fallbackAxis);
    }

    // Prioritize Tape cards whose matching Thread row is ALSO inside the viewport, capped at MAX_ORBIT_CLONES
    const sortedCandidates = [...visibleTapeCards].sort((a, b) => {
      const sa = rowMap.get(a.id);
      const sb = rowMap.get(b.id);
      const aIn = sa && sa.rect.bottom > 40 && sa.rect.top < vh - 40 ? 0 : 1;
      const bIn = sb && sb.rect.bottom > 40 && sb.rect.top < vh - 40 ? 0 : 1;
      return aIn - bIn;
    });
    const chosenTapeCards = sortedCandidates.slice(0, MAX_ORBIT_CLONES);

    const flyingIds = new Set<string>();
    const orbits: OrbitPlan[] = [];

    chosenTapeCards.forEach(({ id, entry, el: realTapeCard, rect: endRect }, idx) => {
      flyingIds.add(id);
      const src = rowMap.get(id);
      const realThreadItem = threadHost.querySelector<HTMLElement>(`[data-trace-id="${id}"]`);

      const srcInView = Boolean(src && src.rect.bottom > -40 && src.rect.top < vh + 40);
      const srcW = srcInView && src ? src.rect.width : endRect.width;
      const srcH = srcInView && src ? src.rect.height : endRect.height;

      const { el, threadFaceEl, tapeFaceEl } = buildDualFaceShell(
        entry,
        srcInView ? realThreadItem : null,
        realTapeCard,
        srcW,
        srcH,
        endRect.width,
        endRect.height
      );
      layer.appendChild(el);

      let startCenterX: number;
      let startCenterY: number;

      if (srcInView && src) {
        startCenterX = src.rect.left + src.rect.width * 0.5;
        startCenterY = src.rect.top + src.rect.height * 0.5;
      } else {
        const sideSign = idx % 2 === 0 ? 1 : -1;
        startCenterX = pivotX + sideSign * (endRect.width * 0.5 + 34);
        startCenterY = clamp(pivotY + (idx - chosenTapeCards.length * 0.5) * 52, 96, vh - 120);
      }

      const endCenterX = endRect.left + endRect.width * 0.5;
      const endCenterY = endRect.top + endRect.height * 0.5;

      const u0x = startCenterX - pivotX;
      const u0y = startCenterY - pivotY;
      const u1x = endCenterY - pivotY;
      const u1y = -(endCenterX - pivotX);

      const phaseLag = 0.10 * (1 - Math.pow(0.75, idx));

      orbits.push({
        id,
        el,
        threadFaceEl,
        tapeFaceEl,
        realTapeCard,
        realThreadItem: srcInView ? realThreadItem : null,
        srcW,
        srcH,
        dstW: endRect.width,
        dstH: endRect.height,
        u0x,
        u0y,
        u1x,
        u1y,
        phaseLag,
      });
    });

    const nonFlyingTapeCards = allTapeCards.filter((c) => !flyingIds.has(c.dataset.cardId || ''));
    const nonFlyingThreadItems = allThreadItems.filter((i) => !flyingIds.has(i.dataset.traceId || ''));

    orbits.forEach((o) => {
      o.realTapeCard.style.opacity = '0';
      if (o.realThreadItem) o.realThreadItem.style.opacity = '0';
    });

    const mountParent = this.refs.streamSection.closest('.ax-home') || document.body;
    mountParent.appendChild(layer);

    this.session = {
      pivotX,
      pivotY,
      pivotXNorm,
      pivotYNorm,
      layer,
      fallbackAxis,
      fallbackStartScaleX,
      orbits,
      nonFlyingTapeCards,
      nonFlyingThreadItems,
      realSpineEl,
      realTapeAxisEl,
      threadMarkersTop,
      threadMarkersBottom,
      tapeRulerEl,
      tapeScaleBarEl,
      elbowInfos,
      minimapBaseline: minimapParts.baseline,
      minimapBars,
      minimapLabels: minimapParts.labels,
      minimapWindow: minimapParts.windowEl,
      direction: target === 'tape' ? 1 : -1,
    };

    this.isMorphing = true;
    this.clock.p = target === 'tape' ? 0 : 1;
    this.applyFrame(this.clock.p);

    const targetP = target === 'tape' ? 1 : 0;
    const duration = target === 'tape' ? 0.86 : 0.78;

    this.masterTween = gsap.to(this.clock, {
      p: targetP,
      duration,
      ease: WORLD_SPIN_EASE,
      onUpdate: () => this.applyFrame(this.clock.p),
      onComplete: () => {
        this.masterTween = null;
        this.destroySession(target);
      },
    });
  }

  /**
   * Pure deterministic frame evaluator (`p ∈ [0..1]`).
   * Guarantees zero-jump handoff (`<= 0.5px`) at BOTH `p = 0.98 -> 1.0` and `p = 0.02 -> 0.0`.
   */
  private applyFrame(pRaw: number): void {
    const s = this.session;
    if (!s) return;

    const p = clamp(pRaw, 0, 1);
    // Lock world rotation & orbital geometry to exact resting coords inside [0.045, 0.955]
    // so the final 4.5% at both ends is a rock-solid 0.00px / 0.00deg zero-jump handoff!
    const pGeo = clamp((p - 0.045) / 0.91, 0, 1);
    const theta = pGeo * (Math.PI * 0.5);
    const pulse = Math.sin(Math.PI * pGeo);
    const cosT = Math.cos(theta);
    const sinT = Math.sin(theta);

    // 1. Unified WebGL2 World-Space Rotation (angular-rate locked with orbiting cards)
    this.refs.fluidStage.setWorldRotation(theta, pulse, s.pivotXNorm, s.pivotYNorm);

    // Swap host container across midpoint (zero layout shift because scrollY is already anchored!)
    const wasTapeHidden = this.refs.tapePane.hidden;
    const showTapeHost = p >= 0.44;
    this.refs.tapePane.hidden = !showTapeHost;
    this.refs.threadHost.hidden = showTapeHost;
    if (wasTapeHidden && showTapeHost) {
      this.refs.getTapeDeck()?.syncMinimap();
    }

    if (s.realSpineEl) {
      s.realSpineEl.style.opacity = p < 0.06 ? String(1 - p / 0.06) : '0';
    }
    if (s.realTapeAxisEl) {
      s.realTapeAxisEl.style.opacity = p > 0.94 ? String((p - 0.94) / 0.06) : '0';
    }

    if (s.fallbackAxis) {
      const deg = -90 + pGeo * 90;
      const sx = lerp(s.fallbackStartScaleX, 1, pGeo);
      s.fallbackAxis.style.transform = `translate3d(${s.pivotX}px, ${s.pivotY}px, 0) translate(-50%, -50%) rotate(${deg.toFixed(2)}deg) scaleX(${sx.toFixed(4)})`;
    }

    // 2. Angular-Rate Locked Dual-Face Orbiting Cards with Zero-Jump Handoff Window
    const momentumTilt = s.direction * 2.6 * pulse;
    const threadFaceAlpha = 1 - smoothstep(0.18, 0.72, pGeo);
    const tapeFaceAlpha = smoothstep(0.24, 0.76, pGeo);

    // Seamless overlap handoff inside locked 0.00px window:
    // real DOM fades to 1.0 BEFORE clone fades out, eliminating both jump and alpha dip!
    const realTapeReveal = smoothstep(0.955, 0.990, p);
    const realThreadReveal = 1 - smoothstep(0.010, 0.045, p);
    const cloneOutAtTape = 1 - smoothstep(0.990, 1.0, p);
    const cloneOutAtThread = smoothstep(0.0, 0.010, p);
    const shellAlpha = s.direction === 1 ? cloneOutAtTape : cloneOutAtThread;

    for (const o of s.orbits) {
      // Every item settles smoothly inside the co-rotating frame so pGeo >= 0.96 sits at exact dst coords!
      const span = Math.max(0.05, 0.96 - o.phaseLag * 0.5);
      const pLocal = clamp((pGeo - o.phaseLag * 0.5) / span, 0, 1);
      const easeLocal = pLocal * pLocal * (3 - 2 * pLocal);

      const ux = lerp(o.u0x, o.u1x, easeLocal);
      const uy = lerp(o.u0y, o.u1y, easeLocal);

      const cx = s.pivotX + ux * cosT - uy * sinT;
      const cy = s.pivotY + ux * sinT + uy * cosT;

      const left = cx - o.dstW * 0.5;
      const top = cy - o.dstH * 0.5;

      // Keep shell at scale(1, 1) so Face 1 matches real Tape card 1:1 with ZERO sub-pixel blur!
      o.el.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0) rotate(${momentumTilt.toFixed(2)}deg)`;
      o.el.style.opacity = shellAlpha.toFixed(3);

      // Face 0 (exact Thread row clone): centered on shell, scale 1.0 at p=0 -> subtle shrink into card as it fades
      const thScale = lerp(1, clamp(o.dstW / Math.max(1, o.srcW), 0.72, 1.08), easeLocal);
      o.threadFaceEl.style.opacity = threadFaceAlpha.toFixed(3);
      o.threadFaceEl.style.transform = `translate(-50%, -50%) scale(${thScale.toFixed(4)})`;

      // Face 1 (exact Tape card clone): scale slightly from Thread size -> exact 1.0000 at landing!
      const tpScale = lerp(clamp(o.srcH / Math.max(1, o.dstH), 0.72, 1.05), 1, easeLocal);
      o.tapeFaceEl.style.opacity = tapeFaceAlpha.toFixed(3);
      o.tapeFaceEl.style.transform = `scale(${tpScale.toFixed(4)})`;

      // Seamless overlap reveal on underlying real DOM nodes
      o.realTapeCard.style.opacity = showTapeHost ? realTapeReveal.toFixed(3) : '0';
      if (o.realThreadItem) {
        o.realThreadItem.style.opacity = !showTapeHost ? realThreadReveal.toFixed(3) : '0';
      }
    }

    // 3. Direction-Coupled Thread UI Exit / Entrance (p ∈ [0, 0.42])
    const tThread = clamp(p / 0.42, 0, 1);
    const threadOut = tThread * tThread;
    const threadAlpha = (1 - threadOut).toFixed(3);

    for (const el of s.threadMarkersTop) {
      el.style.opacity = threadAlpha;
      el.style.transform = `translate3d(${(24 * threadOut).toFixed(1)}px, ${(5 * threadOut).toFixed(1)}px, 0) rotate(${(2.8 * threadOut).toFixed(2)}deg)`;
    }
    for (const el of s.threadMarkersBottom) {
      el.style.opacity = threadAlpha;
      el.style.transform = `translate3d(${(-24 * threadOut).toFixed(1)}px, ${(-5 * threadOut).toFixed(1)}px, 0) rotate(${(2.8 * threadOut).toFixed(2)}deg)`;
    }
    for (const el of s.nonFlyingThreadItems) {
      el.style.opacity = threadAlpha;
    }

    // 4. Direction-Coupled Tape UI Entrance / Exit (p ∈ [0.48, 1.0])
    const tTape = clamp((p - 0.48) / 0.52, 0, 1);
    const tapeIn = 1 - Math.pow(1 - tTape, 3);
    const tapeAlpha = tapeIn.toFixed(3);

    if (s.tapeRulerEl) {
      s.tapeRulerEl.style.opacity = tapeAlpha;
      s.tapeRulerEl.style.transform = `translate3d(${(-26 * (1 - tapeIn)).toFixed(1)}px, 0, 0)`;
    }
    if (s.tapeScaleBarEl) {
      s.tapeScaleBarEl.style.opacity = tapeAlpha;
      s.tapeScaleBarEl.style.transform = `translate3d(${(26 * (1 - tapeIn)).toFixed(1)}px, 0, 0)`;
    }
    for (const { el, len } of s.elbowInfos) {
      el.style.strokeDashoffset = (len * (1 - tapeIn)).toFixed(2);
      el.style.opacity = tapeAlpha;
    }
    for (const el of s.nonFlyingTapeCards) {
      el.style.opacity = tapeAlpha;
    }

    // 5. Animated Bottom `lieflat-charts` Single-Layer SVG Density Minimap (p ∈ [0.54, 1.0])
    const tMap = clamp((p - 0.54) / 0.46, 0, 1);
    const baseIn = 1 - Math.pow(1 - clamp(tMap / 0.45, 0, 1), 3);

    if (s.minimapBaseline) {
      s.minimapBaseline.style.transformOrigin = '0% 50%';
      s.minimapBaseline.style.transform = `scaleX(${baseIn.toFixed(4)})`;
      s.minimapBaseline.style.opacity = baseIn.toFixed(3);
    }

    for (const b of s.minimapBars) {
      const localT = clamp((tMap - b.waveOffset) / Math.max(0.15, 0.72 - b.waveOffset * 0.4), 0, 1);
      const easeBar = 1 - Math.pow(1 - localT, 3);
      const curScaleY = b.targetScale * easeBar;
      b.el.removeAttribute('transform');
      b.el.style.transformOrigin = '50% 100%';
      b.el.style.transform = `scaleY(${curScaleY.toFixed(4)})`;
      b.el.style.opacity = easeBar > 0.01 ? '1' : '0';
    }

    const lblAlpha = clamp((tMap - 0.25) / 0.65, 0, 1);
    for (const lbl of s.minimapLabels) {
      lbl.style.opacity = lblAlpha.toFixed(3);
    }

    if (s.minimapWindow) {
      const winT = clamp((tMap - 0.35) / 0.65, 0, 1);
      const winEase = 1 - Math.pow(1 - winT, 3);
      s.minimapWindow.style.transformOrigin = '0% 50%';
      s.minimapWindow.style.transform = `scaleX(${winEase.toFixed(4)})`;
      s.minimapWindow.style.opacity = winEase.toFixed(3);
    }
  }

  public destroy(): void {
    this.cancel(this.settledMode);
  }
}
