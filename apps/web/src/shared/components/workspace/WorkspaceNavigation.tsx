import { Suspense, useLayoutEffect, useRef, useState, type CSSProperties, type Ref, type RefObject } from "react";
import { useLocation } from "react-router-dom";

import Link from "@/shared/navigation/router-link";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { useI18n } from "@/shared/lib/i18n";

import {
  TOONSTUDIO_PRIMARY_NAVIGATION,
  siteNavigationText,
  type SiteNavigationItem,
} from "../site-navigation";
import { resolveCreationJourneyGroupIdForPath } from "../creation-journey-groups";
import { SiteToolIcon } from "../icons/SiteToolIcon";
import { resolveSpectrumNavDomain } from "../icons/spectrum-nav-domain";
import { SITE_MOBILE_BOTTOM_TABS, siteMobileBottomTabIdForPath, siteMobileTabJourneyGroupId, useSiteTabInputModality } from "../site-header-mobile-tabs";
import { useSiteBetaNoticeRequest } from "../site-header-beta-notice-store";
import { resolveShellJourneySummary } from "./page-role-journey-shell-lite";
import { workspaceNavigationActiveId } from "./workspace-active-destination";
import {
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

/**
 * 폰 하단 탭은 공개 셸(site-header-mobile-nav)과 한 벌이다: 홈 · 만들기 · 내 작업 · 연재 관리 · 메뉴(같은 목록·같은 현재 칸 판정).
 * 767px 이하에서는 데스크톱의 여섯 항목을 공용 탭으로 바꾼다.
 */
const WORKSPACE_MOBILE_TABS: readonly SiteNavigationItem[] = SITE_MOBILE_BOTTOM_TABS;
const MOBILE_TAB_LABELS: Readonly<Record<string, { readonly ko: string; readonly en: string }>> = {
  home: { ko: "홈", en: "Home" },
  make: { ko: "만들기", en: "Create" },
  production: { ko: "연재 관리", en: "Series" },
  "all-menu": { ko: "메뉴", en: "Menu" },
};

/** 넓은 화면 레일 다섯 칸. '전체'는 레일 아래(전체·설정)로 내려갔다. 이름은 폰 하단 탭·화면 제목과 같은 말로 쓴다. */
const WORKSPACE_RAIL_ITEMS: readonly SiteNavigationItem[] = TOONSTUDIO_PRIMARY_NAVIGATION.filter((item) => item.id !== "all-menu");
const RAIL_LABELS: Readonly<Record<string, { readonly ko: string; readonly en: string }>> = {
  "workspace-home": { ko: "작업 홈", en: "Work home" },
  studio: { ko: "내 작업", en: "My work" },
  production: { ko: "연재 관리", en: "Series" },
  explore: { ko: "작품 찾기", en: "Discover" },
  community: { ko: "커뮤니티", en: "Community" },
};

function shortLabel(item: SiteNavigationItem, mobileTabs: boolean, isKo: boolean, locale: string): string {
  const table = mobileTabs ? MOBILE_TAB_LABELS : RAIL_LABELS;
  const short = table[item.id];
  return short ? (isKo ? short.ko : short.en) : siteNavigationText(item.label, locale);
}

function scrollWorkspaceToTop(): void {
  const behavior: ScrollBehavior = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
  window.scrollTo({ top: 0, behavior });
  document.querySelectorAll<HTMLElement>(".workspace-task-content").forEach((element) => element.scrollTo({ top: 0, behavior }));
}

interface InkState {
  readonly top: number;
  readonly height: number;
  readonly visible: boolean;
}

function useWorkspaceRailInk(
  railRef: RefObject<HTMLDivElement | null>,
  primaryId: string | null,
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
      const candidate = primaryId ? rail.querySelector<HTMLElement>(`[data-navigation-entry="${primaryId}"]`) : null;
      const target = candidate && candidate.getClientRects().length > 0 ? candidate : null;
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
  }, [railRef, primaryId]);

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
  const currentJourneyGroupId = resolveCreationJourneyGroupIdForPath(pathname);
  const selected = activeId ?? workspaceNavigationActiveId(pathname);
  const mobileTabs = useMediaQuery("(max-width: 767px)");
  const betaNotice = useSiteBetaNoticeRequest();
  useSiteTabInputModality();
  const primaryItems = mobileTabs ? WORKSPACE_MOBILE_TABS : WORKSPACE_RAIL_ITEMS;
  // 홈, 만들기, 내 작업, 연재 관리, 메뉴 탭의 선택 기준은 공개 화면과 같다.
  const routeCurrent = !mobileTabs ? selected : siteMobileBottomTabIdForPath(pathname) ?? "all-menu";
  // 누르는 순간 현재 칸이 옮겨 간다. 경로가 바뀌면 경로 판정으로 돌아간다.
  const [pressed, setPressed] = useState<{ readonly id: string; readonly from: string } | null>(null);
  const current = pressed && pressed.from === pathname ? pressed.id : routeCurrent;
  const mobileTabIndex = mobileTabs ? WORKSPACE_MOBILE_TABS.findIndex((item) => item.id === current) : -1;
  const ink = useWorkspaceRailInk(railRef, current ?? null);

  return (
    <div
      ref={railRef}
      className="workspace-nav-rail"
      data-journey-stage={currentJourney.stageNumber}
      data-journey-group={currentJourneyGroupId ?? undefined}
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
          const entryJourneyGroupId = mobileTabs
            ? siteMobileTabJourneyGroupId(item.id)
            : resolveCreationJourneyGroupIdForPath(item.href);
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
                <SiteToolIcon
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
              <span>{shortLabel(item, mobileTabs, isKo, locale)}</span>
            </>
          );
          if (item.id === "all-menu" && onOpenMenu) {
            return (
              <button
                key={item.id}
                type="button"
                data-navigation-entry={item.id}
                data-journey-group={entryJourneyGroupId ?? undefined}
                data-journey-stage={entryRole.stageNumber}
                data-accent-tone={entryRole.accentTone}
                data-site-mobile-menu-trigger="true"
                data-workspace-menu-trigger="true"
                aria-label={siteNavigationText(item.label, locale)}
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
          const isCurrent = current === item.id;
          return (
            <Link
              key={item.id}
              href={href}
              aria-current={isCurrent ? "page" : undefined}
              aria-label={mobileTabs && item.id !== "all-menu" ? undefined : siteNavigationText(item.label, locale)}
              onPointerDown={() => { if (!isCurrent) setPressed({ id: item.id, from: pathname }); }}
              onClick={(event) => {
                // Pointerdown moves the visual selection before click. Only the routed
                // tab is a reselect; suppressing a pending tab would cancel its navigation.
                if (!mobileTabs || routeCurrent !== item.id) return;
                // 지금 탭을 다시 누르면 맨 위로 부드럽게 올라간다.
                event.preventDefault();
                scrollWorkspaceToTop();
              }}
              data-navigation-entry={item.id}
              data-journey-group={entryJourneyGroupId ?? undefined}
              data-journey-stage={entryRole.stageNumber}
              data-accent-tone={entryRole.accentTone}
              title={entryTitle}
            >
              {content}
            </Link>
          );
        })}
      </nav>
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
