import { useState } from "react";

import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CopyPlus,
  ExternalLink,
  Layers,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Compass,
  X,
} from "lucide-react";

import {
  canApplyStudioAiJob,
  studioAiJobUserState,
  type StudioAiApplicationMode,
  type StudioAiJob,
  type StudioAiJobStatus,
} from "../studio-ai-job";

import {
  applyStudioCandidateDecision,
  buildStudioCandidateComparison,
  buildStudioGenerationStatusView,
  buildStudioGenerationTrustSurface,
  formatStudioCredits,
  studioCandidateOptionsFromOutputRefs,
  type StudioCandidateDecisionMap,
  type StudioGenerationSettlement,
} from "./generation-detail-model";
import {
  appendAdoptionApprovalRecord,
  buildAdoptionApprovalRecord,
  deriveAdoptedCutReviewState,
  type AdoptionApprovalRecord,
} from "./generation-approval-wiring";
import {
  buildAiProvenanceLabelKo,
  buildGenerationSafetyNotice,
  type GenerationSafetyPhase,
} from "./generation-safety";
import { StudioGenerationDetailPanel } from "./StudioGenerationDetailPanel";
import { StudioGenerationSafetyNoticePanel } from "./StudioGenerationWiringPanels";
import { StudioGenerationEstimateSummary } from "./generation-approval/StudioGenerationApprovalGate";
import { estimateGeneration } from "./generation-approval/studio-generation-approval";

import { cn } from "@/shared/lib/utils";

export interface StudioAiJobQueuePanelProps {
  readonly jobs: readonly StudioAiJob[];
  /**
   * 불투명 결과 참조를 미리보기 이미지 URL로 해석한 값. 작업 미리보기의
   * outputPreviewUrls보다 먼저 쓴다. 없으면 참조 자체가 URL일 때만 보인다.
   */
  readonly previewUrlByOutputRef?: Readonly<Record<string, string | null | undefined>>;
  /**
   * 작업별 정산 데이터. 작업에 든 settlement보다 먼저 쓴다.
   * 정산 데이터가 없으면 환불 금액 숫자를 표시하지 않는다.
   */
  readonly settlementByJobId?: Readonly<Record<string, StudioGenerationSettlement | undefined>>;
  readonly loading?: boolean;
  readonly errorMessage?: string | null;
  readonly onRetryLoad?: () => void;
  readonly onCreateFirstJob?: () => void;
  readonly onConfirm?: (jobId: string, accepted: boolean) => void;
  readonly onApprove?: (jobId: string) => void;
  readonly clipboardCopy?: { readonly description: string; readonly actionLabel: string; readonly completeLabel: string };
  readonly onApply?: (jobId: string, mode: StudioAiApplicationMode) => void;
  readonly onRetry?: (jobId: string) => void;
  readonly onCancel?: (jobId: string) => void;
  /** 승인 기록에 남길 이름. */
  readonly approvalActorName?: string;
  /** 채택안 승인 기록이 생길 때 호출된다. 저장 연결은 호출 쪽이 맡는다. */
  readonly onApprovalRecord?: (record: AdoptionApprovalRecord) => void;
  readonly className?: string;
}

function safetyPhaseFor(status: StudioAiJobStatus): GenerationSafetyPhase | null {
  switch (status) {
    case "draft":
    case "awaiting-confirmation":
    case "queued":
      return "before";
    case "running":
      return "during";
    case "preview-ready":
    case "approved":
    case "applied":
      return "after";
    case "failed":
    case "cancelled":
      return null;
  }
}

const SKILL_LABELS_KO: Record<StudioAiJob["skill"], string> = {
  "story-outline": "스토리 개요",
  "dialogue-rewrite": "대사 다듬기",
  storyboard: "콘티 구성",
  "character-consistency": "캐릭터 일관성",
  "image-fill": "영역 채우기",
  "image-expand": "캔버스 확장",
  "line-cleanup": "선화 정리",
  "flat-color": "밑색 채색",
  relight: "조명 보정",
  localization: "현지화 번역",
  voice: "음성 연출",
  animatic: "애니매틱",
  "promotion-design": "홍보 디자인",
  "publishing-copy": "연재 소개문",
};

const PRIVACY_LABELS_KO: Record<StudioAiJob["privacy"], string> = {
  local: "기기 내 처리",
  "cloud-private": "비공개 클라우드",
  "cloud-provider": "외부 모델 전송",
};

function statusTone(status: StudioAiJobStatus): string {
  switch (status) {
    case "applied":
    case "approved":
      return "text-good bg-raised";
    case "awaiting-confirmation":
    case "preview-ready":
      return "text-warn bg-raised";
    case "failed":
      return "text-bad bg-raised";
    case "running":
    case "queued":
      return "text-accent bg-accent-soft";
    default:
      return "text-fg-2 bg-raised";
  }
}

function StatusIcon({ status }: { readonly status: StudioAiJobStatus }) {
  switch (status) {
    case "applied":
    case "approved":
      return <CheckCircle2 size={14} aria-hidden="true" />;
    case "awaiting-confirmation":
    case "preview-ready":
    case "failed":
      return <AlertTriangle size={14} aria-hidden="true" />;
    case "running":
      return <Play size={14} aria-hidden="true" />;
    case "cancelled":
      return <X size={14} aria-hidden="true" />;
    default:
      return <Clock size={14} aria-hidden="true" />;
  }
}

/**
 * 정본 9상태 AI 생성 큐(`studio-ai-job.ts`)의 UI 소비자.
 * 비파괴 검토용 초안 원칙(원고 자동 덮어쓰기 금지)과 5대 UI 상태를 강제한다.
 */
export function StudioAiJobQueuePanel({
  jobs,
  previewUrlByOutputRef,
  settlementByJobId,
  loading = false,
  errorMessage = null,
  onRetryLoad,
  onCreateFirstJob,
  onConfirm,
  onApprove,
  clipboardCopy,
  onApply,
  onRetry,
  onCancel,
  approvalActorName = "나",
  onApprovalRecord,
  className,
}: StudioAiJobQueuePanelProps) {
  const attentionCount = jobs.filter((job) => studioAiJobUserState(job).requiresAttention).length;
  const [decisionsByJob, setDecisionsByJob] = useState<
    Readonly<Record<string, StudioCandidateDecisionMap>>
  >({});
  const [recordsByJob, setRecordsByJob] = useState<
    Readonly<Record<string, readonly AdoptionApprovalRecord[]>>
  >({});

  const approveJob = (job: StudioAiJob, approvalCandidateId: string | null) => {
    if (approvalCandidateId) {
      const record = buildAdoptionApprovalRecord({
        jobId: job.id,
        candidateId: approvalCandidateId,
        actorName: approvalActorName,
        at: new Date().toISOString(),
      });
      setRecordsByJob((prev) => ({
        ...prev,
        [job.id]: appendAdoptionApprovalRecord(prev[job.id] ?? [], record),
      }));
      onApprovalRecord?.(record);
    }
    onApprove?.(job.id);
  };

  return (
    <section
      aria-label="AI 생성 검토 대기열"
      data-testid="studio-ai-job-queue-panel"
      className={cn("rounded-2xl border border-line bg-panel p-4 text-fg", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line/60 pb-3">
        <div className="flex items-center gap-2">
          <Compass size={16} className="shrink-0 text-accent" aria-hidden="true" />
          <h2 className="text-sm font-semibold tracking-tight text-fg [word-break:keep-all]">
            AI 생성 검토 대기열
          </h2>
          <span
            className="rounded-full bg-raised px-2 py-0.5 font-display text-xs text-fg-2 tnum"
            aria-label={`총 ${jobs.length}건`}
          >
            {jobs.length}
          </span>
          {attentionCount > 0 && (
            <span
              className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent tnum"
              aria-live="polite"
            >
              확인 필요 {attentionCount}
            </span>
          )}
        </div>
        <p className="text-xs text-fg-3 [word-break:keep-all]">
          {clipboardCopy?.description ?? "원본 원고를 자동 덮어쓰지 않으며, 승인한 결과만 사본 또는 선택 영역에 적용해요."}
        </p>
      </header>

      {errorMessage ? (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-raised p-3 text-xs text-fg"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle size={15} className="mt-0.5 shrink-0 text-bad" aria-hidden="true" />
            <div className="space-y-0.5">
              <p className="font-semibold text-bad">작업 대기열을 불러오지 못했어요</p>
              <p className="text-fg-2 [word-break:keep-all]">{errorMessage}</p>
            </div>
          </div>
          {onRetryLoad && (
            <button
              type="button"
              onClick={onRetryLoad}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-card px-3 text-xs font-medium text-fg transition-colors hover:bg-canvas"
            >
              <RefreshCw size={13} aria-hidden="true" />
              다시 시도
            </button>
          )}
        </div>
      ) : loading ? (
        <div
          aria-busy="true"
          aria-label="AI 생성 대기열 불러오는 중"
          className="skeleton-group mt-3 space-y-2.5"
        >
          {[0, 1].map((idx) => (
            <div
              key={idx}
              className="space-y-2 rounded-xl border border-line/60 bg-card/70 p-3"
            >
              <div className="skeleton h-4 w-36 rounded" />
              <div className="skeleton h-3 w-4/5 rounded" />
              <div className="skeleton h-9 w-44 rounded-lg" />
            </div>
          ))}
        </div>
      ) : jobs.length === 0 ? (
        <div className="mt-3 flex flex-col items-start gap-3 rounded-xl bg-card/60 p-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-fg [word-break:keep-all]">
              진행 중인 AI 검토 작업이 없어요
            </p>
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              선화 정리, 밑색 채색, 대사 다듬기 초안을 요청하면 이 대기열에서 미리보기 확인 후 안전하게 사본으로 반영할 수 있어요.
            </p>
          </div>
          {onCreateFirstJob && (
            <button
              type="button"
              onClick={onCreateFirstJob}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-accent px-4 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90"
            >
              <Compass size={14} aria-hidden="true" />
              첫 초안 요청 만들기
            </button>
          )}
        </div>
      ) : (
        <ul className="mt-2 divide-y divide-line/60" aria-live="polite">
          {jobs.map((job) => {
            const stateInfo = studioAiJobUserState(job);
            const settlement = settlementByJobId?.[job.id] ?? job.settlement;
            const statusView = buildStudioGenerationStatusView({
              status: job.status,
              progress: job.progress,
              error: job.error ?? null,
              estimatedCredits: job.estimatedCredits,
              chargedCredits: settlement?.chargedCredits,
              refundedCredits: settlement?.refundedCredits,
            });
            const percent = statusView.progressPercent ?? 0;
            const canApply = canApplyStudioAiJob(job);
            const canCancel = statusView.canCancel;
            const canRetry = statusView.canRetry;
            const candidates = studioCandidateOptionsFromOutputRefs(
              job.preview?.outputRefs ?? [],
              {
                outputPreviewUrls: job.preview?.outputPreviewUrls,
                previewUrlByRef: previewUrlByOutputRef,
              },
            );
            const comparison = buildStudioCandidateComparison(
              candidates,
              decisionsByJob[job.id] ?? {},
            );
            const reviewState = job.preview
              ? deriveAdoptedCutReviewState({ jobStatus: job.status, comparison })
              : null;
            const safetyPhase = safetyPhaseFor(job.status);
            const safetyNotice = safetyPhase
              ? buildGenerationSafetyNotice({
                  phase: safetyPhase,
                  privacy: job.privacy,
                  prompt: job.request.prompt,
                })
              : null;
            const safetyBlocked = safetyNotice?.check?.verdict === "blocked";
            const approvalRecords = recordsByJob[job.id] ?? [];

            return (
              <li
                key={job.id}
                data-testid={`studio-ai-job-item-${job.id}`}
                data-status={job.status}
                className="flex flex-col gap-2.5 py-3 first:pt-2 last:pb-1"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                          statusTone(job.status),
                        )}
                      >
                        <StatusIcon status={job.status} />
                        {clipboardCopy && job.status === "applied" ? clipboardCopy.completeLabel : stateInfo.labelKo}
                      </span>
                      <span className="text-xs font-semibold text-fg">
                        {SKILL_LABELS_KO[job.skill]}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs text-fg-3">
                        {job.requiresExternalTransfer ? (
                          <ExternalLink size={11} aria-hidden="true" />
                        ) : (
                          <ShieldCheck size={11} aria-hidden="true" />
                        )}
                        {PRIVACY_LABELS_KO[job.privacy]}
                      </span>
                      {job.estimatedCredits > 0 && (
                        <span className="font-display text-xs text-fg-3 tnum">
                          예상 {formatStudioCredits(job.estimatedCredits)}
                        </span>
                      )}
                    </div>
                    <p className="line-clamp-2 text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                      {job.request.prompt}
                    </p>
                  </div>
                </div>

                {job.status === "awaiting-confirmation" &&
                  Number.isInteger(job.estimatedCredits) &&
                  job.estimatedCredits > 0 && (
                  <StudioGenerationEstimateSummary
                    estimate={estimateGeneration({
                      kind: job.skill,
                      cutCount: 1,
                      creditsPerCut: job.estimatedCredits,
                    })}
                  />
                )}

                {job.status === "running" && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-fg-3">
                      <span>초안 생성 중</span>
                      <span className="font-display tnum">{percent > 0 ? `${percent}%` : "진행률 측정 중"}</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-valuenow={percent > 0 ? percent : undefined}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={`${SKILL_LABELS_KO[job.skill]} 진행률`}
                      className="h-1.5 w-full overflow-hidden rounded-full bg-raised"
                    >
                      <div
                        className="h-full rounded-full bg-accent transition-[width] duration-200 motion-reduce:transition-none"
                        style={{ width: percent > 0 ? `${percent}%` : "33%" }}
                      />
                    </div>
                  </div>
                )}

                {(job.status === "queued" || job.status === "cancelled") && (
                  <p className="text-xs text-fg-3 [word-break:keep-all]">{statusView.hintKo}</p>
                )}

                {safetyNotice && (safetyPhase !== "after" || safetyBlocked) && (
                  <StudioGenerationSafetyNoticePanel notice={safetyNotice} />
                )}
                {safetyPhase === "after" && !safetyBlocked && (
                  <p
                    data-testid="studio-ai-provenance-label"
                    className="text-xs text-fg-3 [word-break:keep-all]"
                  >
                    {buildAiProvenanceLabelKo({
                      skillLabelKo: SKILL_LABELS_KO[job.skill],
                      candidateId: reviewState?.approvalCandidateId ?? null,
                      at: job.completedAt ?? null,
                    })}
                    {" · 내보낼 때도 출처 표시가 유지돼요."}
                  </p>
                )}

                {job.preview && (
                  <div className="space-y-1.5 rounded-xl bg-card/70 p-2.5 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-fg-2">
                      <span className="inline-flex items-center gap-1.5 font-medium text-fg">
                        <Layers size={13} className="text-accent" aria-hidden="true" />
                        생성 후보 {job.preview.outputRefs.length}건 준비됨
                      </span>
                      <span className="font-display text-xs text-fg-3 tnum">
                        사용 {formatStudioCredits(job.preview.estimatedCreditsUsed)}
                      </span>
                    </div>
                    {job.preview.warnings.length > 0 && (
                      <ul className="space-y-0.5 text-xs text-warn">
                        {job.preview.warnings.map((warning, idx) => (
                          <li key={idx} className="flex items-start gap-1.5">
                            <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden="true" />
                            <span>{warning}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    <StudioGenerationDetailPanel
                      candidates={candidates}
                      decisions={decisionsByJob[job.id] ?? {}}
                      onDecision={(candidateId, decision) =>
                        setDecisionsByJob((prev) => ({
                          ...prev,
                          [job.id]: applyStudioCandidateDecision(
                            prev[job.id] ?? {},
                            candidateId,
                            decision,
                          ),
                        }))
                      }
                      settlement={settlement}
                      trustItems={buildStudioGenerationTrustSurface({ privacy: job.privacy })}
                      reviewState={reviewState ?? undefined}
                      approvalRecords={approvalRecords}
                      onApproveAdopted={
                        job.status === "preview-ready" && onApprove && !safetyBlocked
                          ? () => approveJob(job, reviewState?.approvalCandidateId ?? null)
                          : undefined
                      }
                      onRegenerate={onRetry ? () => onRetry(job.id) : undefined}
                    />
                  </div>
                )}

                {!clipboardCopy && job.application && (
                  <p className="text-xs text-good">
                    {job.application.mode === "selection" ? "선택 영역" : "새 사본 레이어"}에{" "}
                    <span className="font-display font-semibold tnum">
                      {job.application.createdObjectIds.length}
                    </span>
                    개 요소를 비파괴 반영했어요.
                  </p>
                )}

                {job.error && (
                  <p role="alert" className="rounded-lg bg-raised px-2.5 py-2 text-xs text-bad">
                    {job.error.message}
                  </p>
                )}

                {job.status === "failed" && (
                  <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
                    실패한 작업의 결과는 원고에 적용되지 않았어요.
                    {!statusView.refund && statusView.refundNoticeKo
                      ? ` ${statusView.refundNoticeKo}`
                      : null}
                  </p>
                )}

                {statusView.refund && (
                  <p
                    data-testid={`studio-ai-job-refund-${job.id}`}
                    data-refund-state={statusView.refund.state}
                    className="inline-flex min-h-11 w-fit items-center gap-2 rounded-lg bg-raised px-3 text-xs font-semibold text-fg"
                  >
                    <RotateCcw size={14} className="shrink-0 text-accent" aria-hidden="true" />
                    {statusView.refund.labelKo}
                    <span className="font-display text-base font-semibold tnum">
                      {statusView.refund.amountKo}
                    </span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  {job.status === "awaiting-confirmation" && onConfirm && (
                    <>
                      <button
                        type="button"
                        disabled={safetyBlocked}
                        onClick={() => onConfirm(job.id, true)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <Play size={13} aria-hidden="true" />
                        {job.requiresExternalTransfer ? "외부 전송 동의 후 시작" : "확인 후 시작"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onConfirm(job.id, false)}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-raised px-3 text-xs font-medium text-fg-2 transition-colors hover:text-fg"
                      >
                        거절
                      </button>
                    </>
                  )}

                  {job.status === "preview-ready" && onApprove && !reviewState?.approvalCandidateId && (
                    <button
                      type="button"
                      disabled={safetyBlocked || candidates.length > 1}
                      title={!safetyBlocked && candidates.length > 1 ? "후보를 먼저 채택해 주세요" : undefined}
                      onClick={() =>
                        approveJob(job, reviewState?.approvalCandidateId ?? null)
                      }
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <CheckCircle2 size={13} aria-hidden="true" />
                      {!safetyBlocked && candidates.length > 1 ? "후보를 먼저 채택하세요" : "결과 승인"}
                    </button>
                  )}

                  {canApply && onApply && (
                    <>
                      <button
                        type="button"
                        onClick={() => onApply(job.id, "copy")}
                        className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90"
                      >
                        <CopyPlus size={13} aria-hidden="true" />
                        {clipboardCopy?.actionLabel ?? "사본으로 적용"}
                      </button>
                      {!clipboardCopy && job.request.selectionId && (
                        <button
                          type="button"
                          onClick={() => onApply(job.id, "selection")}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-card px-3 text-xs font-medium text-fg transition-colors hover:bg-raised"
                        >
                          선택 영역에 적용
                        </button>
                      )}
                    </>
                  )}

                  {canRetry && onRetry && (
                    <button
                      type="button"
                      onClick={() => onRetry(job.id)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-raised px-3 text-xs font-medium text-fg-2 transition-colors hover:text-fg"
                    >
                      <RefreshCw size={13} aria-hidden="true" />
                      같은 요청 다시 생성
                    </button>
                  )}

                  {canCancel && onCancel && (
                    <button
                      type="button"
                      onClick={() => onCancel(job.id)}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-fg-3 transition-colors hover:bg-raised hover:text-fg"
                    >
                      <X size={13} aria-hidden="true" />
                      취소
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
