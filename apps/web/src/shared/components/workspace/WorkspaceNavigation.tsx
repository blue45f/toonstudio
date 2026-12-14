import { Suspense, useLayoutEffect, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { ChevronDown, Info, Palette } from "lucide-react";
import { useLocation } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useI18n } from "@/shared/lib/i18n";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";

import {
  SITE_NAVIGATION_ITEMS,
  TOONSTUDIO_PRIMARY_NAVIGATION,
  siteNavigationText,
  type SiteNavigationItem,
} from "../site-navigation";
import { SpectrumNavIcon } from "../icons/SpectrumNavIcon";
import { resolveSpectrumNavDomain } from "../icons/spectrum-nav-domain";
import { SITE_MOBILE_BOTTOM_TABS, siteMobileBottomTabIdForPath, useSiteTabInputModality } from "../site-header-mobile-tabs";
import { requestSiteBetaNotice, useSiteBetaNoticeRequest } from "../site-header-beta-notice-store";
import { resolveShellJourneySummary } from "./page-role-journey-shell-lite";
import {
  workspaceNavigationActiveId,
  workspaceNavigationContext,
  workspaceNavigationHref,
  type WorkspaceNavigationContext,
} from "./workspace-navigation-model";

const SiteBetaNoticeHost = lazyRetry(
  () => import("../site-header-beta-notice").then((mod) => ({
    default: mod.SiteBetaNoticeHost,
  })),
  "WorkspaceSiteBetaNoticeHost",
);

const WORKSPACE_SHORTCUTS: readonly SiteNavigationItem[] = [
  { ...SITE_NAVIGATION_ITEMS.make, id: "shortcut-canvas" },
  { ...SITE_NAVIGATION_ITEMS.bg3d, id: "shortcut-bg3d" },
  { ...SITE_NAVIGATION_ITEMS.shaper, id: "shortcut-character" },
  { ...SITE_NAVIGATION_ITEMS.production, id: "shortcut-production" },
  { ...SITE_NAVIGATION_ITEMS.virtualStudio, id: "shortcut-virtual-studio" },
];

/**
 * 폰 하단 탭은 공개 셸(site-header-mobile-nav)과 한 벌이다: 홈 · 만들기 · 내 작업 · 연재 관리 · 더보기(같은 목록·같은 현재 칸 판정).
 * 767px 이하에서는 데스크톱의 여섯 항목을 공용 탭으로 바꾼다.
 */
const WORKSPACE_MOBILE_TABS: readonly SiteNavigationItem[] = SITE_MOBILE_BOTTOM_TABS;
const MOBILE_TAB_LABELS: Readonly<Record<string, { readonly ko: string; readonly en: string }>> = {
  home: { ko: "홈", en: "Home" },
  make: { ko: "만들기", en: "Create" },
  production: { ko: "연재 관리", en: "Series" },
  "all-menu": { ko: "더보기", en: "More" },
};

const SHORTCUT_MATCHERS: readonly {
  readonly id: string;
  readonly primaryToSuppress: string;
  readonly test: (path: string) => boolean;
}[] = [
  { id: "shortcut-character", primaryToSuppress: "studio", test: (path) => path === "/studio/assets/characters/new" || path.startsWith("/studio/assets/characters/") || path === "/studio/character" || path.startsWith("/studio/character/") },
  { id: "shortcut-bg3d", primaryToSuppress: "studio", test: (path) => path === "/studio/bg3d" || path.startsWith("/studio/bg3d/") },
  { id: "shortcut-production", primaryToSuppress: "production", test: (path) => path === "/production" || path.startsWith("/production/") },
  { id: "shortcut-canvas", primaryToSuppress: "studio", test: (path) => path === "/create" || path === "/studio/new" || path.startsWith("/studio/new/") || path === "/studio/import" || path.startsWith("/studio/import/") },
  { id: "shortcut-virtual-studio", primaryToSuppress: "workspace-home", test: (path) => path === "/studio/space" || /^\/studio\/p\/[^/]+\/space$/u.test(path) },
];

function workspaceShortcutActiveId(pathname: string): string | null {
  const path = canonicalSitePath(pathname);
  return SHORTCUT_MATCHERS.find((matcher) => matcher.test(path))?.id ?? null;
}

interface InkState {
  readonly top: number;
  readonly height: number;
  readonly visible: boolean;
}

function useWorkspaceRailInk(
  railRef: RefObject<HTMLDivElement | null>,
  shortcutId: string | null,
  primaryId: string | null,
  expanded: boolean,
): { readonly style: CSSProperties; readonly visible: boolean } {
  const [ink, setInk] = useState<InkState>({ top: 0, height: 18, visible: false });

  useLayoutEffect(() => {
    const rail = railRef.current;
    if (!rail || typeof window === "undefined") return undefined;
    let frame = 0;
    let ready = rail.getAttribute("data-ink-ready") === "true";

    const measure = () => {
      if (window.matchMedia?.("(max-width: 767px)").matches) {
        setInk((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const candidates = [shortcutId, primaryId];
      let target: HTMLElement | null = null;
      for (const candidate of candidates) {
        if (!candidate) continue;
        const el = rail.querySelector<HTMLElement>(`[data-navigation-entry="${candidate}"]`);
        if (el && el.getClientRects().length > 0) {
          target = el;
          break;
        }
      }
      if (!target) {
        setInk((prev) => (prev.visible ? { ...prev, visible: false } : prev));
        return;
      }
      const railBox = rail.getBoundingClientRect();
      const itemBox = target.getBoundingClientRect();
      const inset = Math.min(7, Math.max(4, Math.round(itemBox.height * 0.18)));
      const height = Math.max(14, Math.round(itemBox.height - inset * 2));
      const top = Math.round(itemBox.top - railBox.top + inset);
      setInk((prev) =>
        prev.visible && prev.top === top && prev.height === height
          ? prev
          : { top, height, visible: true },
      );
      if (!ready) {
        ready = true;
        frame = window.requestAnimationFrame(() => rail.setAttribute("data-ink-ready", "true"));
      }
    };

    measure();
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    observer?.observe(rail);
    window.addEventListener("resize", measure);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [railRef, shortcutId, primaryId, expanded]);

  return {
    style: {
      "--ink-y": `${ink.top}px`,
      "--ink-h": String(ink.height),
      opacity: ink.visible ? 1 : 0,
    } as CSSProperties,
    visible: ink.visible,
  };
}

export function WorkspaceNavigation({ activeId, studioHref, teamHref, context, onOpenMenu, menuOpen, menuId, navigationRef }: {
  readonly activeId?: string;
  readonly onOpenMenu?: (trigger: HTMLButtonElement) => void;
  readonly menuOpen?: boolean;
  readonly menuId?: string;
  readonly navigationRef?: Ref<HTMLElement>;
  readonly context?: WorkspaceNavigationContext;
  readonly studioHref?: string;
  readonly teamHref?: string;
}) {
  const locale = useI18n((state) => state.lang);
  const isKo = locale.toLowerCase().startsWith("ko");
  const { pathname, search } = useLocation();
  const railRef = useRef<HTMLDivElement>(null);
  const navigationContext = context ?? workspaceNavigationContext(pathname, search);
  const currentJourney = resolveShellJourneySummary(pathname);
  const showShortcuts = useMediaQuery("(min-width: 1280px)");
  const shortcutId = showShortcuts && activeId === undefined ? workspaceShortcutActiveId(pathname) : null;
  const [collapsedAt, setCollapsedAt] = useState<string | null>(null);
  const detailsOpen = collapsedAt === null || (shortcutId !== null && collapsedAt !== pathname);
  const shortcutActive = detailsOpen ? shortcutId : null;
  const autoSelected = activeId ?? workspaceNavigationActiveId(pathname);
  const suppressedPrimary = activeId === undefined && shortcutActive
    ? SHORTCUT_MATCHERS.find((matcher) => matcher.id === shortcutActive)?.primaryToSuppress
    : undefined;
  const selected = suppressedPrimary !== undefined && autoSelected === suppressedPrimary
    ? null
    : autoSelected;
  const mobileTabs = useMediaQuery("(max-width: 767px)");
  const betaNotice = useSiteBetaNoticeRequest();
  useSiteTabInputModality();
  const primaryItems = mobileTabs ? WORKSPACE_MOBILE_TABS : TOONSTUDIO_PRIMARY_NAVIGATION;
  // 홈, 만들기, 내 작업, 연재 관리, 더보기 탭의 선택 기준은 공개 화면과 같다.
  const current = !mobileTabs ? selected : siteMobileBottomTabIdForPath(pathname) ?? "all-menu";
  const mobileTabIndex = mobileTabs ? WORKSPACE_MOBILE_TABS.findIndex((item) => item.id === current) : -1;
  const ink = useWorkspaceRailInk(railRef, shortcutActive, selected, detailsOpen);

  return (
    <div
      ref={railRef}
      className="workspace-nav-rail"
      data-journey-stage={currentJourney.stageNumber}
      data-accent-tone={currentJourney.accentTone}
    >
      <nav
        ref={navigationRef}
        className="workspace-nav"
        data-slot="workspace-nav"
        data-workspace-mobile-tabs={mobileTabs ? "true" : undefined}
        data-site-mobile-utilities={onOpenMenu ? "available" : undefined}
        aria-label={isKo ? "주 메뉴" : "Main navigation"}
        style={mobileTabs ? { "--tab-index": Math.max(0, mobileTabIndex), "--tab-count": WORKSPACE_MOBILE_TABS.length } as CSSProperties : undefined}
      >
        {mobileTabs ? <span aria-hidden="true" className="workspace-nav-tab-ink" data-visible={mobileTabIndex >= 0 ? "true" : undefined} /> : null}
        {primaryItems.map((item) => {
          const Icon = item.icon;
          const entryRole = resolveShellJourneySummary(item.href);
          const entryTitle = siteNavigationText(item.description, locale);
          const href = item.id === "workspace-home"
            ? studioHref ?? workspaceNavigationHref(item.href, navigationContext)
            : item.id === "workspace-team"
              ? teamHref ?? workspaceNavigationHref(item.href, navigationContext)
              : item.id === "production" || mobileTabs
                ? item.href
                : workspaceNavigationHref(item.href, navigationContext);

          const itemDomain = resolveSpectrumNavDomain(item.id, item.href);
          const content = (
            <>
              <span className="workspace-nav-visual spectrum-nav-visual" data-spectrum-domain={itemDomain} aria-hidden="true">
                <SpectrumNavIcon
                  id={item.id}
                  href={item.href}
                  domain={itemDomain}
                  fallbackIcon={Icon}
                  size={17}
                  strokeWidth={1.6}
                  bare
                  className="workspace-nav-line-icon workspace-nav-row-icon"
                />
              </span>
              <span>{mobileTabs && MOBILE_TAB_LABELS[item.id] ? (isKo ? MOBILE_TAB_LABELS[item.id]!.ko : MOBILE_TAB_LABELS[item.id]!.en) : siteNavigationText(item.label, locale)}</span>
            </>
          );
          if (item.id === "all-menu" && onOpenMenu) {
            return (
              <button
                key={item.id}
                type="button"
                data-navigation-entry={item.id}
                data-journey-stage={entryRole.stageNumber}
                data-accent-tone={entryRole.accentTone}
                data-site-mobile-menu-trigger="true"
                data-workspace-menu-trigger="true"
                aria-haspopup="dialog"
                aria-expanded={menuOpen ?? false}
                aria-controls={menuOpen ? menuId : undefined}
                aria-current={current === item.id ? "page" : undefined}
                title={entryTitle}
                onClick={(event) => onOpenMenu(event.currentTarget)}
              >
                {content}
              </button>
            );
          }
          return (
            <Link
              key={item.id}
              href={href}
              aria-current={current === item.id ? "page" : undefined}
              data-navigation-entry={item.id}
              data-journey-stage={entryRole.stageNumber}
              data-accent-tone={entryRole.accentTone}
              title={entryTitle}
            >
              {content}
            </Link>
          );
        })}
      </nav>
      <details className="workspace-shortcut-group" open={detailsOpen} hidden={!showShortcuts}>
        <summary
          aria-expanded={detailsOpen}
          onClick={(event) => {
            event.preventDefault();
            setCollapsedAt(detailsOpen ? pathname : null);
          }}
        >
          <SpectrumNavIcon id="studio" fallbackIcon={Palette} size={16} strokeWidth={1.6} bare />
          <span>{isKo ? "제작 바로가기" : "Creation shortcuts"}</span>
          <ChevronDown size={15} strokeWidth={1.6} aria-hidden="true" />
        </summary>
        <nav className="workspace-nav-shortcuts" aria-label={isKo ? "제작 바로가기" : "Creation shortcuts"}>
          {WORKSPACE_SHORTCUTS.map((item) => {
            const Icon = item.icon;
            const shortcutRole = resolveShellJourneySummary(item.href);
            const shortcutDomain = resolveSpectrumNavDomain(item.id, item.href);
            const href = workspaceNavigationHref(item.href, navigationContext);
            const iconId = item.id === "shortcut-production" ? "production" : item.id;
            return (
              <Link
                key={item.id}
                href={href}
                aria-current={shortcutActive === item.id ? "page" : undefined}
                data-navigation-entry={item.id}
                data-journey-stage={shortcutRole.stageNumber}
                data-accent-tone={shortcutRole.accentTone}
                title={siteNavigationText(item.description, locale)}
              >
                <span className="workspace-nav-visual spectrum-nav-visual" data-spectrum-domain={shortcutDomain} aria-hidden="true">
                  <SpectrumNavIcon
                    id={iconId}
                    href={item.href}
                    domain={shortcutDomain}
                    fallbackIcon={Icon}
                    size={17}
                    strokeWidth={1.6}
                    bare
                    className="workspace-nav-line-icon workspace-nav-row-icon"
                  />
                </span>
                <span>{siteNavigationText(item.label, locale)}</span>
              </Link>
            );
          })}
        </nav>
      </details>
      {/* 작업공간 머리에는 BETA 칩이 없다. 넓은 화면은 레일에서, 폰은 더보기 판에서 베타 안내를 다시 연다. */}
      {mobileTabs ? null : (
        <button
          type="button"
          className="workspace-beta-notice-entry"
          data-site-beta-entry="true"
          onClick={(event) => requestSiteBetaNotice(event.currentTarget, { instant: event.detail === 0 })}
        >
          <Info size={17} strokeWidth={1.6} aria-hidden="true" />
          <span>{isKo ? "베타 안내" : "Beta notice"}</span>
        </button>
      )}
      {betaNotice ? (
        <Suspense fallback={null}>
          <SiteBetaNoticeHost />
        </Suspense>
      ) : null}
      <span
        className="workspace-nav-ink"
        aria-hidden="true"
        style={ink.style}
        data-visible={ink.visible ? "true" : undefined}
      />
    </div>
  );
}
