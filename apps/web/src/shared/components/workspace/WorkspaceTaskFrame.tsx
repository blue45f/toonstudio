import { ArrowLeft, ChevronRight, Search } from "lucide-react";
import { Suspense, useRef, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import Link from "@/shared/navigation/router-link";
import { OpenSearchButton } from "@/shared/components/open-search-button";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { WorkspaceAccountAction, WorkspaceBrand, WorkspaceSidebar } from "./WorkspaceChrome";
import { workspaceNavigationContext, workspaceNavigationHref } from "./workspace-navigation-model";
import type { WorkspaceTaskRoute } from "./workspace-task-route";
import { useWorkspaceScrollRestoration } from "./useWorkspaceScrollRestoration";
import "./workspace.css";
import "./workspace-redesign.css";
import "./workspace-task-frame.css";
import "@/shared/components/workspace/workspace-appearance.css";

const PageRoleAndJourneyNavigator = lazyRetry(
  () => import("./PageRoleAndJourneyNavigator").then((module) => ({
    default: module.PageRoleAndJourneyNavigator,
  })),
  "PageRoleAndJourneyNavigator",
);

/** Stable child ancestry keeps AppRouter and editor lifetime independent of chrome changes. */
export function WorkspaceTaskFrame({ route, owner = "local", children, campusMode, campusControls, campusScene }: {
  readonly route: WorkspaceTaskRoute | null;
  readonly owner?: string;
  readonly children: ReactNode;
  readonly campusMode?: "scene" | "task" | "focus";
  readonly campusControls?: ReactNode;
  readonly campusScene?: ReactNode;
}) {
  const bt = useBilingual("WorkspaceTaskFrame");
  const { pathname, search } = useLocation();
  const content = useRef<HTMLDivElement>(null);
  useWorkspaceScrollRestoration(content, route !== null, owner);
  const context = workspaceNavigationContext(pathname, search);
  const homeHref = workspaceNavigationHref("/home", context);
  const focused = route?.chrome === "focused";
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
        <WorkspaceBrand href="/studio" compact />
        <nav
          data-slot="breadcrumb"
          className="workspace-focused-location"
          aria-label={bt("현재 위치", "Current location")}
        >
          <Link
            href={route.back?.href ?? "/studio"}
            aria-label={route.back
              ? bt(`${route.back.labelKo}으로 돌아가기`, `${route.back.labelEn} — Back to ${route.back.labelEn.toLowerCase()}`)
              : bt("프로젝트 목록으로 돌아가기", "Projects — Back to projects")}
          >
            <ArrowLeft size={17} aria-hidden="true" />
            <span>{route.back ? bt(route.back.labelKo, route.back.labelEn) : bt("프로젝트", "Projects")}</span>
          </Link>
          <ChevronRight size={14} aria-hidden="true" />
          <span aria-current="page">{bt(route.titleKo, route.titleEn)}</span>
        </nav>
        <div className="workspace-focused-utilities">
          <OpenSearchButton
            className="workspace-focused-search"
            aria-label={bt("작품·도구·메뉴 검색", "Search works, tools, menus")}
          >
            <Search size={18} aria-hidden="true" />
            <span className="sr-only">{bt("작품·도구·메뉴 검색", "Search works, tools, menus")}</span>
          </OpenSearchButton>
          <WorkspaceAccountAction showCampusControls={false} />
        </div>
      </header>
    ) : (
      <header className="workspace-topbar" data-slot="workspace-topbar" key="header">
        <WorkspaceBrand href={homeHref} />
        <nav className="workspace-task-breadcrumb" data-slot="breadcrumb" aria-label={bt("현재 위치", "Current location")}>
          <Link href={route.section === "explore" ? "/hub" : route.section === "support" ? homeHref : "/studio"}>{route.section === "explore" ? bt("둘러보기", "Explore") : route.section === "support" ? bt("스튜디오", "Studio") : bt("작품", "Works")}</Link>
          <ChevronRight size={14} aria-hidden="true" />
          <span aria-current="page">{bt(route.titleKo, route.titleEn)}</span>
        </nav>
        <div className="workspace-utilities">
          <OpenSearchButton className="workspace-search-trigger" aria-label={`${bt("작품·도구·메뉴 검색", "Search works, tools, menus")} ⌘ K`}><Search size={18} aria-hidden="true" />
            <span>{bt("작품·도구·메뉴 검색", "Search works, tools, menus")}</span><kbd aria-hidden="true">⌘ K</kbd>
          </OpenSearchButton>
          <div id="workspace-audio-dock" className="relative flex shrink-0 items-center" />
          <WorkspaceAccountAction />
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
      {/* 위치 줄(왼쪽)이 도구 줄(오른쪽)보다 DOM에서 앞서야 Tab 순서가 화면 순서와 같다. 자리는 CSS grid 가 정한다. */}
      {route && !focused ? (
        <Suspense fallback={null} key="role-journey">
          <PageRoleAndJourneyNavigator
            pathname={pathname}
            context={context}
            defaultCollapsed
            homeHref={homeHref}
            taskHint={bt(route.hintKo, route.hintEn)}
          />
        </Suspense>
      ) : null}
      {!focused && campusControls ? <div className="campus-toolbar" key="campus-controls">{campusControls}</div> : null}
      <div key="workbench" className={!focused && campusMode === "scene" ? "campus-workbench" : "workspace-task-passthrough"}>
        {!focused && campusScene ? <aside key="scene" className="campus-scene-column">{campusScene}</aside> : null}
        <div key="route" className="workspace-task-route-content" data-slot="workspace-route-content">{children}</div>
      </div>
    </div>
  </div>;
}
