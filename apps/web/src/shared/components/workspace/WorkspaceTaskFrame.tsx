import { ChevronLeft, Search } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import Link from "@/shared/navigation/router-link";
import { useUi } from "@/shared/lib/ui-store";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { siteBgmSuspension } from "@/shared/lib/site-bgm-suspension";
import { useMediaQuery } from "@/shared/hooks/use-media-query";
import { setTopNoticeSlot } from "../site-header-beta-notice-store";
import { WorkspaceAccountAction, WorkspaceBrand, WorkspaceSidebar } from "./WorkspaceChrome";
import { workspaceNavigationContext, workspaceNavigationHref } from "./workspace-navigation-model";
import type { WorkspaceTaskRoute } from "./workspace-task-route";
import { useWorkspaceScrollRestoration } from "./useWorkspaceScrollRestoration";
import { WorkspaceMoreEntry } from "./WorkspaceMoreEntry";
import "./workspace.css";
import "./workspace-redesign.css";
import "./workspace-task-frame.css";
import "@/shared/components/workspace/workspace-appearance.css";

const registerWorkspaceNoticeSlot = (element: HTMLDivElement | null) => setTopNoticeSlot("workspace", element);

/**
 * Stable child ancestry keeps AppRouter and editor lifetime independent of chrome changes.
 * 머리는 한 줄이다: 로고 · (넓은 화면) 검색 · ⋯ · 계정. 폰의 ⋯는 아래 탭의 더보기에 있다. 위치 줄은 화면 읽기용으로만 남고, 깊은 쪽은 ‹ 하나로 돌아간다.
 * 공간 보기·공개 화면 같은 예전 둘째 줄 조작은 ⋯ 안에 있다.
 */
export function WorkspaceTaskFrame({ route, owner = "local", children, campusMode, campusScene }: {
  readonly route: WorkspaceTaskRoute | null;
  readonly owner?: string;
  readonly children: ReactNode;
  readonly campusMode?: "scene" | "task" | "focus";
  readonly campusScene?: ReactNode;
}) {
  const bt = useBilingual("WorkspaceTaskFrame");
  const { pathname, search } = useLocation();
  const content = useRef<HTMLDivElement>(null);
  useWorkspaceScrollRestoration(content, route !== null, owner);
  const context = workspaceNavigationContext(pathname, search);
  const homeHref = workspaceNavigationHref("/home", context);
  const focused = route?.chrome === "focused";
  const narrow = useMediaQuery("(max-width: 767px)");
  const openSearch = useUi((state) => state.openCommandPalette);
  const shellClassName = !route
    ? "workspace-task-passthrough"
    : focused
      ? "workspace-focused-shell"
      : "workspace-shell workspace-task-shell";
  const contentClassName = !route
    ? "workspace-task-passthrough"
    : focused
      ? "workspace-focused-main workspace-task-content"
      : "workspace-main workspace-task-content";

  return <div
    className={shellClassName}
    data-slot={route ? "workspace-shell" : undefined}
    data-workspace-surface={route ? (focused ? "focused" : "task") : undefined}
    data-campus-frame={focused ? undefined : campusMode}
  >
    {route ? focused ? (
      <header className="workspace-focused-topbar" data-slot="workspace-topbar" key="header">
        <Link
          href={route.back?.href ?? "/studio"}
          className="workspace-back"
          data-tooltip={route.back ? bt(route.back.labelKo, route.back.labelEn) : bt("프로젝트", "Projects")}
          aria-label={route.back
            ? bt(`${route.back.labelKo}으로 돌아가기`, `${route.back.labelEn} — Back to ${route.back.labelEn.toLowerCase()}`)
            : bt("프로젝트 목록으로 돌아가기", "Projects — Back to projects")}
        >
          <ChevronLeft size={22} aria-hidden="true" />
        </Link>
        <WorkspaceBrand href="/studio" compact />
        <nav data-slot="breadcrumb" className="sr-only" aria-label={bt("현재 위치", "Current location")}>
          <span aria-current="page">{bt(route.titleKo, route.titleEn)}</span>
        </nav>
        <div className="workspace-focused-utilities">
          <span data-service-status-anchor="" className="contents" />
          <WorkspaceMoreEntry withSearch />
          <WorkspaceAccountAction showCampusControls={false} />
        </div>
      </header>
    ) : (
      <header className="workspace-topbar" data-slot="workspace-topbar" key="header">
        <span className="workspace-identity">
          <WorkspaceBrand href={homeHref} />
          {narrow ? null : <span className="site-header__beta" data-site-brand-beta="true">BETA</span>}
        </span>
        <nav className="sr-only focus-within:not-sr-only focus-within:fixed focus-within:left-3 focus-within:top-3 focus-within:z-[300] focus-within:flex focus-within:min-h-11 focus-within:items-center focus-within:gap-2 focus-within:rounded-xl focus-within:border focus-within:border-line-strong focus-within:bg-raised focus-within:px-4 focus-within:text-sm focus-within:font-semibold" data-slot="breadcrumb" aria-label={bt("현재 위치", "Current location")}>
          <Link className="inline-flex min-h-11 min-w-11 items-center justify-center" href={route.section === "explore" ? "/hub" : route.section === "support" ? homeHref : "/studio"}>{route.section === "explore" ? bt("둘러보기", "Explore") : route.section === "support" ? bt("작업 홈", "Work home") : bt("내 작업", "My work")}</Link>
          <span aria-current="page">{bt(route.titleKo, route.titleEn)}</span>
        </nav>
        <div className="workspace-utilities">
          <span data-service-status-anchor="" className="contents" />
          {narrow ? null : (
            <button
              type="button"
              className="workspace-search-trigger workspace-icon-button"
              aria-label={bt("검색", "Search")}
              data-tooltip={`${bt("검색", "Search")} · ⌘K`}
              onClick={openSearch}
            >
              <Search size={20} aria-hidden="true" />
            </button>
          )}
          {/* 음표는 소리가 날 때만 보인다. 평소에는 ⋯ 안에서 연다(음악이 멈추는 화면에는 열 판이 없어 넣지 않는다). */}
          {narrow ? null : <div id="workspace-audio-dock" data-idle="hidden" className="relative flex shrink-0 items-center" />}
          {/* 폰은 아래 '더보기'가 같은 일을 한다. 집중 보기는 아래 탭이 없어 ⋯를 남긴다. */}
          {narrow && campusMode !== "focus" ? null : <WorkspaceMoreEntry withSearch={narrow} withMusic={siteBgmSuspension(pathname) === null} />}
          <WorkspaceAccountAction showCampusControls={false} />
        </div>
      </header>
    ) : null}
    {route && !focused ? <WorkspaceSidebar context={context} key="navigation" /> : null}
    <div
      ref={content}
      data-slot={route ? "workspace-content" : undefined}
      key="content"
      className={contentClassName}
      role={focused ? "region" : undefined}
      tabIndex={focused ? 0 : undefined}
      aria-label={focused ? bt("작업 내용", "Task content") : undefined}
    >
      {route ? <div ref={registerWorkspaceNoticeSlot} className="workspace-notice-slot" key="notice" /> : null}
      <div key="workbench" className={!focused && campusMode === "scene" ? "campus-workbench" : "workspace-task-passthrough"}>
        {!focused && campusScene ? <aside key="scene" className="campus-scene-column">{campusScene}</aside> : null}
        <div key="route" className="workspace-task-route-content" data-slot="workspace-route-content">{children}</div>
      </div>
    </div>
  </div>;
}
