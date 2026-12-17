import { Settings, UserRound } from "lucide-react";
import { Suspense, useContext, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { WorkspaceAccountContext } from "./workspace-account-context";
import Link from "@/shared/navigation/router-link";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { useI18n } from "@/shared/lib/i18n";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { canonicalSitePath } from "@/shared/lib/site-route-authority";
import { WorkspaceNavigation } from "./WorkspaceNavigation";
import { CampusControls } from "../spatial-campus/CampusControls";
import { ToonStudioMark } from "../toonstudio-mark";
import { ToonStudioWordmark } from "../toonstudio-brand";
import type { WorkspaceNavigationContext } from "./workspace-navigation-model";
import { SITE_NAVIGATION_ITEMS, siteNavigationText } from "../site-navigation";
import { closeSiteBetaNotice, requestSiteBetaNotice, useSiteBetaNoticeRequest } from "../site-header-beta-notice-store";
import { WorkspaceAllPanel } from "./WorkspaceAllPanel";

const WorkspaceMenuNavigation = lazyRetry(
  () => import("./WorkspaceMenuNavigation").then(
    (module) => ({ default: module.WorkspaceMenuNavigation }),
    // 선택 메뉴를 받을 수 없어도 기존 목적지와 음악 진입은 유지한다.
    () => ({ default: WorkspaceNavigation }),
  ),
  "WorkspaceMenuNavigation",
);

export function WorkspaceBrand({
  href = "/home",
  compact = false,
}: {
  readonly href?: string;
  readonly compact?: boolean;
}) {
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const destination = href.split(/[?#]/u)[0] === "/studio"
    ? (korean ? "내 작업" : "My work")
    : (korean ? "홈" : "home");
  return <Link href={href} className="workspace-brand" data-compact={compact || undefined}>
    <ToonStudioMark className="workspace-brand-mark" />
    <strong><ToonStudioWordmark /></strong>
    <span className="sr-only">{destination}</span>
  </Link>;
}

/** 로고 옆 BETA 표. 누르면 자세한 베타 안내가 열린다(공개 머리와 같은 표시·같은 동작). */
export function WorkspaceBetaChip() {
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const notice = useSiteBetaNoticeRequest();
  return <button
    type="button"
    data-site-beta-trigger="true"
    className="site-header__beta-trigger workspace-beta-chip"
    aria-label={korean ? "BETA 안내" : "Beta notice"}
    aria-expanded={notice !== null}
    onClick={(event) => {
      if (notice) closeSiteBetaNotice();
      else requestSiteBetaNotice(event.currentTarget, { instant: event.detail === 0 });
    }}
  >
    <span className="site-header__beta" data-site-brand-beta="true">BETA</span>
  </button>;
}

/** Only navigation lives here. Selection, permissions and document state stay with their owners. */
export function WorkspaceSidebar({ activeId, context, children }: {
  readonly activeId?: string;
  readonly context?: WorkspaceNavigationContext;
  readonly children?: ReactNode;
}) {
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  const { pathname } = useLocation();
  const mobile = useMediaQuery("(max-width: 767px)");
  const path = canonicalSitePath(pathname);
  const allCurrent = path === "/sitemap" || path.startsWith("/sitemap/") || path === "/help" || path.startsWith("/help/");
  const settingsCurrent = path === "/settings" || path.startsWith("/settings/");
  // 넓은 화면 레일은 다섯 칸 + 아래 두 칸(전체·설정)이다. 전체·설정 쪽 화면에서는 아래 칸만 현재 위치로 표시한다
  // (폰 아래 다섯 탭은 그대로).
  const resolvedActiveId = !mobile && activeId === undefined && (allCurrent || settingsCurrent)
    ? ""
    : activeId;
  return <aside className="workspace-sidebar" data-slot="workspace-sidebar">
    <Suspense fallback={<WorkspaceNavigation activeId={resolvedActiveId} context={context} />}>
      <WorkspaceMenuNavigation activeId={resolvedActiveId} context={context} />
    </Suspense>
    {children}
    <nav className="workspace-support-nav" aria-label={korean ? "전체와 설정" : "All and settings"}>
      {mobile ? null : <WorkspaceAllPanel current={allCurrent} />}
      <Link href="/settings" aria-current={settingsCurrent ? "page" : undefined}><Settings size={17} strokeWidth={1.6} aria-hidden="true" /><span>{siteNavigationText(SITE_NAVIGATION_ITEMS.settings.label, korean ? "ko" : "en")}</span></Link>
    </nav>
  </aside>;
}

export function WorkspaceAccountAction({
  showCampusControls = true,
}: {
  readonly showCampusControls?: boolean;
} = {}) {
  const account = useContext(WorkspaceAccountContext);
  const korean = useI18n((state) => state.lang.startsWith("ko"));
  return <>
    {showCampusControls ? <CampusControls compact /> : null}
    {account ?? <Link href="/my" aria-label={korean ? "내 프로필" : "My profile"}><UserRound size={18} strokeWidth={1.6} aria-hidden="true" /></Link>}
  </>;
}
