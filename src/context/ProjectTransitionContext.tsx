import React, {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useCallback,
  ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { motion, AnimatePresence } from "motion/react";
import { getOptimizedImageUrl, getVideoPosterUrl } from "../utils/imagekit";
import { isMediaVideo } from "../utils/mediaUtils";
import { CASE_STUDIES } from "../data/caseStudies";
import { getLuminance } from "../components/admin/ProjectReadingBgColorPicker";
import { getLenis } from "../hooks/useLenis";
import { getPreviousPathname } from "../utils/navigationHistory";

export interface CardTransitionProject {
  id: string;
  title: string;
  subtitle?: string;
  description?: string;
  thumbnail?: string;
  readingBgColor?: string;
  theme?: "light" | "dark";
}

interface StartCardTransitionParams {
  cardElement: HTMLElement | null;
  project: CardTransitionProject;
  to: string;
  state?: Record<string, any>;
  originRoute?: string;
}

interface StartReverseTransitionParams {
  project: CardTransitionProject;
  performBack: () => void;
  originRoute?: string;
}

interface OriginSnapshot {
  originRoute: string;
  projectId: string;
  title: string;
  subtitle?: string;
  previewImageUrl: string;
  rect: {
    top: number;
    left: number;
    width: number;
    height: number;
  };
  scrollY: number;
  fromBg: string;
  toBg: string;
  isCardDark: boolean;
  borderRadiusPx: number;
}

interface ActiveTransition {
  direction: "forward" | "reverse";
  phase: "expanding" | "revealing" | "covering" | "collapsing" | "landing";
  originRoute: string;
  projectId: string;
  title: string;
  subtitle?: string;
  previewImageUrl: string;
  rect: {
    top: number;
    left: number;
    width: number;
    height: number;
  };
  originScrollY: number;
  detailScrollY?: number;
  fromBg: string;
  toBg: string;
  isCardDark: boolean;
  borderRadiusPx: number;
  to: string;
  navState?: Record<string, any>;
}

interface ProjectTransitionContextType {
  startCardTransition: (params: StartCardTransitionParams) => void;
  startReverseTransition: (params: StartReverseTransitionParams) => void;
  hasOriginForProject: (projectId: string, originRoute?: string) => boolean;
  activeCardId: string | null;
  isTransitioning: boolean;
  isForwardHolding: boolean;
  isEnteringForward: boolean;
  isReversingOut: boolean;
  isLandingFromReverse: boolean;
  reverseTargetRoute: string | null;
  reverseDetailScrollY: number;
  reverseOriginScrollY: number;
  underlayRoute: "/" | "/projects" | "/blog" | null;
  underlayScrollY: number;
}

const ProjectTransitionContext = createContext<ProjectTransitionContextType | undefined>(
  undefined
);

function parseRgbLuminance(colorStr: string): number | null {
  const match = colorStr.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!match) return null;
  const r = Number(match[1]) / 255;
  const g = Number(match[2]) / 255;
  const b = Number(match[3]) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function getPreviewUrl(rawThumb?: string): string {
  if (!rawThumb) return "";
  return isMediaVideo(rawThumb)
    ? getVideoPosterUrl(rawThumb, 1000)
    : getOptimizedImageUrl(rawThumb, 1000);
}

function resolveTargetBg(project: CardTransitionProject): string {
  const caseStudyMeta = CASE_STUDIES[project.id] as any;
  const targetReadingBg =
    project.readingBgColor || caseStudyMeta?.readingBgColor || "";

  if (targetReadingBg) return targetReadingBg;
  const targetTheme = project.theme || caseStudyMeta?.theme;
  return targetTheme === "dark" ? "#000000" : "#ffffff";
}

function getLiveHomeCardElement(projectId: string): HTMLElement | null {
  if (typeof document === "undefined" || !projectId) return null;
  const cards = document.querySelectorAll<HTMLElement>("[data-project-card-id]");
  for (let i = 0; i < cards.length; i++) {
    if (cards[i].getAttribute("data-project-card-id") === projectId) {
      return cards[i];
    }
  }
  return null;
}

export function ProjectTransitionProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [transition, setTransition] = useState<ActiveTransition | null>(null);
  const [underlayRoute, setUnderlayRoute] = useState<"/" | "/projects" | "/blog" | null>(null);
  const [underlayScrollY, setUnderlayScrollY] = useState<number>(0);
  const lastRouteScrollRef = useRef<{ "/": number; "/projects": number; "/blog": number }>({
    "/": 0,
    "/projects": 0,
    "/blog": 0,
  });
  const originSnapshotsRef = useRef<Map<string, OriginSnapshot>>(new Map());
  const hasNavigatedRef = useRef(false);
  const timersRef = useRef<number[]>([]);

  // Continuously capture live scroll position on Home, Projects & Blog so the underlay behind
  // /project/:id and /blog/:id is ALWAYS ready at the exact pixel offset
  useEffect(() => {
    if (
      location.pathname !== "/" &&
      location.pathname !== "/projects" &&
      location.pathname !== "/blog"
    ) {
      return;
    }
    const activeRoute = location.pathname as "/" | "/projects" | "/blog";

    const captureScroll = () => {
      if (window.location.pathname !== activeRoute) return;
      const lenis = getLenis();
      const y = Math.max(0, Math.round(lenis ? lenis.scroll : window.scrollY || 0));
      lastRouteScrollRef.current[activeRoute] = y;
    };

    const initTimer = window.setTimeout(captureScroll, 60);
    window.addEventListener("scroll", captureScroll, { passive: true });
    const lenis = getLenis();
    if (lenis) {
      lenis.on("scroll", captureScroll);
    }

    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener("scroll", captureScroll);
      if (lenis) {
        lenis.off("scroll", captureScroll);
      }
    };
  }, [location.pathname]);

  // Sync underlayRoute & saved scroll offset when entering /project/:id or /blog/:id via links
  useLayoutEffect(() => {
    const isProjectPath = location.pathname.startsWith("/project/");
    const isBlogPath = location.pathname.startsWith("/blog/");
    if (!isProjectPath && !isBlogPath) return;
    if (transition) return;

    const fromState = (location.state as any)?.from;
    const fromStatePath =
      typeof fromState === "string" && fromState.trim()
        ? fromState.split("?")[0].split("#")[0] || "/"
        : "";
    const resolvedFrom = getPreviousPathname() || fromStatePath;

    if (resolvedFrom === "/projects") {
      setUnderlayRoute("/projects");
      setUnderlayScrollY(lastRouteScrollRef.current["/projects"] || 0);
      return;
    }
    if (resolvedFrom === "/blog") {
      setUnderlayRoute("/blog");
      setUnderlayScrollY(lastRouteScrollRef.current["/blog"] || 0);
      return;
    }
    if (resolvedFrom === "/") {
      setUnderlayRoute("/");
      setUnderlayScrollY(lastRouteScrollRef.current["/"] || 0);
      return;
    }

    // Entered from another detail page, /ask, /about, or direct URL — do not show a mismatched underlay
    setUnderlayRoute(null);
    setUnderlayScrollY(0);
  }, [location.pathname, location.state, transition]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  useEffect(() => {
    return () => clearTimers();
  }, [clearTimers]);

  const hasOriginForProject = useCallback((projectId: string, originRoute?: string) => {
    if (originRoute) {
      return originSnapshotsRef.current.has(`${originRoute}::${projectId}`);
    }
    for (const snap of originSnapshotsRef.current.values()) {
      if (snap.projectId === projectId) return true;
    }
    return false;
  }, []);

  const startCardTransition = useCallback(
    ({ cardElement, project, to, state, originRoute }: StartCardTransitionParams) => {
      clearTimers();
      hasNavigatedRef.current = false;

      const resolvedOriginRoute = originRoute || location.pathname || "/";
      const lenis = getLenis();
      const scrollY = Math.max(0, Math.round(lenis ? lenis.scroll : window.scrollY || 0));

      const rect = cardElement
        ? cardElement.getBoundingClientRect()
        : {
            top: Math.round(window.innerHeight * 0.25),
            left: Math.round(window.innerWidth * 0.1),
            width: Math.round(window.innerWidth * 0.8),
            height: 440,
          };

      const isDarkDoc = document.documentElement.classList.contains("dark");
      const snapshot: OriginSnapshot = {
        originRoute: resolvedOriginRoute,
        projectId: project.id,
        title: project.title,
        subtitle: project.subtitle,
        previewImageUrl: getPreviewUrl(project.thumbnail),
        rect: {
          top: rect.top,
          left: rect.left,
          width: rect.width,
          height: rect.height,
        },
        scrollY,
        fromBg: isDarkDoc ? "#18181b" : "#ebebeb",
        toBg: resolveTargetBg(project),
        isCardDark: isDarkDoc,
        borderRadiusPx: resolvedOriginRoute === "/projects" ? 16 : 20,
      };
      originSnapshotsRef.current.set(`${resolvedOriginRoute}::${project.id}`, snapshot);

      // Prepare the persistent back layer route & exact scroll offset so it stays live underneath
      const nextUnderlayRoute: "/" | "/projects" =
        resolvedOriginRoute === "/projects" ? "/projects" : "/";
      lastRouteScrollRef.current[nextUnderlayRoute] = scrollY;
      setUnderlayRoute(nextUnderlayRoute);
      setUnderlayScrollY(scrollY);

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (prefersReducedMotion) {
        navigate(to, { state });
        return;
      }

      // Trigger smooth GPU-composited slide-in-from-right directly over the live origin page
      setTransition({
        direction: "forward",
        phase: "revealing",
        originRoute: resolvedOriginRoute,
        projectId: project.id,
        title: project.title,
        subtitle: project.subtitle,
        previewImageUrl: snapshot.previewImageUrl,
        rect: snapshot.rect,
        originScrollY: scrollY,
        fromBg: snapshot.fromBg,
        toBg: snapshot.toBg,
        isCardDark: snapshot.isCardDark,
        borderRadiusPx: snapshot.borderRadiusPx,
        to,
        navState: state,
      });

      navigate(to, {
        state: {
          ...(state || {}),
          fromSlideIn: true,
        },
      });

      const finishTimer = window.setTimeout(() => {
        setTransition((prev) => (prev && prev.direction === "forward" ? null : prev));
        hasNavigatedRef.current = false;
      }, 540);
      timersRef.current.push(finishTimer);
    },
    [navigate, clearTimers, location.pathname]
  );

  const startReverseTransition = useCallback(
    ({ project, performBack, originRoute }: StartReverseTransitionParams) => {
      if (transition && transition.direction === "reverse") return;

      const prefersReducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;

      if (prefersReducedMotion) {
        performBack();
        return;
      }

      clearTimers();
      hasNavigatedRef.current = false;

      const targetRoute = originRoute || "/";
      const saved = originSnapshotsRef.current.get(`${targetRoute}::${project.id}`);
      const isDarkDoc = document.documentElement.classList.contains("dark");
      const toBg = resolveTargetBg(project);
      const defaultRadius = targetRoute === "/projects" ? 16 : 20;
      const fallbackRect = {
        top: Math.round(window.innerHeight * 0.25),
        left: Math.round(window.innerWidth * 0.1),
        width: Math.round(window.innerWidth * 0.8),
        height: 440,
      };

      const savedScrollRaw =
        typeof sessionStorage !== "undefined" && targetRoute === "/"
          ? sessionStorage.getItem("home_featured_scroll")
          : null;
      const fallbackScrollY = savedScrollRaw ? parseFloat(savedScrollRaw) : 0;
      const lenis = getLenis();
      const currentDetailScrollY = Math.max(
        0,
        Math.round(lenis ? lenis.scroll : window.scrollY || 0)
      );

      const resolvedOriginScrollY =
        saved?.scrollY ??
        (targetRoute === "/"
          ? lastRouteScrollRef.current["/"] || (Number.isFinite(fallbackScrollY) ? fallbackScrollY : 0)
          : targetRoute === "/blog"
          ? lastRouteScrollRef.current["/blog"] || 0
          : lastRouteScrollRef.current["/projects"] || 0);

      if (targetRoute === "/projects" || targetRoute === "/" || targetRoute === "/blog") {
        setUnderlayRoute(targetRoute);
        setUnderlayScrollY(Math.max(0, resolvedOriginScrollY));
      }

      if (typeof sessionStorage !== "undefined") {
        try {
          if (targetRoute === "/projects") {
            sessionStorage.setItem("projects_return_scroll", String(Math.max(0, resolvedOriginScrollY)));
          } else if (targetRoute === "/blog") {
            sessionStorage.setItem("blog_return_scroll", String(Math.max(0, resolvedOriginScrollY)));
          } else if (targetRoute === "/") {
            sessionStorage.setItem("home_return_scroll", String(Math.max(0, resolvedOriginScrollY)));
          }
        } catch {}
      }

      setTransition({
        direction: "reverse",
        phase: "covering",
        originRoute: targetRoute,
        projectId: project.id,
        title: saved?.title || project.title,
        subtitle: saved?.subtitle || project.subtitle,
        previewImageUrl: saved?.previewImageUrl || getPreviewUrl(project.thumbnail),
        rect: saved?.rect || fallbackRect,
        originScrollY: resolvedOriginScrollY,
        detailScrollY: currentDetailScrollY,
        fromBg: saved?.fromBg || (isDarkDoc ? "#18181b" : "#ebebeb"),
        toBg,
        isCardDark: saved?.isCardDark ?? isDarkDoc,
        borderRadiusPx: saved?.borderRadiusPx ?? defaultRadius,
        to: targetRoute,
      });

      // Slide ONLY the top Project Detail layer smoothly off to the right, then switch route cleanly
      // once the top layer has completely cleared the viewport (back page is already loaded underneath)
      const slideDurationMs = 480;
      const navTimer = window.setTimeout(() => {
        if (!hasNavigatedRef.current) {
          hasNavigatedRef.current = true;
          performBack();
        }
      }, slideDurationMs);

      const safetyTimer = window.setTimeout(() => {
        setTransition(null);
        hasNavigatedRef.current = false;
      }, 1500);

      timersRef.current.push(navTimer, safetyTimer);
    },
    [transition, clearTimers]
  );

  // Forward reveal once /project/:id mounts with synchronous readingBgColor ready
  useEffect(() => {
    if (!transition || transition.direction !== "forward") return;

    const targetPath = transition.to.split("?")[0];
    if (location.pathname === targetPath && transition.phase === "expanding") {
      let cancelled = false;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          if (cancelled) return;
          setTransition((prev) =>
            prev && prev.direction === "forward"
              ? { ...prev, phase: "revealing" }
              : null
          );
          const cleanupDelay = window.setTimeout(() => {
            setTransition(null);
            hasNavigatedRef.current = false;
          }, 180);
          timersRef.current.push(cleanupDelay);
        });
      });

      return () => {
        cancelled = true;
      };
    }
  }, [location.pathname, transition]);

  // Reverse completion: once route switches after the top layer slides right, clear immediately
  // since both Home and Projects are persistent layers already sitting live underneath
  useLayoutEffect(() => {
    if (!transition || transition.direction !== "reverse") return;

    if (location.pathname === transition.to && transition.phase === "covering") {
      if (transition.to === "/" || transition.to === "/projects" || transition.to === "/blog") {
        clearTimers();
        setTransition(null);
        hasNavigatedRef.current = false;
        return;
      }

      setTransition((prev) =>
        prev && prev.direction === "reverse"
          ? { ...prev, phase: "landing" }
          : null
      );

      const finishTimer = window.setTimeout(() => {
        setTransition(null);
        hasNavigatedRef.current = false;
      }, 260);
      timersRef.current.push(finishTimer);
    }
  }, [location.pathname, transition, clearTimers]);

  const isForwardHolding = Boolean(
    transition && transition.direction === "forward" && transition.phase === "expanding"
  );
  const isEnteringForward = Boolean(
    transition && transition.direction === "forward" && transition.phase === "revealing"
  );
  const isReversingOut = Boolean(
    transition && transition.direction === "reverse" && transition.phase === "covering"
  );
  const isLandingFromReverse = Boolean(
    transition && transition.direction === "reverse" && transition.phase === "landing"
  );
  const reverseTargetRoute =
    transition && transition.direction === "reverse" ? transition.to : null;
  const reverseDetailScrollY =
    transition && transition.direction === "reverse" ? (transition.detailScrollY ?? 0) : 0;
  const reverseOriginScrollY =
    transition && transition.direction === "reverse" ? (transition.originScrollY ?? 0) : 0;

  return (
    <ProjectTransitionContext.Provider
      value={{
        startCardTransition,
        startReverseTransition,
        hasOriginForProject,
        activeCardId: null,
        isTransitioning: Boolean(transition),
        isForwardHolding,
        isEnteringForward,
        isReversingOut,
        isLandingFromReverse,
        reverseTargetRoute,
        reverseDetailScrollY,
        reverseOriginScrollY,
        underlayRoute,
        underlayScrollY,
      }}
    >
      {children}
    </ProjectTransitionContext.Provider>
  );
}

export function useProjectTransition() {
  const ctx = useContext(ProjectTransitionContext);
  if (!ctx) {
    throw new Error(
      "useProjectTransition must be used within ProjectTransitionProvider"
    );
  }
  return ctx;
}
