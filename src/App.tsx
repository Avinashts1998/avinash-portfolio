import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { Routes, Route, useLocation, useNavigate, Navigate } from "react-router-dom";

// Layout & Components
import Navbar from "./components/layout/Navbar";
import MobileBottomNav from "./components/layout/MobileBottomNav";
import Footer from "./components/layout/Footer";
import PageWrapper from "./components/layout/PageWrapper";
import ScrollToTop from "./components/layout/ScrollToTop";
import ThemeToggle from "./components/layout/ThemeToggle";
import AISearchOverlay from "./components/ai-search/AISearchOverlay";
import AIChatModal from "./components/ai-search/AIChatModal";
import SplashScreen from "./components/loader/SplashScreen";

// Hooks & Context
import { useLenis, getLenis } from "./hooks/useLenis";
import { useLoader } from "./context/LoaderContext";
import { useProjectTransition } from "./context/ProjectTransitionContext";
import {
  startGlobalDataAndAssetPreload,
  getCompletedPreloadStages,
  PreloadStage,
} from "./utils/firebaseAssetPreloader";

// Pages
import Home from "./pages/Home";
import About from "./pages/About";
import Projects from "./pages/Projects";
import Resume from "./pages/Resume";
import Blog from "./pages/Blog";
import BlogDetail from "./pages/BlogDetail";
import AdminLogin from "./pages/AdminLogin";
import AdminDashboard from "./pages/AdminDashboard";
import AdminBackgroundManager from "./pages/AdminBackgroundManager";
import AdminArrangeFeaturedProjects from "./pages/AdminArrangeFeaturedProjects";
import AdminLyraSetup from "./pages/AdminLyraSetup";
import ProjectDetail from "./pages/ProjectDetail";
import SubmitTestimonial from "./pages/SubmitTestimonial";
import Testimonials from "./pages/Testimonials";
import ComingSoon from "./pages/ComingSoon";
import FieldNotes from "./pages/FieldNotes";
import SessionBookingPage from "./pages/SessionBookingPage";
import AskAI from "./pages/AskAI";

export default function App() {
  const location = useLocation();
  const navigate = useNavigate();
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const { isLoaded, completeLoader } = useLoader();

  // Initialize smooth scrolling globally
  useLenis();

  // Listen to open-ai-chat event from Navbar or other triggers and navigate to full page
  useEffect(() => {
    const handleOpenChat = (e: Event) => {
      const customEvent = e as CustomEvent<{ message?: string }>;
      const msg = customEvent.detail?.message;
      const originFull = `${location.pathname}${location.search || ""}`;
      setIsSearchOpen(false);
      if (msg) {
        navigate(`/ask?q=${encodeURIComponent(msg)}`, { state: { from: originFull } });
      } else {
        navigate("/ask", { state: { from: originFull } });
      }
    };
    window.addEventListener("open-ai-chat", handleOpenChat);
    return () => window.removeEventListener("open-ai-chat", handleOpenChat);
  }, [navigate, location.pathname, location.search]);

  // Close AI Chat Modal when navigating away
  useEffect(() => {
    setIsSearchOpen(false);
  }, [location.pathname]);

  const hideLayout = 
    location.pathname.startsWith("/admin") || 
    location.pathname === "/admin-login" ||
    location.pathname === "/session-booking" ||
    location.pathname === "/book" ||
    location.pathname === "/booking" ||
    location.pathname === "/ask" ||
    location.pathname === "/ai" ||
    location.pathname === "/ask-ai";

  const hideBottomNav =
    hideLayout ||
    location.pathname === "/submit-testimonial" ||
    location.pathname === "/testimonials/submit";

  const isHome = location.pathname === "/";
  const isProjects = location.pathname === "/projects";
  const isBlog = location.pathname === "/blog";
  const isAbout = location.pathname === "/about";
  const isProjectDetail = location.pathname.startsWith("/project/");
  const isBlogDetail = location.pathname.startsWith("/blog/");
  const isDetailOverlayRoute = isProjectDetail || isBlogDetail;
  const {
    isEnteringForward,
    isReversingOut,
    isLandingFromReverse,
    reverseTargetRoute,
    reverseOriginScrollY,
    underlayRoute,
    underlayScrollY,
  } = useProjectTransition();

  // Keep Projects, Blog, and About persistently mounted so menu & page switches are instantaneous
  const [mountProjectsLayer, setMountProjectsLayer] = useState(
    () => isProjects || isProjectDetail
  );
  const [mountBlogLayer, setMountBlogLayer] = useState(
    () => isBlog || isBlogDetail
  );
  const [mountAboutLayer, setMountAboutLayer] = useState(() => isAbout);

  useEffect(() => {
    if (!mountProjectsLayer && (isProjects || isProjectDetail)) {
      setMountProjectsLayer(true);
    }
  }, [isProjects, isProjectDetail, mountProjectsLayer]);

  useEffect(() => {
    if (!mountBlogLayer && (isBlog || isBlogDetail)) {
      setMountBlogLayer(true);
    }
  }, [isBlog, isBlogDetail, mountBlogLayer]);

  useEffect(() => {
    if (!mountAboutLayer && isAbout) {
      setMountAboutLayer(true);
    }
  }, [isAbout, mountAboutLayer]);

  // Start sequential 4-stage site preloading immediately on initial app boot (even during splash screen):
  // 1. Home -> 2. Projects & Project Details -> 3. Articles & Article Details -> 4. About
  useEffect(() => {
    void startGlobalDataAndAssetPreload();
  }, []);

  // Mount persistent page layers sequentially in the exact preload order (Home -> Projects -> Articles -> About),
  // plus immediate pre-warm on nav hover/click and a gentle fallback timer
  useEffect(() => {
    const syncCompletedStages = () => {
      const done = getCompletedPreloadStages();
      if (done.has("home")) setMountProjectsLayer(true);
      if (done.has("projects")) setMountBlogLayer(true);
      if (done.has("articles")) setMountAboutLayer(true);
    };

    const handleStageComplete = (e: Event) => {
      const stage = (e as CustomEvent<{ stage?: PreloadStage }>).detail?.stage;
      if (stage === "home") setMountProjectsLayer(true);
      else if (stage === "projects") setMountBlogLayer(true);
      else if (stage === "articles") setMountAboutLayer(true);
    };

    const handlePrewarm = (e: Event) => {
      const path = (e as CustomEvent<string>).detail;
      if (path === "/projects") setMountProjectsLayer(true);
      else if (path === "/blog") setMountBlogLayer(true);
      else if (path === "/about") setMountAboutLayer(true);
    };

    syncCompletedStages();
    window.addEventListener("portfolio_preload_stage", handleStageComplete);
    window.addEventListener("portfolio_prewarm_route", handlePrewarm);
    return () => {
      window.removeEventListener("portfolio_preload_stage", handleStageComplete);
      window.removeEventListener("portfolio_prewarm_route", handlePrewarm);
    };
  }, []);

  // Sequential backside warm-switch: after landing on Home, quietly render Projects -> Blog -> About
  // one-by-one behind the opaque front layer so the browser completes first-time layout, paint, and
  // image decoding before the user ever clicks a menu tab, then keep them parked live in memory.
  const [warmingLayer, setWarmingLayer] = useState<"projects" | "blog" | "about" | null>(null);
  const warmedLayersRef = useRef<Set<"projects" | "blog" | "about">>(new Set());
  const backsideWarmStartedRef = useRef(false);

  const homeLayerRef = useRef<HTMLDivElement>(null);
  const projectsLayerRef = useRef<HTMLDivElement>(null);
  const blogLayerRef = useRef<HTMLDivElement>(null);
  const aboutLayerRef = useRef<HTMLDivElement>(null);
  const subpageLayerRef = useRef<HTMLDivElement>(null);

  // Mark any layer the user visits directly as already warmed
  useEffect(() => {
    if (isProjects) warmedLayersRef.current.add("projects");
    if (isBlog) warmedLayersRef.current.add("blog");
    if (isAbout) warmedLayersRef.current.add("about");
  }, [isProjects, isBlog, isAbout]);

  // Run sequential backside warm-switch once the app lands after SplashScreen
  useEffect(() => {
    if (!isLoaded || backsideWarmStartedRef.current) return;
    backsideWarmStartedRef.current = true;

    let cancelled = false;

    const nextFrames = (count = 2) =>
      new Promise<void>((resolve) => {
        let remaining = count;
        const step = () => {
          if (cancelled) {
            resolve();
            return;
          }
          remaining -= 1;
          if (remaining <= 0) {
            resolve();
          } else {
            requestAnimationFrame(step);
          }
        };
        requestAnimationFrame(step);
      });

    const waitMs = (ms: number) =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, ms);
      });

    const decodeLayerImages = async (el: HTMLElement | null) => {
      if (!el || cancelled) return;
      // Commit synchronous layout & paint metrics for the backside layer
      void el.offsetHeight;
      const imgs = Array.from(el.querySelectorAll("img"));
      if (imgs.length === 0) return;
      const decodePromises = imgs.slice(0, 18).map((img) => {
        if (img.complete && img.naturalWidth > 0 && typeof img.decode === "function") {
          return img.decode().catch(() => {});
        }
        return Promise.resolve();
      });
      await Promise.race([Promise.allSettled(decodePromises), waitMs(280)]);
    };

    const getLayerEl = (layer: "projects" | "blog" | "about") => {
      if (layer === "projects") return projectsLayerRef.current;
      if (layer === "blog") return blogLayerRef.current;
      return aboutLayerRef.current;
    };

    const runBacksideWarmSequence = async () => {
      // Give the front Home hero a brief moment to settle its initial paint cleanly
      await nextFrames(3);
      await waitMs(120);
      if (cancelled) return;

      const sequence: Array<"projects" | "blog" | "about"> = ["projects", "blog", "about"];

      for (const layer of sequence) {
        if (cancelled) return;
        if (warmedLayersRef.current.has(layer)) continue;

        // 1. Mount the layer if not mounted yet
        if (layer === "projects") setMountProjectsLayer(true);
        else if (layer === "blog") setMountBlogLayer(true);
        else setMountAboutLayer(true);

        // 2. Activate it in the backside (real layout + paint + GPU compositing behind the opaque front page)
        setWarmingLayer(layer);
        await nextFrames(3);
        if (cancelled) return;

        // 3. Decode rendered images inside the backside layer into GPU memory
        await decodeLayerImages(getLayerEl(layer));
        await nextFrames(1);
        if (cancelled) return;

        warmedLayersRef.current.add(layer);

        // Yield briefly between pages so front interactions remain 100% 60fps
        await waitMs(60);
      }

      // 4. Finish backside tour cleanly — Home (or active page) stays uninterrupted in front
      if (!cancelled) {
        setWarmingLayer(null);
      }
    };

    void runBacksideWarmSequence();

    return () => {
      cancelled = true;
    };
  }, [isLoaded]);

  // Keep Lenis scroll height immediately synced when switching between persistent top-level pages
  useLayoutEffect(() => {
    if (isHome || isProjects || isBlog || isAbout) {
      getLenis()?.resize();
      const rafId = requestAnimationFrame(() => {
        getLenis()?.resize();
      });
      return () => cancelAnimationFrame(rafId);
    }
  }, [isHome, isProjects, isBlog, isAbout]);

  // While on /project/:id or /blog/:id, keep the actual back page (Home, Projects, or Blog)
  // live and pre-scrolled directly behind #active-subpage-layer ONLY when that layer is the actual origin
  const activeUnderlayRoute: "/" | "/projects" | "/blog" | null = isDetailOverlayRoute
    ? isReversingOut
      ? reverseTargetRoute === "/" ||
        reverseTargetRoute === "/projects" ||
        reverseTargetRoute === "/blog"
        ? reverseTargetRoute
        : null
      : underlayRoute
    : null;

  // Remember whether the current active tab was ALREADY visible as an underlay on the previous render
  // so landing back from a detail slide-out never replays a fade-in blink
  const prevUnderlayRef = useRef<"/" | "/projects" | "/blog" | null>(null);
  const isReturningDirectlyToVisibleUnderlay =
    (isHome && prevUnderlayRef.current === "/") ||
    (isProjects && prevUnderlayRef.current === "/projects") ||
    (isBlog && prevUnderlayRef.current === "/blog") ||
    isLandingFromReverse;

  useEffect(() => {
    prevUnderlayRef.current = activeUnderlayRoute;
  }, [activeUnderlayRoute, location.pathname]);

  const isHomeUnderlay = !isHome && activeUnderlayRoute === "/";
  const isProjectsUnderlay = !isProjects && activeUnderlayRoute === "/projects";
  const isBlogUnderlay = !isBlog && activeUnderlayRoute === "/blog";
  const showSubpageLayer = !isHome && !isProjects && !isBlog && !isAbout;
  // Pages opened with the slide-in are already fully visible: never replay the fade-in on them.
  const arrivedBySlide = Boolean((location.state as { fromSlideIn?: boolean } | null)?.fromSlideIn);

  // Pre-position the live back layer (Home, Projects, or Blog) at its exact saved scroll offset
  // THE MOMENT /project/:id or /blog/:id opens — NOT when clicking Go Back — so clicking Go Back triggers ZERO layout/paint!
  useLayoutEffect(() => {
    if (!isHomeUnderlay && !isProjectsUnderlay && !isBlogUnderlay) return;

    const backEl = isHomeUnderlay
      ? homeLayerRef.current
      : isProjectsUnderlay
      ? projectsLayerRef.current
      : blogLayerRef.current;
    if (!backEl) return;

    let targetY = isReversingOut ? reverseOriginScrollY : underlayScrollY;
    if (isHomeUnderlay && targetY <= 0) {
      try {
        const savedFeatured = sessionStorage.getItem("home_featured_scroll");
        if (savedFeatured !== null) {
          const parsed = parseFloat(savedFeatured);
          if (Number.isFinite(parsed) && parsed > 0) {
            targetY = parsed;
          }
        }
      } catch {}
      if (targetY <= 0 && isProjectDetail) {
        const worksEl = backEl.querySelector("#selected-works") as HTMLElement | null;
        if (worksEl) {
          targetY = Math.max(0, Math.round(worksEl.offsetTop - 90));
        }
      }
    }

    const clampedY = Math.max(0, Math.round(targetY));
    if (Math.abs(backEl.scrollTop - clampedY) > 1) {
      backEl.scrollTop = clampedY;
    }
  }, [
    isHomeUnderlay,
    isProjectsUnderlay,
    isBlogUnderlay,
    isProjectDetail,
    isReversingOut,
    underlayScrollY,
    reverseOriginScrollY,
  ]);

  // Which slide last ran on the top layer: lets the idle branch finish a forward slide that is
  // still in flight instead of snapping it into place.
  const lastSlideRef = useRef<"forward" | "reverse" | null>(null);

  // Drive zero-reflow GPU-composited slide-in-from-right (forward) and slide-to-right (back)
  // on ONLY the top #active-subpage-layer while the live back page sits stationary directly underneath
  useLayoutEffect(() => {
    const subpageEl = subpageLayerRef.current;
    let rafId1 = 0;
    let rafId2 = 0;

    if (isEnteringForward && showSubpageLayer && subpageEl) {
      lastSlideRef.current = "forward";
      const lenis = getLenis();
      lenis?.stop();

      // Commit initial off-screen right position BEFORE first paint so there is zero frame-0 flash
      subpageEl.style.transition = "none";
      subpageEl.style.transform = "translate3d(100vw, 0px, 0px)";
      subpageEl.style.willChange = "transform";
      subpageEl.style.backfaceVisibility = "hidden";
      subpageEl.style.boxShadow = "-28px 0 64px rgba(0, 0, 0, 0.14)";

      void subpageEl.offsetWidth;

      // Double-rAF lets the browser finish painting the incoming sheet off-screen before gliding in
      rafId1 = requestAnimationFrame(() => {
        rafId2 = requestAnimationFrame(() => {
          subpageEl.style.transition = "transform 380ms cubic-bezier(0.22, 1, 0.36, 1)";
          subpageEl.style.transform = "translate3d(0px, 0px, 0px)";
        });
      });

      return () => {
        cancelAnimationFrame(rafId1);
        cancelAnimationFrame(rafId2);
        lenis?.start();
      };
    }

    if (isReversingOut && showSubpageLayer && subpageEl) {
      lastSlideRef.current = "reverse";
      const lenis = getLenis();
      lenis?.stop();

      // Do NOT change position (relative -> fixed) or touch window.scrollY on click!
      // Only promote and slide the already-painted top layer smoothly off to the right
      subpageEl.style.transition = "none";
      subpageEl.style.transform = "translate3d(0px, 0px, 0px)";
      subpageEl.style.willChange = "transform";
      subpageEl.style.backfaceVisibility = "hidden";
      subpageEl.style.boxShadow = "-28px 0 64px rgba(0, 0, 0, 0.14)";

      // Single synchronous style commit + next-frame GPU glide
      void subpageEl.offsetWidth;

      rafId1 = requestAnimationFrame(() => {
        subpageEl.style.transition = "transform 360ms cubic-bezier(0.22, 1, 0.36, 1)";
        subpageEl.style.transform = "translate3d(100vw, 0px, 0px)";
      });

      return () => {
        cancelAnimationFrame(rafId1);
        lenis?.start();
      };
    }

    // Idle state: clear inline transform styles so fixed/sticky descendants work natively
    if (subpageEl) {
      // The transition context ends the forward phase on a fixed timer that starts at the click,
      // but the slide only starts once the project page has mounted (which can take a few hundred ms).
      // Never cut a forward slide short: let it glide to the end (or start it if it never began),
      // and clear the inline styles only when it has actually finished. Snapping here was the "blink".
      if (lastSlideRef.current === "forward" && showSubpageLayer && subpageEl.style.transform) {
        lastSlideRef.current = null;
        let finished = false;
        const clearStyles = () => {
          if (finished) return;
          finished = true;
          subpageEl.style.transition = "";
          subpageEl.style.transform = "";
          subpageEl.style.willChange = "";
          subpageEl.style.backfaceVisibility = "";
          subpageEl.style.boxShadow = "";
        };
        const notYetStarted = subpageEl.style.transform.startsWith("translate3d(100vw");
        if (notYetStarted) {
          subpageEl.style.transition = "transform 380ms cubic-bezier(0.22, 1, 0.36, 1)";
          subpageEl.style.transform = "translate3d(0px, 0px, 0px)";
        }
        const sheetIsMoving =
          notYetStarted ||
          Math.abs(new DOMMatrixReadOnly(getComputedStyle(subpageEl).transform).m41) > 0.5;
        if (!sheetIsMoving) {
          clearStyles();
          return;
        }
        const onEnd = (e: TransitionEvent) => {
          if (e.target === subpageEl && e.propertyName === "transform") clearStyles();
        };
        subpageEl.addEventListener("transitionend", onEnd);
        const fallback = window.setTimeout(clearStyles, 450);
        return () => {
          subpageEl.removeEventListener("transitionend", onEnd);
          window.clearTimeout(fallback);
        };
      }

      if (isLandingFromReverse) {
        subpageEl.removeAttribute("data-theme");
        subpageEl.classList.remove("dark");
        subpageEl.style.removeProperty("--bg");
        subpageEl.style.removeProperty("--bg-primary");
        subpageEl.style.removeProperty("background-color");
      }
      subpageEl.style.transition = "";
      subpageEl.style.transform = "";
      subpageEl.style.opacity = "";
      subpageEl.style.willChange = "";
      subpageEl.style.backfaceVisibility = "";
      subpageEl.style.boxShadow = "";
    }
  }, [isEnteringForward, isReversingOut, isLandingFromReverse, showSubpageLayer]);

  return (
    <div className="flex flex-col min-h-screen bg-[var(--bg)] text-[var(--ink)] overflow-x-clip">
      {/* Welcome Splash Screen */}
      <SplashScreen onComplete={completeLoader} />

      {/* Reset scroll position on route change */}
      <ScrollToTop />

        {/* Main Content Area */}
        <div className="flex-1 flex flex-col min-h-screen relative">
          <main className="flex-1 flex flex-col relative isolate">
            {/* 1. Persistent Home Layer: ALWAYS loaded and kept live in layout/GPU memory (never hidden with display:none) */}
            <div
              ref={homeLayerRef}
              id="persistent-home-layer"
              className={
                isHome
                  ? "w-full flex-1 min-h-screen flex flex-col relative z-0 bg-[var(--bg)]"
                  : isHomeUnderlay
                  ? "fixed inset-0 z-0 w-full flex flex-col overflow-y-scroll overflow-x-clip [&::-webkit-scrollbar]:hidden [scrollbar-width:none] pointer-events-none select-none bg-[var(--bg)]"
                  : "fixed inset-0 -z-10 w-full flex flex-col overflow-hidden pointer-events-none select-none invisible [content-visibility:hidden]"
              }
              aria-hidden={!isHome}
            >
              <PageWrapper>
                <Home />
              </PageWrapper>
              {!hideLayout && <Footer />}
            </div>

            {/* 2. Persistent Projects Layer: backside warm-rendered after Home loads and kept permanently live in memory */}
            {mountProjectsLayer && (
              <div
                ref={projectsLayerRef}
                id="persistent-projects-layer"
                className={
                  isProjects
                    ? "w-full flex-1 min-h-screen flex flex-col relative z-0 bg-[var(--bg)]"
                    : isProjectsUnderlay
                    ? "fixed inset-0 z-0 w-full flex flex-col overflow-y-scroll overflow-x-clip [&::-webkit-scrollbar]:hidden [scrollbar-width:none] pointer-events-none select-none bg-[var(--bg)]"
                    : warmingLayer === "projects"
                    ? "fixed inset-0 -z-10 w-full flex flex-col overflow-hidden pointer-events-none select-none bg-[var(--bg)]"
                    : "fixed inset-0 -z-10 w-full flex flex-col overflow-hidden pointer-events-none select-none invisible [content-visibility:hidden]"
                }
                aria-hidden={!isProjects}
              >
                <PageWrapper>
                  <Projects />
                </PageWrapper>
                {!hideLayout && <Footer />}
              </div>
            )}

            {/* 3. Persistent Blog/Articles Layer: backside warm-rendered after Projects and kept permanently live in memory */}
            {mountBlogLayer && (
              <div
                ref={blogLayerRef}
                id="persistent-blog-layer"
                className={
                  isBlog
                    ? "w-full flex-1 min-h-screen flex flex-col relative z-0 bg-[var(--bg)]"
                    : isBlogUnderlay
                    ? "fixed inset-0 z-0 w-full flex flex-col overflow-y-scroll overflow-x-clip [&::-webkit-scrollbar]:hidden [scrollbar-width:none] pointer-events-none select-none bg-[var(--bg)]"
                    : warmingLayer === "blog"
                    ? "fixed inset-0 -z-10 w-full flex flex-col overflow-hidden pointer-events-none select-none bg-[var(--bg)]"
                    : "fixed inset-0 -z-10 w-full flex flex-col overflow-hidden pointer-events-none select-none invisible [content-visibility:hidden]"
                }
                aria-hidden={!isBlog}
              >
                <PageWrapper>
                  <Blog />
                </PageWrapper>
                {!hideLayout && <Footer />}
              </div>
            )}

            {/* 4. Persistent About Layer: backside warm-rendered after Blog and kept permanently live in memory */}
            {mountAboutLayer && (
              <div
                ref={aboutLayerRef}
                id="persistent-about-layer"
                className={
                  isAbout
                    ? "w-full flex-1 min-h-screen flex flex-col relative z-0 bg-[var(--bg)]"
                    : warmingLayer === "about"
                    ? "fixed inset-0 -z-10 w-full flex flex-col overflow-hidden pointer-events-none select-none bg-[var(--bg)]"
                    : "fixed inset-0 -z-10 w-full flex flex-col overflow-hidden pointer-events-none select-none invisible [content-visibility:hidden]"
                }
                aria-hidden={!isAbout}
              >
                <PageWrapper>
                  <About />
                </PageWrapper>
                {!hideLayout && <Footer />}
              </div>
            )}

            {/* 5. Top Sub-Pages Layer: sits opaque above the always-loaded back layer; slides in/out smoothly */}
            {showSubpageLayer && (
              <div
                ref={subpageLayerRef}
                id="active-subpage-layer"
                className={`w-full flex-1 flex flex-col relative z-10 bg-[var(--bg)] min-h-screen overflow-x-clip ${
                  isReversingOut || isEnteringForward
                    ? "pointer-events-none select-none"
                    : arrivedBySlide
                    ? ""
                    : "animate-page-enter"
                }`}
              >
                <div key={location.pathname} className="w-full flex-1 flex flex-col">
                  <Routes location={location}>
                    <Route path="/project/:id" element={<PageWrapper><ProjectDetail /></PageWrapper>} />
                    <Route path="/resume" element={<PageWrapper><Resume /></PageWrapper>} />
                    <Route path="/blog/:id" element={<PageWrapper><BlogDetail /></PageWrapper>} />
                    <Route path="/blogs" element={<Navigate to="/blog" replace />} />
                    <Route path="/field-notes" element={<PageWrapper><FieldNotes /></PageWrapper>} />
                    <Route path="/notes" element={<Navigate to="/field-notes" replace />} />
                    <Route path="/contact" element={<Navigate to="/" replace />} />
                    <Route path="/testimonials" element={<PageWrapper><Testimonials /></PageWrapper>} />
                    <Route path="/ask" element={<AskAI />} />
                    <Route path="/ai" element={<Navigate to="/ask" replace />} />
                    <Route path="/ask-ai" element={<Navigate to="/ask" replace />} />
                    <Route path="/submit-testimonial" element={<PageWrapper><SubmitTestimonial /></PageWrapper>} />
                    <Route path="/testimonials/submit" element={<PageWrapper><SubmitTestimonial /></PageWrapper>} />
                    <Route path="/coming-soon" element={<PageWrapper><ComingSoon /></PageWrapper>} />
                    <Route path="/subscribe" element={<Navigate to="/coming-soon" replace />} />
                    <Route path="/session-booking" element={<SessionBookingPage />} />
                    <Route path="/book" element={<SessionBookingPage />} />
                    <Route path="/booking" element={<SessionBookingPage />} />
                    <Route path="/admin-login" element={<AdminLogin />} />
                    <Route path="/admin" element={<AdminDashboard />} />
                    <Route path="/admin/backgrounds" element={<AdminBackgroundManager />} />
                    <Route path="/admin/arrange-featured-projects" element={<AdminArrangeFeaturedProjects />} />
                    <Route path="/admin/projects/:id/lyra" element={<AdminLyraSetup />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                  {!hideLayout && <Footer />}
                </div>
              </div>
            )}
          </main>
        </div>

        {/* Global Navigation Layout Overlays (Positioned after main content for flawless stacking above all page text) */}
        {!hideBottomNav && (
          <>
            <Navbar isSearchOpen={isSearchOpen} setIsSearchOpen={setIsSearchOpen} />
            <MobileBottomNav />
          </>
        )}

        {/* Floating Theme Toggle (Bottom Right Corner) */}
        <ThemeToggle />

        {/* Full-viewport background blur & tint search overlay */}
        {!hideBottomNav && location.pathname !== "/ask" && (
          <AISearchOverlay isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
        )}

        {/* Gemini AI Interactive Chat Modal */}
        {!hideBottomNav && location.pathname !== "/ask" && (
          <AIChatModal isOpen={isSearchOpen} onClose={() => setIsSearchOpen(false)} />
        )}
    </div>
  );
}
