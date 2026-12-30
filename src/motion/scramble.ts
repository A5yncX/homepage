/**
 * ASYNCX Scramble / Decode Typography Engine (zujistudio.com signature)
 * - Zero layout shift via tabular-nums / locked inline min-width during decode
 * - Technical glyph pool: !<>-_\/[]{}—=+*^?#01+_$
 * - Unresolved glyphs tinted in Grid Cyan (#37D0FF) in TRON Dark realm
 * - Driven by GSAP tweens; 100% interruptible; respects prefers-reduced-motion
 */

import gsap from 'gsap';

const GLYPH_POOL = '!<>-_\\/[]{}—=+*^?#01+_$';
const activeTweens = new WeakMap<HTMLElement, gsap.core.Tween>();

function escChar(ch: string): string {
  if (ch === '&') return '&amp;';
  if (ch === '<') return '&lt;';
  if (ch === '>') return '&gt;';
  if (ch === '"') return '&quot;';
  return ch;
}

function isPreservedWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\n' || ch === '\t';
}

export interface ScrambleOptions {
  duration?: number;
  delay?: number;
  speed?: number;
  onComplete?: () => void;
}

/**
 * Decodes an element's text through technical scramble glyphs into its clean target text.
 */
export function scrambleDecode(
  el: HTMLElement,
  targetText?: string,
  options: ScrambleOptions = {}
): void {
  const finalText = targetText ?? el.dataset.scrambleText ?? el.textContent ?? '';
  if (!el.dataset.scrambleText) {
    el.dataset.scrambleText = finalText;
  } else if (targetText !== undefined) {
    el.dataset.scrambleText = targetText;
  }

  // Cancel any in-flight decode cleanly (fully interruptible)
  const prev = activeTweens.get(el);
  if (prev) {
    prev.kill();
    activeTweens.delete(el);
  }

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduceMotion || finalText.length === 0) {
    el.textContent = finalText;
    options.onComplete?.();
    return;
  }

  const chars = Array.from(finalText);
  const total = chars.length;
  const duration = options.duration ?? Math.min(0.62, Math.max(0.24, total * 0.018));
  const delay = options.delay ?? 0;

  // Lock width temporarily to prevent horizontal jitter during non-mono decode
  const prevMinWidth = el.style.minWidth;
  const rect = el.getBoundingClientRect();
  if (rect.width > 0 && window.getComputedStyle(el).display !== 'block') {
    el.style.minWidth = `${Math.ceil(rect.width)}px`;
  }

  // Precompute deterministic-looking per-char start/end windows so decode reads as a crisp wave
  const schedule = chars.map((_, idx) => {
    const start = (idx / Math.max(1, total)) * 0.45;
    const end = Math.min(1, start + 0.35 + ((idx * 37) % 19) * 0.01);
    return { start, end };
  });

  const proxy = { p: 0 };
  let frameCount = 0;

  const tween = gsap.to(proxy, {
    p: 1,
    duration,
    delay,
    ease: 'power2.out',
    onUpdate() {
      frameCount++;
      const progress = proxy.p;
      let html = '';
      for (let i = 0; i < total; i++) {
        const ch = chars[i];
        if (isPreservedWhitespace(ch)) {
          html += ch;
          continue;
        }
        const win = schedule[i];
        if (progress >= win.end) {
          html += escChar(ch);
        } else if (progress >= win.start) {
          // Cycle glyph every 2 ticks for crisp readability
          const seed = (i * 13 + Math.floor(frameCount / 2) * 7) % GLYPH_POOL.length;
          html += `<span class="ax-scramble-char">${escChar(GLYPH_POOL[seed])}</span>`;
        } else {
          const seed = (i * 17 + Math.floor(frameCount / 3) * 5) % GLYPH_POOL.length;
          html += `<span class="ax-scramble-char">${escChar(GLYPH_POOL[seed])}</span>`;
        }
      }
      el.innerHTML = html;
    },
    onComplete() {
      el.textContent = finalText;
      el.style.minWidth = prevMinWidth;
      activeTweens.delete(el);
      options.onComplete?.();
    },
  });

  activeTweens.set(el, tween);
}

/**
 * Binds pointer hover scramble decode to all matching elements inside root.
 * Gated to fine pointers so touch devices never trigger false hovers.
 */
export function bindScrambleHover(root: HTMLElement): () => void {
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!canHover) return () => {};

  const onEnter = (ev: Event) => {
    const target = (ev.target as HTMLElement | null)?.closest<HTMLElement>('[data-scramble-hover]');
    if (!target) return;
    // Prevent re-triggering when moving between child spans inside the same hover target
    const related = (ev as MouseEvent).relatedTarget as Node | null;
    if (related && target.contains(related)) return;

    const textTarget = target.querySelector<HTMLElement>('[data-scramble-target]') ?? target;
    scrambleDecode(textTarget, undefined, { duration: 0.30 });
  };

  root.addEventListener('pointerover', onEnter);
  return () => root.removeEventListener('pointerover', onEnter);
}
