import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { ArrowRight, Info, LayoutGrid, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";
import { useLocation } from "react-router-dom";

import {
  SITE_UTILITY_NAVIGATION,
  siteNavigationContextForPath,
  siteNavigationGroupForPath,
  siteNavigationLocale,
  siteNavigationText,
} from "./site-navigation";
import { SiteMenuDestinations } from "./SiteMenuDestinations";
import { ToonStudioMark } from "./toonstudio-mark";
import { SiteMenuUtilities } from "./SiteMenuUtilities";
import { useSiteMenuAudioHandoff } from "./use-site-menu-audio-handoff";
import { siteMobilePurposeHref, type SiteMobilePurposeHref } from "./site-mobile-purpose";
import {
  SITE_MOBILE_BOTTOM_TABS,
  siteMobileBottomTabIdForPath,
  siteTabInputIsKeyboard,
  useSiteTabInputModality,
} from "./site-header-mobile-tabs";
import { requestSiteBetaNotice } from "./site-header-beta-notice-store";
import { ToonStudioWordmark } from "./toonstudio-brand";
import { resolvePageRoleJourney } from "./workspace/page-role-journey-map";

import Link from "@/shared/navigation/router-link";
import { cx } from "@/shared/lib/cx";
import { useI18n, useT } from "@/shared/lib/i18n";

import "./site-menu.css";
import "./site-menu-progressive.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("site-header-mobile-nav", ko, en);

/** 모바일 탭은 짧은 행동 이름을 쓰고, 실제 목적지와 접근 정책은 정본 지도를 유지한다. */

/** 하단 탭 줄(공개 셸·작업공간 셸). 여기서 연 더보기 판은 아래에서 올라온다. */
const BOTTOM_BAR_SELECTOR = ".site-bottom-tabs, [data-workspace-mobile-tabs]";
/** 닫힘 움직임 길이. 이 동안 판은 눌리지 않고 접근성 트리에서도 빠진다. */
const MENU_EXIT_MS = 220;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface MobileHeaderNavigationProps {
  menuOpen: boolean;
  menuId: string;
  panelRef: RefObject<HTMLDivElement | null>;
  closeMenu: () => void;
  closeForUtility?: () => void;
  onOpenMenu?: (trigger: HTMLButtonElement) => void;
  isActive: (href: string, exact?: boolean) => boolean;
  isPurposeActive?: (href: string, exact?: boolean) => boolean;
  currentPurposeHref?: SiteMobilePurposeHref | null;
  hideBottomTabs?: boolean;
  /** Responsive gate: the bottom tab bar renders only on the mobile viewport,
   * even if the CSS `md:hidden` rule were ever lost in a build. */
  isMobileViewport?: boolean;
}

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "summary",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

interface BackgroundAttributeSnapshot {
  element: HTMLElement;
  ariaHidden: string | null;
  inert: string | null;
}

function focusableElements(dialog: HTMLElement): HTMLElement[] {
  return [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)].filter(
    (element) =>
      element.tabIndex >= 0 &&
      !element.hidden &&
      !element.closest("[hidden], [inert], [aria-hidden='true']") &&
      ![...dialog.querySelectorAll<HTMLDetailsElement>("details:not([open])")].some(
        (details) => details.contains(element) && !details.querySelector(":scope > summary")?.contains(element),
      )
  );
}

/** Isolate every DOM branch outside the menu while retaining the pointer-only scrim. */
function isolateMenuBranch(overlay: HTMLElement): () => void {
  const snapshots: BackgroundAttributeSnapshot[] = [];
  let branch: HTMLElement | null = overlay;

  while (branch?.parentElement) {
    const parent: HTMLElement = branch.parentElement;
    for (const sibling of [...parent.children]) {
      if (!(sibling instanceof HTMLElement) || sibling === branch) continue;
      snapshots.push({
        element: sibling,
        ariaHidden: sibling.getAttribute("aria-hidden"),
        inert: sibling.getAttribute("inert"),
      });
      sibling.setAttribute("aria-hidden", "true");
      sibling.setAttribute("inert", "");
    }
    branch = parent;
    if (parent === overlay.ownerDocument.body) break;
  }

  return () => {
    for (const snapshot of snapshots) {
      if (snapshot.element.getAttribute("aria-hidden") === "true") {
        if (snapshot.ariaHidden === null)
          snapshot.element.removeAttribute("aria-hidden");
        else snapshot.element.setAttribute("aria-hidden", snapshot.ariaHidden);
      }
      if (snapshot.element.getAttribute("inert") === "") {
        if (snapshot.inert === null) snapshot.element.removeAttribute("inert");
        else snapshot.element.setAttribute("inert", snapshot.inert);
      }
    }
  };
}

/** Render context-aware mobile tabs and the accessible full-navigation dialog. */
export function MobileHeaderNavigation({
  menuOpen,
  menuId,
  panelRef,
  closeMenu,
  closeForUtility,
  onOpenMenu,
  isActive,
  currentPurposeHref,
  hideBottomTabs = false,
  isMobileViewport = true,
}: MobileHeaderNavigationProps) {
  useBilingualI18nRevision();
  const { pathname, key: locationKey } = useLocation();
  const previousLocationKey = useRef(locationKey);
  const openMusic = useSiteMenuAudioHandoff(menuOpen, locationKey, closeForUtility ?? closeMenu);
  const language = useI18n((state) => state.lang);
  const locale = siteNavigationLocale(language);
  const t = useT();
  const overlayRef = useRef<HTMLDivElement>(null);
  /** 마지막으로 누른 곳. 판을 연 단추와 방향(아래 탭 / 머리)을 정한다. */
  const lastPressRef = useRef<{ readonly fromBottom: boolean; readonly opener: HTMLElement | null }>({ fromBottom: false, opener: null });
  const openerRef = useRef<HTMLElement | null>(null);
  // 처음부터 열린 채로 그려지는 경우(지연 불러오기 직후)도 '열림'으로 보고 방향·움직임을 정한다.
  const wasOpenRef = useRef(false);
  const [closing, setClosing] = useState(false);
  useSiteTabInputModality();
  const navigationContext = siteNavigationContextForPath(pathname);
  /** 지도는 하나다. 현재 경로가 속한 여정 구간만 강조 표시한다. */
  const currentGroupId = siteNavigationGroupForPath(pathname)?.id ?? null;
  const currentRole = resolvePageRoleJourney(pathname);
  // 두 셸(공개·작업공간)이 같은 네 칸과 같은 현재 칸 판정을 쓴다(site-header-mobile-tabs.ts).
  const mobileTabs = SITE_MOBILE_BOTTOM_TABS;
  const resolvedPurposeHref = currentPurposeHref === undefined ? siteMobilePurposeHref(pathname) : currentPurposeHref;
  const activeTabId = siteMobileBottomTabIdForPath(pathname, resolvedPurposeHref);
  const activeTabIndex = mobileTabs.findIndex((item) => item.id === activeTabId);
  /** The bottom tab bar is a mobile-only surface: never render it on desktop,
   * even if the CSS media query hiding it were lost. Tabs keep the canonical
   * destinations from the navigation model (no legacy /new or /more aliases). */
  const showBottomTabs = isMobileViewport && !hideBottomTabs;
  const menuDescription = bi("만들고, 찾고, 이어 가는 곳", "Create, explore, and keep going");

  useEffect(() => {
    const committed = previousLocationKey.current !== locationKey;
    previousLocationKey.current = locationKey;
    // RouterLink와 이동 취소 가드가 먼저 처리되도록, 실제 이동이 반영된 뒤에만 닫는다.
    // 동일 경로 이동도 새 key를 만들지만, 취소·수정키·새 탭은 현재 메뉴를 유지한다.
    if (committed && menuOpen) closeMenu();
  }, [locationKey, menuOpen, closeMenu]);

  useEffect(() => {
    const remember = (event: Event) => {
      const target = event.target instanceof Element ? event.target : null;
      lastPressRef.current = {
        fromBottom: target?.closest(BOTTOM_BAR_SELECTOR) != null,
        opener: target?.closest<HTMLElement>("button, a") ?? null,
      };
    };
    document.addEventListener("pointerdown", remember, true);
    document.addEventListener("keydown", remember, true);
    return () => {
      document.removeEventListener("pointerdown", remember, true);
      document.removeEventListener("keydown", remember, true);
    };
  }, []);

  // 판의 방향과 움직임은 그리기 전에 정한다. 닫힐 때는 포인터로 닫은 경우만 220ms 동안 판을 남겨 내려보낸다.
  useLayoutEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = menuOpen;
    const overlay = overlayRef.current;
    if (menuOpen && !wasOpen && overlay) {
      openerRef.current = lastPressRef.current.opener;
      overlay.dataset.menuOrigin = lastPressRef.current.fromBottom ? "bottom" : "top";
      overlay.dataset.menuMotion = siteTabInputIsKeyboard() || prefersReducedMotion() ? "instant" : "animated";
      return undefined;
    }
    if (menuOpen || !wasOpen || siteTabInputIsKeyboard() || prefersReducedMotion()) return undefined;
    setClosing(true);
    const timer = window.setTimeout(() => setClosing(false), MENU_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const dialog = panelRef.current;
    const overlay = overlayRef.current;
    if (!dialog || !overlay) return;

    const ownerDocument = overlay.ownerDocument;
    const previousBodyOverflow = ownerDocument.body.style.overflow;
    const previousRootOverflow = ownerDocument.documentElement.style.overflow;
    ownerDocument.body.style.overflow = "hidden";
    ownerDocument.documentElement.style.overflow = "hidden";
    const restoreBackground = isolateMenuBranch(overlay);

    const focusFirst = () => {
      const requested = dialog.querySelector<HTMLElement>("[data-autofocus]");
      const target = requested ?? focusableElements(dialog)[0] ?? dialog;
      target.focus({ preventScroll: true });
    };
    const focusId = window.requestAnimationFrame(focusFirst);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeMenu();
        return;
      }
      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey)
        return;

      const focusable = focusableElements(dialog);
      if (focusable.length === 0) {
        event.preventDefault();
        dialog.focus({ preventScroll: true });
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const active = ownerDocument.activeElement;
      if (event.shiftKey && (active === first || !dialog.contains(active))) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (
        !event.shiftKey &&
        (active === last || !dialog.contains(active))
      ) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (dialog.contains(event.target as Node)) return;
      focusFirst();
    };

    ownerDocument.addEventListener("keydown", onKeyDown, true);
    ownerDocument.addEventListener("focusin", onFocusIn, true);
    return () => {
      window.cancelAnimationFrame(focusId);
      ownerDocument.removeEventListener("keydown", onKeyDown, true);
      ownerDocument.removeEventListener("focusin", onFocusIn, true);
      ownerDocument.body.style.overflow = previousBodyOverflow;
      ownerDocument.documentElement.style.overflow = previousRootOverflow;
      restoreBackground();
    };
  }, [closeMenu, menuOpen, panelRef]);

  return (
    <>
      <span hidden data-site-mobile-utilities="available" />
      {(menuOpen || closing) && (
        <div
          ref={overlayRef}
          data-site-menu-overlay="true"
          data-menu-state={menuOpen ? "open" : "closing"}
          aria-hidden={menuOpen ? undefined : true}
          inert={!menuOpen}
          className="fixed inset-0 z-[110]"
        >
          <div
            aria-hidden="true"
            data-mobile-menu-backdrop="true"
            onPointerDown={menuOpen ? closeMenu : undefined}
            className="absolute inset-0 bg-canvas/75"
          />
          <div
            ref={panelRef}
            id={menuId}
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.allMenu")}
            tabIndex={-1}
            data-site-product={navigationContext}
            data-site-menu-panel="true"
            data-journey-stage={currentRole.stageNumber}
            data-accent-tone={currentRole.accentTone}
            className="absolute inset-x-0 top-0 z-[110] max-h-[100dvh] overflow-y-auto overscroll-contain border-b border-line-strong bg-canvas shadow-[var(--elevation-2)]"
          >
            <div className="sticky top-0 z-10 border-b border-line bg-canvas">
              <div className="mx-auto flex min-h-[4.5rem] max-w-[1320px] items-center justify-between gap-4 px-4 sm:px-6">
                <div className="flex min-w-0 items-center gap-3">
                  <ToonStudioMark className="size-10 rounded-[0.85rem]" />
                  <div className="min-w-0">
                    <span className="block truncate font-display text-sm font-semibold text-fg"><ToonStudioWordmark /></span>
                    <span className="mt-0.5 block truncate text-xs text-fg-3 [word-break:keep-all]">
                      {menuDescription}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  data-autofocus
                  onClick={closeMenu}
                  aria-label={`${t("nav.allMenu")} ${t("common.close")}`}
                  className="grid size-11 shrink-0 place-items-center rounded-[0.9rem] border border-line bg-card text-fg-2 shadow-sm outline-none transition-[border-color,background-color,color,transform] hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:border-accent/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.97] motion-reduce:transition-none motion-reduce:transform-none"
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            </div>

            <nav aria-label={bi("전체 서비스 메뉴", "All service navigation")} className="site-menu-navigation">
              <SiteMenuDestinations locale={locale} currentGroupId={currentGroupId}
                currentPathname={pathname} isActive={isActive} menuId={menuId}
                reservedDestinationHrefs={["/sitemap/all", ...SITE_UTILITY_NAVIGATION.map((item) => item.href)]} />

              <Link href="/sitemap/all" aria-current={isActive("/sitemap/all", true) ? "page" : undefined} className="site-menu-directory">
                <LayoutGrid size={18} aria-hidden="true" />
                <span>{bi("전체 기능", "All tools")}</span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>

              <SiteMenuUtilities onOpenMusic={openMusic} settingsActive={isActive("/settings")} />
              <div className="site-menu-utility-links mt-4 grid gap-2 border-t border-line pt-4">
                {/* 베타 안내는 사라지면 안 되는 정보다. BETA 칩이 없는 작업공간 머리에서도 여기서 다시 연다. */}
                <button
                  type="button"
                  data-site-menu-beta-notice="true"
                  onClick={() => {
                    const opener = openerRef.current;
                    (closeForUtility ?? closeMenu)();
                    requestSiteBetaNotice(opener, { instant: siteTabInputIsKeyboard() });
                  }}
                  className="group flex min-h-12 items-center gap-3 rounded-xl border border-line bg-card/70 px-3 py-2.5 text-left text-sm font-semibold text-fg-2 outline-none transition-colors [word-break:keep-all] hover:border-line-strong hover:bg-raised hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none"
                >
                  <Info size={17} aria-hidden="true" className="text-fg-3 group-hover:text-fg-2" />
                  <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{bi("베타 안내", "Beta notice")}</span>
                </button>
                {SITE_UTILITY_NAVIGATION.filter((item) => item.id !== "settings").map((item) => {
                  const active = isActive(item.href, item.exact);
                  const Icon = item.icon;
                  const label = siteNavigationText(item.label, locale);
                  const itemRole = resolvePageRoleJourney(item.href);
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      aria-label={label}
                      aria-current={active ? "page" : undefined}
                      data-journey-stage={itemRole.stageNumber}
                      data-accent-tone={itemRole.accentTone}
                      className={cx(
                        "group flex min-h-12 items-center gap-3 rounded-xl border px-3 py-2.5 text-sm font-semibold outline-none transition-colors [word-break:keep-all] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
                        active
                          ? "border-accent bg-raised text-fg"
                          : "border-line bg-card/70 text-fg-2 hover:border-line-strong hover:bg-raised hover:text-fg"
                      )}
                    >
                      <Icon
                        size={17}
                        className={
                          active
                            ? "text-accent"
                            : "text-fg-3 group-hover:text-fg-2"
                        }
                      />
                      <span className="min-w-0 break-keep [overflow-wrap:anywhere]">{label}</span>
                      <span aria-hidden="true" className="ml-auto text-xs text-fg-3">↗</span>
                    </Link>
                  );
                })}
              </div>
            </nav>
          </div>
        </div>
      )}

      {showBottomTabs && (
        <nav
          aria-label={t("nav.quickAccess")}
          hidden={menuOpen}
          data-site-product={navigationContext}
          data-journey-stage={currentRole.stageNumber}
          className="site-bottom-tabs fixed inset-x-0 bottom-0 z-50 border-t border-line bg-panel min-[1180px]:hidden"
        >
          <div
            className="site-bottom-tabs__grid relative mx-auto grid max-w-md grid-cols-[repeat(4,minmax(0,1fr))] px-1 md:max-w-2xl md:px-4"
            style={{ "--tab-count": mobileTabs.length, "--tab-index": Math.max(0, activeTabIndex) } as CSSProperties}
          >
            {/* 현재 탭을 가리키는 잉크 선 하나. 탭이 바뀌면 transform으로만 그 자리로 미끄러진다. */}
            <span aria-hidden="true" className="site-bottom-tabs__ink" data-visible={activeTabIndex >= 0 ? "true" : undefined} />
            {mobileTabs.map((item, index) => {
              const active = index === activeTabIndex;
              const Icon = item.icon;
              const label = item.id === "home" ? bi("홈", "Home")
                : item.id === "make" ? bi("만들기", "Create")
                  : item.id === "all-menu" ? bi("더보기", "More")
                    : siteNavigationText(item.label, locale);
              const tabRole = resolvePageRoleJourney(item.href);
              const className = cx(
                "site-bottom-tabs__link relative flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 overflow-hidden px-0.5 py-2 text-xs font-medium break-keep outline-none transition-[color,transform] duration-150 active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:active:scale-100",
                active ? "font-semibold text-accent" : "text-fg-2 hover:text-fg"
              );
              const content = <>
                <span className="site-bottom-tabs__icon relative grid size-8 shrink-0 place-items-center">
                  <Icon size={20} strokeWidth={active ? 2 : 1.75} aria-hidden="true" />
                </span>
                <span className="min-w-0 max-w-full truncate text-xs leading-tight">{label}</span>
              </>;
              return item.id === "all-menu" && onOpenMenu ? <button
                key={item.id} type="button" className={className} aria-label={label}
                data-mobile-tab={item.id} data-accent-tone={tabRole.accentTone}
                aria-current={active ? "true" : undefined}
                aria-haspopup="dialog" aria-expanded={menuOpen} aria-controls={menuId}
                onClick={(event) => onOpenMenu(event.currentTarget)}
              >{content}</button> : <Link
                key={item.id} href={item.href} className={className} aria-label={label}
                aria-current={active ? "page" : undefined}
                data-mobile-tab={item.id} data-journey-stage={tabRole.stageNumber} data-accent-tone={tabRole.accentTone}
              >{content}</Link>;
            })}
          </div>
        </nav>
      )}
    </>
  );
}
