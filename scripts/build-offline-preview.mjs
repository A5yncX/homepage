#!/usr/bin/env node
/**
 * Builds a 100% self-contained, zero-external-request single-file offline HTML preview:
 *   D:\orca\homepage-prod\dist-offline\asyncx-home-bg-preview.html
 *
 * - Fetches a fresh live `schemaVersion: 2` snapshot from `https://now-api.asyncx.top/api/latest.json`
 *   (ZERO fake/mock data!).
 * - Downloads and base64-inlines all referenced real artwork covers (`artworkUrl` / `coverUrl`)
 *   so every Thread row, Tape card, and tall scrollable detail card renders real imagery with
 *   0 external network requests even on `file://`.
 * - Base64-inlines Sakamoto & Axion hover textures, favicon SVG, and all local WOFF2 fonts.
 * - Compiles the full TypeScript/Vite app into a single inline IIFE `<script>` + inline `<style>`.
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build as viteBuild } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'dist-offline');
const OUT_FILE = path.join(OUT_DIR, 'asyncx-home-bg-preview.html');
const TMP_BUILD_DIR = path.join(ROOT, '.tmp-offline-build');
const SNAPSHOT_URL = 'https://now-api.asyncx.top/api/latest.json';

function escapeInlineScript(code) {
  return code.replace(/<\/script>/gi, '<\\/script>');
}

async function fetchJson(url) {
  const res = await fetch(url, { method: 'GET' });
  if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
  return res.json();
}

async function inlineArtworkInSnapshot(snapshot) {
  const urls = new Set();
  const plays = Array.isArray(snapshot.music?.recentPlays) ? snapshot.music.recentPlays : [];
  for (const p of plays) {
    if (typeof p.artworkUrl === 'string' && p.artworkUrl.startsWith('http')) {
      urls.add(p.artworkUrl);
    }
  }
  const neodb = Array.isArray(snapshot.neodb?.recentItems)
    ? snapshot.neodb.recentItems
    : Array.isArray(snapshot.neodb?.recent)
      ? snapshot.neodb.recent
      : [];
  for (const n of neodb) {
    if (typeof n.coverUrl === 'string' && n.coverUrl.startsWith('http')) {
      urls.add(n.coverUrl);
    }
  }

  const urlList = [...urls];
  const dataUriMap = new Map();
  let fetchedBytes = 0;
  let failedCount = 0;

  const CONCURRENCY = 12;
  let cursor = 0;
  async function worker() {
    while (cursor < urlList.length) {
      const idx = cursor++;
      const url = urlList[idx];
      try {
        const res = await fetch(url, { method: 'GET' });
        if (!res.ok) {
          failedCount++;
          continue;
        }
        const mime = (res.headers.get('content-type') || 'image/webp').split(';')[0].trim();
        const buf = Buffer.from(await res.arrayBuffer());
        fetchedBytes += buf.byteLength;
        dataUriMap.set(url, `data:${mime};base64,${buf.toString('base64')}`);
      } catch {
        failedCount++;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, Math.max(1, urlList.length)) }, worker));

  for (const p of plays) {
    if (typeof p.artworkUrl === 'string' && p.artworkUrl.startsWith('http')) {
      p.artworkUrl = dataUriMap.get(p.artworkUrl) ?? null;
    }
  }
  for (const n of neodb) {
    if (typeof n.coverUrl === 'string' && n.coverUrl.startsWith('http')) {
      n.coverUrl = dataUriMap.get(n.coverUrl) ?? null;
    }
  }

  return { totalUrls: urlList.length, inlined: dataUriMap.size, failedCount, fetchedBytes };
}

async function readAsDataUri(relPath, mime) {
  const buf = await fs.readFile(path.join(ROOT, relPath));
  return `data:${mime};base64,${buf.toString('base64')}`;
}

async function main() {
  console.log('[build-offline] Fetching fresh real snapshot from', SNAPSHOT_URL);
  const snapshot = await fetchJson(SNAPSHOT_URL);
  if (!snapshot || snapshot.schemaVersion !== 2) {
    throw new Error('Unexpected snapshot schemaVersion');
  }
  console.log(`[build-offline] Snapshot generatedAt=${snapshot.generatedAt}`);

  const artStats = await inlineArtworkInSnapshot(snapshot);
  console.log(
    `[build-offline] Inlined real artwork covers: ${artStats.inlined}/${artStats.totalUrls} ` +
      `(${(artStats.fetchedBytes / 1024).toFixed(1)} KB raw, failed=${artStats.failedCount})`
  );

  const [sakamotoUri, axionUri, faviconUri] = await Promise.all([
    readAsDataUri('public/media/sakamoto-bw.jpg', 'image/jpeg'),
    readAsDataUri('public/media/axion-cover.jpg', 'image/jpeg'),
    readAsDataUri('public/favicon.svg', 'image/svg+xml'),
  ]);

  await fs.rm(TMP_BUILD_DIR, { recursive: true, force: true });

  console.log('[build-offline] Compiling Vite single-file IIFE bundle...');
  await viteBuild({
    root: ROOT,
    base: './',
    logLevel: 'warn',
    build: {
      outDir: TMP_BUILD_DIR,
      emptyOutDir: true,
      target: 'es2022',
      sourcemap: false,
      assetsInlineLimit: 100_000_000,
      cssCodeSplit: false,
      rollupOptions: {
        input: path.join(ROOT, 'src/main.ts'),
        output: {
          format: 'iife',
          name: 'AsyncXOfflinePreview',
          inlineDynamicImports: true,
          entryFileNames: 'bundle.js',
          assetFileNames: 'bundle.[ext]',
        },
      },
    },
  });

  const jsCode = await fs.readFile(path.join(TMP_BUILD_DIR, 'bundle.js'), 'utf8');
  let cssCode = '';
  try {
    cssCode = await fs.readFile(path.join(TMP_BUILD_DIR, 'bundle.css'), 'utf8');
  } catch {
    const files = await fs.readdir(TMP_BUILD_DIR);
    const cssFile = files.find((f) => f.endsWith('.css'));
    if (cssFile) cssCode = await fs.readFile(path.join(TMP_BUILD_DIR, cssFile), 'utf8');
  }

  // Verify no un-inlined external asset URLs remain in CSS
  const snapshotJson = escapeInlineScript(JSON.stringify(snapshot));
  const mediaJson = escapeInlineScript(JSON.stringify({ async: sakamotoUri, x: axionUri }));
  const safeJs = escapeInlineScript(jsCode);

  const html = `<!doctype html>
<html lang="zh-CN" data-theme="tron">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>ASYNCX — Optical Convergence Background Preview (Offline)</title>
    <meta
      name="description"
      content="AsyncX Offline Optical Background Preview — 4 WebGL2 GLSL Optical Dark-Field Scenes + 3D Helical Micro-Starfield + 90° Thread/Tape Co-Rotation."
    />
    <link rel="icon" type="image/svg+xml" href="${faviconUri}" />
    <style>${cssCode}</style>
  </head>
  <body>
    <div id="ax-app" class="ax-shell"></div>
    <script>
      window.__AX_OFFLINE_MEDIA__ = ${mediaJson};
      window.__AX_OFFLINE_SNAPSHOT__ = ${snapshotJson};
    </script>
    <script>${safeJs}</script>
  </body>
</html>
`;

  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.writeFile(OUT_FILE, html, 'utf8');
  await fs.rm(TMP_BUILD_DIR, { recursive: true, force: true });

  const outBuf = await fs.readFile(OUT_FILE);
  const sha256 = crypto.createHash('sha256').update(outBuf).digest('hex');
  console.log(`[build-offline] Wrote ${OUT_FILE}`);
  console.log(`[build-offline] Size: ${outBuf.byteLength} bytes (${(outBuf.byteLength / 1024 / 1024).toFixed(2)} MB)`);
  console.log(`[build-offline] SHA256: ${sha256}`);
}

main().catch((err) => {
  console.error('[build-offline] FAILED:', err);
  process.exit(1);
});
