import { ArrowRight, Layers, Route, ShieldCheck } from "lucide-react";
import { Link } from "react-router-dom";

import { ProductionFold } from "./ProductionFold";
import { productionSurfacePath } from "./production-project-surfaces";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const LazyStudioSyncTimeMachinePanel = lazyRetry(
  () =>
    import("../offline/delta-history-snapshots/StudioSyncTimeMachinePanel").then((module) => ({
      default: module.StudioSyncTimeMachinePanel,
    })),
  "StudioSyncTimeMachinePanel",
);

/** 제작 안내는 현재 업무 뒤에서 선택해서 열고, 실제 프로젝트 화면으로 이어진다. */
export function ProductionPlanningGuide({ projectId }: { readonly projectId: string }) {
  const bt = useBilingual("ProductionPlanningGuide");
  const steps = [
    {
      surface: "schedule",
      ko: "일정과 마감 확인",
      en: "Check schedules and deadlines",
      descriptionKo: "연재 주기에 맞춰 회차별 담당과 마감, 작업량을 확인하세요.",
      descriptionEn: "Review owners, deadlines and workload against each episode and release cadence.",
    },
    {
      surface: "control",
      ko: "운영과 작업 분배 확인",
      en: "Review operations and work allocation",
      descriptionKo: "막힌 작업과 근무 일정, 컷 분배를 확인하고 필요하면 조정하세요.",
      descriptionEn: "Review blocked work, availability and cut allocation before making adjustments.",
    },
    {
      surface: "review",
      ko: "검수와 승인 확인",
      en: "Check reviews and approvals",
      descriptionKo: "수정 요청과 승인 상태를 확인한 뒤 다음 공정으로 넘겨 주세요.",
      descriptionEn: "Check revision requests and approval status before the next handoff.",
    },
  ] as const;

  return (
    <>
      <ProductionFold icon={Route} label={bt("제작 계획·검수 안내", "Production planning and review guide")}>
        <ul className="grid gap-1 md:grid-cols-3">
          {steps.map((step) => (
            <li key={step.surface}>
              <Link to={productionSurfacePath(projectId, step.surface)} title={bt(step.descriptionKo, step.descriptionEn)} className="flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-semibold text-fg outline-none hover:bg-raised focus-visible:ring-2 focus-visible:ring-accent">
                {bt(step.ko, step.en)}<ArrowRight className="size-4 shrink-0 text-fg-3" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
        <Link data-testid="production-studio-workspace-link" to={`/studio/p/${encodeURIComponent(projectId)}/overview`} className="inline-flex min-h-11 items-center gap-2 rounded-lg px-1 text-sm font-semibold text-accent outline-none hover:underline focus-visible:ring-2 focus-visible:ring-accent">
          <Layers className="size-4" aria-hidden="true" />{bt("Studio 작업실 열기", "Open Studio workspace")}
        </Link>
      </ProductionFold>
      <ProductionFold icon={ShieldCheck} label={bt("동기화·되돌리기·화풍 고정", "Sync, time travel and style lock")} testId="studio-sync-timemachine-disclosure">
        <LazyStudioSyncTimeMachinePanel projectId={projectId} />
      </ProductionFold>
    </>
  );
}
