import { useState } from "react";

import { Check, Fingerprint, ImageIcon, ImageOff, Lock, Pause, RefreshCw, ShieldCheck } from "lucide-react";

import {
  buildStudioCandidateComparison,
  formatStudioCredits,
  resolveStudioCandidatePreviewUrl,
  studioCandidateDecisionLabelKo,
  type StudioCandidateDecision,
  type StudioCandidateDecisionMap,
  type StudioGenerationCandidateOption,
  type StudioGenerationSettlement,
  type StudioGenerationTrustItem,
} from "./generation-detail-model";
import type {
  AdoptedCutReviewState,
  AdoptionApprovalRecord,
} from "./generation-approval-wiring";
import {
  StudioAdoptionApprovalRecords,
  StudioCutReviewBadge,
} from "./StudioGenerationWiringPanels";

import { cn } from "@/shared/lib/utils";

const DECISIONS: readonly StudioCandidateDecision[] = ["adopt", "hold", "regenerate"];

function DecisionIcon({ decision }: { readonly decision: StudioCandidateDecision }) {
  if (decision === "adopt") return <Check size={13} aria-hidden="true" />;
  if (decision === "hold") return <Pause size={13} aria-hidden="true" />;
  return <RefreshCw size={13} aria-hidden="true" />;
}

/**
 * 후보 실제 이미지. 불러오는 동안 스켈레톤, 실패하면 대체 표시를 그린다.
 * 미리보기 URL이 없는 후보는 이미지를 지어내지 않고 없음으로 표시한다.
 */
function CandidatePreview({ candidate }: { readonly candidate: StudioGenerationCandidateOption }) {
  const previewUrl = resolveStudioCandidatePreviewUrl(candidate.id, candidate.previewUrl);
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading");
  const [seenUrl, setSeenUrl] = useState(previewUrl);
  if (seenUrl !== previewUrl) {
    setSeenUrl(previewUrl);
    setState("loading");
  }

  if (!previewUrl) {
    return (
      <div
        data-testid={`studio-generation-candidate-preview-empty-${candidate.id}`}
        className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-raised text-fg-3"
      >
        <ImageIcon size={20} aria-hidden="true" />
        <span className="text-xs">미리보기 없음</span>
      </div>
    );
  }
  if (state === "error") {
    return (
      <div
        role="img"
        aria-label={`${candidate.label} 미리보기를 불러오지 못했어요`}
        data-testid={`studio-generation-candidate-preview-error-${candidate.id}`}
        className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-raised text-fg-3"
      >
        <ImageOff size={20} aria-hidden="true" />
        <span className="text-xs">미리보기를 불러오지 못했어요</span>
      </div>
    );
  }
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-raised">
      {state === "loading" && (
        <div
          aria-hidden="true"
          data-testid={`studio-generation-candidate-preview-loading-${candidate.id}`}
          className="skeleton absolute inset-0"
        />
      )}
      <img
        key={previewUrl}
        src={previewUrl}
        alt={`${candidate.label} 미리보기`}
        loading="lazy"
        decoding="async"
        draggable={false}
        referrerPolicy="no-referrer"
        onLoad={() => setState("loaded")}
        onError={() => setState("error")}
        className={cn(
          "absolute inset-0 h-full w-full object-cover transition-opacity duration-150 motion-reduce:transition-none",
          state === "loaded" ? "opacity-100" : "opacity-0",
        )}
      />
    </div>
  );
}

function TrustIcon({ id }: { readonly id: StudioGenerationTrustItem["id"] }) {
  if (id === "prompt-safety") return <ShieldCheck size={14} aria-hidden="true" />;
  if (id === "training") return <Lock size={14} aria-hidden="true" />;
  return <Fingerprint size={14} aria-hidden="true" />;
}

/** 프롬프트 점검·학습 미사용·출처 표시를 한 줄 세 칸으로 보여준다. */
export function StudioGenerationTrustStrip({
  items,
  className,
}: {
  readonly items: readonly StudioGenerationTrustItem[];
  readonly className?: string;
}) {
  return (
    <ul
      aria-label="생성 안전·신뢰 안내"
      data-testid="studio-generation-trust-strip"
      className={cn("grid grid-cols-1 gap-1.5 sm:grid-cols-3", className)}
    >
      {items.map((item) => (
        <li
          key={item.id}
          className="flex items-start gap-1.5 rounded-lg bg-card/60 px-2.5 py-2 text-xs"
        >
          <span className={cn("mt-0.5 shrink-0", item.state === "notice" ? "text-warn" : "text-good")}>
            <TrustIcon id={item.id} />
          </span>
          <span className="min-w-0">
            <span className="block font-semibold text-fg">{item.labelKo}</span>
            <span className="block leading-relaxed text-fg-2 [word-break:keep-all]">
              {item.detailKo}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface StudioGenerationDetailPanelProps {
  readonly candidates: readonly StudioGenerationCandidateOption[];
  readonly decisions: StudioCandidateDecisionMap;
  readonly onDecision: (candidateId: string, decision: StudioCandidateDecision) => void;
  readonly trustItems: readonly StudioGenerationTrustItem[];
  /** 채택안이 있을 때 승인 흐름으로 넘긴다. */
  readonly onApproveAdopted?: () => void;
  /** 재생성 결정만 남았을 때 새 생성을 요청한다. */
  readonly onRegenerate?: () => void;
  /** 채택안이 검토·승인 흐름에서 어디에 있는지. */
  readonly reviewState?: AdoptedCutReviewState;
  readonly approvalRecords?: readonly AdoptionApprovalRecord[];
  /** 이 작업의 실제 정산. 없으면 금액을 표시하지 않는다. */
  readonly settlement?: StudioGenerationSettlement;
  readonly className?: string;
}

/**
 * 생성 후보를 나란히 놓고 채택·보류·재생성을 정하는 표면.
 * 채택안은 승인 버튼으로, 재생성 결정은 재생성 요청으로 이어진다.
 */
export function StudioGenerationDetailPanel({
  candidates,
  decisions,
  onDecision,
  trustItems,
  onApproveAdopted,
  onRegenerate,
  reviewState,
  approvalRecords,
  settlement,
  className,
}: StudioGenerationDetailPanelProps) {
  const comparison = buildStudioCandidateComparison(candidates, decisions);
  if (comparison.rows.length === 0) return null;

  return (
    <div
      data-testid="studio-generation-detail-panel"
      className={cn("space-y-2.5", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-semibold text-fg">
          후보 비교 <span className="font-display tnum">{comparison.rows.length}</span>
        </p>
        <p aria-live="polite" className="text-xs text-fg-2 [word-break:keep-all]">
          {comparison.summaryKo}
        </p>
      </div>
      {reviewState ? (
        <div className="flex flex-wrap items-center gap-2">
          <StudioCutReviewBadge reviewState={reviewState} />
          <span className="text-xs text-fg-2 [word-break:keep-all]">
            {reviewState.nextStepKo}
          </span>
        </div>
      ) : null}
      {approvalRecords && approvalRecords.length > 0 ? (
        <StudioAdoptionApprovalRecords
          records={approvalRecords}
          candidateLabelById={Object.fromEntries(
            comparison.rows.map((row) => [row.candidate.id, row.candidate.label]),
          )}
        />
      ) : null}

      <ul className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
        {comparison.rows.map((row) => {
          const adopted = row.decision === "adopt";
          return (
            <li
              key={row.candidate.id}
              data-testid={`studio-generation-candidate-${row.candidate.id}`}
              data-decision={row.decision ?? "undecided"}
              className={cn(
                "space-y-2 rounded-xl border bg-card/70 p-2.5",
                adopted ? "border-accent" : "border-line/60",
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "flex h-8 w-8 items-center justify-center rounded-lg font-display text-sm font-semibold tnum",
                      adopted ? "bg-accent text-on-accent" : "bg-raised text-fg-2",
                    )}
                  >
                    {row.index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-fg">
                      {row.candidate.label}
                    </span>
                    {row.candidate.detail && (
                      <span className="block truncate text-xs text-fg-3">
                        {row.candidate.detail}
                      </span>
                    )}
                  </span>
                </span>
                {row.decision && (
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
                      adopted ? "bg-accent-soft text-accent" : "bg-raised text-fg-2",
                    )}
                  >
                    {studioCandidateDecisionLabelKo(row.decision)}
                  </span>
                )}
              </div>
              <CandidatePreview candidate={row.candidate} />
              {settlement && (settlement.chargedCredits != null || settlement.refundedCredits != null) ? (
                <p
                  data-testid={`studio-generation-candidate-settlement-${row.candidate.id}`}
                  className="flex min-h-11 items-center rounded-lg bg-raised px-2.5 text-xs font-semibold text-fg [word-break:keep-all]"
                >
                  {settlement.refundedCredits != null && settlement.refundedCredits > 0
                    ? `이 작업 환불 ${formatStudioCredits(settlement.refundedCredits)}`
                    : `이 작업 차감 ${formatStudioCredits(settlement.chargedCredits ?? 0)}`}
                </p>
              ) : null}
              <div className="grid grid-cols-3 gap-1.5" role="group" aria-label={`${row.candidate.label} 결정`}>
                {DECISIONS.map((decision) => {
                  const active = row.decision === decision;
                  return (
                    <button
                      key={decision}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onDecision(row.candidate.id, decision)}
                      className={cn(
                        "inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-2 text-xs font-semibold transition-colors",
                        active
                          ? "bg-accent text-on-accent"
                          : "bg-raised text-fg-2 hover:text-fg",
                      )}
                    >
                      <DecisionIcon decision={decision} />
                      {studioCandidateDecisionLabelKo(decision)}
                    </button>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>

      {(comparison.nextAction === "approve-adopted" && onApproveAdopted) ||
      (comparison.nextAction === "regenerate" && onRegenerate) ? (
        <div className="flex flex-wrap gap-2">
          {comparison.nextAction === "approve-adopted" && onApproveAdopted && (
            <button
              type="button"
              onClick={onApproveAdopted}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-3.5 text-xs font-semibold text-on-accent transition-opacity hover:opacity-90"
            >
              <Check size={13} aria-hidden="true" />
              채택안 승인
            </button>
          )}
          {comparison.nextAction === "regenerate" && onRegenerate && (
            <button
              type="button"
              onClick={onRegenerate}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-raised px-3.5 text-xs font-semibold text-fg transition-colors hover:text-fg"
            >
              <RefreshCw size={13} aria-hidden="true" />
              재생성 요청
            </button>
          )}
        </div>
      ) : null}

      <StudioGenerationTrustStrip items={trustItems} />
    </div>
  );
}
