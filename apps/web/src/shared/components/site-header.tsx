import { LAYOUT_SITE_NAVIGATION } from "./layout/layout-site-navigation";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { Menu, Music2, Search, SquarePen, X } from "lucide-react";
import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { lazyRetry } from "@/shared/lib/lazy-retry";

import { AudioSpectrumMeter } from "./AudioSpectrumMeter";
import { DesktopHeaderNavigation } from "./site-header-desktop-nav";
import { VIRTUAL_STUDIO_PATTERN, headerSectionForPath } from "./site-header-navigation";
import {
  SITE_NAVIGATION_ITEMS,
  siteNavigationContextForPath,
  siteNavigationLocale,
  siteNavigationText,
} from "./site-navigation";
import { ToonStudioMark } from "./toonstudio-mark";
import { ToonStudioWordmark } from "./toonstudio-brand";
import { isPublicCreativeRoute } from "./site-public-routes";
import { useSiteHeaderHeight } from "./use-site-header-height";
import { closeSiteBetaNotice, requestSiteBetaNotice, useSiteBetaNoticeRequest } from "./site-header-beta-notice-store";

import { isImmersiveMobileRoute } from "@/app/routes/immersive-mobile-route";
import { usePathname } from "@/shared/navigation/navigation";
import Link from "@/shared/navigation/router-link";
import { useI18n, useT } from "@/shared/lib/i18n";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { useUi } from "@/shared/lib/ui-store";

import "./public-site-shell.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("site-header", ko, en);

const MobileHeaderNavigation = lazyRetry(
  () => import("./site-header-mobile-nav").then((mod) => ({
    default: mod.MobileHeaderNavigation,
  })),
  "MobileHeaderNavigation",
);

const SiteBetaNoticeHost = lazyRetry(
  () => import("./site-header-beta-notice").then((mod) => ({
    default: mod.SiteBetaNoticeHost,
  })),
  "SiteBetaNoticeHost",
);

const CANONICAL_CREATE_HREF = "/create";

function useDestinationActive() {
  useBilingualI18nRevision();
  const path = canonicalSitePath(usePathname());
  return (href: string, exact?: boolean) => {
    // 페이지 안 앵커(승인 요청 인박스)는 현재 위치를 차지하지 않는다.
    if (href.includes("#")) return false;
    const destination = canonicalSitePath(href);
    if (exact) return path === destination;
    return path === destination || path.startsWith(`${destination}/`) || (destination === "/studio/space" && VIRTUAL_STUDIO_PATTERN.test(path));
  };
}

function matchesMobileNavigationViewport() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia(LAYOUT_SITE_NAVIGATION.mobileQuery).matches
  );
}

function useMobileNavigationViewport() {
  useBilingualI18nRevision();
  const [isMobile, setIsMobile] = useState(matchesMobileNavigationViewport);

  useEffect(() => {
    const media = window.matchMedia(LAYOUT_SITE_NAVIGATION.mobileQuery);
    const sync = () => setIsMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);

  return isMobile;
}

function MobileNavigationFallback() {
  return (
    <nav
      aria-hidden="true"
      className="fixed inset-x-0 bottom-0 z-50 h-[calc(4rem+env(safe-area-inset-bottom))] border-t border-line bg-panel min-[1024px]:hidden"
    />
  );
}

/** Render the responsive site header for the active Studio or Spectrum context. */
export function SiteHeader({
  authMenuSlot,
  notificationsSlot,
}: {
  readonly authMenuSlot?: ReactNode;
  readonly notificationsSlot?: ReactNode;
} = {}) {
  useBilingualI18nRevision();
  const isActive = useDestinationActive();
  const pathname = usePathname();
  const language = useI18n((state) => state.lang);
  const locale = siteNavigationLocale(language);
  const t = useT();
  const openSearch = useUi((state) => state.openCommandPalette);
  const betaNotice = useSiteBetaNoticeRequest();

  const [menuOpen, setMenuOpen] = useState(false);
  const [menuRequested, setMenuRequested] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const isMobileNavigationViewport = useMobileNavigationViewport();
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const focusFrame = useRef<number | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const shouldRenderMobileNavigation = menuRequested || menuOpen || isMobileNavigationViewport;
  const navigationContext = siteNavigationContextForPath(pathname);
  const isPublicPage = isPublicCreativeRoute(pathname);
  const isHomePage = canonicalSitePath(pathname) === "/";
  const hideBottomTabs = isImmersiveMobileRoute(pathname);
  const headerRef = useRef<HTMLElement>(null);
  useSiteHeaderHeight(headerRef);
  const create = SITE_NAVIGATION_ITEMS.make;
  // ToonStudio is the user-facing product name across public and creator contexts. The
  // navigation contract may change by audience, but the brand must not appear to switch apps.
  const brandTagline = bi("웹툰 제작과 연재 관리", "Create and manage webtoons");
  const currentSection = headerSectionForPath(pathname);

  const cancelFocusReturn = useCallback(() => {
    if (focusFrame.current !== null) window.cancelAnimationFrame(focusFrame.current);
    focusFrame.current = null;
  }, []);
  useEffect(() => cancelFocusReturn, [cancelFocusReturn]);

  const closeMenu = useCallback(() => {
    setMenuOpen(false);
    cancelFocusReturn();
    const origin = menuReturnFocusRef.current;
    focusFrame.current = window.requestAnimationFrame(() => {
      focusFrame.current = null;
      const focused = document.activeElement;
      if (focused instanceof HTMLElement && focused !== document.body &&
        !focused.closest("[data-site-menu-overlay], [hidden], [inert]")) return;
      const target = origin?.isConnected ? origin : triggerRef.current;
      if (target?.isConnected && !target.closest("[hidden], [inert]")) target.focus({ preventScroll: true });
    });
  }, [cancelFocusReturn, setMenuOpen]);

  const openMenu = useCallback((trigger: HTMLButtonElement) => {
    cancelFocusReturn();
    menuReturnFocusRef.current = trigger;
    setMenuRequested(true);
    setMenuOpen(true);
  }, [cancelFocusReturn, setMenuOpen, setMenuRequested]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    let frame = 0;
    const sync = () => {
      frame = 0;
      const next = window.scrollY > 8;
      setScrolled((current) => (current === next ? current : next));
    };
    const onScroll = () => {
      if (frame !== 0) return;
      frame = window.requestAnimationFrame(sync);
    };
    sync();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  return (
    <>
      <header
        ref={headerRef}
        data-site-chrome="header"
        data-site-product={navigationContext}
        data-public-site={isPublicPage || undefined}
        data-site-home={isHomePage || undefined}
        data-scrolled={scrolled || undefined}
        className="site-header"
      >
        <div className="site-header__inner">
          <div className="site-header__identity">
            <Link
              href="/"
              aria-labelledby={`${menuId}-brand`}
              aria-describedby={`${menuId}-brand-description`}
              className="site-header__brand group"
            >
              <span className="site-header__brand-mark"><ToonStudioMark className="size-7" /></span>
              <span id={`${menuId}-brand`} className="site-header__brand-copy">
                <span className="site-header__brand-wordmark truncate font-display text-[1.05rem] font-semibold tracking-[-0.02em] text-fg transition-colors duration-150 group-hover:text-accent sm:text-lg"><ToonStudioWordmark /></span>{" "}
                <span className="site-header__tagline">{brandTagline}</span>
              </span>
              <span id={`${menuId}-brand-description`} className="sr-only">{brandTagline}</span>
            </Link>
            {/* 휴대폰에서는 더보기 → 내 공간의 '베타 안내'로 연다. */}
            {isMobileNavigationViewport ? null : (
              <button
                type="button"
                data-site-beta-trigger="true"
                aria-label={bi("BETA 안내", "Beta notice")}
                aria-expanded={betaNotice !== null}
                onClick={(event) => {
                  if (betaNotice) closeSiteBetaNotice();
                  else requestSiteBetaNotice(event.currentTarget, { instant: event.detail === 0 });
                }}
                className="site-header__beta-trigger"
              >
                <span
                  data-site-brand-beta="true"
                  className="site-header__beta"
                >
                  BETA
                </span>
              </button>
            )}
          </div>

          {/* 휴대폰에서는 하단 탭과 전체 메뉴를 쓴다. 숨겨진 PC 메뉴의 하위 링크·측정을 만들지 않는다. */}
          {!isMobileNavigationViewport ? (
            <DesktopHeaderNavigation
              label={bi("주요 메뉴", "Primary navigation")}
              locale={locale}
              currentSection={currentSection}
              isActive={isActive}
            />
          ) : null}

          <div className="site-header__utilities">
            <button
              type="button"
              onClick={openSearch}
              aria-keyshortcuts="Control+K Meta+K"
              aria-label={`${bi("검색", t("nav.search"))} ⌘K · ${t("nav.searchOpen")}`}
              data-tooltip={`${bi("검색", t("nav.search"))} · ⌘K`}
              className="site-header__search group flex size-11 shrink-0 items-center justify-center rounded-full text-fg-3 outline-none transition-[background-color,color,transform] duration-150 hover:bg-raised hover:text-fg enabled:active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none"
            >
              {/* 아이콘만 둔다. 단축키 ⌘K는 이름 풍선과 화면 읽기 이름에만 있다. */}
              <Search size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0 text-fg-3 transition-colors duration-150 group-hover:text-fg" />
            </button>

            {canonicalSitePath(pathname) === CANONICAL_CREATE_HREF ? null : <Link
              href={CANONICAL_CREATE_HREF}
              aria-label={siteNavigationText(create.label, locale)}
              data-tooltip={siteNavigationText(create.label, locale)}
              className="site-header__create hidden size-11 shrink-0 items-center justify-center rounded-full text-fg-2 outline-none transition-[background-color,color,transform] duration-150 hover:bg-raised hover:text-fg active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none sm:flex"
            >
              <SquarePen size={18} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
              <span className="site-header__create-label">{siteNavigationText(create.label, locale)}</span>
            </Link>}

            <span data-service-status-anchor="" className="contents" />
            <span data-manuscript-return-anchor="" className="contents" />
            <div className="site-header__notifications">{notificationsSlot}</div>

            {authMenuSlot}

            {/* 배경 음악이 실제로 재생 중일 때만 보인다(표시 조건: mobile-first-shell.css의 [data-site-ost-enabled]). */}
            <span data-site-menu-music-enabled="true" role="img" aria-label={bi("배경 음악 재생 중", "Background music playing")} title={bi("배경 음악 재생 중", "Background music playing")} className="shrink-0 items-center justify-center gap-1 px-1.5 text-accent">
              <Music2 size={15} strokeWidth={1.75} aria-hidden="true" />
              <AudioSpectrumMeter active bars={3} size="compact" mode="ost" />
            </span>

            <button
              ref={triggerRef}
              type="button"
              onClick={(event) => { if (menuOpen) closeMenu(); else openMenu(event.currentTarget); }}
              aria-haspopup="dialog" data-site-mobile-menu-trigger="true" data-site-menu-entry="available"
              data-tooltip={t("nav.allMenu")}
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-[var(--site-control-radius)] border border-line bg-card/85 px-3 text-sm font-semibold text-fg-2 outline-none transition-[border-color,background-color,color,transform] hover:border-accent/45 hover:bg-raised hover:text-fg focus-visible:border-accent/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.97] motion-reduce:transition-none motion-reduce:transform-none sm:h-11 sm:min-h-11 sm:min-w-11"
            >
              {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
              <span className="sr-only">{t("nav.allMenu")}{menuOpen ? ` ${t("common.close")}` : ""}</span>
            </button>
          </div>
        </div>
      </header>

      {betaNotice ? (
        <Suspense fallback={null}>
          <SiteBetaNoticeHost />
        </Suspense>
      ) : null}

      {shouldRenderMobileNavigation && (
        <Suspense fallback={isMobileNavigationViewport && !hideBottomTabs ? <MobileNavigationFallback /> : null}>
          <MobileHeaderNavigation
            menuOpen={menuOpen}
            menuId={menuId}
            panelRef={panelRef}
            closeMenu={closeMenu}
            closeAfterNavigation={closeMenu}
            closeForUtility={() => setMenuOpen(false)}
            onOpenMenu={openMenu}
            isActive={isActive}
            hideBottomTabs={hideBottomTabs}
            isMobileViewport={isMobileNavigationViewport}
          />
        </Suspense>
      )}
    </>
  );
}
