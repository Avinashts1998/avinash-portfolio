import React from "react";
import { NavLink, useLocation } from "react-router-dom";
import { motion, AnimatePresence, LayoutGroup, useReducedMotion } from "motion/react";
import { Home, Briefcase, FileText, User } from "lucide-react";
import { getLenis } from "../../hooks/useLenis";
import { useProfilePicture } from "../../hooks/useProfilePicture";
import { useProjectNavScroll } from "../../hooks/useProjectNavScroll";
import { DEFAULT_PROFILE_PICTURE } from "../../services/profilePictureService";

interface NavItem {
  id: string;
  name: string;
  path: string;
  icon: React.ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
  isProfile?: boolean;
  isActive: (pathname: string) => boolean;
}

const navItems: NavItem[] = [
  {
    id: "home",
    name: "Home",
    path: "/",
    icon: Home,
    isActive: (pathname) => pathname === "/" || pathname === "",
  },
  {
    id: "works",
    name: "Works",
    path: "/projects",
    icon: Briefcase,
    isActive: (pathname) => pathname === "/projects" || pathname.startsWith("/project/"),
  },
  {
    id: "articles",
    name: "Articles",
    path: "/blog",
    icon: FileText,
    isActive: (pathname) =>
      pathname === "/blog" || pathname.startsWith("/blog/") || pathname === "/field-notes",
  },
  {
    id: "about",
    name: "About",
    path: "/about",
    icon: User,
    isProfile: true,
    isActive: (pathname) => pathname === "/about" || pathname === "/resume",
  },
];

export default function MobileBottomNav() {
  const location = useLocation();
  const profilePicture = useProfilePicture();
  const { isMobileNavVisible, isProjectViewPage } = useProjectNavScroll();
  const profileImgUrl = profilePicture?.imageUrl || DEFAULT_PROFILE_PICTURE.imageUrl;

  // Active item determined by current route, default to Home
  const activeItem = navItems.find((item) => item.isActive(location.pathname)) || navItems[0];

  const prefersReducedMotion = useReducedMotion();

  const prewarmRoute = (path: string) => {
    if (path === "/projects" || path === "/blog" || path === "/about") {
      window.dispatchEvent(new CustomEvent("portfolio_prewarm_route", { detail: path }));
    }
  };

  // Scroll to top smoothly if already on the active page
  const handleItemClick = (item: NavItem, e: React.MouseEvent) => {
    try {
      sessionStorage.removeItem("home_featured_scroll");
    } catch {}

    if (location.pathname === item.path) {
      e.preventDefault();
      const lenis = getLenis();
      const currentY = lenis ? lenis.scroll : window.scrollY;
      if (currentY < 5) return;

      const easeInOutCubic = (t: number) =>
        t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

      if (lenis) {
        lenis.scrollTo(0, {
          duration: 0.85,
          easing: easeInOutCubic,
        });
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  };

  return (
    <nav
      id="mobile-bottom-navigation"
      aria-label="Mobile Navigation"
      className={`fixed left-0 right-0 z-[100] min-[769px]:hidden select-none transform-gpu px-4 flex justify-center transition-all duration-[380ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${
        isProjectViewPage && !isMobileNavVisible
          ? "pointer-events-none"
          : "pointer-events-auto"
      }`}
      style={{
        bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
      }}
    >
      <LayoutGroup id="mobile-bottom-nav">
        {/* Enhanced Frosted-Glass Floating Capsule Dock (borderless, larger width & height) */}
        <div
          className={`relative w-auto min-w-[304px] sm:min-w-[336px] max-w-[calc(100vw-24px)] mx-auto flex items-center justify-between gap-2 sm:gap-2.5 px-2.5 py-2 rounded-full h-[60px] sm:h-[64px] bg-white/68 dark:bg-[#18181b]/70 backdrop-blur-2xl backdrop-saturate-150 border-0 transition-transform duration-[350ms] ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform transform-gpu touch-manipulation ${
            isProjectViewPage && !isMobileNavVisible
              ? "translate-y-[calc(100%+32px)] opacity-0 pointer-events-none"
              : "translate-y-0 opacity-100 pointer-events-auto"
          }`}
          style={{
            boxShadow:
              "0 16px 40px -6px rgba(0, 0, 0, 0.15), 0 6px 16px -3px rgba(0, 0, 0, 0.07)",
          }}
        >
          {navItems.map((item) => {
            const isActive = activeItem.id === item.id;
            const Icon = item.icon;
            const navSpring = prefersReducedMotion
              ? { duration: 0 }
              : {
                  type: "spring" as const,
                  stiffness: 340,
                  damping: 25,
                  mass: 0.75,
                };

            return (
              <motion.div key={item.id} layout transition={navSpring} className="relative">
                <NavLink
                  to={item.path}
                  onPointerDown={() => prewarmRoute(item.path)}
                  onTouchStart={() => prewarmRoute(item.path)}
                  onClick={(e) => handleItemClick(item, e)}
                  aria-label={item.name}
                  aria-current={isActive ? "page" : undefined}
                  className="relative flex items-center justify-center outline-none select-none cursor-pointer touch-manipulation active:scale-[0.95] transition-transform duration-150"
                >
                  {/* Active Sliding Primary Blue Capsule Pill */}
                  {isActive && (
                    <motion.div
                      layoutId="mobile-nav-active-pill"
                      className="absolute inset-0 rounded-full bg-[var(--blue)] pointer-events-none transform-gpu will-change-transform"
                      style={{
                        borderRadius: 9999,
                        boxShadow: "0 6px 16px -3px rgba(37, 99, 235, 0.42)",
                      }}
                      transition={navSpring}
                    />
                  )}

                  <div
                    className={`relative z-10 flex items-center justify-center h-[44px] sm:h-[48px] rounded-full pointer-events-none select-none transition-colors duration-150 ${
                      isActive
                        ? "px-4 sm:px-5 text-white"
                        : "px-3.5 sm:px-4 text-neutral-600 dark:text-neutral-300 hover:text-neutral-900 dark:hover:text-white"
                    }`}
                  >
                    <motion.div
                      layout="position"
                      transition={navSpring}
                      className="shrink-0 flex items-center justify-center"
                    >
                      {item.isProfile && profileImgUrl ? (
                        <div
                          className={`shrink-0 w-[22px] h-[22px] rounded-full overflow-hidden transition-all duration-200 ${
                            isActive
                              ? "ring-2 ring-white/90 shadow-xs"
                              : "ring-1.5 ring-black/15 dark:ring-white/25 shadow-xs"
                          }`}
                        >
                          <img
                            src={profileImgUrl}
                            alt="Profile"
                            className="w-[22px] h-[22px] object-cover object-center select-none"
                            loading="eager"
                          />
                        </div>
                      ) : (
                        <Icon size={20} strokeWidth={isActive ? 2.25 : 1.85} className="shrink-0" />
                      )}
                    </motion.div>

                    <AnimatePresence initial={false} mode="popLayout">
                      {isActive && (
                        <motion.span
                          key={`${item.id}-label`}
                          layout="position"
                          initial={prefersReducedMotion ? false : { opacity: 0, x: -4 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, x: -4 }}
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                          }
                          className="inline-block ml-2 text-[14px] font-sans font-medium tracking-tight whitespace-nowrap drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)]"
                        >
                          {item.name}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </div>
                </NavLink>
              </motion.div>
            );
          })}
        </div>
      </LayoutGroup>
    </nav>
  );
}
