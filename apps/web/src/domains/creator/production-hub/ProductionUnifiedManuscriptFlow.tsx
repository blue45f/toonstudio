import {
  ArrowRight,
  BadgeCheck,
  BookOpenText,
  Edit3,
  FileCheck2,
  GitCompareArrows,
  LockKeyhole,
  MessageSquare,
  PackageCheck,
  Send,
} from "lucide-react";
import { Link } from "react-router-dom";

import { buttonClass } from "@/shared/components/ui/button-utils";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { StudioPinnedReviewPanel } from "../virtual-space/StudioPinnedReviewPanel";
import { ManuscriptFlowPipelineSvg } from "../components/StudioWorkflowVisualDiagrams";
import type { ProductionReviewCandidate } from "./production-manuscript-competitive-model";
import type { ProductionManuscriptProcess } from "./production-manuscript-model";
import { productionManuscriptFlow, type ProductionManuscriptFlowDestination, type ProductionManuscriptFlowStageId } from "./production-manuscript-next-action";
import { ProductionManuscriptLifecyclePanel } from "./ProductionManuscriptLifecyclePanel";
import { ProductionQuickExportPanel } from "./ProductionQuickExportPanel";
import { hubText } from "./production-hub-text";

const STAGE_ICONS: Readonly<Record<ProductionManuscriptFlowStageId, typeof Edit3>> = {
  work: Edit3, submission: Send, approval: BadgeCheck, release: PackageCheck,
};

export function ProductionUnifiedManuscriptFlow({
  projectId,
  workId,
  process,
  candidate,
  editorHref,
  onOpen,
}: {
  readonly projectId: string;
  readonly workId: string;
  readonly process: ProductionManuscriptProcess | null;
  readonly candidate: ProductionReviewCandidate | null;
  readonly editorHref: string | null;
  readonly onOpen: (destination: ProductionManuscriptFlowDestination) => void;
}) {
  const bt = useBilingual("ProductionUnifiedManuscriptFlow");
  if (!process) {
    return <section className="rounded-3xl border border-dashed border-line bg-card p-8 text-center">
      <FileCheck2 className="mx-auto size-8 text-fg-3" aria-hidden="true" />
      <h2 className="mt-3 text-lg font-bold text-fg">{hubText("원고 공정을 먼저 선택하세요")}</h2>
      <p className="mt-1 text-sm text-fg-2">{hubText("작업, 제출, 검수, 승인, 출력 흐름을 한 화면에서 이어갈 수 있어요.")}</p>
    </section>;
  }
  const flow = productionManuscriptFlow(process);
  const { action } = flow;
  const isText = process.processType === "text";
  const readOnlyComplete = isText && (flow.currentApproval || flow.currentRelease);

  return <div className="space-y-4 [word-break:keep-all]" data-production-unified-flow="">
    <ProductionManuscriptLifecyclePanel process={process} onOpen={onOpen} />
    <section className={cn(
      "rounded-3xl border p-4 sm:p-6",
      process.openRequiredFeedbackCount > 0 ? "border-bad/35 bg-bad/10" : "border-accent/30 bg-card",
    )} aria-labelledby="next-safe-action-title">
      <div className="mb-3 rounded-xl border border-line bg-panel px-3 py-2">
        <ManuscriptFlowPipelineSvg activeStepIndex={flow.activeStepIndex} />
      </div>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">{bt("다음 추천 작업", "Next action")}</p>
          <h2 id="next-safe-action-title" className="mt-2 text-xl font-bold text-fg">{bt(action.title.ko, action.title.en)}</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-fg-2">{bt(action.detail.ko, action.detail.en)}</p>
        </div>
        {action.kind === "editor" && editorHref ? (
          <Link to={editorHref} className={buttonClass({ size: "sm", className: "min-h-11 shrink-0" })}>
            <Edit3 className="size-4" aria-hidden="true" /> {bt(action.label.ko, action.label.en)}
          </Link>
        ) : action.kind !== "editor" ? (
          <button type="button" onClick={() => onOpen(action.kind)} className={buttonClass({ size: "sm", className: "min-h-11 shrink-0" })}>
            {action.kind === "delivery" ? <PackageCheck className="size-4" aria-hidden="true" />
              : action.kind === "workbench" ? <GitCompareArrows className="size-4" aria-hidden="true" />
                : action.kind === "feedback" ? <MessageSquare className="size-4" aria-hidden="true" />
                  : <Send className="size-4" aria-hidden="true" />}
            {bt(action.label.ko, action.label.en)}<ArrowRight className="size-4" aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <ol className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4" aria-label={bt("현재 작업본의 협업 단계", "Collaboration stages for the current work")}>
        {flow.stages.map(({ id, label, state, status }) => {
          const Icon = STAGE_ICONS[id];
          return <li key={id} className={cn(
            "flex min-h-12 min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold",
            state === "current" ? "border-good/30 bg-good/10 text-fg"
              : state === "preserved" ? "border-warn/30 bg-warn/10 text-fg-2" : "border-line bg-panel text-fg-2",
          )}>
            <Icon className="size-4 shrink-0" aria-hidden="true" />
            <span>{bt(label.ko, label.en)}</span>
            <span className="ml-auto shrink-0">{state === "preserved" ? bt("보관 중", "Preserved")
              : state === "missing" && id !== "work" ? bt("대기", "Pending") : bt(status.ko, status.en)}</span>
          </li>;
        })}
      </ol>
      {flow.hasPreservedRecords ? <p className="mt-3 text-xs leading-5 text-fg-2">
        {bt("보관 중인 제출·승인·전달 기록과 현재 작업본의 완료 여부를 구분해요. 새 수정본은 다시 검수하고 승인해요.", "Preserved submission, approval and release records do not mark the current work complete. New revisions need review and approval.")}
      </p> : null}
    </section>

    {isText ? <section className="rounded-3xl border border-line bg-card p-4 sm:p-6" aria-labelledby="text-lifecycle-title">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-line bg-panel text-accent">
          <BookOpenText className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="text-lifecycle-title" className="font-bold text-fg">{hubText("텍스트 공정도 같은 제출, 검수, 승인 기준을 사용해요")}</h2>
          <p className="mt-1 text-sm leading-6 text-fg-2">{hubText("대본, 식자, 현지화 문서는 별도 저장소를 만들지 않아요. 완료본은 읽기 기준으로 보존하고, 수정은 새 체크포인트·제출본으로 이어가요.")}</p>
        </div>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-line bg-panel p-3">
          <p className="text-xs font-bold text-fg-3">{hubText("현재 의미")}</p>
          <p className="mt-1 text-sm font-bold text-fg">{readOnlyComplete ? bt("완료 기준본 · 읽기 우선", "Current final version · Read first") : bt("편집 가능한 작업본", "Editable working version")}</p>
        </div>
        <div className="rounded-xl border border-line bg-panel p-3">
          <p className="text-xs font-bold text-fg-3">{hubText("수정 방법")}</p>
          <p className="mt-1 text-sm font-bold text-fg">{hubText("새 체크포인트 또는 제출본")}</p>
        </div>
        <div className="rounded-xl border border-line bg-panel p-3">
          <p className="text-xs font-bold text-fg-3">{hubText("승인 보호")}</p>
          <p className="mt-1 text-sm font-bold text-fg">{hubText("이전 최종 승인본 자동 교체 금지")}</p>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {editorHref ? <Link to={editorHref} className={buttonClass({ variant: "outline", size: "sm" })}>
          {readOnlyComplete ? <LockKeyhole className="size-4" aria-hidden="true" /> : <Edit3 className="size-4" aria-hidden="true" />}
          {readOnlyComplete ? hubText("복제·새 체크포인트로 수정") : hubText("텍스트 편집 계속")}
        </Link> : null}
        <button type="button" onClick={() => onOpen("versions")} className={buttonClass({ variant: "outline", size: "sm" })}>
          <GitCompareArrows className="size-4" aria-hidden="true" />{" "}{hubText("텍스트 버전 확인")}
        </button>
      </div>
    </section> : null}
    <section className="rounded-3xl border border-line bg-card p-4 sm:p-6" aria-labelledby="review-workflow-title">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">{hubText("검수 진행")}</p>
          <h2 id="review-workflow-title" className="mt-2 text-xl font-bold text-fg">{hubText("고정 검수본에서 의견, 수정, 승인을 처리해요")}</h2>
          <p className="mt-1 text-sm leading-6 text-fg-2">{hubText("댓글 초안, 묶음 발행, 담당자·기한, 해결·재열기와 승인 결정을 같은 검수 제출본에 남겨요.")}</p>
        </div>
        <button type="button" onClick={() => onOpen("workbench")} className={buttonClass({ variant: "outline", size: "sm" })}>
          <GitCompareArrows className="size-4" aria-hidden="true" />{" "}{hubText("여러 원고 비교")}
        </button>
      </div>
      <div className="mt-4">
        <StudioPinnedReviewPanel subject={candidate?.subject ?? null} showShareTools={false} showExportTools={false} />
      </div>
    </section>

    <ProductionQuickExportPanel
      projectId={projectId}
      workId={workId}
      candidate={candidate}
      process={process}
    />
  </div>;
}
