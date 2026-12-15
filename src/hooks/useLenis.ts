import { useEffect } from "react";
import Lenis from "lenis";
import { useLoader } from "../context/LoaderContext";

// Module-level reference to the active Lenis instance for global access
let lenisInstance: Lenis | null = null;

export function getLenis() {
  return lenisInstance;
}

// Exponential ease-out curve matching GSAP ScrollSmoother's signature glide
export const EDITORIAL_SCROLL_EASE = (t: number) =>
  t === 1 ? 1 : 1 - Math.pow(2, -10 * t);

export function useLenis() {
  const { isLoaded } = useLoader();

  useEffect(() => {
    // Wait until preloader is completely finished to avoid scroll-lock issues and height calculation mismatches
    if (!isLoaded) return;

    // Match reference site's exact capability check:
    // Enable silky weighted inertia on all fine-pointer desktop/laptop devices (including touchscreen Windows laptops),
    // while keeping phones and tablets (coarse touch pointers) on native hardware momentum scrolling.
    const mediaQuery = window.matchMedia(
      "(prefers-reduced-motion: no-preference) and (hover: hover) and (pointer: fine)"
    );

    if (!mediaQuery.matches) {
      return;
    }

    let lenis: Lenis | null = null;
    let rafId: number | null = null;
    let resizeTimeout: ReturnType<typeof setTimeout> | null = null;
    let debouncedResize: (() => void) | null = null;
    let bodyResizeObserver: ResizeObserver | null = null;
    let prevScrollBehavior = "";

    const handlePageShow = () => {
      lenis?.resize();
    };

    // Short single-tick delay lets initial hero paint settle cleanly before engaging the RAF loop
    const initTimer = setTimeout(() => {
      // Prevent CSS scroll-behavior: smooth from stacking/fighting with Lenis physics
      prevScrollBehavior = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = "auto";

      // Weighted, velvety ~1.8s–2s exponential inertia feel (equivalent to GSAP ScrollSmoother smooth: 2)
      lenis = new Lenis({
        // 0.1 (Lenis default) feels smooth but responsive; 0.055 trailed far behind the wheel and felt laggy.
        lerp: 0.1,
        duration: 1.8,
        easing: EDITORIAL_SCROLL_EASE,
        smoothWheel: true,
        wheelMultiplier: 0.9,
        syncTouch: false,
        touchMultiplier: 0,
        infinite: false,
        autoResize: true,
        prevent: (node) => {
          return (
            node.hasAttribute?.("data-lenis-prevent") ||
            Boolean(
              node.closest?.(
                "[data-lenis-prevent], #page-ask-ai, #admin-dashboard-page, #admin-resume-modal-portal, [role='dialog'], .overflow-y-auto, .admin-scrollbar"
              )
            )
          );
        },
      });

      lenisInstance = lenis;

      // Broadcast lenis scroll events for global consumers (e.g. Navbar, progress bars, underlays)
      lenis.on("scroll", (e: any) => {
        window.dispatchEvent(new CustomEvent("lenis-scroll", { detail: e }));
      });
      window.dispatchEvent(new CustomEvent("lenis-ready", { detail: lenis }));

      // Continually synchronize Lenis dimensions on window resize, dynamic content changes, and font loads
      debouncedResize = () => {
        if (resizeTimeout) clearTimeout(resizeTimeout);
        resizeTimeout = setTimeout(() => {
          lenis?.resize();
        }, 120);
      };

      if (typeof ResizeObserver !== "undefined" && document.body) {
        bodyResizeObserver = new ResizeObserver(() => {
          debouncedResize?.();
        });
        bodyResizeObserver.observe(document.body);
      }

      if (document.fonts?.ready) {
        document.fonts.ready.then(() => {
          lenis?.resize();
        });
      }

      window.addEventListener("resize", debouncedResize, { passive: true });
      window.addEventListener("pageshow", handlePageShow, { passive: true });

      function raf(time: number) {
        lenis?.raf(time);
        rafId = requestAnimationFrame(raf);
      }

      rafId = requestAnimationFrame(raf);
      lenis.resize();
    }, 80);

    // Cleanup on unmount
    return () => {
      clearTimeout(initTimer);
      if (resizeTimeout) clearTimeout(resizeTimeout);
      if (debouncedResize) window.removeEventListener("resize", debouncedResize);
      window.removeEventListener("pageshow", handlePageShow);
      if (bodyResizeObserver) bodyResizeObserver.disconnect();
      if (rafId) cancelAnimationFrame(rafId);
      if (lenis) {
        lenis.destroy();
        lenisInstance = null;
      }
      document.documentElement.style.scrollBehavior = prevScrollBehavior;
    };
  }, [isLoaded]);
}
