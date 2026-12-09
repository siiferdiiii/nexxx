import { createContext, useContext, useEffect, useRef, useState } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

const LenisContext = createContext(null);

export function SmoothScrollProvider({ enabled = true, routeKey = '', children }) {
  const [instance, setInstance] = useState(null);
  const lenisRef = useRef(null);

  useEffect(() => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!enabled || prefersReduced) {
      setInstance(null);
      return undefined;
    }

    const lenis = new Lenis({
      lerp: 0.1,
      duration: 1.1,
      smoothWheel: true,
      wheelMultiplier: 1,
      touchMultiplier: 1.5,
      autoResize: true,
      prevent: (node) =>
        Boolean(
          node?.closest?.(
            '[data-lenis-prevent], .cat-omr-grid, .ws-mobile-sheet, .modal-backdrop'
          )
        ),
    });

    lenisRef.current = lenis;
    setInstance(lenis);

    lenis.on('scroll', ScrollTrigger.update);

    const tickerUpdate = (time) => {
      lenis.raf(time * 1000);
    };

    gsap.ticker.add(tickerUpdate);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(tickerUpdate);
      lenis.destroy();
      lenisRef.current = null;
      setInstance(null);
    };
  }, [enabled]);

  useEffect(() => {
    if (!routeKey) return;
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { immediate: true });
      lenisRef.current.resize();
    } else if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
    }
  }, [routeKey]);

  return <LenisContext.Provider value={instance}>{children}</LenisContext.Provider>;
}

export function useLenisScrollTo() {
  const lenis = useContext(LenisContext);

  return (target, offset = -76) => {
    if (typeof target === 'string') {
      const el = document.querySelector(target);
      if (!el) return;
      if (lenis) {
        lenis.scrollTo(el, { offset, duration: 1.1 });
      } else {
        const y = el.getBoundingClientRect().top + window.scrollY + offset;
        window.scrollTo({ top: y, behavior: 'smooth' });
      }
      return;
    }
    if (typeof target === 'number') {
      if (lenis) lenis.scrollTo(target, { duration: 1 });
      else window.scrollTo({ top: target, behavior: 'smooth' });
    }
  };
}
