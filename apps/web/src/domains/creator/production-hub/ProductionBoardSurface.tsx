import { Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { MoreMenu } from "@/shared/components/scene/MoreMenu";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { ProductionProjectLoading } from "./ProductionProjectLoading";
import type { ProductionSurfaceProps as SurfaceProps } from "./production-surface-props";
import { ProductionTaskStacks } from "./ProductionTaskStacks";
import { ProductionTaskOutputRefreshContext } from "./production-task-output-refresh-context";

const EpisodeStageHandoffSection = lazyRetry(() => import("./EpisodeStageHandoffSection").then((module) => ({ default: module.EpisodeStageHandoffSection })), "EpisodeStageHandoffSection");
const ProductionRoleWorkspace = lazyRetry(() => import("./ProductionRoleWorkspace").then((module) => ({ default: module.ProductionRoleWorkspace })), "ProductionRoleWorkspace");
const ProductionWorkBoard = lazyRetry(() => import("./ProductionWorkBoard").then((module) => ({ default: module.ProductionWorkBoard })), "ProductionWorkBoard");

export function ProductionBoardSurface({ aggregate, access, roleLens, executeStrict, refresh, isDemo, viewerAssignmentIds }: SurfaceProps) {
  const bt = useBilingual("ProductionBoardSurface");
  const [params, setParams] = useSearchParams();
  // 단계 인계: 인계 화면의 "다음 공정 열기" 딥링크(boardEpisode)가 실은 진입에서는
  // 콘티 시작 화면 상단에 앞 단계(기획) 산출을 자동 인용한다. 회차 맥락이 없는
  // 일반 보드 진입에서는 마운트하지 않는다(지어낸 회차 인용 방지).
  const boardEpisodeId = params.get("boardEpisode");
  const boardEpisode = boardEpisodeId
    ? aggregate.episodes.find((episode) => episode.episodeId === boardEpisodeId) ?? null
    : null;
  const requested = params.get("productionView");
  // 보드 거르기·묶기 값이나 작업 상세를 실은 주소는 그 값을 읽는 전체 보드로 연다.
  const boardLink = params.has("openTask") || params.has("handoffEpisode") || [...params.keys()].some((key) => key.startsWith("board"));
  const mode = requested === "roles" || (params.has("task") && requested !== "board")
    ? "roles"
    : requested === "board" || (boardLink && requested !== "glance") ? "board" : "glance";
  const views = [
    { id: "glance", label: bt("한눈에", "At a glance") },
    { id: "board", label: bt("팀 제작 보드", "Team board") },
    { id: "roles", label: bt("역할별 작업", "Role workspace") },
  ] as const;
  const current = views.find((view) => view.id === mode) ?? views[0];
  return (
    <ProductionTaskOutputRefreshContext.Provider value={refresh ?? null}><div className="min-w-0 space-y-4">
      <MoreMenu
        label={formatI18nTemplate(bt("{v0}, 제작 작업 공간 선택", "{v0}, choose a workspace"), { v0: current.label })}
        text={current.label}
        items={views.map((view) => ({
          id: view.id,
          label: view.label,
          active: view.id === mode,
          onSelect: () => setParams((previous) => {
            const next = new URLSearchParams(previous);
            next.set("productionView", view.id);
            return next;
          }),
        }))}
      />
      <Suspense fallback={<ProductionProjectLoading />}>
      {boardEpisode ? (
        <EpisodeStageHandoffSection aggregate={aggregate} episodeId={boardEpisode.episodeId} targetStage="storyboard" />
      ) : null}
      {mode === "glance" ? <ProductionTaskStacks aggregate={aggregate} canEdit={access.edit} execute={executeStrict} /> : mode === "roles"
        ? <ProductionRoleWorkspace key={aggregate.projectId} aggregate={aggregate} execute={executeStrict} canEdit={access.edit} roleLens={roleLens} />
        : (
          <ProductionWorkBoard
            key={aggregate.projectId}
            aggregate={aggregate}
            execute={executeStrict}
            canEdit={access.edit}
            canManage={access.manage}
            viewerAssignmentIds={viewerAssignmentIds}
            roleLens={roleLens}
            persistOrder={!isDemo}
          />
        )}
      </Suspense>
    </div></ProductionTaskOutputRefreshContext.Provider>
  );
}
