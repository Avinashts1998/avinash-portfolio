import React from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useReducedMotion } from "motion/react";
import { useSlidingPill } from "./useSlidingPill";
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
  const dock = useSlidingPill(activeItem.id, { reducedMotion: !!prefersReducedMotion });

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
      className={`fixed left-0 right-0 z-[100] min-[769px]:hidden select-none px-4 flex justify-center ${
        isProjectViewPage && !isMobileNavVisible
          ? "pointer-events-none"
          : "pointer-events-auto"
      }`}
      style={{
        bottom: "calc(16px + env(safe-area-inset-bottom, 0px))",
      }}
    >
      {/* Frosted-glass floating capsule dock */}
      <div
        ref={dock.containerRef as React.RefObject<HTMLDivElement>}
        className={`relative w-auto min-w-[304px] sm:min-w-[336px] max-w-[calc(100vw-24px)] mx-auto flex items-center justify-between gap-2 sm:gap-2.5 px-2.5 py-2 rounded-full h-[60px] sm:h-[64px] bg-white/68 dark:bg-[#18181b]/70 backdrop-blur-2xl backdrop-saturate-150 border-0 transition-[transform,opacity] duration-[350ms] ease-[cubic-bezier(0.16,1,0.3,1)] transform-gpu touch-manipulation ${
          isProjectViewPage && !isMobileNavVisible
            ? "translate-y-[calc(100%+32px)] opacity-0 pointer-events-none"
            : "translate-y-0 opacity-100 pointer-events-auto"
        }`}
        style={{
          boxShadow:
            "0 16px 40px -6px rgba(0, 0, 0, 0.15), 0 6px 16px -3px rgba(0, 0, 0, 0.07)",
        }}
      >
        {/* Single sliding blue pill, positioned from layout offsets (immune to the dock's own transform) */}
        <div
          ref={dock.pillRef}
          aria-hidden="true"
          className="absolute left-0 top-1/2 -mt-[22px] sm:-mt-[24px] h-[44px] sm:h-[48px] rounded-full bg-[var(--blue)] pointer-events-none opacity-0"
          style={{ width: 0, boxShadow: "0 6px 16px -3px rgba(37, 99, 235, 0.42)" }}
        />
        {navItems.map((item) => {
          const isActive = activeItem.id === item.id;
          const Icon = item.icon;

          return (
            <NavLink
              key={item.id}
              to={item.path}
              data-nav-active={isActive ? "true" : undefined}
              onPointerDown={() => prewarmRoute(item.path)}
              onClick={(e) => handleItemClick(item, e)}
              aria-label={item.name}
              aria-current={isActive ? "page" : undefined}
              className="relative z-10 flex items-center justify-center outline-none select-none cursor-pointer touch-manipulation active:scale-[0.95] transition-transform duration-150 [-webkit-tap-highlight-color:transparent]"
            >
              <span
                className={`flex items-center justify-center h-[44px] sm:h-[48px] rounded-full pointer-events-none select-none transition-[color,padding] duration-[340ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  isActive
                    ? "px-4 sm:px-5 text-white"
                    : "px-3.5 sm:px-4 text-neutral-600 dark:text-neutral-300"
                }`}
              >
                <span className="shrink-0 flex items-center justify-center">
                  {item.isProfile && profileImgUrl ? (
                    <span
                      className={`block shrink-0 w-[22px] h-[22px] rounded-full overflow-hidden ${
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
                        decoding="async"
                        width={22}
                        height={22}
                      />
                    </span>
                  ) : (
                    <Icon size={20} strokeWidth={isActive ? 2.25 : 1.85} className="shrink-0" />
                  )}
                </span>

                <span className="nav-label-collapse" data-open={isActive ? "true" : "false"} aria-hidden={!isActive}>
                  <span className="overflow-hidden min-w-0">
                    <span className="block pl-2 text-[14px] font-sans font-medium tracking-tight whitespace-nowrap drop-shadow-[0_1px_1px_rgba(0,0,0,0.12)]">
                      {item.name}
                    </span>
                  </span>
                </span>
              </span>
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}
