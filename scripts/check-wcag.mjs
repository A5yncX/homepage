/**
 * WCAG 2.1 Contrast Verification Script (TRON Dark Realm)
 * Parses real hex values directly from src/theme/tokens.css and validates
 * every primary, secondary, muted, active, inactive, and rare signal pair.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const tokensPath = path.resolve(__dirname, '../src/theme/tokens.css');
const css = fs.readFileSync(tokensPath, 'utf8');

function extractRealmTokens(source, selectorRegex) {
  const match = source.match(selectorRegex);
  if (!match) throw new Error(`Could not find block matching ${selectorRegex}`);
  const body = match[1];
  const tokens = {};
  const re = /(--ax-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
  let m;
  while ((m = re.exec(body)) !== null) {
    tokens[m[1]] = m[2].toUpperCase();
  }
  return tokens;
}

function hexToRgb(hex) {
  const v = hex.replace('#', '');
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16),
  ];
}

function relLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA, hexB) {
  const l1 = relLuminance(hexA);
  const l2 = relLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

const tron = extractRealmTokens(css, /:root,\s*\[data-theme='tron'\]\s*\{([\s\S]*?)\n\}/);

const checks = [
  { realm: 'tron', label: 'Primary ink on Void bg', fg: tron['--ax-ink'], bg: tron['--ax-bg'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'Primary ink on Glass surface', fg: tron['--ax-ink'], bg: tron['--ax-surface'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'Secondary ink on Void bg', fg: tron['--ax-ink-secondary'], bg: tron['--ax-bg'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'Secondary ink on Glass surface', fg: tron['--ax-ink-secondary'], bg: tron['--ax-surface'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'Muted ink on Void bg', fg: tron['--ax-ink-muted'], bg: tron['--ax-bg'], min: 4.5, target: 'AA' },
  { realm: 'tron', label: 'Muted ink on Glass surface', fg: tron['--ax-ink-muted'], bg: tron['--ax-surface'], min: 4.5, target: 'AA' },
  { realm: 'tron', label: 'Muted ink on Raised glass', fg: tron['--ax-ink-muted'], bg: tron['--ax-surface-raised'], min: 4.5, target: 'AA' },
  { realm: 'tron', label: 'Grid Cyan on Void bg', fg: tron['--ax-accent'], bg: tron['--ax-bg'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'Active ink on Solid Cyan', fg: tron['--ax-active-ink'], bg: tron['--ax-active-bg'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'Inactive ink on Raised glass', fg: tron['--ax-inactive-ink'], bg: tron['--ax-inactive-bg'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'Signal ink (#04060A) on CLU Orange', fg: tron['--ax-signal-ink'], bg: tron['--ax-signal'], min: 7.0, target: 'AAA' },
  { realm: 'tron', label: 'CLU Orange on Void bg', fg: tron['--ax-signal'], bg: tron['--ax-bg'], min: 7.0, target: 'AAA' },
];

let failed = 0;
console.log('=== WCAG 2.1 CONTRAST AUDIT — TRON DARK ONLY (src/theme/tokens.css) ===\n');
for (const c of checks) {
  if (!c.fg || !c.bg) {
    console.error(`[FAIL] ${c.realm} | ${c.label} -> missing token`);
    failed++;
    continue;
  }
  const ratio = contrastRatio(c.fg, c.bg);
  const grade = ratio >= 7.0 ? 'AAA' : ratio >= 4.5 ? 'AA' : 'FAIL';
  const pass = ratio >= c.min;
  if (!pass) failed++;
  console.log(
    `[${pass ? 'PASS' : 'FAIL'}] ${c.realm.padEnd(4)} | ${c.label.padEnd(36)} | ${c.fg} on ${c.bg} | ${ratio.toFixed(2)}:1 (${grade}, min ${c.target})`
  );
}

console.log(`\nSummary: ${checks.length - failed}/${checks.length} TRON pairs passed.`);
if (failed > 0) {
  process.exit(1);
}
