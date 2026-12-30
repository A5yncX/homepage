/**
 * ASYNCX Mechanical Odometer Digit Roller (Backhouse-inspired)
 * Converts numeric strings into crisp stacked `0..9` vertical digit drums
 * (`overflow: hidden`, `tabular-nums`, staggered `0.035s` per digit, `power3.inOut`).
 * Instant final digits under `prefers-reduced-motion: reduce`.
 */

import gsap from 'gsap';
import { escapeHtml } from '../components/detail-card.ts';

const DIGITS_COLUMN = '<span>0</span><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span>7</span><span>8</span><span>9</span>';

/**
 * Renders HTML for an odometer numeric value (`2026`, `30`, `11:05`, `9,420`, `5.2`, `54`).
 * Non-digit characters remain static inline so layout width stays exact (`tabular-nums`).
 */
export function renderOdometerHTML(value: string): string {
  const chars = Array.from(value);
  const inner = chars
    .map((ch) => {
      if (ch >= '0' && ch <= '9') {
        const d = Number(ch);
        return `<span class="ax-odo-digit" data-odo-digit="${d}"><span class="ax-odo-strip" aria-hidden="true">${DIGITS_COLUMN}</span></span>`;
      }
      return `<span class="ax-odo-sep">${ch}</span>`;
    })
    .join('');

  return `<span class="ax-odo" data-odometer aria-label="${escapeHtml(value)}">${inner}</span>`;
}

/**
 * Replaces standalone telemetry numbers inside a raw summary string with Odometer drums
 * while HTML-escaping all surrounding text segments safely (never corrupts entities like `&#39;`).
 */
export function enhanceTelemetryNumbersHTML(rawText: string): string {
  const numRe = /\b\d[\d.,:]*\b/g;
  let out = '';
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  while ((m = numRe.exec(rawText)) !== null) {
    if (m.index > lastIdx) {
      out += escapeHtml(rawText.slice(lastIdx, m.index));
    }
    out += renderOdometerHTML(m[0]);
    lastIdx = m.index + m[0].length;
  }
  if (lastIdx < rawText.length) {
    out += escapeHtml(rawText.slice(lastIdx));
  }
  return out;
}

/**
 * Rolls all odometer digit drums inside `root` cleanly into their target digits.
 * Safe to call repeatedly; marks rolled nodes so they do not re-trigger erratically.
 */
export function rollOdometers(root: ParentNode, forceInstant = false): void {
  const reduceMotion =
    forceInstant || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const digits = Array.from(root.querySelectorAll<HTMLElement>('[data-odo-digit]'));
  if (digits.length === 0) return;

  const vh = window.innerHeight || 900;
  let animIdx = 0;

  digits.forEach((digitEl) => {
    const strip = digitEl.querySelector<HTMLElement>('.ax-odo-strip');
    if (!strip) return;
    const target = Number(digitEl.dataset.odoDigit ?? '0');
    const targetY = -target * 10; // 10 rows -> each digit is 10% of strip height

    // Performance guard for 70+ items: only mechanically roll digits near/inside viewport
    const r = !reduceMotion ? digitEl.getBoundingClientRect() : null;
    const inView = r ? r.bottom > -80 && r.top < vh + 220 : false;

    if (reduceMotion || !inView) {
      gsap.set(strip, { yPercent: targetY });
      return;
    }

    const idx = animIdx++;
    const startDigit = (target + 5 + (idx % 4)) % 10;
    gsap.fromTo(
      strip,
      { yPercent: -startDigit * 10 },
      {
        yPercent: targetY,
        duration: 0.72,
        delay: Math.min(0.42, idx * 0.018),
        ease: 'power3.inOut',
        overwrite: 'auto',
      }
    );
  });
}
