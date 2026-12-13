import { LAYOUT_SITE_NAVIGATION } from "./layout/layout-site-navigation";
import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { Menu, Music2, Palette, Search, X } from "lucide-react";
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

import { HeaderPrimaryNavigationEntry } from "./site-header-primary-entry";
import { HEADER_PRIMARY_NAVIGATION, VIRTUAL_STUDIO_PATTERN, headerSectionForPath } from "./site-header-navigation";
import { useHeaderInkIndicator } from "./use-header-ink-indicator";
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
import { keepInlineText } from "@/shared/lib/text";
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

/**
 * Canonical destinations for the header's key actions. 작품 시작의 정문은 /create
 * 시작 시트 하나이며, /studio/new는 시트에서 빈 작품을 골랐을 때 닿는
 * 2단계 생성 양식이라 헤더가 직접 가리키지 않는다.
 */
const CANONICAL_CREATE_HREF = "/create";
/** 머리줄 링크는 넷이다. 가상 스튜디오는 진입이 어렵다는 지적으로 1차 축에 올린 항목이라 남긴다. 소재 찾기·커뮤니티는 전체 메뉴 시트와 ⌘K에서 닿는다. */
const HEADER_LINK_IDS: readonly (typeof HEADER_PRIMARY_NAVIGATION)[number]["id"][] = ["studio", "virtual-studio", "explore", "learn"];
/** 시작·작업 목록에서는 작업에 바로 필요한 두 목적지만 펼친다. 전체 지도와 검색은 같은 메뉴를 쓴다. */
const CREATOR_HUB_LINK_IDS: typeof HEADER_LINK_IDS = ["studio", "virtual-studio"];

/** Exact destination state for drawer/utility items. A child page must not make
 * both its purpose hub and the child destination announce aria-current="page". 프로젝트 가상 스튜디오(/studio/p/:id/space)도 가상 스튜디오 목적지다. */
function useDestinationActive() {
  useBilingualI18nRevision();
  const path = canonicalSitePath(usePathname());
  return (href: string, exact?: boolean) => {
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
      className="fixed inset-x-0 bottom-0 z-50 h-[calc(4rem+env(safe-area-inset-bottom))] border-t border-line bg-panel min-[1180px]:hidden"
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
  const isCreatorHub = ["/create", "/studio"].includes(canonicalSitePath(pathname));
  const visibleHeaderLinks = isCreatorHub ? CREATOR_HUB_LINK_IDS : HEADER_LINK_IDS;
  const hideBottomTabs = isImmersiveMobileRoute(pathname);
  const headerRef = useRef<HTMLElement>(null);
  useSiteHeaderHeight(headerRef);
  const create = SITE_NAVIGATION_ITEMS.make;
  // ToonStudio is the user-facing product name across public and creator contexts. The
  // navigation contract may change by audience, but the brand must not appear to switch apps.
  const brandDescription =
    navigationContext === "studio"
      ? SITE_NAVIGATION_ITEMS.production.description
      : SITE_NAVIGATION_ITEMS.home.description;
  const brandTagline = bi("웹툰 제작과 연재 관리", "Create and manage webtoons");
  const currentSection = headerSectionForPath(pathname);
  const primaryNavRef = useRef<HTMLElement>(null);
  const inkStyle = useHeaderInkIndicator(primaryNavRef, currentSection);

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
      // 새 화면에서 이미 정한 초점(예: 설정의 직접 링크)이 있으면 그대로 둔다.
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
        data-site-creator-hub={isCreatorHub || undefined}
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
              <span id={`${menuId}-brand-description`} className="sr-only">{siteNavigationText(brandDescription, locale)}</span>
            </Link>
            {/* 베타 표시는 상태 칩이자 안내를 여는 단추다. 첫 방문에는 이 칩 아래에 말풍선이 한 번 뜨고, 누르면 언제든 다시 열린다. */}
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
          </div>

          <nav ref={primaryNavRef} aria-label={bi("주요 메뉴", "Primary navigation")} className="site-header__primary">
            {HEADER_PRIMARY_NAVIGATION.filter((item) => visibleHeaderLinks.includes(item.id)).map((item) => (
              <HeaderPrimaryNavigationEntry key={item.id} item={item} locale={locale} currentSection={currentSection} isActive={isActive} />
            ))}
            {/* 현재 구역을 가리키는 잉크 밑줄 하나. 구역이 바뀌면 그 자리로 그어지듯 옮겨 간다. */}
            <span className="site-header__ink" aria-hidden="true" style={inkStyle} data-visible={currentSection ? "true" : undefined} />
          </nav>

          <div className="site-header__utilities">
            <button
              type="button"
              onClick={openSearch}
              aria-keyshortcuts="Control+K Meta+K"
              aria-label={`${bi("검색", t("nav.search"))} ⌘K · ${t("nav.searchOpen")}`}
              className="site-header__search group flex size-11 shrink-0 items-center justify-center rounded-[var(--site-control-radius)] border border-line bg-card/85 text-fg-3 outline-none transition-[border-color,background-color,color,transform] duration-150 hover:border-line-strong hover:bg-card hover:text-fg enabled:active:scale-[0.98] focus-visible:border-accent/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none sm:justify-between sm:px-3"
            >
              <span className="flex min-w-0 items-center gap-2">
                <Search size={16} strokeWidth={1.5} className="shrink-0 text-fg-3 transition-colors duration-150 group-hover:text-fg" />
                <span className="site-header__search-label truncate text-sm [word-break:keep-all]">{bi("검색", t("nav.search"))}</span>
              </span>
              <kbd aria-hidden="true" className="site-header__search-shortcut items-center gap-0.5 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs text-fg-3">⌘K</kbd>
            </button>

            {/* 새 작품은 위치가 아니라 동작이다. 현재 위치 표시는 주 메뉴 한 곳에만 둔다.
                본문이 채움 주 행동을 가지므로 머리줄 버튼은 테두리형이고, 시작 화면(/create) 자신에서는 그리지 않는다. */}
            {canonicalSitePath(pathname) === CANONICAL_CREATE_HREF ? null : <Link
              href={CANONICAL_CREATE_HREF}
              aria-label={siteNavigationText(create.label, locale)}
              title={siteNavigationText(create.description, locale)}
              className="site-header__create hidden h-11 min-w-11 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[var(--site-control-radius)] border border-line bg-card px-3.5 text-sm font-semibold text-fg [text-wrap:nowrap] [word-break:keep-all] outline-none transition-[background-color,border-color,color,transform] duration-150 hover:border-line-strong hover:bg-raised active:scale-[0.98] enabled:active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none sm:flex"
            >
              <Palette size={16} strokeWidth={1.5} aria-hidden="true" className="shrink-0" />
              <span className="hidden min-w-max whitespace-nowrap md:inline-block">{keepInlineText(siteNavigationText(create.label, locale))}</span>
            </Link>}

            <div className="site-header__notifications">{notificationsSlot}</div>

            {authMenuSlot}

            {/* 배경 음악이 실제로 재생 중일 때만 보인다(표시 조건: mobile-first-shell.css의 [data-site-ost-enabled]). */}
            <span data-site-menu-music-enabled="true" role="img" aria-label={bi("배경 음악 재생 중", "Background music playing")} title={bi("배경 음악 재생 중", "Background music playing")} className="shrink-0 items-center justify-center px-1 text-fg-3">
              <Music2 size={16} strokeWidth={1.75} aria-hidden="true" />
            </span>

            <button
              ref={triggerRef}
              type="button"
              onClick={(event) => { if (menuOpen) closeMenu(); else openMenu(event.currentTarget); }}
              aria-haspopup="dialog" data-site-mobile-menu-trigger="true" data-site-menu-entry="available"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? menuId : undefined}
              className="flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-2 rounded-[var(--site-control-radius)] border border-line bg-card/85 px-3 text-sm font-semibold text-fg-2 outline-none transition-[border-color,background-color,color,transform] hover:border-accent/45 hover:bg-raised hover:text-fg focus-visible:border-accent/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.97] motion-reduce:transition-none motion-reduce:transform-none sm:h-11 sm:min-h-11 sm:min-w-11"
            >
              {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
              <span className="sr-only min-[1180px]:not-sr-only">
                <span className="block">{t("nav.allMenu")}{menuOpen && <span className="sr-only"> {t("common.close")}</span>}</span>
              </span>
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
