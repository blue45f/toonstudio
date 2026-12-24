import { Check, Fingerprint, Layers, Lock, ShieldCheck, TriangleAlert } from "lucide-react";

import { COLORIZE_LAYER_LABELS_EN, type ColorizeLayerGuarantee } from "./colorize-layer-guarantee";
import type {
  AdoptedCutReviewState,
  AdoptionApprovalRecord,
} from "./generation-approval-wiring";
import type { GenerationSafetyNotice } from "./generation-safety";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 컷 상태 배지. 검토 표면과 같은 라벨·색을 쓴다. */
export function StudioCutReviewBadge({
  reviewState,
  className,
}: {
  readonly reviewState: AdoptedCutReviewState;
  readonly className?: string;
}) {
  return (
    <span
      data-testid="studio-cut-review-badge"
      data-status={reviewState.status}
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
        reviewState.tone === "success" && "bg-good/15 text-good",
        reviewState.tone === "warning" && "bg-warn/15 text-warn",
        reviewState.tone === "danger" && "bg-bad/15 text-bad",
        reviewState.tone === "neutral" && "bg-raised text-fg-2",
        className,
      )}
    >
      {reviewState.status === "approved" ? (
        <Check size={12} aria-hidden="true" />
      ) : null}
      컷 {reviewState.labelKo}
    </span>
  );
}

/** 승인 기록 한 줄씩. 누가·언제·어느 후보인지 보인다. */
export function StudioAdoptionApprovalRecords({
  records,
  candidateLabelById,
  className,
}: {
  readonly records: readonly AdoptionApprovalRecord[];
  readonly candidateLabelById?: Readonly<Record<string, string>>;
  readonly className?: string;
}) {
  if (records.length === 0) return null;
  return (
    <ul
      aria-label="승인 기록"
      data-testid="studio-adoption-approval-records"
      className={cn("space-y-1", className)}
    >
      {records.map((record) => (
        <li
          key={record.id}
          className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-fg-2"
        >
          <Check size={12} className="shrink-0 text-good" aria-hidden="true" />
          <span className="font-semibold text-fg">{record.actorName} 승인</span>
          <span>{candidateLabelById?.[record.candidateId] ?? record.candidateId}</span>
          <time dateTime={record.createdAt} className="tnum text-fg-3">
            {new Intl.DateTimeFormat("ko-KR", {
              month: "numeric",
              day: "numeric",
              hour: "numeric",
              minute: "numeric",
            }).format(new Date(record.createdAt))}
          </time>
        </li>
      ))}
    </ul>
  );
}

const LAYER_BAR_CLASS: Readonly<Record<string, string>> = {
  separated: "bg-accent",
  merged: "bg-warn/70",
  missing: "bg-raised",
};

/** 채색 층 분리 상태. 층을 쌓은 모양으로 먼저 읽히게 한다. */
export function StudioColorizeLayerGuaranteeStrip({
  guarantee,
  className,
}: {
  readonly guarantee: ColorizeLayerGuarantee;
  readonly className?: string;
}) {
  const bt = useBilingual("studio.aiColorizeLayers");
  return (
    <div
      data-testid="studio-colorize-layer-guarantee"
      data-level={guarantee.level}
      className={cn("space-y-1.5 rounded-lg bg-card/60 px-2.5 py-2", className)}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-fg">
          <Layers size={13} className="text-accent" aria-hidden="true" />
          {bt(guarantee.summaryKo, guarantee.summaryEn)}
        </span>
        <span className="font-display text-sm font-semibold tnum text-fg">
          {guarantee.separatedCount}
          <span className="text-fg-3">/{guarantee.totalCount}</span>
        </span>
      </div>
      <ul aria-label={bt("채색 층 상태", "Layers in the result")} className="grid grid-cols-2 gap-1 min-[420px]:grid-cols-4">
        {guarantee.rows.map((row) => (
          <li key={row.kind} className="space-y-1">
            <span
              aria-hidden="true"
              className={cn("block h-1.5 rounded-full", LAYER_BAR_CLASS[row.state])}
            />
            <span className="block text-xs font-semibold text-fg">
              {bt(row.labelKo, COLORIZE_LAYER_LABELS_EN[row.kind])}
              <span className="ml-1 font-normal text-fg-3">
                {row.state === "separated"
                  ? bt("분리", "separate")
                  : row.state === "merged"
                    ? bt("합쳐짐", "merged")
                    : bt("없음", "none")}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {guarantee.warningKo && guarantee.warningEn ? (
        <p className="text-xs leading-relaxed text-warn [word-break:keep-all]">
          {bt(guarantee.warningKo, guarantee.warningEn)}
        </p>
      ) : null}
    </div>
  );
}

function SafetyIcon({ id }: { readonly id: GenerationSafetyNotice["items"][number]["id"] }) {
  if (id === "prompt-safety") return <ShieldCheck size={14} aria-hidden="true" />;
  if (id === "training") return <Lock size={14} aria-hidden="true" />;
  return <Fingerprint size={14} aria-hidden="true" />;
}

/** 생성 전·중·후 같은 고지. 차단이면 이유와 대안을 함께 보인다. */
export function StudioGenerationSafetyNoticePanel({
  notice,
  className,
}: {
  readonly notice: GenerationSafetyNotice;
  readonly className?: string;
}) {
  const bt = useBilingual("studio.aiSafety");
  const blocked = notice.check?.verdict === "blocked";
  return (
    <div
      data-testid="studio-generation-safety-notice"
      data-phase={notice.phase}
      className={cn("space-y-1.5", className)}
    >
      <ul
        aria-label={formatI18nTemplate(bt("생성 안전·신뢰 안내 {phase}", "Safety notes {phase}"), { phase: bt(notice.phaseLabelKo, notice.phaseLabelEn) })}
        className="grid grid-cols-1 gap-1.5 sm:grid-cols-3"
      >
        {notice.items.map((item) => (
          <li
            key={item.id}
            className="flex items-start gap-1.5 rounded-lg bg-card/60 px-2.5 py-2 text-xs"
          >
            <span
              className={cn(
                "mt-0.5 shrink-0",
                item.state === "blocked"
                  ? "text-bad"
                  : item.state === "notice"
                    ? "text-warn"
                    : "text-good",
              )}
            >
              <SafetyIcon id={item.id} />
            </span>
            <span className="min-w-0">
              <span className="block font-semibold text-fg">{bt(item.labelKo, item.labelEn)}</span>
              <span className="block leading-relaxed text-fg-2 [word-break:keep-all]">
                {bt(item.detailKo, item.detailEn)}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {notice.check && notice.check.findings.length > 0 ? (
        <ul
          role={blocked ? "alert" : undefined}
          aria-label={bt("안전 점검 결과", "Prompt check results")}
          className="space-y-1"
        >
          {notice.check.findings.map((finding) => (
            <li
              key={finding.category}
              className={cn(
                "flex items-start gap-1.5 rounded-lg px-2.5 py-2 text-xs leading-relaxed [word-break:keep-all]",
                finding.severity === "block"
                  ? "bg-bad/10 text-bad"
                  : "bg-warn/10 text-warn",
              )}
            >
              <TriangleAlert size={13} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span>
                {bt(finding.reasonKo, finding.reasonEn)} {bt(finding.alternativeKo, finding.alternativeEn)}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
