/**
 * StudioFreshIdeasQualityInspector.tsx
 *
 * `@unslop` 9-Pass 실시간 직교성(중복률 < 45%)·주어 치환 구체성 토큰(REQ-072)·인용 검증·
 * 종결어미 잠금 정합·사내 기밀 후보 사전 탐지(REQ-088)·감사 리포트 복사 인스펙터.
 */
import { Copy, EyeOff, ShieldAlert, ShieldCheck } from "lucide-react";
import { memo, useMemo, useState } from "react";

import {
  formatQualityAuditReportMarkdown,
  scanConfidentialEntitiesSummary,
} from "./channel-drafts/export-bundle";
import { auditAndNormalizeContinuityTerms } from "./lenses/continuity-term-guard";
import type { FreshIdeaLensCardV2 } from "./lenses/orthogonal-lenses";
import {
  evaluateSubjectSwapSpecificity,
  type QualitySafetyAuditReport,
} from "./channel-drafts/distribution-quality";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const MASKED_PLACEHOLDER_RE =
  /\[비공개 매출·비용 구간\]|\[내부 프로젝트 비식별화\]|\[담당자 연락처 비식별화\]|국내 중견 파트너사/gu;

function countRegexMatchesZeroAlloc(text: string, globalRe: RegExp): number {
  globalRe.lastIndex = 0;
  let count = 0;
  while (globalRe.exec(text) !== null) {
    count += 1;
  }
  return count;
}

export interface StudioFreshIdeasQualityInspectorProps {
  readonly disabled?: boolean;
  readonly activeLens: FreshIdeaLensCardV2;
  readonly audit: QualitySafetyAuditReport;
  readonly privacyMaskEnabled: boolean;
  readonly onTogglePrivacyMask: () => void;
}

export const StudioFreshIdeasQualityInspector = memo(function StudioFreshIdeasQualityInspector({
  disabled = false,
  activeLens,
  audit,
  privacyMaskEnabled,
  onTogglePrivacyMask,
}: StudioFreshIdeasQualityInspectorProps) {
  const [open, setOpen] = useState(false);
  const [copyFeedbackKo, setCopyFeedbackKo] = useState("");

  const specificity = useMemo(
    () => evaluateSubjectSwapSpecificity(activeLens.headlineKo, activeLens.angleKo),
    [activeLens.headlineKo, activeLens.angleKo],
  );

  const confidentialCount = useMemo(() => {
    const lensScan = scanConfidentialEntitiesSummary(
      `${activeLens.headlineKo}\n${activeLens.angleKo}`,
    );
    const previewMaskMatches = countRegexMatchesZeroAlloc(
      audit.deidentifiedPreviewKo,
      MASKED_PLACEHOLDER_RE,
    );
    return Math.max(lensScan.totalDetected, previewMaskMatches);
  }, [activeLens.angleKo, activeLens.headlineKo, audit.deidentifiedPreviewKo]);

  const hasRegisterDrift = useMemo(
    () => audit.violations.some((item) => item.code === "REGISTER_DRIFT"),
    [audit.violations],
  );

  const continuityGuard = useMemo(
    () => auditAndNormalizeContinuityTerms(`${activeLens.headlineKo}\n${activeLens.angleKo}`),
    [activeLens.angleKo, activeLens.headlineKo],
  );

  const handleCopyAuditReport = async () => {
    const md = formatQualityAuditReportMarkdown({
      lens: activeLens,
      audit,
      privacyMaskEnabled,
    });
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(md);
        copied = true;
      }
    } catch {
      copied = false;
    }
    setCopyFeedbackKo(
      `감사 리포트 준비 완료 (${md.length}자${copied ? " · 클립보드 복사됨" : ""})`,
    );
  };

  return (
    <div
      data-testid="fresh-ideas-quality-inspector"
      className="rounded-lg border border-line bg-panel px-3 py-2 text-xs [word-break:keep-all]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          disabled={disabled}
          aria-expanded={open}
          data-testid="fresh-ideas-quality-inspector-toggle"
          onClick={() => setOpen((prev) => !prev)}
          className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-fg hover:bg-raised ${MOTION_BTN}`}
        >
          {audit.passed ? (
            <ShieldCheck size={15} strokeWidth={1.5} className="shrink-0 text-good" aria-hidden />
          ) : (
            <ShieldAlert size={15} strokeWidth={1.5} className="shrink-0 text-warn" aria-hidden />
          )}
          <span>Unslop 직교성·구체성·인용 감사 상세</span>
          <span className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs tabular-nums text-fg-2">
            위반 {audit.violations.length}건
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums text-fg-2">
          <span data-testid="fresh-ideas-overlap-readout" className="rounded border border-line bg-card px-2 py-1">
            최대 중복률 {Math.round(audit.maxPairwiseOverlap * 100)}% (한계 45%)
          </span>
          <span data-testid="fresh-ideas-specificity-readout" className="rounded border border-line bg-card px-2 py-1">
            구체성 토큰 {specificity.concreteTokenCount}개 ({specificity.passed ? "통과" : "보강 필요"})
          </span>
          <span
            data-testid="fresh-ideas-continuity-term-badge"
            className={`rounded border px-2 py-1 ${
              continuityGuard.cleanPassed
                ? "border-line bg-card text-fg-2"
                : "border-warn/40 bg-warn/10 text-warn"
            }`}
          >
            {continuityGuard.summaryBadgeKo}
          </span>
          {confidentialCount > 0 && (
            <span
              data-testid="fresh-ideas-confidential-scan-badge"
              className={`rounded border px-2 py-1 ${
                privacyMaskEnabled
                  ? "border-good/40 bg-good/10 text-good"
                  : "border-warn/40 bg-warn/10 text-warn"
              }`}
            >
              기밀 후보 {confidentialCount}건 {privacyMaskEnabled ? "마스킹됨" : "감지"}
            </span>
          )}
          <button
            type="button"
            disabled={disabled}
            aria-pressed={privacyMaskEnabled}
            data-testid="fresh-ideas-inspector-privacy-toggle"
            onClick={onTogglePrivacyMask}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 font-sans text-xs ${
              privacyMaskEnabled
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-card text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <EyeOff size={13} strokeWidth={1.5} className="shrink-0" aria-hidden />
            <span>사내 기밀 비식별화</span>
          </button>
        </div>
      </div>

      {open && (
        <div
          data-testid="fresh-ideas-quality-inspector-body"
          className="mt-3 space-y-2 border-t border-line pt-3"
        >
          <div className="space-y-2 rounded-lg border border-line bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-fg">
                현재 렌즈({activeLens.indexTag}) 주어 치환 구체성 토큰 및 원문 인용 정합성
              </span>
              <button
                type="button"
                disabled={disabled}
                data-testid="fresh-ideas-copy-audit-report-btn"
                onClick={() => void handleCopyAuditReport()}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-2.5 py-1 text-xs text-fg-2 hover:bg-raised ${MOTION_BTN}`}
              >
                <Copy size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
                <span>감사 리포트 복사</span>
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {specificity.concreteTokens.map((tok) => (
                <span
                  key={tok}
                  className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-xs text-fg-2"
                >
                  {tok}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-3 font-mono text-xs text-fg-3">
              <span>
                직접 인용구 원문 일치: {audit.verbatimQuotesVerified ? "검증 통과" : "원문 미일치 인용 감지"}
              </span>
              <span data-testid="fresh-ideas-register-lock-readout">
                한국어 종결어미 잠금: {hasRegisterDrift ? "어미 혼용 감지" : "정합 통과"}
              </span>
            </div>
            {copyFeedbackKo && (
              <p role="status" data-testid="fresh-ideas-audit-copy-notice" className="font-mono text-xs text-good">
                {copyFeedbackKo}
              </p>
            )}
            {audit.violations.length > 0 ? (
              <ul data-testid="fresh-ideas-inspector-violations" className="space-y-1 text-warn">
                {audit.violations.map((v, idx) => (
                  <li key={`${v.code}-${idx}`} className="rounded border border-warn/35 bg-warn/10 px-2 py-1 text-xs">
                    <strong className="font-mono">{v.code}</strong> · {v.detailKo}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-fg-3">
                감지된 AI 상투어, 장식 이모지, 느낌표, 출처 유실이 없어요.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
});
