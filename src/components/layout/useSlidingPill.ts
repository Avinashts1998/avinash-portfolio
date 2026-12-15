import { useLayoutEffect, useRef } from "react";

/**
 * Glides a single "active pill" element between nav items.
 *
 * Positions come from offsetLeft/offsetWidth (layout coordinates), so they are
 * unaffected by CSS transforms on ancestors — e.g. the navbar sliding in/out.
 * While items resize (the active label expanding), the pill follows the target
 * every frame, so it always lands exactly on the final box.
 *
 * Mark the active item with data-nav-active="true"; its offsetParent must be
 * the container (give the container `position: relative`).
 */
export function useSlidingPill(activeKey: string | null, options: { durationMs?: number; reducedMotion?: boolean } = {}) {
  const containerRef = useRef<HTMLElement | null>(null);
  const pillRef = useRef<HTMLDivElement | null>(null);
  const shownRef = useRef<{ x: number; w: number } | null>(null);
  const rafRef = useRef(0);
  const durationMs = options.durationMs ?? 340;
  const reducedMotion = !!options.reducedMotion;

  useLayoutEffect(() => {
    const container = containerRef.current;
    const pill = pillRef.current;
    if (!container || !pill) return;

    const findTarget = () => container.querySelector<HTMLElement>('[data-nav-active="true"]');
    const apply = (x: number, w: number) => {
      pill.style.transform = `translate3d(${x}px, 0, 0)`;
      pill.style.width = `${w}px`;
      shownRef.current = { x, w };
    };

    cancelAnimationFrame(rafRef.current);
    const target = findTarget();
    if (!target) {
      pill.style.opacity = "0";
      shownRef.current = null;
      return;
    }
    pill.style.opacity = "1";

    const from = shownRef.current;
    if (!from || reducedMotion) {
      apply(target.offsetLeft, target.offsetWidth);
    } else {
      const start = performance.now();
      // easeOutQuint: quick start, soft landing (matches the label expansion curve)
      const ease = (t: number) => 1 - Math.pow(1 - t, 5);
      const step = (now: number) => {
        const t = Math.min(1, (now - start) / durationMs);
        const e = ease(t);
        const toX = target.offsetLeft;
        const toW = target.offsetWidth;
        apply(from.x + (toX - from.x) * e, from.w + (toW - from.w) * e);
        rafRef.current = t < 1 ? requestAnimationFrame(step) : 0;
      };
      rafRef.current = requestAnimationFrame(step);
    }

    // Keep the pill glued to its item when the bar resizes (fonts, breakpoints, profile image).
    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      resizeObserver = new ResizeObserver(() => {
        // While gliding, the animation loop already tracks the target.
        if (rafRef.current !== 0) return;
        const current = findTarget();
        if (current) apply(current.offsetLeft, current.offsetWidth);
      });
      resizeObserver.observe(container);
    }

    return () => {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      resizeObserver?.disconnect();
    };
  }, [activeKey, durationMs, reducedMotion]);

  return { containerRef, pillRef };
}
