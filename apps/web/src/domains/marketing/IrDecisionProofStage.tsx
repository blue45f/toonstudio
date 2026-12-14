import { Suspense } from "react";

import { AiCollabApprovalCompareStage } from "@/shared/components/collaboration/AiCollabApprovalCompareStage";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyTeamPilotDemandSection = lazyRetry(
  () => import("@/domains/community/public/team-collaboration-feedback").then((module) => ({ default: module.TeamPilotDemandSection })),
  "TeamPilotDemandSection",
);

/**
 * IR 기본 개요(/ir) 첫 화면에서 심사위원·파트너가 30초 안에 확인할 수 있는
 * 두 가지 핵심 근거(기존 AI 도구 대비 협업·승인 구조 체험 + 제작팀 규모·파일럿 수요 현황)를 제공한다.
 */
export function IrDecisionProofStage() {
  return (
    <div data-testid="ir-decision-proof-stage" className="grid gap-4">
      <AiCollabApprovalCompareStage
        id="ir-ai-collab-proof"
        compact
        pilotHref="#ir-team-pilot-demand"
        sampleHref="/production/projects/sample-project/overview"
        compareDetailHref="/compare/studio#ai-collab-compare"
      />
      <Suspense fallback={null}>
        <LazyTeamPilotDemandSection id="ir-team-pilot-demand" defaultExpanded={false} />
      </Suspense>
    </div>
  );
}
