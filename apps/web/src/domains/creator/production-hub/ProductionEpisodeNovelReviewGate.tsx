import { Suspense, useMemo } from "react";

import type { ProductionProjectAggregate } from "@toonstudio/contracts/production";

import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyNovelReviewAssistPanel = lazyRetry(
  () => import("./ProductionNovelReviewAssistPanel").then((m) => ({ default: m.ProductionNovelReviewAssistPanel })),
  "ProductionNovelReviewAssistPanel",
);

export interface ProductionEpisodeNovelReviewGateProps {
  readonly aggregate: ProductionProjectAggregate;
  readonly episodeId: string;
}

/**
 * 웹소설 검수 공정(교열·설정 대조)이 활성화된 프로젝트·회차에서만
 * 텍스트 검수 보조 패널을 지연 로드해 렌더링한다.
 */
export function ProductionEpisodeNovelReviewGate({
  aggregate,
  episodeId,
}: ProductionEpisodeNovelReviewGateProps) {
  const novelAssistSteps = useMemo(
    () =>
      (["proofread-polish", "continuity-check"] as const).filter(
        (key) =>
          Boolean(aggregate.workflowProfile?.steps.some((step) => step.key === key))
          || aggregate.tasks.some(
            (task) => task.scope.kind === "episode" && task.scope.id === episodeId && task.processKey === key,
          ),
      ),
    [aggregate.tasks, aggregate.workflowProfile?.steps, episodeId],
  );

  if (novelAssistSteps.length === 0) return null;

  return (
    <div className="mt-4">
      <Suspense fallback={null}>
        <LazyNovelReviewAssistPanel episodeId={episodeId} activeSteps={novelAssistSteps} />
      </Suspense>
    </div>
  );
}
