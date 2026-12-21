/**
 * 체호프의 총 복선 식재·회수 아크, 발화 인물·소품 에셋 참조 누락, 동일 장소 조명 급변 및
 * 다중 에이전트 인식론적 정보 누수(미목격 비밀 발화)·극적 아이러니 서스펜스를 통합 감사하고
 * 1클릭 자동 정합 및 인물×단서 인지 매트릭스(`.svg`)를 제공하는 서사 연속성 감사 카드.
 */
import { CheckCircle2, Eye, GitBranch, TableProperties } from "lucide-react";
import { useMemo } from "react";
import type { PlotrDocumentState } from "./story-beat-types";
import {
  auditEpistemicKnowledgeAndIrony,
  exportEpistemicKnowledgeMatrixSvg,
  repairEpistemicKnowledgeLeaks,
} from "./story-epistemic-knowledge-auditor";
import {
  auditEpisodeForeshadowAndContinuity,
  harmonizeEpisodeForeshadowAndContinuity,
} from "./story-foreshadow-continuity-auditor";
import { triggerStoryTextDownload } from "./story-motion-and-layered-export";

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
  const epistemic = useMemo(() => auditEpistemicKnowledgeAndIrony(document), [document]);

  const safeBaseName = (document.title.trim() || "story-episode").replace(
    /[^가-힣A-Za-z0-9_-]+/gu,
    "-",
  );

  const handleHarmonize = () => {
    if (disabled || document.cuts.length === 0) return;
    onUpdateDocument(
      (prev) => harmonizeEpisodeForeshadowAndContinuity(prev).nextDocument,
      "미회수 복선 회수, 발화자·소품 에셋 참조 연결, 동일 장소 조명 연속성을 1클릭으로 정합했어요.",
    );
  };

  const handleRepairEpistemicLeaks = () => {
    if (disabled || epistemic.leakFindings.length === 0) return;
    onUpdateDocument(
      (prev) => repairEpistemicKnowledgeLeaks(prev).nextDocument,
      `미목격 비밀 발화(정보 누수) ${epistemic.leakFindings.length}건을 기원 컷 동석 목격 연결로 정합했어요.`,
    );
  };

  const handleExportEpistemicMatrixSvg = () => {
    if (disabled || document.cuts.length === 0) return;
    const svg = exportEpistemicKnowledgeMatrixSvg(document.title, epistemic);
    triggerStoryTextDownload(
      `${safeBaseName}-epistemic-matrix.svg`,
      svg,
      "image/svg+xml;charset=utf-8",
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
          <span>복선 회수(체호프의 총) · 인물 알리바이/인지 연속성</span>
        </span>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums">
          <span
            data-testid="story-epistemic-audit-badge"
            className={`rounded border px-1.5 py-0.5 font-semibold ${
              epistemic.epistemicClean
                ? "border-accent/40 bg-accent-soft text-accent"
                : "border-warn/45 bg-warn/10 text-warn"
            }`}
          >
            {epistemic.epistemicClean
              ? `아이러니 ${epistemic.dramaticIronyWindows.length}구간`
              : `정보 누수 ${epistemic.leakFindings.length}건`}
          </span>
          <span
            data-testid="story-continuity-score-badge"
            className={`font-semibold ${report.isClean ? "text-good" : "text-warn"}`}
          >
            연속성 {report.continuityScore}점 ({report.isClean ? "정합 완료" : "보정 권장"})
          </span>
        </div>
      </div>

      <p className="text-fg-2 tabular-nums">
        {report.summaryKo} · {epistemic.summaryKo}
      </p>

      <div className="flex flex-wrap items-center gap-1.5">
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

        {!epistemic.epistemicClean ? (
          <button
            type="button"
            data-testid="story-repair-epistemic-leaks-btn"
            disabled={disabled}
            onClick={handleRepairEpistemicLeaks}
            className={`${BTN} border-accent bg-accent text-on-accent`}
          >
            <Eye className="size-3.5" aria-hidden="true" />
            <span>정보 누수 자동 보정 ({epistemic.leakFindings.length}건)</span>
          </button>
        ) : null}

        <button
          type="button"
          data-testid="story-export-epistemic-matrix-svg-btn"
          disabled={disabled || document.cuts.length === 0}
          onClick={handleExportEpistemicMatrixSvg}
          className={`${BTN} border-line bg-panel text-fg hover:bg-raised`}
        >
          <TableProperties className="size-3.5 text-accent" aria-hidden="true" />
          <span>인지 매트릭스(.svg)</span>
        </button>
      </div>
    </div>
  );
}
