/**
 * ASYNCX Homepage View (asyncx.top) — Iteration 11 (D31)
 *  - Strictly TRON Dark-only, zero legacy demo routes or Console drawer
 *  - Centered 50% vertical Thread axis with alternating Swiss rows + outer right-edge card
 *  - Choreographed `Thread ⇄ Tape` 90° unified world rotation + dual-face zero-jump morph
 *  - Floating dual HUD + matching deep-void edge vignettes + real external footer links
 */

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { renderLeftBracketSvg, renderRightBracketSvg } from '../components/zuji-mark.ts';
import {
  FluidStageController,
  type OpticalSceneId,
} from '../components/fluid-stage.ts';
import { ThreadStreamController } from '../components/thread-stream.ts';
import { TapeDeckController, type TapeScale, type TapeFilter, type TapeEntry } from '../components/tape-deck.ts';
import { EXTERNAL_URLS } from '../components/detail-card.ts';
import {
  fetchLiveArchiveEntries,
  type GroupedSourceCounts,
  type LiveSourceCounts,
} from '../data/live-feed.ts';
import { StreamMorphController } from '../motion/stream-morph.ts';

gsap.registerPlugin(ScrollTrigger);

export interface HomeViewDeps {
  runPreloader?: boolean;
  setScrollLocked?: (locked: boolean) => void;
}

export interface MountedView {
  destroy: () => void;
}

export type StreamMode = 'thread' | 'tape';

export function mountHomeView(container: HTMLElement, deps: HomeViewDeps): MountedView {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const skipParam = new URLSearchParams(window.location.search).get('skipPreloader') === '1';
  const shouldPlayPreloader = Boolean(deps.runPreloader) && !reduceMotion && !skipParam;

  container.innerHTML = `
    <div class="ax-home">
      <!-- Fixed Full-Viewport WebGL2 Backhouse Fluid + Liquid Texture + Beam-to-Spine Shader (z-index: 0) -->
      <canvas class="ax-fluid-canvas" data-fluid-stage aria-hidden="true"></canvas>

      <!-- Cinematic Opening Preloader (~1.2s, auto-clears & never blocks) -->
      <div class="ax-preloader ${shouldPlayPreloader ? '' : 'is-done'}" data-preloader aria-hidden="true">
        <div class="ax-preloader-half ax-preloader-half--top" data-pre-top></div>
        <div class="ax-preloader-half ax-preloader-half--bottom" data-pre-bottom></div>
        <div class="ax-preloader-hairline" data-pre-line></div>
      </div>

      <!-- Fixed Top & Bottom Deep-Void Edge Vignettes (#04060A, Page 2 Timeline only, zero pointer blocking) -->
      <div class="ax-edge-vignette ax-edge-vignette--top" aria-hidden="true"></div>
      <div class="ax-edge-vignette ax-edge-vignette--bottom" aria-hidden="true"></div>

      <!-- ================================================================
           PAGE 1: FRAMELESS OPEN HERO — 2D Semi-Transparent Difference [AsyncX]©
           ================================================================ -->
      <section class="ax-hero" id="hero-section" data-hero-root aria-label="AsyncX">
        <div class="ax-hero-center-stage" data-hero-stage>
          <h1 class="ax-asyncx-lockup" data-asyncx-lockup aria-label="AsyncX">
            ${renderLeftBracketSvg('ax-bracket-svg')}
            <span class="ax-brand-word-group">
              <button
                type="button"
                class="ax-brand-part ax-brand-part--async"
                data-backdrop="async"
                aria-label="Async — Ryuichi Sakamoto (2017)"
              >Async</button><button
                type="button"
                class="ax-brand-part ax-brand-part--x"
                data-backdrop="x"
                aria-label="X — Axion / Sakuzyo"
              >X</button>
            </span>
            ${renderRightBracketSvg('ax-bracket-svg')}
            <span class="ax-brand-copy-sup" aria-hidden="true">©</span>
          </h1>
          <div class="ax-backdrop-caption" data-backdrop-caption aria-live="polite">&nbsp;</div>
        </div>
      </section>

      <!-- ================================================================
           PAGE 2: CENTERED ALTERNATING THREAD (DEFAULT) ⇄ CHOREOGRAPHED TAPE
           ================================================================ -->
      <section class="ax-stream-section" id="archive-tape" data-stream-mode="thread" aria-label="Chronological stream">
        <div class="ax-stream-wrap">
          <!-- Quiet Unboxed Control Row: ONLY Thread/Tape + 5 Source Filters -->
          <div class="ax-stream-bar">
            <div class="ax-inline-group" data-tab-group="mode" role="group" aria-label="View mode">
              <button type="button" class="ax-inline-tab is-active" data-view-mode="thread" aria-pressed="true">Thread</button>
              <span class="ax-quiet-sep" aria-hidden="true">/</span>
              <button type="button" class="ax-inline-tab" data-view-mode="tape" aria-pressed="false">Tape</button>
              <span class="ax-tab-indicator" data-tab-indicator aria-hidden="true"></span>
            </div>

            <div class="ax-inline-group" data-tab-group="filter" role="group" aria-label="Filter by source">
              <button type="button" class="ax-inline-tab is-active" data-stream-filter="all" aria-pressed="true">All</button>
              <button type="button" class="ax-inline-tab" data-stream-filter="music" aria-pressed="false">Music</button>
              <button type="button" class="ax-inline-tab" data-stream-filter="blog" aria-pressed="false">Blog</button>
              <button type="button" class="ax-inline-tab" data-stream-filter="fedi" aria-pressed="false">Fedi</button>
              <button type="button" class="ax-inline-tab" data-stream-filter="garmin" aria-pressed="false">Garmin</button>
              <span class="ax-tab-indicator" data-tab-indicator aria-hidden="true"></span>
            </div>
          </div>

          <!-- Default View: Centered 50% Alternating Thread + Outer-Edge Single-Focus Card -->
          <div class="ax-thread-host" data-thread-host></div>

          <!-- Secondary View: Full-Screen Horizontal Tape + Lieflat SVG Minimap -->
          <div class="ax-tape-pane" data-tape-pane hidden>
            <div class="tape-host" data-tape-host></div>
            <div class="ax-tape-scale-bar" role="group" aria-label="Tape scale">
              <button type="button" class="ax-inline-tab is-active" data-tape-scale="days" aria-pressed="true">Days</button>
              <span class="ax-quiet-sep" aria-hidden="true">/</span>
              <button type="button" class="ax-inline-tab" data-tape-scale="months" aria-pressed="false">Months</button>
              <span class="ax-quiet-sep" aria-hidden="true">/</span>
              <button type="button" class="ax-inline-tab" data-tape-scale="years" aria-pressed="false">Years</button>
              <span class="ax-quiet-sep" aria-hidden="true">·</span>
              <button type="button" class="ax-inline-tab" data-tape-today>Today</button>
            </div>
          </div>

          <!-- Minimalist Centered Bottom Footer: Blog · Now · GitHub · Fediverse -->
          <footer class="ax-home-footer" aria-label="Site links">
            <a href="${EXTERNAL_URLS.blog}" target="_blank" rel="noopener noreferrer" class="ax-quiet-link obys-link" data-scramble-hover>
              <span data-scramble-target>Blog</span>
            </a>
            <span class="ax-quiet-sep" aria-hidden="true">·</span>
            <a href="${EXTERNAL_URLS.now}" target="_blank" rel="noopener noreferrer" class="ax-quiet-link obys-link" data-scramble-hover>
              <span data-scramble-target>Now</span>
            </a>
            <span class="ax-quiet-sep" aria-hidden="true">·</span>
            <a href="${EXTERNAL_URLS.github}" target="_blank" rel="me noopener noreferrer" class="ax-quiet-link obys-link" data-scramble-hover>
              <span data-scramble-target>GitHub</span>
            </a>
            <span class="ax-quiet-sep" aria-hidden="true">·</span>
            <a href="${EXTERNAL_URLS.fediverse}" target="_blank" rel="me noopener noreferrer" class="ax-quiet-link obys-link" data-scramble-hover>
              <span data-scramble-target>Fediverse</span>
            </a>
          </footer>
        </div>
      </section>

      <!-- Minimal Non-Intrusive Offline Background Preview Switcher HUD (Bottom-Left, Collapsible) -->
      <aside class="ax-bg-hud" data-bg-hud aria-label="Optical background preview switcher">
        <div class="ax-bg-hud-bar">
          <button
            type="button"
            class="ax-bg-hud-toggle"
            data-bg-hud-toggle
            aria-expanded="true"
            aria-label="Collapse or expand optical background controls"
          >
            <span class="ax-bg-hud-dot" aria-hidden="true"></span>
            <span class="ax-bg-hud-label">BG</span>
          </button>
          <div class="ax-bg-hud-panel" data-bg-hud-panel>
            <div class="ax-bg-hud-row" role="group" aria-label="Optical scene">
              <button type="button" class="ax-bg-chip is-active" data-bg-scene="eclipse" aria-pressed="true">1 暗星日蚀</button>
              <button type="button" class="ax-bg-chip" data-bg-scene="aurora" aria-pressed="false">2 极光夜丘</button>
              <button type="button" class="ax-bg-chip" data-bg-scene="prism" aria-pressed="false">3 棱镜丝绸</button>
              <button type="button" class="ax-bg-chip ax-bg-chip--random" data-bg-random title="随机切换场景与色相">随机换景换色</button>
            </div>
            <div class="ax-bg-hud-row ax-bg-hud-row--meta">
              <div class="ax-bg-hud-seg" role="group" aria-label="Quick preview jump">
                <button type="button" class="ax-bg-chip" data-bg-jump="page1">P1</button>
                <button type="button" class="ax-bg-chip" data-bg-jump="page2">P2 星辰</button>
                <button type="button" class="ax-bg-chip" data-bg-jump="rotate">Thread ⇄ Tape</button>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  `;

  // 1. Mount Full-Viewport WebGL2 Fluid + Liquid Texture + Beam-to-Spine Shader (TRON Dark-only)
  const fluidCanvas = container.querySelector<HTMLCanvasElement>('[data-fluid-stage]')!;
  const fluidStage = new FluidStageController(fluidCanvas, shouldPlayPreloader);

  // 2. Mount Centered Alternating Thread Stream + Lazy Tape Deck + Signature Morph Engine
  const homeEl = container.querySelector<HTMLElement>('.ax-home')!;
  const heroRoot = container.querySelector<HTMLElement>('[data-hero-root]')!;
  const lockup = container.querySelector<HTMLElement>('[data-asyncx-lockup]')!;
  const captionEl = container.querySelector<HTMLElement>('[data-backdrop-caption]')!;
  const streamSection = container.querySelector<HTMLElement>('#archive-tape')!;
  const threadHost = container.querySelector<HTMLElement>('[data-thread-host]')!;
  const tapePane = container.querySelector<HTMLElement>('[data-tape-pane]')!;
  const tapeHost = container.querySelector<HTMLElement>('[data-tape-host]')!;

  let currentMode: StreamMode = 'thread';
  let currentFilter: TapeFilter = 'all';
  let tapeDeck: TapeDeckController | null = null;
  let hydratedEntries: TapeEntry[] | null = null;
  let hydratedCounts: LiveSourceCounts | null = null;
  let hydratedGroupedCounts: GroupedSourceCounts | null = null;
  let feedState: 'loading' | 'ready' | 'error' = 'loading';
  let threadEntered = false;
  let destroyed = false;
  let liveFeedAbort = new AbortController();
  let cachedSpineXNorm = 0.5;
  let hudVisible = false;

  let syncSpineX = () => {};
  let loadLiveFeed = () => {};
  let lastScrollProgress = 0;
  let cachedTapePivot = { xNorm: 0.5, yNorm: 0.5 };

  const smoothstep01 = (e0: number, e1: number, x: number): number => {
    const t = Math.max(0, Math.min(1, (x - e0) / Math.max(0.0001, e1 - e0)));
    return t * t * (3 - 2 * t);
  };

  const syncFloatingHud = () => {
    // Only show Page 2 HUD & dark edge vignettes well inside Phase 1 (>= 60% scroll progress)
    // so mid-scroll aperture (50%) and Hero (0-42%) remain 100% pure!
    const showHud = lastScrollProgress >= 0.60;
    if (showHud !== hudVisible) {
      hudVisible = showHud;
      homeEl.classList.toggle('is-hud-visible', showHud);
    }
  };

  const getLiveTapeAxisPivot = (): { xNorm: number; yNorm: number } => {
    const axisRect = tapeDeck?.getAxisRect();
    const canvasRect = fluidCanvas.getBoundingClientRect();
    const cW = Math.max(1, canvasRect.width || window.innerWidth);
    const cH = Math.max(1, canvasRect.height || window.innerHeight);
    if (!axisRect || axisRect.width < 20) {
      return { xNorm: 0.5, yNorm: 0.5 };
    }
    const xNorm = Math.max(0.05, Math.min(0.95, (axisRect.left + axisRect.width * 0.5 - canvasRect.left) / cW));
    const yNorm = Math.max(0.12, Math.min(0.88, (axisRect.top + axisRect.height * 0.5 - canvasRect.top) / cH));
    return { xNorm, yNorm };
  };

  const clearPaneInlineStyle = (el: HTMLElement) => {
    el.style.opacity = '';
    el.style.transform = '';
    el.style.visibility = '';
    el.style.pointerEvents = '';
  };

  const applyScrollChoreography = (progressRaw: number) => {
    const progress = Math.max(0, Math.min(1, progressRaw));
    lastScrollProgress = progress;
    syncFloatingHud();

    // =========================================================================
    // [AsyncX] DIFFERENCE-BLEND SAFE HERO GLIDE:
    // NEVER set transform/opacity on ancestor `.ax-hero-center-stage` (which would
    // create an isolating CSS stacking context and break `mix-blend-mode: difference`!).
    // Apply motion directly on `lockup` itself, and clear inline styles at rest!
    // =========================================================================
    const isTape = currentMode === 'tape';
    const heroVis = isTape
      ? 1 - smoothstep01(0.0, 0.42, progress)
      : 1 - smoothstep01(0.0, 0.62, progress);

    if (heroVis >= 0.998) {
      lockup.style.opacity = '';
      lockup.style.transform = '';
      lockup.style.visibility = '';
      lockup.style.pointerEvents = '';
      captionEl.style.visibility = '';
    } else if (heroVis <= 0.002) {
      const yMax = isTape ? -14 : -64;
      lockup.style.opacity = '0';
      lockup.style.transform = `translate3d(0, ${yMax}px, 0)`;
      lockup.style.visibility = 'hidden';
      lockup.style.pointerEvents = 'none';
      captionEl.style.visibility = 'hidden';
    } else {
      const yLift = (1 - heroVis) * (isTape ? -14 : -64);
      lockup.style.opacity = heroVis.toFixed(3);
      lockup.style.transform = `translate3d(0, ${yLift.toFixed(1)}px, 0)`;
      lockup.style.visibility = 'visible';
      lockup.style.pointerEvents = heroVis < 0.25 ? 'none' : '';
      captionEl.style.visibility = heroVis < 0.25 ? 'hidden' : '';
    }

    if (streamMorph.isActive()) return;

    if (isTape) {
      // =======================================================================
      // PATH B (P1 <-> TAPE): 2-Phase Non-Overlapping Horizontal Aperture
      // Tape cards retire cleanly to opacity: 0 BEFORE progress crosses 0.58 ->
      // ZERO half-clipped bottom cards and ZERO 45deg diagonal beam!
      // =======================================================================
      clearPaneInlineStyle(threadHost);
      const page2Vis = smoothstep01(0.58, 0.96, progress);
      if (page2Vis >= 0.998) {
        clearPaneInlineStyle(tapePane);
      } else if (page2Vis <= 0.002) {
        tapePane.style.opacity = '0';
        tapePane.style.visibility = 'hidden';
        tapePane.style.pointerEvents = 'none';
        tapePane.style.transform = 'translate3d(0, 16px, 0) scale(0.97)';
      } else {
        const inv = 1 - page2Vis;
        const sc = 1 - inv * 0.03;
        const yOff = inv * 16;
        tapePane.style.opacity = page2Vis.toFixed(3);
        tapePane.style.visibility = 'visible';
        tapePane.style.pointerEvents = page2Vis < 0.25 ? 'none' : '';
        tapePane.style.transform = `translate3d(0, ${yOff.toFixed(1)}px, 0) scale(${sc.toFixed(4)})`;
      }

      if (progress >= 0.94) {
        cachedTapePivot = getLiveTapeAxisPivot();
      }
      fluidStage.setScrollAperture(
        progress,
        'tape',
        cachedSpineXNorm,
        cachedTapePivot.xNorm,
        cachedTapePivot.yNorm
      );
    } else {
      // =======================================================================
      // PATH A (P1 <-> THREAD): Signature Continuous Lateral Squeeze-to-Line
      // Optical field compresses horizontally into live 0.000px vertical spine!
      // =======================================================================
      clearPaneInlineStyle(tapePane);
      clearPaneInlineStyle(threadHost);
      fluidStage.setScrollAperture(progress, 'thread', cachedSpineXNorm, 0.5, 0.5);
    }
  };

  const threadStream = new ThreadStreamController(threadHost, {
    onQuietChange: (isQuiet) => {
      fluidStage.setQuiet(isQuiet);
    },
    onSpineMove: () => syncSpineX(),
    onRetry: () => loadLiveFeed(),
  });

  const ensureTapeDeck = (): TapeDeckController => {
    if (!tapeDeck) {
      tapeDeck = new TapeDeckController(tapeHost);
      if (hydratedEntries) {
        tapeDeck.setEntries(hydratedEntries);
      }
      if (currentFilter !== 'all') {
        tapeDeck.setFilter(currentFilter);
      }
    }
    return tapeDeck;
  };

  // Sliding 1px active tab indicator helper for each `.ax-inline-group`
  const syncTabIndicators = (instant = false) => {
    container.querySelectorAll<HTMLElement>('[data-tab-group]').forEach((group) => {
      const activeBtn = group.querySelector<HTMLElement>('.ax-inline-tab.is-active');
      const indicator = group.querySelector<HTMLElement>('[data-tab-indicator]');
      if (!activeBtn || !indicator) return;
      const gRect = group.getBoundingClientRect();
      const bRect = activeBtn.getBoundingClientRect();
      const left = bRect.left - gRect.left;
      const width = bRect.width;
      if (instant || reduceMotion) {
        indicator.style.transition = 'none';
      } else {
        indicator.style.transition = '';
      }
      indicator.style.width = `${width.toFixed(1)}px`;
      indicator.style.transform = `translate3d(${left.toFixed(1)}px, 0, 0)`;
      if (instant && !reduceMotion) {
        void indicator.offsetWidth;
        indicator.style.transition = '';
      }
    });
  };

  // Pixel-exact live spine & tape axis measurement (zero lag during detail-card shift & resize!)
  syncSpineX = () => {
    const metrics = threadStream.getSpineMetrics(fluidCanvas);
    cachedSpineXNorm = metrics.spineXNorm;
    fluidStage.setSpineX(cachedSpineXNorm);
    if (currentMode === 'tape' && !streamMorph.isActive()) {
      const pivot = getLiveTapeAxisPivot();
      fluidStage.setAxisPivot(pivot.xNorm, pivot.yNorm);
    }
  };
  syncSpineX();
  window.requestAnimationFrame(() => syncTabIndicators(true));

  const streamMorph = new StreamMorphController({
    streamSection,
    threadHost,
    tapePane,
    fluidStage,
    threadStream,
    ensureTapeDeck,
    getTapeDeck: () => tapeDeck,
    onModeApplied: (mode) => {
      streamSection.setAttribute('data-stream-mode', mode);
      clearPaneInlineStyle(tapePane);
      clearPaneInlineStyle(threadHost);
      syncFloatingHud();
      if (mode === 'tape') {
        cachedTapePivot = getLiveTapeAxisPivot();
        fluidStage.setAxisPivot(cachedTapePivot.xNorm, cachedTapePivot.yNorm);
      }
    },
    onSpineSync: () => syncSpineX(),
  });

  let resizeRefreshTimer = 0;
  const rootResizeObserver =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          syncSpineX();
          syncTabIndicators(true);
          window.clearTimeout(resizeRefreshTimer);
          resizeRefreshTimer = window.setTimeout(() => {
            syncSpineX();
            syncTabIndicators(true);
            ScrollTrigger.refresh();
          }, 120);
        })
      : null;
  rootResizeObserver?.observe(document.documentElement);
  window.addEventListener('resize', syncSpineX, { passive: true });
  window.addEventListener('scroll', syncFloatingHud, { passive: true });
  syncFloatingHud();

  // Pure live hydration from https://now-api.asyncx.top/api/latest.json (ZERO mock data or fallbacks)
  loadLiveFeed = () => {
    if (destroyed) return;
    liveFeedAbort.abort();
    liveFeedAbort = new AbortController();
    const ctrl = liveFeedAbort;
    feedState = 'loading';
    threadStream.setFeedStatus('loading');

    void fetchLiveArchiveEntries(ctrl.signal).then((result) => {
      if (destroyed || ctrl.signal.aborted) return;
      if (result.status !== 'ok') {
        feedState = 'error';
        threadStream.setFeedStatus('error', result.reason);
        return;
      }
      feedState = 'ready';
      hydratedEntries = result.entries;
      hydratedCounts = result.counts;
      hydratedGroupedCounts = result.groupedCounts;

      const applyHydrated = () => {
        if (destroyed || ctrl.signal.aborted) return;
        if (streamMorph.isActive()) {
          window.setTimeout(applyHydrated, 180);
          return;
        }
        threadStream.setEntries(result.entries);
        tapeDeck?.setEntries(result.entries);
        syncSpineX();
        ScrollTrigger.refresh();
        if (threadEntered) {
          threadStream.triggerOdometerRoll();
        }
      };
      applyHydrated();
    });
  };
  loadLiveFeed();

  // Sync initial BG HUD pill state with URL params (`?scene=...&palette=...`)
  const bgHudEl = container.querySelector<HTMLElement>('[data-bg-hud]');

  const syncBgHudButtons = () => {
    const curScene = fluidStage.getScene();
    container.querySelectorAll<HTMLButtonElement>('[data-bg-scene]').forEach((b) => {
      const active = b.dataset.bgScene === curScene;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  };
  syncBgHudButtons();

  // Expose safe verification & preview control API + sub-pixel spine alignment check
  (window as unknown as Record<string, unknown>).__axFluid = {
    getState: () => fluidStage.getDebugState(),
    setScene: (scene: OpticalSceneId, instant = false) => {
      fluidStage.setScene(scene, instant);
      syncBgHudButtons();
    },
    randomizeScene: () => {
      const res = fluidStage.randomizeSceneAndColor();
      syncBgHudButtons();
      return res;
    },
    getColorSeed: () => fluidStage.getColorSeed(),
    setFrozenTime: (t: number | null) => fluidStage.setFrozenTime(t),
    getScrollProgress: () => Number(lastScrollProgress.toFixed(4)),
    getScrollEndY: () => {
      const endY = Math.max(1, Math.round(streamSection.offsetTop - window.innerHeight * 0.10));
      return endY;
    },
    getMorphActive: () => streamMorph.isActive(),
    getMorphProgress: () => streamMorph.getProgress(),
    getFeedStats: () => ({
      state: feedState,
      total: hydratedEntries?.length ?? 0,
      counts: hydratedCounts,
      groupedCounts: hydratedGroupedCounts,
    }),
    getSpineAlignment: () => {
      const m = threadStream.getSpineMetrics(fluidCanvas);
      const beamNorm = fluidStage.getSpineX();
      const beamScreenX = m.canvasLeft + beamNorm * m.canvasWidth;
      return {
        spineCenterX: Number(m.spineCenterX.toFixed(2)),
        beamScreenX: Number(beamScreenX.toFixed(2)),
        diffPx: Number(Math.abs(beamScreenX - m.spineCenterX).toFixed(3)),
        spineXNorm: Number(m.spineXNorm.toFixed(5)),
        beamNorm: Number(beamNorm.toFixed(5)),
      };
    },
  };

  // 4. Dual-Hover Optical Shimmer + Caption Controller
  const asyncBtn = container.querySelector<HTMLButtonElement>('[data-backdrop="async"]')!;
  const xBtn = container.querySelector<HTMLButtonElement>('[data-backdrop="x"]')!;

  let activeBackdrop: '' | 'async' | 'x' = '';

  const setBackdrop = (mode: '' | 'async' | 'x') => {
    if (activeBackdrop === mode) return;
    activeBackdrop = mode;
    fluidStage.setHoverMode(mode);
    if (mode === '') {
      heroRoot.removeAttribute('data-active-backdrop');
      captionEl.textContent = '\u00A0';
      return;
    }
    heroRoot.setAttribute('data-active-backdrop', mode);
    captionEl.textContent =
      mode === 'async' ? 'ASYNC — RYUICHI SAKAMOTO (2017)' : 'X — AXION / SAKUZYO';
  };

  const onAsyncEnter = () => setBackdrop('async');
  const onXEnter = () => setBackdrop('x');
  const onLockupLeave = () => setBackdrop('');
  const onLockupFocusOut = (ev: FocusEvent) => {
    const next = ev.relatedTarget as Node | null;
    if (!next || !lockup.contains(next)) {
      setBackdrop('');
    }
  };

  asyncBtn.addEventListener('pointerenter', onAsyncEnter);
  asyncBtn.addEventListener('focus', onAsyncEnter);
  xBtn.addEventListener('pointerenter', onXEnter);
  xBtn.addEventListener('focus', onXEnter);
  lockup.addEventListener('pointerleave', onLockupLeave);
  lockup.addEventListener('focusout', onLockupFocusOut);

  // 5. Choreographed Thread ⇄ Tape 90° Axis Rotation + Flight Morph Switch
  const setStreamMode = (mode: StreamMode) => {
    if (currentMode === mode && !streamMorph.isActive()) return;
    currentMode = mode;

    container.querySelectorAll<HTMLButtonElement>('[data-view-mode]').forEach((b) => {
      const active = b.dataset.viewMode === mode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    syncTabIndicators(false);

    streamMorph.morphTo(mode);
  };

  // Click Delegation
  const onClick = (ev: Event) => {
    const target = ev.target as HTMLElement | null;
    if (!target) return;

    const bgToggle = target.closest<HTMLButtonElement>('[data-bg-hud-toggle]');
    if (bgToggle && bgHudEl) {
      const collapsed = bgHudEl.classList.toggle('is-collapsed');
      bgToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      return;
    }

    const bgSceneBtn = target.closest<HTMLButtonElement>('[data-bg-scene]');
    if (bgSceneBtn && bgSceneBtn.dataset.bgScene) {
      fluidStage.setScene(bgSceneBtn.dataset.bgScene as OpticalSceneId);
      syncBgHudButtons();
      return;
    }

    if (target.closest('[data-bg-random]')) {
      fluidStage.randomizeSceneAndColor();
      syncBgHudButtons();
      return;
    }

    const bgJumpBtn = target.closest<HTMLButtonElement>('[data-bg-jump]');
    if (bgJumpBtn && bgJumpBtn.dataset.bgJump) {
      const action = bgJumpBtn.dataset.bgJump;
      if (action === 'page1') {
        // Smooth scroll straight to top -> in Tape mode this naturally plays the continuous 90deg -> 0deg Tape-to-Hero unfold!
        window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
      } else if (action === 'page2') {
        const y = Math.round(streamSection.offsetTop + 100);
        window.scrollTo({ top: y, behavior: reduceMotion ? 'auto' : 'smooth' });
      } else if (action === 'rotate') {
        const nextMode: StreamMode = currentMode === 'thread' ? 'tape' : 'thread';
        const minStreamY = Math.round(streamSection.offsetTop);
        if (window.scrollY < minStreamY - 120) {
          window.scrollTo({ top: minStreamY, behavior: 'auto' });
          applyScrollChoreography(1);
          window.requestAnimationFrame(() => setStreamMode(nextMode));
        } else {
          setStreamMode(nextMode);
        }
      }
      return;
    }

    const modeBtn = target.closest<HTMLButtonElement>('[data-view-mode]');
    if (modeBtn) {
      setStreamMode((modeBtn.dataset.viewMode as StreamMode) || 'thread');
      return;
    }

    const filterBtn = target.closest<HTMLButtonElement>('[data-stream-filter]');
    if (filterBtn) {
      const f = (filterBtn.dataset.streamFilter as TapeFilter) || 'all';
      if (streamMorph.isActive()) {
        streamMorph.cancel(currentMode);
      }
      currentFilter = f;
      container.querySelectorAll<HTMLButtonElement>('[data-stream-filter]').forEach((b) => {
        const active = b === filterBtn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      syncTabIndicators(false);
      threadStream.setFilter(f);
      tapeDeck?.setFilter(f);
      return;
    }

    const scaleBtn = target.closest<HTMLButtonElement>('[data-tape-scale]');
    if (scaleBtn) {
      if (streamMorph.isActive()) {
        streamMorph.cancel('tape');
      }
      const s = (scaleBtn.dataset.tapeScale as TapeScale) || 'days';
      container.querySelectorAll<HTMLButtonElement>('[data-tape-scale]').forEach((b) => {
        const active = b === scaleBtn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      ensureTapeDeck().setScale(s);
      return;
    }

    if (target.closest('[data-tape-today]')) {
      ensureTapeDeck().scrollToRecent(true);
      return;
    }
  };
  container.addEventListener('click', onClick);

  // 6. Cinematic Preloader (~1.2s) + Deterministic Scroll Choreography (Zero Scroll-Back Disappearance!)
  const preloaderEl = container.querySelector<HTMLElement>('[data-preloader]')!;
  const triggers: ScrollTrigger[] = [];
  let gsapCtx: gsap.Context | null = null;
  let preloaderSafetyTimer = 0;

  const finishPreloader = () => {
    preloaderEl.classList.add('is-done');
    gsap.set(lockup, { clearProps: 'clipPath,transform,opacity' });
    fluidStage.setReveal(1);
    deps.setScrollLocked?.(false);
    syncSpineX();
    ScrollTrigger.refresh();
  };

  if (shouldPlayPreloader) {
    deps.setScrollLocked?.(true);
    const preTop = container.querySelector<HTMLElement>('[data-pre-top]')!;
    const preBottom = container.querySelector<HTMLElement>('[data-pre-bottom]')!;
    const preLine = container.querySelector<HTMLElement>('[data-pre-line]')!;

    preloaderSafetyTimer = window.setTimeout(finishPreloader, 1750);

    const tl = gsap.timeline({
      onComplete: () => {
        window.clearTimeout(preloaderSafetyTimer);
        finishPreloader();
      },
    });

    gsap.set(lockup, { clipPath: 'inset(100% 0% 0% 0%)' });
    gsap.set(preLine, { scaleX: 0, transformOrigin: '0% 50%' });

    tl.to(preLine, {
      scaleX: 1,
      duration: 0.44,
      ease: 'expo.inOut',
    })
      .call(() => fluidStage.setReveal(1))
      .to(
        preLine,
        {
          opacity: 0,
          duration: 0.18,
          ease: 'power2.out',
        },
        '>-0.06'
      )
      .to(
        preTop,
        {
          yPercent: -102,
          duration: 0.52,
          ease: 'expo.inOut',
        },
        '<'
      )
      .to(
        preBottom,
        {
          yPercent: 102,
          duration: 0.52,
          ease: 'expo.inOut',
        },
        '<'
      )
      .to(
        lockup,
        {
          clipPath: 'inset(0% 0% 0% 0%)',
          duration: 0.44,
          ease: 'power3.out',
          clearProps: 'clipPath',
        },
        '-=0.26'
      );
  } else {
    fluidStage.setReveal(1);
    deps.setScrollLocked?.(false);
  }

  let onReducedScroll: (() => void) | null = null;

  if (!reduceMotion) {
    gsapCtx = gsap.context(() => {
      // SIGNATURE 2-PHASE CINEMATIC APERTURE SCROLL CHOREOGRAPHY:
      // Phase 1 (1.0 -> 0.54): Tape/Thread UI retires cleanly to opacity 0 while 1px beam contracts symmetrically
      // Phase 2 (0.54 -> 0.0): Optical dark field blooms radially outward & [AsyncX] emerges cleanly (ZERO clash!)
      const beamST = ScrollTrigger.create({
        trigger: '#hero-section',
        start: 'top top',
        endTrigger: '#archive-tape',
        end: 'top 10%',
        scrub: 0.16,
        onUpdate: (self) => {
          applyScrollChoreography(self.progress);
        },
        onRefresh: (self) => {
          syncSpineX();
          applyScrollChoreography(self.progress);
        },
      });
      triggers.push(beamST);
      applyScrollChoreography(beamST.progress);

      // Symmetrical outward entrance directly off the 50% center spine + Odometer roll
      const entryST = ScrollTrigger.create({
        trigger: '[data-thread-host]',
        start: 'top 88%',
        once: true,
        onEnter: () => {
          threadEntered = true;
          threadStream.triggerOdometerRoll();
          const leftItems = container.querySelectorAll<HTMLElement>('.ax-trace-item.is-left');
          const rightItems = container.querySelectorAll<HTMLElement>('.ax-trace-item.is-right');
          if (leftItems.length > 0) {
            gsap.fromTo(
              leftItems,
              { opacity: 0, x: 14 },
              {
                opacity: 1,
                x: 0,
                duration: 0.42,
                stagger: { amount: 0.18, ease: 'power2.out' },
                ease: 'power3.out',
                clearProps: 'opacity,transform',
              }
            );
          }
          if (rightItems.length > 0) {
            gsap.fromTo(
              rightItems,
              { opacity: 0, x: -14 },
              {
                opacity: 1,
                x: 0,
                duration: 0.42,
                stagger: { amount: 0.18, ease: 'power2.out' },
                ease: 'power3.out',
                clearProps: 'opacity,transform',
              }
            );
          }
        },
      });
      triggers.push(entryST);
    }, container);
  } else {
    onReducedScroll = () => {
      const endY = Math.max(1, streamSection.offsetTop - window.innerHeight * 0.10);
      const p = Math.max(0, Math.min(1, window.scrollY / endY));
      applyScrollChoreography(p);
    };
    window.addEventListener('scroll', onReducedScroll, { passive: true });
    onReducedScroll();
  }

  return {
    destroy() {
      destroyed = true;
      liveFeedAbort.abort();
      window.clearTimeout(preloaderSafetyTimer);
      window.clearTimeout(resizeRefreshTimer);
      rootResizeObserver?.disconnect();
      window.removeEventListener('resize', syncSpineX);
      window.removeEventListener('scroll', syncFloatingHud);
      if (onReducedScroll) window.removeEventListener('scroll', onReducedScroll);
      deps.setScrollLocked?.(false);
      triggers.forEach((t) => t.kill());
      gsapCtx?.revert();
      streamMorph.destroy();
      fluidStage.destroy();
      threadStream.destroy();
      tapeDeck?.destroy();
      asyncBtn.removeEventListener('pointerenter', onAsyncEnter);
      asyncBtn.removeEventListener('focus', onAsyncEnter);
      xBtn.removeEventListener('pointerenter', onXEnter);
      xBtn.removeEventListener('focus', onXEnter);
      lockup.removeEventListener('pointerleave', onLockupLeave);
      lockup.removeEventListener('focusout', onLockupFocusOut);
      container.removeEventListener('click', onClick);
    },
  };
}
