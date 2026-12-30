/**
 * ASYNCX Homepage Entrypoint (asyncx.top)
 * Lean, TRON Dark-only bootstrap:
 *  - Lenis smooth scroll synced with GSAP ScrollTrigger (auto-paused when tab is hidden)
 *  - Zuji hover scramble decode on footer links
 *  - Mounts Homepage directly with zero legacy demo routes or console drawers
 */

import './theme/tokens.css';
import './styles/base.css';
import './styles/home.css';

import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { bindScrambleHover } from './motion/scramble.ts';
import { mountHomeView } from './views/home-view.ts';

gsap.registerPlugin(ScrollTrigger);

function bootstrap(): void {
  const appRoot = document.getElementById('ax-app');
  if (!appRoot) return;

  document.documentElement.setAttribute('data-theme', 'tron');
  document.documentElement.style.colorScheme = 'dark';
  document.title = 'ASYNCX — Kinetic Editorial';

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lenis: Lenis | null = null;
  let lenisRafId = 0;

  const stopLenisLoop = () => {
    if (lenisRafId) {
      window.cancelAnimationFrame(lenisRafId);
      lenisRafId = 0;
    }
  };

  const startLenisLoop = () => {
    if (!lenis || lenisRafId || document.visibilityState === 'hidden') return;
    const tick = (time: number) => {
      if (document.visibilityState === 'hidden') {
        lenisRafId = 0;
        return;
      }
      lenis?.raf(time);
      lenisRafId = window.requestAnimationFrame(tick);
    };
    lenisRafId = window.requestAnimationFrame(tick);
  };

  if (!prefersReducedMotion) {
    lenis = new Lenis({
      duration: 0.95,
      easing: (t: number) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
    });
    lenis.on('scroll', () => ScrollTrigger.update());
    startLenisLoop();

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        stopLenisLoop();
      } else {
        startLenisLoop();
      }
    });
  }

  bindScrambleHover(appRoot);

  mountHomeView(appRoot, {
    runPreloader: true,
    setScrollLocked: (locked: boolean) => {
      if (locked) lenis?.stop();
      else lenis?.start();
    },
  });

  window.scrollTo({ top: 0, behavior: 'auto' });
  lenis?.scrollTo(0, { immediate: true });
  ScrollTrigger.refresh();
}

bootstrap();
