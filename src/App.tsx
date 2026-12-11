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
  const { completeLoader } = useLoader();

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

  // Keep Projects persistently mounted once visited or while viewing any Project Detail page
  // so it is ALWAYS pre-loaded behind ProjectDetail with zero reload/blink on Go Back
  const [mountProjectsLayer, setMountProjectsLayer] = useState(
    () => isProjects || isProjectDetail
  );

  // Keep Blog/Articles persistently mounted once visited or while viewing any Article Detail page
  // so it is ALWAYS pre-loaded behind BlogDetail with zero reload/blink on Go Back
  const [mountBlogLayer, setMountBlogLayer] = useState(
    () => isBlog || isBlogDetail
  );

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

  const homeLayerRef = useRef<HTMLDivElement>(null);
  const projectsLayerRef = useRef<HTMLDivElement>(null);
  const blogLayerRef = useRef<HTMLDivElement>(null);
  const subpageLayerRef = useRef<HTMLDivElement>(null);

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

  const isHomeUnderlay = !isHome && activeUnderlayRoute === "/";
  const isProjectsUnderlay = !isProjects && activeUnderlayRoute === "/projects";
  const isBlogUnderlay = !isBlog && activeUnderlayRoute === "/blog";
  const showSubpageLayer = !isHome && !isProjects && !isBlog;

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

  // Drive zero-reflow GPU-composited slide-in-from-right (forward) and slide-to-right (back)
  // on ONLY the top #active-subpage-layer while the live back page sits stationary directly underneath
  useLayoutEffect(() => {
    const subpageEl = subpageLayerRef.current;
    let rafId1 = 0;
    let rafId2 = 0;

    if (isEnteringForward && showSubpageLayer && subpageEl) {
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
          subpageEl.style.transition = "transform 480ms cubic-bezier(0.22, 1, 0.36, 1)";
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
        subpageEl.style.transition = "transform 460ms cubic-bezier(0.22, 1, 0.36, 1)";
        subpageEl.style.transform = "translate3d(100vw, 0px, 0px)";
      });

      return () => {
        cancelAnimationFrame(rafId1);
        lenis?.start();
      };
    }

    // Idle state: clear inline transform styles so fixed/sticky descendants work natively
    if (subpageEl) {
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
          <main className="flex-1 flex flex-col relative">
            {/* 1. Persistent Home Layer: ALWAYS loaded behind Project/Article Detail when opened from Home */}
            <div
              ref={homeLayerRef}
              id="persistent-home-layer"
              className={
                isHome
                  ? "w-full flex-1 flex flex-col relative z-0"
                  : isHomeUnderlay
                  ? "fixed inset-0 z-0 w-full flex flex-col overflow-y-scroll overflow-x-clip [&::-webkit-scrollbar]:hidden [scrollbar-width:none] pointer-events-none select-none bg-[var(--bg)]"
                  : "hidden"
              }
              aria-hidden={!isHome}
            >
              <PageWrapper>
                <Home />
              </PageWrapper>
              {!hideLayout && <Footer />}
            </div>

            {/* 2. Persistent Projects Layer: ALWAYS loaded behind Project Detail when opened from Projects */}
            {mountProjectsLayer && (
              <div
                ref={projectsLayerRef}
                id="persistent-projects-layer"
                className={
                  isProjects
                    ? "w-full flex-1 flex flex-col relative z-0"
                    : isProjectsUnderlay
                    ? "fixed inset-0 z-0 w-full flex flex-col overflow-y-scroll overflow-x-clip [&::-webkit-scrollbar]:hidden [scrollbar-width:none] pointer-events-none select-none bg-[var(--bg)]"
                    : "hidden"
                }
                aria-hidden={!isProjects}
              >
                <PageWrapper>
                  <Projects />
                </PageWrapper>
                {!hideLayout && <Footer />}
              </div>
            )}

            {/* 3. Persistent Blog/Articles Layer: ALWAYS loaded behind Article Detail when opened from Articles */}
            {mountBlogLayer && (
              <div
                ref={blogLayerRef}
                id="persistent-blog-layer"
                className={
                  isBlog
                    ? "w-full flex-1 flex flex-col relative z-0"
                    : isBlogUnderlay
                    ? "fixed inset-0 z-0 w-full flex flex-col overflow-y-scroll overflow-x-clip [&::-webkit-scrollbar]:hidden [scrollbar-width:none] pointer-events-none select-none bg-[var(--bg)]"
                    : "hidden"
                }
                aria-hidden={!isBlog}
              >
                <PageWrapper>
                  <Blog />
                </PageWrapper>
                {!hideLayout && <Footer />}
              </div>
            )}

            {/* 4. Top Sub-Pages Layer: sits opaque above the always-loaded back layer; slides in/out smoothly */}
            {showSubpageLayer && (
              <div
                ref={subpageLayerRef}
                id="active-subpage-layer"
                className={`w-full flex-1 flex flex-col relative z-10 bg-[var(--bg)] min-h-screen overflow-x-clip ${
                  isReversingOut || isEnteringForward ? "pointer-events-none select-none" : ""
                }`}
              >
                <Routes location={location}>
                  <Route path="/about" element={<PageWrapper><About /></PageWrapper>} />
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
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
                {!hideLayout && <Footer />}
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
