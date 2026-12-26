import { CalendarRange, Compass, Gauge, History } from "lucide-react";

import { EpisodePipelineRail } from "./EpisodePipelineRail";
import { AggregatePreSerializationBufferPanel } from "./PreSerializationBufferPanel";
import { ProductionCollaborationEvidence } from "./ProductionCollaborationEvidence";
import { ProductionFold } from "./ProductionFold";
import { ProductionOverviewCoverStage } from "./ProductionOverviewCoverStage";
import { ProductionOverviewNextActionCard } from "./ProductionOverviewNextActionCard";
import { ProductionProjectDashboard } from "./ProductionProjectDashboard";
import { AggregateBufferShield } from "./SerializationBufferShield";
import type { ProductionSurfaceProps as SurfaceProps } from "./production-surface-props";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

const ProductionManagementWorkspace = lazyRetry(() => import("./ProductionManagementWorkspace").then((module) => ({ default: module.ProductionManagementWorkspace })), "ProductionManagementWorkspace");
const ProductionStudioRevisionBridgePanel = lazyRetry(() => import("./ProductionStudioRevisionBridgePanel").then((module) => ({ default: module.ProductionStudioRevisionBridgePanel })), "ProductionStudioRevisionBridgePanel");
const LazyStudioZeroBarrierUxPanel = lazyRetry(() => import("../zero-barrier-ux/StudioZeroBarrierUxPanel").then((module) => ({ default: module.StudioZeroBarrierUxPanel })), "StudioZeroBarrierUxPanel");

/**
 * 개요: 첫 화면에 표지, "지금 할 일" 다음 행동 카드 1개 + 상태 카드 3개, 제작 단계 길, 마감 임박 회차만 둔다.
 * 내 할 일·검수·피드백·연재 여유분·협업 기록·운영 상세·안내는 첫 화면 아래 단일 깊이 닫힌 <details>로 접는다.
 */
export function ProductionOverviewSurface({ aggregate, access, roleLens, execute, executeStrict, isDemo, viewerAssignmentIds, viewerUserId, hasUnconfirmedCommand }: SurfaceProps) {
  const bt = useBilingual("ProductionOverviewSurface");
  return (
    <div className="space-y-6">
      <div className={cn("grid items-start gap-x-8 gap-y-5", aggregate.coverImageUrl && "lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]")}>
        <ProductionOverviewCoverStage aggregate={aggregate} />
        <div className="min-w-0 space-y-4">
          <ProductionOverviewNextActionCard aggregate={aggregate} />
          <EpisodePipelineRail aggregate={aggregate} />
          <ProductionProjectDashboard
            aggregate={aggregate}
            roleLens={roleLens}
            viewerAssignmentIds={viewerAssignmentIds}
            section="episodes"
          />
        </div>
      </div>

      <div className="border-t border-line pt-2" data-production-overview-disclosures="">
        <ProductionProjectDashboard
          aggregate={aggregate}
          roleLens={roleLens}
          viewerAssignmentIds={viewerAssignmentIds}
          section="disclosures"
        >
          <ProductionFold icon={CalendarRange} label={bt("연재 여유분", "Release buffer")}>
            <div className="space-y-4">
              <AggregatePreSerializationBufferPanel aggregate={aggregate} roleLens={roleLens} />
              <AggregateBufferShield aggregate={aggregate} />
            </div>
          </ProductionFold>
          <ProductionFold icon={History} label={bt("협업 기록", "Collaboration record")}>
            <ProductionCollaborationEvidence aggregate={aggregate} isDemo={isDemo} hasUnconfirmedCommand={hasUnconfirmedCommand} />
          </ProductionFold>
          <ProductionFold icon={Gauge} label={bt("운영 자세히 보기", "Operations detail")}>
            <div className="space-y-4">
              <ProductionManagementWorkspace aggregate={aggregate} roleLens={roleLens} execute={execute} executeRecovery={executeStrict} canEdit={access.edit} actorUserId={viewerUserId} />
              <ProductionStudioRevisionBridgePanel aggregate={aggregate} execute={execute} canEdit={access.edit} enabled={!isDemo} />
            </div>
          </ProductionFold>
          <ProductionFold icon={Compass} label={bt("처음이라면", "New here")} testId="studio-zero-barrier-ux-disclosure">
            <LazyStudioZeroBarrierUxPanel />
          </ProductionFold>
        </ProductionProjectDashboard>
      </div>
    </div>
  );
}
