/**
 * 체호프의 총 복선 식재·회수 아크, 발화 인물·소품 에셋 참조 누락, 동일 장소 조명·시간대 급변을
 * 실시간 진단하고 1클릭으로 자동 정합하는 서사 연속성 감사 카드.
 */
import { GitBranch, CheckCircle2 } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditEpisodeForeshadowAndContinuity,
  harmonizeEpisodeForeshadowAndContinuity,
} from "./story-foreshadow-continuity-auditor";

export interface StoryContinuityAuditCardProps {
  readonly document: PlotrDocumentState;
  readonly disabled?: boolean;
  readonly onUpdateDocument: (
    updater: (prev: PlotrDocumentState) => PlotrDocumentState,
    noticeKo?: string,
  ) => boolean | void | Promise<boolean | void>;
}

const BTN =
  "plotr-btn-tactile inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-semibold [word-break:keep-all] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-40";

export function StoryContinuityAuditCard({
  document,
  disabled = false,
  onUpdateDocument,
}: StoryContinuityAuditCardProps) {
  const report = useMemo(() => auditEpisodeForeshadowAndContinuity(document), [document]);

  const handleHarmonize = () => {
    if (disabled || document.cuts.length === 0) return;
    onUpdateDocument(
      (prev) => harmonizeEpisodeForeshadowAndContinuity(prev).nextDocument,
      "미회수 복선 회수, 발화자·소품 에셋 참조 연결, 동일 장소 조명 연속성을 1클릭으로 정합했어요.",
    );
  };

  return (
    <div
      data-testid="story-continuity-audit-card"
      className="space-y-2 rounded-lg border border-line bg-card p-2.5 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <span className="inline-flex items-center gap-1 font-bold text-fg">
          <GitBranch className="size-3.5 text-accent" aria-hidden="true" />
          <span>복선 회수(체호프의 총) · 인물·장소 연속성 감사</span>
        </span>
        <span
          data-testid="story-continuity-score-badge"
          className={`font-semibold tabular-nums ${report.isClean ? "text-good" : "text-warn"}`}
        >
          연속성 {report.continuityScore}점 ({report.isClean ? "정합 완료" : "보정 권장"})
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-fg-2 tabular-nums">{report.summaryKo}</p>
        <button
          type="button"
          data-testid="story-harmonize-continuity-btn"
          disabled={disabled || document.cuts.length === 0 || report.isClean}
          onClick={handleHarmonize}
          className={`${BTN} ${
            report.isClean
              ? "border-line bg-panel text-fg-3"
              : "border-accent/50 bg-accent-soft text-accent"
          }`}
        >
          <CheckCircle2 className="size-3.5" aria-hidden="true" />
          <span>{report.isClean ? "복선·연속성 클린" : "복선·연속성 1클릭 정합"}</span>
        </button>
      </div>
    </div>
  );
}
