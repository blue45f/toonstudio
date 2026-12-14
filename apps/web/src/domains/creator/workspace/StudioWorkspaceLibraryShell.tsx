import type { ReactNode } from "react";
import { Search } from "lucide-react";
import Link from "@/shared/navigation/router-link";
import { OpenSearchButton } from "@/shared/components/open-search-button";
import { WorkspaceAccountAction, WorkspaceBrand, WorkspaceSidebar } from "@/shared/components/workspace/WorkspaceChrome";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_DISCOVERY_ROUTE_IDS, studioRouteRegistration } from "../studio-route-registry";
import "@/shared/components/workspace/workspace.css";
import "@/shared/components/workspace/workspace-redesign.css";
import "@/shared/components/workspace/workspace-appearance.css";
import "./studio-workspace-illustrated.css";

/** Navigation only: the existing library still owns selection, save, restore and deletion.
 * 이름은 어디서나 "내 작업" 하나다. 화면 이름은 본문 제목(H1)과 레일 현재 위치가 말하므로 머리줄에 다시 쓰지 않는다.
 * 머리줄은 로고·경량 ⌘K 검색·배경 음악(음표 단추 하나)·계정으로 작업공간 셸 규약을 맞춘다.
 * 배경 음악은 사이트 OST 플레이어가 `#workspace-audio-dock`에 음표 단추로 붙는다(누르면 플레이어가 열린다).
 * 폰(하단 탭)에서는 음표 단추와 검색 트리거를 숨기고 '더보기' 시트가 같은 기능을 연다.
 * 플레이어 패널은 머리줄 안의 고정 위치 요소다. 머리줄에 흐림(backdrop-filter)이 있으면 그것이 패널의 기준 상자와
 * 쌓임 맥락이 되어 뒤에 오는 본문이 패널을 덮는다. 그래서 이 셸에서는 흐림을 끄고(평평한 면) 머리줄을 본문 위에 쌓는다. */
const LIBRARY_TOPBAR_FLAT_STYLE = { backdropFilter: "none", WebkitBackdropFilter: "none" } as const;

export function StudioWorkspaceLibraryShell({ children }: { readonly children: ReactNode }) {
  const bt = useBilingual("StudioWorkspaceLibraryShell");
  const specialistToolCount = STUDIO_DISCOVERY_ROUTE_IDS.length + 1;
  return <div className="workspace-shell workspace-library-shell" data-studio-illustrated-workspace="true" data-workspace-surface="works">
    <header className="workspace-topbar relative z-30" style={LIBRARY_TOPBAR_FLAT_STYLE}>
      <WorkspaceBrand />
      <div className="workspace-utilities">
        <OpenSearchButton
          className="workspace-search-trigger"
          aria-label={`${bt("작품·도구·메뉴 검색", "Search works, tools, menus")} ⌘ K`}
        >
          <Search size={17} aria-hidden="true" />
          <span>{bt("작품·도구·메뉴 검색", "Search works, tools, menus")}</span>
          <kbd aria-hidden="true">⌘ K</kbd>
        </OpenSearchButton>
        <div id="workspace-audio-dock" data-studio-library-audio-dock="true" className="relative flex shrink-0 items-center max-md:[&>aside>button]:hidden" />
        <WorkspaceAccountAction />
      </div>
    </header>
    <WorkspaceSidebar activeId="studio" />
    <section className="workspace-main" aria-label={bt("작품 관리", "Work management")}>
      {children}
      {/* 처음 온 사람에게도 목록 뒤에 둔다. ⌘K·더보기에 이 경로들이 아직 없어서, 여기가 전문 도구로 가는 길이다. */}
      <details className="workspace-library-tools" data-studio-specialist-tools="true">
        <summary className="workspace-library-tools__summary">
          <span>{bt("전문 도구와 확장 작업공간", "Specialist tools and extended workspaces")}</span>
          <span className="workspace-library-tools__count tabular-nums" data-studio-specialist-tool-count={specialistToolCount}>
            {bt(`${specialistToolCount}개 도구`, `${specialistToolCount} tools`)}
          </span>
        </summary>
        <nav aria-label={bt("확장 창작 도구", "Extended creation tools")}>
          {STUDIO_DISCOVERY_ROUTE_IDS.map((id) => {
            const route = studioRouteRegistration(id);
            return <Link key={id} href={route.pattern}>{bt(route.titleKo, route.titleEn)}</Link>;
          })}
          <Link href="/read/spatial">{bt("공간 웹툰 감상", "Read spatial webtoons")}</Link>
        </nav>
      </details>
    </section>
  </div>;
}
