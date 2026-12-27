import {
  translateBilingualValueForActiveLocale,
  useBilingualI18nRevision,
} from "@/shared/lib/i18n-bilingual-copy";
import { ChevronDown, Info, LayoutGrid, LifeBuoy, X } from "lucide-react";
import { startTransition, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { useLocation } from "react-router-dom";

import {
  siteNavigationContextForPath,
  siteNavigationGroupForPath,
  siteNavigationLocale,
  siteNavigationText,
} from "./site-navigation";
import { SpectrumNavIcon } from "./icons/SpectrumNavIcon";
import { resolveSpectrumNavDomain, type SpectrumNavDomain } from "./icons/spectrum-nav-domain";
import { LoadErrorLine } from "./feedback/load-error-line";
import { loadChunkWithReloadRecovery } from "@/shared/lib/chunk-load-recovery";
import { usePaletteImeGuard } from "@/shared/lib/palette-ime-guard";
import { SiteMenuInstallShortcut, SiteMenuUtilities } from "./SiteMenuUtilities";
import { useSiteMenuAudioHandoff } from "./use-site-menu-audio-handoff";
import { siteMobilePurposeHref, type SiteMobilePurposeHref } from "./site-mobile-purpose";
import {
  CREATION_JOURNEY_EXPLORE_MORE_LINKS,
  CREATION_JOURNEY_GROUPS,
  resolveCreationJourneyGroupIdForPath,
} from "./creation-journey-groups";
import {
  SITE_MOBILE_BOTTOM_TABS,
  type SiteMobileBottomTabId,
  siteMobileBottomTabIdForPath,
  siteMobileTabJourneyGroupId,
  siteTabInputIsKeyboard,
  useSiteTabInputModality,
} from "./site-header-mobile-tabs";
import { requestSiteBetaNotice } from "./site-header-beta-notice-store";
import { resolvePageRoleJourney } from "./workspace/page-role-journey-map";
import { useMobilePanelSwipe } from "./mobile-panel/use-mobile-panel-swipe";

import Link from "@/shared/navigation/router-link";
import { cx } from "@/shared/lib/cx";
import { useI18n, useT } from "@/shared/lib/i18n";

import "./site-menu.css";
import "./site-menu-progressive.css";

const bi = <TKo, TEn>(ko: TKo, en: TEn): TKo =>
  translateBilingualValueForActiveLocale("site-header-mobile-nav", ko, en);

/** 모바일 탭은 짧은 행동 이름을 쓰고, 실제 목적지와 접근 정책은 정본 지도를 유지한다. */

/** 하단 탭 줄(공개 셸·작업공간 셸). 여기서 연 메뉴 판은 아래에서 올라온다. */
/** 아래 탭 재누름: 창과 작업공간 본문 칸을 함께 맨 위로 올린다. 움직임 줄이기 설정이면 바로 올린다. */
function scrollCurrentPageToTop(): void {
  if (typeof window === "undefined") return;
  const behavior: ScrollBehavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  window.scrollTo({ top: 0, behavior });
  document.querySelectorAll<HTMLElement>(".workspace-task-content").forEach((element) => element.scrollTo({ top: 0, behavior }));
}

/** 전역 하단 탭에서는 아이콘의 실루엣과 안료가 함께 다섯 목적지를 구별한다. */
const TAB_ICON_PIGMENT: Readonly<Partial<Record<string, SpectrumNavDomain>>> = {
  home: "draw", make: "character", studio: "3d", production: "market", "all-menu": "collab",
} satisfies Record<SiteMobileBottomTabId, SpectrumNavDomain>;

const BOTTOM_BAR_SELECTOR = ".site-bottom-tabs, [data-workspace-mobile-tabs]";
/** 닫힘 움직임 길이. 이 동안 판은 눌리지 않고 접근성 트리에서도 빠진다. */
const MENU_EXIT_MS = 220;
type MenuDestinationsComponent = typeof import("./SiteMenuDestinations").SiteMenuDestinations;

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

interface MobileHeaderNavigationProps {
  menuOpen: boolean;
  menuId: string;
  panelRef: RefObject<HTMLDivElement | null>;
  closeMenu: () => void;
  closeForUtility?: () => void;
  /** 이동이 확정된 다음에만 호출한다. 새 화면과 여는 버튼 사이의 초점 정책은 각 셸이 맡는다. */
  closeAfterNavigation?: () => void;
  onOpenMenu?: (trigger: HTMLButtonElement) => void;
  isActive: (href: string, exact?: boolean) => boolean;
  isPurposeActive?: (href: string, exact?: boolean) => boolean;
  currentPurposeHref?: SiteMobilePurposeHref | null;
  hideBottomTabs?: boolean;
  /** Responsive gate: the bottom tab bar renders only on the mobile viewport,
   * even if the CSS `md:hidden` rule were ever lost in a build. */
  isMobileViewport?: boolean;
  /** 작업공간 머리의 ⋯가 하던 일 한 묶음. 메뉴 맨 위에 온다. 베타 안내도 이 안에 있어 아래 줄에는 다시 두지 않는다. */
  workspaceTools?: ReactNode;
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

/** 묶음 안쪽을 보고 있을 때만 있는 뒤로 단추. */
function openGroupBackButton(dialog: HTMLElement): HTMLButtonElement | null {
  return dialog.querySelector<HTMLButtonElement>("[data-menu-group]:not([hidden]) [data-site-menu-back]");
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
  closeAfterNavigation,
  onOpenMenu,
  isActive,
  currentPurposeHref,
  hideBottomTabs = false,
  isMobileViewport = true,
  workspaceTools,
}: MobileHeaderNavigationProps) {
  useBilingualI18nRevision();
  const { pathname, key: locationKey } = useLocation();
  const previousLocationKey = useRef(locationKey);
  const openMusic = useSiteMenuAudioHandoff(menuOpen, locationKey, closeForUtility ?? closeMenu);
  const language = useI18n((state) => state.lang);
  const locale = siteNavigationLocale(language);
  const t = useT();
  const overlayRef = useRef<HTMLDivElement>(null);
  const ime = usePaletteImeGuard(menuOpen);
  /** 마지막으로 누른 곳. 판을 연 단추와 방향(아래 탭 / 머리)을 정한다. */
  const lastPressRef = useRef<{ readonly fromBottom: boolean; readonly opener: HTMLElement | null }>({ fromBottom: false, opener: null });
  const openerRef = useRef<HTMLElement | null>(null);
  // 처음부터 열린 채로 그려지는 경우(지연 불러오기 직후)도 '열림'으로 보고 방향·움직임을 정한다.
  const wasOpenRef = useRef(false);
  const [closing, setClosing] = useState(false);
  const [SiteMenuDestinations, setMenuDestinations] = useState<MenuDestinationsComponent | null>(null);
  const [menuLoadFailed, setMenuLoadFailed] = useState(false);
  const [menuLoadAttempt, setMenuLoadAttempt] = useState(0);
  /** 아래 탭에서 연 경우만 하단 시트다. 이때만 아래로 밀어 닫는 표준 제스처를 켠다. */
  const [menuFromBottom, setMenuFromBottom] = useState(false);
  const menuSwipe = useMobilePanelSwipe({
    snap: "full",
    dismissOnly: true,
    disabled: !menuOpen || !menuFromBottom,
    onDismiss: closeMenu,
  });
  const pendingMenuSearch = useRef(false);
  useSiteTabInputModality();
  const navigationContext = siteNavigationContextForPath(pathname);
  /** 지도는 하나다. 현재 경로가 속한 여정 구간만 강조 표시한다. */
  const currentGroupId = siteNavigationGroupForPath(pathname)?.id ?? null;
  const activeJourneyGroupId = resolveCreationJourneyGroupIdForPath(pathname);
  const currentRole = resolvePageRoleJourney(pathname);
  // 두 셸(공개·작업공간)이 같은 다섯 칸과 같은 현재 칸 판정을 쓴다(site-header-mobile-tabs.ts).
  const mobileTabs = SITE_MOBILE_BOTTOM_TABS;
  const resolvedPurposeHref = currentPurposeHref === undefined ? siteMobilePurposeHref(pathname) : currentPurposeHref;
  const routeTabId = siteMobileBottomTabIdForPath(pathname, resolvedPurposeHref);
  // 누르는 순간 표시가 옮겨 간다(화면 바뀜을 기다리지 않는다). 경로가 바뀌면 경로 판정으로 돌아간다.
  const [pressedTab, setPressedTab] = useState<{ readonly id: string; readonly from: string } | null>(null);
  const activeTabId = pressedTab && pressedTab.from === pathname ? pressedTab.id : routeTabId;
  const activeTabIndex = mobileTabs.findIndex((item) => item.id === activeTabId);
  /** The bottom tab bar is a mobile-only surface: never render it on desktop,
   * even if the CSS media query hiding it were lost. Tabs keep the canonical
   * destinations from the navigation model (no legacy /new or /more aliases). */
  const showBottomTabs = isMobileViewport && !hideBottomTabs;

  // 하단 탭만 표시할 때는 전체 메뉴의 검색·목적지 목록을 내려받지 않는다.
  useEffect(() => {
    if (!menuOpen || SiteMenuDestinations) return;
    let active = true;
    setMenuLoadFailed(false);
    void loadChunkWithReloadRecovery(
      () => import("./SiteMenuDestinations"), "site-menu-destinations",
    ).then(
      (module) => {
        if (!active) return;
        const panel = panelRef.current;
        const focused = panel?.ownerDocument.activeElement;
        if (focused && panel?.querySelector("[data-site-menu-loading]")?.contains(focused)) {
          // 준비 중 링크를 교체해도 초점이 body로 빠지지 않도록 유지되는 컨트롤로 옮긴다.
          panel.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
        }
        setMenuDestinations(() => module.SiteMenuDestinations);
      },
      () => { if (active) setMenuLoadFailed(true); },
    );
    return () => { active = false; };
  }, [menuOpen, SiteMenuDestinations, menuLoadAttempt, panelRef]);

  useLayoutEffect(() => {
    if (!menuOpen) { pendingMenuSearch.current = false; return; }
    if (!SiteMenuDestinations || !pendingMenuSearch.current) return;
    const input = panelRef.current?.querySelector<HTMLInputElement>('input[type="search"]');
    if (input) {
      pendingMenuSearch.current = false;
      input.focus({ preventScroll: true });
      input.select();
    }
  }, [SiteMenuDestinations, menuOpen, panelRef]);

  useEffect(() => {
    const committed = previousLocationKey.current !== locationKey;
    previousLocationKey.current = locationKey;
    // RouterLink와 이동 취소 가드가 먼저 처리되도록, 실제 이동이 반영된 뒤에만 닫는다.
    // 동일 경로 이동도 새 key를 만들지만, 취소·수정키·새 탭은 현재 메뉴를 유지한다.
    if (committed && menuOpen) (closeAfterNavigation ?? closeForUtility ?? closeMenu)();
  }, [locationKey, menuOpen, closeAfterNavigation, closeForUtility, closeMenu]);

  useEffect(() => {
    const remember = (event: Event) => {
      if (event.type === "pointerdown") pendingMenuSearch.current = false;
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
      setClosing(false);
      openerRef.current = lastPressRef.current.opener;
      overlay.dataset.menuOrigin = lastPressRef.current.fromBottom ? "bottom" : "top";
      setMenuFromBottom(lastPressRef.current.fromBottom);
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
    const focusId = window.requestAnimationFrame(() => {
      // 준비 중 요청한 검색 초점이나 사용자가 고른 메뉴 컨트롤을 뒤늦게 덮어쓰지 않는다.
      if (!dialog.contains(ownerDocument.activeElement)) focusFirst();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (ime.shouldIgnoreKeyDown(event) || event.defaultPrevented) return;
      // 검색창 두 개가 서로 초점을 빼앗지 않게 열린 메뉴의 검색을 먼저 사용한다.
      const commandSearch = (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey
        && event.key.toLowerCase() === "k";
      const plainSearch = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey
        && (event.key === "F1" || (event.key === "/" && !(event.target instanceof HTMLInputElement)));
      if (commandSearch || plainSearch) {
        // 본문이 아직 없어도 전역 검색창이 겹쳐 열리지 않게 메뉴가 요청을 소유한다.
        event.preventDefault();
        event.stopPropagation();
        const input = dialog.querySelector<HTMLInputElement>('input[type="search"]');
        pendingMenuSearch.current = input === null;
        const back = openGroupBackButton(dialog);
        if (input && back) {
          // 묶음 안에서는 찾기 칸이 잠겨 있다. 첫 화면으로 돌아온 다음 프레임에 초점을 준다.
          back.click();
          window.requestAnimationFrame(() => { input.focus(); input.select(); });
        } else if (input) {
          input.focus();
          input.select();
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        const back = openGroupBackButton(dialog);
        if (back) back.click();
        else closeMenu();
        return;
      }
      if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey)
        return;
      pendingMenuSearch.current = false;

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
  }, [closeMenu, ime, menuOpen, panelRef]);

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
            data-journey-group={activeJourneyGroupId ?? undefined}
            data-accent-tone={currentRole.accentTone}
            className="absolute inset-x-0 z-[110] max-h-[100dvh] overflow-y-auto overscroll-contain"
            style={menuSwipe.dragging && menuSwipe.dragOffset > 0
              ? { transform: `translateY(${menuSwipe.dragOffset}px)` }
              : undefined}
          >
            <div {...menuSwipe.handlers} className="touch-none">
              <span className="site-menu-sheet-grip" aria-hidden="true" />
              <div className="site-menu-masthead">
              <strong>{t("nav.allMenu")}</strong>
              <Link href="/help" className="site-menu-masthead__help" aria-current={pathname === "/help" ? "page" : undefined}>
                <LifeBuoy size={20} aria-hidden="true" />
                <span>{bi("도움말", "Help")}</span>
              </Link>
              <button
                type="button"
                data-autofocus
                onClick={closeMenu}
                aria-label={`${t("nav.allMenu")} ${t("common.close")}`}
              >
                <X size={22} aria-hidden="true" />
              </button>
              </div>
            </div>
            <nav aria-label={bi("전체 서비스 메뉴", "All service navigation")} className="site-menu-navigation">
              {SiteMenuDestinations ? <>
                <section
                  aria-label={bi("창작 여정 3그룹", "Three creative journeys")}
                  data-creation-journey-groups="true"
                  className="mb-3 grid grid-cols-3 gap-2 border-b border-line pb-2.5"
                >
                  {CREATION_JOURNEY_GROUPS.map((group) => {
                    const active = activeJourneyGroupId === group.id;
                    return (
                      <div
                        key={group.id}
                        data-journey-group={group.id}
                        data-active={active ? "true" : undefined}
                        className={cx(
                          "min-w-0 border-b-2 pb-1 [word-break:keep-all]",
                          active ? "border-accent text-fg" : "border-transparent text-fg-2",
                        )}
                      >
                        <p className="text-xs font-semibold leading-tight">{bi(group.koLabel, group.enLabel)}</p>
                        <p className="mt-0.5 text-xs leading-tight text-fg-2">{bi(group.koSummary, group.enSummary)}</p>
                      </div>
                    );
                  })}
                </section>
                <details
                  data-site-menu-explore-more="true"
                  className="group mb-3 border-b border-line pb-2"
                >
                  <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 px-1 text-sm font-semibold text-fg [word-break:keep-all] [&::-webkit-details-marker]:hidden hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                    <span>{bi("더 둘러보기", "Explore more")}</span>
                    <ChevronDown
                      size={16}
                      strokeWidth={1.8}
                      aria-hidden="true"
                      className="shrink-0 text-fg-2 transition-[transform] duration-150 group-open:rotate-180 motion-reduce:transition-none"
                    />
                  </summary>
                  <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {CREATION_JOURNEY_GROUPS.map((group) => {
                      const items = CREATION_JOURNEY_EXPLORE_MORE_LINKS.filter((entry) => entry.groupId === group.id);
                      return (
                        <div key={group.id} data-explore-journey-group={group.id} className="min-w-0 space-y-1">
                          <p className="px-1 text-xs font-semibold text-fg-2 [word-break:keep-all]">
                            {bi(group.koLabel, group.enLabel)}
                          </p>
                          <ul className="space-y-0.5">
                            {items.map((entry) => (
                              <li key={entry.href}>
                                <Link
                                  href={entry.href}
                                  aria-current={isActive(entry.href, true) ? "page" : undefined}
                                  className="flex min-h-11 items-center rounded-md px-1 text-sm text-fg [word-break:keep-all] hover:bg-raised hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                                >
                                  {bi(entry.koLabel, entry.enLabel)}
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                </details>
                <SiteMenuDestinations locale={locale} currentGroupId={currentGroupId}
                currentPathname={pathname} isActive={isActive} menuId={menuId}
                reservedDestinationHrefs={["/sitemap/all", "/settings", "/help"]}
                lead={workspaceTools} personalEnd={<SiteMenuInstallShortcut onLeave={closeMenu} />}>
                <Link href="/sitemap/all" aria-current={isActive("/sitemap/all", true) ? "page" : undefined} className="site-menu-dock__item">
                  <LayoutGrid size={22} strokeWidth={1.8} aria-hidden="true" />
                  <span>{bi("전체 기능", "All tools")}</span>
                </Link>

                <SiteMenuUtilities onOpenMusic={openMusic} settingsActive={isActive("/settings")}>
                  {/* 베타 안내는 사라지면 안 되는 정보다. 머리의 BETA는 표시일 뿐이라 여기서 다시 연다. */}
                  {workspaceTools ? null : <button
                    type="button"
                    data-site-menu-beta-notice="true"
                    onClick={() => {
                      // 넓은 화면에서는 이 판이 첫 누름 뒤에 내려와 누른 단추를 보지 못한다. 그때는 머리의 메뉴 단추로 돌아간다.
                      const opener = openerRef.current ?? document.querySelector<HTMLElement>('[data-site-menu-entry="available"]');
                      (closeForUtility ?? closeMenu)();
                      requestSiteBetaNotice(opener, { instant: siteTabInputIsKeyboard() });
                    }}
                    className="site-menu-dock__item"
                  >
                    <Info size={22} strokeWidth={1.8} aria-hidden="true" />
                    <span>{bi("베타 안내", "Beta notice")}</span>
                  </button>}
                </SiteMenuUtilities>
              </SiteMenuDestinations>
              </> : <div data-site-menu-loading className="space-y-3 p-4">
                {menuLoadFailed
                  ? <LoadErrorLine title={bi("메뉴를 불러오지 못했어요.", "Couldn't load the menu.")} onRetry={() => {
                    // 재시도 버튼을 지우기 전에 유지되는 닫기 버튼으로 초점을 옮긴다.
                    panelRef.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus({ preventScroll: true });
                    setMenuLoadAttempt((attempt) => attempt + 1);
                  }} />
                  : <p role="status" className="text-sm text-fg-2 [word-break:keep-all]">{bi("메뉴를 불러오는 중", "Loading the menu")}</p>}
                <div className="flex flex-wrap gap-3">
                  <Link href="/sitemap/all" className="site-menu-link">
                    {bi("전체 기능", "All tools")}
                  </Link>
                </div>
              </div>}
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
          className="site-bottom-tabs fixed inset-x-0 bottom-0 z-50 border-t border-line bg-panel min-[1024px]:hidden"
        >
          <div
            className="site-bottom-tabs__grid relative mx-auto grid max-w-md grid-cols-[repeat(5,minmax(0,1fr))] px-1 md:max-w-2xl md:px-4"
            style={{ "--tab-count": mobileTabs.length, "--tab-index": Math.max(0, activeTabIndex) } as CSSProperties}
          >
            {/* 현재 탭을 가리키는 잉크 선 하나. 탭이 바뀌면 transform으로만 그 자리로 미끄러진다. */}
            <span aria-hidden="true" className="site-bottom-tabs__ink" data-visible={activeTabIndex >= 0 ? "true" : undefined} />
            {mobileTabs.map((item, index) => {
              const active = index === activeTabIndex;
              const Icon = item.icon;
              const label = item.id === "home" ? bi("홈", "Home")
                : item.id === "make" ? bi("만들기", "Create")
                  : item.id === "all-menu" ? bi("메뉴", "Menu")
                    : item.id === "production" ? bi("연재 관리", "Series")
                      : siteNavigationText(item.label, locale);
              const tabRole = resolvePageRoleJourney(item.href);
              const tabJourneyGroupId = siteMobileTabJourneyGroupId(item.id);
              const tabDomain = TAB_ICON_PIGMENT[item.id] ?? resolveSpectrumNavDomain(item.id, item.href);
              const className = cx(
                "site-bottom-tabs__link relative flex min-h-[3.75rem] min-w-0 flex-col items-center justify-center gap-1 overflow-hidden px-0.5 py-2 text-xs font-medium break-keep outline-none transition-[color,transform] duration-150 active:scale-[0.96] focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-accent motion-reduce:transition-none motion-reduce:active:scale-100",
                active ? "font-semibold text-accent" : "text-fg-2 hover:text-fg"
              );
              const content = <>
                <span
                  className="site-bottom-tabs__icon relative grid size-8 shrink-0 place-items-center"
                  data-spectrum-domain={tabDomain}
                  data-tab-active={active ? "true" : undefined}
                >
                  <SpectrumNavIcon
                    id={item.id}
                    href={item.href}
                    domain={tabDomain}
                    fallbackIcon={Icon}
                    size={20}
                    strokeWidth={active ? 2 : 1.75}
                    bare
                  />
                </span>
                <span className="min-w-0 max-w-full truncate text-xs leading-tight">{label}</span>
              </>;
              const pressTab = () => {
                // pointerdown에서 바로 다시 그리면 이어지는 click이 스튜디오 문서 이동을 건너뛴다.
                if (item.id !== "all-menu" && !active) {
                  startTransition(() => setPressedTab({ id: item.id, from: pathname }));
                }
              };
              const retapToTop = (event: { preventDefault: () => void }) => {
                if (!active || item.id === "all-menu") return;
                // 지금 칸을 다시 누르면 맨 위로 부드럽게 올라간다.
                event.preventDefault();
                scrollCurrentPageToTop();
              };
              return item.id === "all-menu" && onOpenMenu ? <button
                key={item.id} type="button" className={className} aria-label={t("nav.allMenu")}
                data-mobile-tab={item.id} data-journey-group={tabJourneyGroupId ?? undefined} data-accent-tone={tabRole.accentTone}
                aria-current={active ? "true" : undefined}
                aria-haspopup="dialog" aria-expanded={menuOpen} aria-controls={menuOpen ? menuId : undefined}
                onClick={(event) => onOpenMenu(event.currentTarget)}
              >{content}</button> : <Link
                key={item.id} href={item.href} className={className} aria-label={item.id === "all-menu" ? t("nav.allMenu") : label}
                aria-current={active ? "page" : undefined}
                onPointerDown={pressTab}
                onClick={retapToTop}
                data-mobile-tab={item.id} data-journey-group={tabJourneyGroupId ?? undefined} data-journey-stage={tabRole.stageNumber} data-accent-tone={tabRole.accentTone}
              >{content}</Link>;
            })}
          </div>
        </nav>
      )}
    </>
  );
}
