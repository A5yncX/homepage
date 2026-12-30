# AsyncX Homepage (`asyncx.top`)

Personal web matrix hub built with Vite + TypeScript + WebGL2 + GSAP + Lenis (Homepage Iter 11, TRON Dark-only).

## Matrix Pillars
- **Home**: https://asyncx.top
- **Blog**: https://blog.asyncx.top
- **Now**: https://now.asyncx.top
- **GitHub**: https://github.com/A5yncX
- **Fediverse**: https://fedi.a-x.fyi/@i

## Scripts
- `npm run dev` — local Vite dev server (`:4173`)
- `npm run typecheck` — strict TypeScript check (`tsc --noEmit`)
- `npm run build` — typecheck + production bundle to `dist/`
- `npm run preview` — local preview of `dist/` (`:4173`)
- `npm run check:contrast` — WCAG 2.1 contrast audit on `src/theme/tokens.css`

## Live Feed Hydration
Progressively hydrates `https://now-api.asyncx.top/api/latest.json` (`schemaVersion: 2`) by default on top of the built-in 74-entry archive. Override with `VITE_NOW_DATA_BASE_URL` (or set to `off` to disable); degrades silently with zero errors if unreachable.
