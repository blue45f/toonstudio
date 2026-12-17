import { Check, LoaderCircle, Play, RotateCcw, ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";

import {
  decideGenerationApproval,
  generationCutPlanEstimate,
  generationCutPlanStatusLabelKo,
  transitionGenerationCutPlan,
  type GenerationApprovalPolicy,
  type GenerationCutPlan,
  type GenerationEstimate,
} from "./studio-generation-approval";

import { cn } from "@/shared/lib/utils";

function formatNumber(value: number): string {
  return value.toLocaleString("ko-KR");
}

/**
 * 컷 내용 입력 — 입력 중에는 로컬 draft를 유지해 띄어쓰기와 전체 삭제가
 * 가능하고, 확정(blur/Enter) 시점에만 trim된 값을 계획에 반영한다.
 * 빈 값으로 확정하면 이전 값으로 되돌린다.
 */
function CutSummaryInput({
  value,
  label,
  dimmed,
  onCommit,
}: {
  readonly value: string;
  readonly label: string;
  readonly dimmed: boolean;
  readonly onCommit: (summary: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => {
    setDraft(value);
  }, [value]);
  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed.length === 0) {
      setDraft(value);
      return;
    }
    if (trimmed !== value) onCommit(trimmed);
    setDraft(trimmed);
  };
  return (
    <input
      type="text"
      value={draft}
      aria-label={label}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
      }}
      className={cn(
        "min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-3 text-base sm:text-sm text-fg",
        dimmed && "opacity-50 line-through",
      )}
    />
  );
}

/**
 * 견적 요약: 큰 숫자(예상 크레딧·컷 수), 승인 필요 여부 색 표시,
 * 예정 단가 환산과 실패 시 자동 환불 안내를 한눈에 보여 준다.
 */
export function StudioGenerationEstimateSummary({
  estimate,
  policy,
  className,
}: {
  readonly estimate: GenerationEstimate;
  readonly policy?: GenerationApprovalPolicy;
  readonly className?: string;
}) {
  const judgement = decideGenerationApproval(estimate, policy);
  const needsApproval = judgement.decision === "needs-approval";
  return (
    <div
      data-testid="studio-generation-estimate"
      data-decision={judgement.decision}
      className={cn("rounded-xl border border-line bg-card/70 p-3", className)}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div className="flex items-baseline gap-1.5">
          <span className="font-display text-3xl font-bold leading-none text-fg tnum">
            {formatNumber(estimate.totalCredits)}
          </span>
          <span className="text-xs font-semibold text-fg-2">크레딧 예상</span>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
            needsApproval ? "bg-warn/10 text-warn" : "bg-good/10 text-good",
          )}
        >
          <ShieldCheck size={13} aria-hidden="true" />
          {needsApproval ? "승인 후 생성" : "바로 생성 가능"}
        </span>
      </div>
      <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-fg-2 tnum [word-break:keep-all]">
        <span>
          {estimate.labelKo} · {formatNumber(estimate.cutCount)}컷
          {estimate.cutCount > 0
            ? ` · 컷당 ${formatNumber(estimate.creditsPerCut)}크레딧`
            : ""}
        </span>
        <span aria-hidden="true">·</span>
        <span>예정 단가 환산 약 {formatNumber(estimate.totalKrw)}원 (10원/C)</span>
      </p>
      <p className="mt-1 text-xs font-semibold text-accent [word-break:keep-all]">
        베타 기간에는 청구되지 않아요. 크레딧은 예상 사용량이에요.
      </p>
      <p className="mt-1 text-xs text-fg-3 [word-break:keep-all]">
        {estimate.refundNoticeKo}
      </p>
    </div>
  );
}

const STATUS_TONE: Record<GenerationCutPlan["status"], string> = {
  proposed: "bg-accent-soft text-accent",
  approved: "bg-good/10 text-good",
  generating: "bg-accent-soft text-accent",
  done: "bg-good/10 text-good",
  failed: "bg-bad/10 text-bad",
  rejected: "bg-raised text-fg-3",
};

export interface StudioGenerationApprovalGateProps {
  readonly plan: GenerationCutPlan;
  readonly onChange: (plan: GenerationCutPlan) => void;
  /** 생성이 실제로 시작될 때 호출된다. 차감·생성 실행은 호출 쪽이 맡는다. */
  readonly onStart?: (plan: GenerationCutPlan) => void;
  readonly policy?: GenerationApprovalPolicy;
  readonly className?: string;
}

/**
 * 컷 계획 제시 → 수정·제외 → 승인 → 생성 흐름의 게이트 화면.
 * 작은 작업은 승인 없이 바로 생성 단추를, 큰 작업은 승인 단추를 먼저 보여 준다.
 */
export function StudioGenerationApprovalGate({
  plan,
  onChange,
  onStart,
  policy,
  className,
}: StudioGenerationApprovalGateProps) {
  const estimate = generationCutPlanEstimate(plan);
  const judgement = decideGenerationApproval(estimate, policy);
  const editable = plan.status === "proposed";
  const includedCount = estimate.cutCount;

  const start = () => {
    const next = transitionGenerationCutPlan(plan, { type: "start", policy });
    onChange(next);
    onStart?.(next);
  };

  return (
    <section
      aria-label="생성 계획 승인"
      data-testid="studio-generation-approval-gate"
      data-status={plan.status}
      className={cn("rounded-2xl border border-line bg-panel p-4 text-fg", className)}
    >
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight [word-break:keep-all]">
          생성 계획
        </h2>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
            STATUS_TONE[plan.status],
          )}
          aria-live="polite"
        >
          {plan.status === "generating" && (
            <LoaderCircle
              size={13}
              className="animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          )}
          {generationCutPlanStatusLabelKo(plan.status)}
        </span>
      </header>

      <StudioGenerationEstimateSummary estimate={estimate} policy={policy} className="mt-3" />

      <ul className="mt-3 divide-y divide-line/60" aria-label="컷 계획 목록">
        {plan.items.map((item, index) => (
          <li key={item.id} className="flex items-center gap-2 py-1.5">
            <button
              type="button"
              disabled={!editable}
              aria-pressed={item.included}
              aria-label={`${index + 1}컷 ${item.included ? "제외하기" : "포함하기"}`}
              onClick={() =>
                onChange(
                  transitionGenerationCutPlan(plan, {
                    type: "toggle-cut",
                    cutId: item.id,
                    included: !item.included,
                  }),
                )
              }
              className={cn(
                "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-colors",
                item.included
                  ? "bg-accent text-on-accent"
                  : "bg-raised text-fg-3",
                !editable && "opacity-60",
              )}
            >
              {item.included ? <Check size={16} aria-hidden="true" /> : <X size={16} aria-hidden="true" />}
            </button>
            <span className="w-10 shrink-0 text-xs font-semibold text-fg-2 tnum">
              {index + 1}컷
            </span>
            {editable ? (
              <CutSummaryInput
                value={item.summary}
                label={`${index + 1}컷 내용`}
                dimmed={!item.included}
                onCommit={(summary) =>
                  onChange(
                    transitionGenerationCutPlan(plan, {
                      type: "edit-cut",
                      cutId: item.id,
                      summary,
                    }),
                  )
                }
              />
            ) : (
              <span
                className={cn(
                  "min-w-0 flex-1 text-sm [word-break:keep-all]",
                  item.included ? "text-fg" : "text-fg-3 line-through",
                )}
              >
                {item.summary}
              </span>
            )}
            {!item.included && (
              <span className="shrink-0 text-xs font-medium text-fg-3">제외됨</span>
            )}
          </li>
        ))}
      </ul>

      {plan.status === "failed" && (
        <p role="alert" className="mt-3 rounded-lg bg-bad/10 px-3 py-2 text-xs text-bad [word-break:keep-all]">
          {plan.failureMessage} {estimate.refundNoticeKo}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {editable && judgement.decision === "run-now" && (
          <button
            type="button"
            disabled={includedCount === 0}
            onClick={start}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Play size={15} aria-hidden="true" />
            바로 생성
          </button>
        )}
        {editable && judgement.decision === "needs-approval" && (
          <button
            type="button"
            disabled={includedCount === 0}
            onClick={() => onChange(transitionGenerationCutPlan(plan, { type: "approve" }))}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Check size={15} aria-hidden="true" />
            {formatNumber(estimate.totalCredits)}크레딧 견적 승인
          </button>
        )}
        {plan.status === "approved" && (
          <button
            type="button"
            onClick={start}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-accent px-4 text-sm font-semibold text-on-accent transition-opacity hover:opacity-90"
          >
            <Play size={15} aria-hidden="true" />
            생성 시작
          </button>
        )}
        {(plan.status === "approved" || plan.status === "failed" || plan.status === "rejected") && (
          <button
            type="button"
            onClick={() => onChange(transitionGenerationCutPlan(plan, { type: "reopen" }))}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-raised px-3.5 text-sm font-medium text-fg-2 transition-colors hover:text-fg"
          >
            <RotateCcw size={14} aria-hidden="true" />
            계획 다시 고치기
          </button>
        )}
        {editable && (
          <button
            type="button"
            onClick={() => onChange(transitionGenerationCutPlan(plan, { type: "reject" }))}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-3.5 text-sm font-medium text-fg-3 transition-colors hover:bg-raised hover:text-fg"
          >
            거절
          </button>
        )}
        {includedCount === 0 && editable && (
          <span className="text-xs text-warn [word-break:keep-all]">
            포함된 컷이 없어요. 한 컷 이상 포함해 주세요.
          </span>
        )}
      </div>
    </section>
  );
}
