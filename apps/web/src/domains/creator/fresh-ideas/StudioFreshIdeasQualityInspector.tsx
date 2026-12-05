/**
 * StudioFreshIdeasQualityInspector.tsx
 *
 * `@unslop` 9-Pass 실시간 직교성(중복률 < 45%)·주어 치환 구체성 토큰(REQ-072)·인용 검증·비식별화(REQ-088) 인스펙터.
 * 이모지 0개, 44px 터치 타깃, 단색 Lucide 아이콘, tabular-nums 지표 규율을 따른다.
 */
import { EyeOff, ShieldAlert, ShieldCheck } from "lucide-react";
import { useMemo, useState } from "react";

import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import {
  evaluateSubjectSwapSpecificity,
  type QualitySafetyAuditReport,
} from "./fresh-ideas-quality-ecosystem";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioFreshIdeasQualityInspectorProps {
  readonly disabled?: boolean;
  readonly activeLens: FreshIdeaLensCardV2;
  readonly audit: QualitySafetyAuditReport;
  readonly privacyMaskEnabled: boolean;
  readonly onTogglePrivacyMask: () => void;
}

export function StudioFreshIdeasQualityInspector({
  disabled = false,
  activeLens,
  audit,
  privacyMaskEnabled,
  onTogglePrivacyMask,
}: StudioFreshIdeasQualityInspectorProps) {
  const [open, setOpen] = useState(false);

  const specificity = useMemo(
    () => evaluateSubjectSwapSpecificity(activeLens.headlineKo, activeLens.angleKo),
    [activeLens.headlineKo, activeLens.angleKo],
  );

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
          <span className="rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[11px] tabular-nums text-fg-2">
            위반 {audit.violations.length}건
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-fg-2">
          <span data-testid="fresh-ideas-overlap-readout" className="rounded border border-line bg-card px-2 py-1">
            최대 중복률 {Math.round(audit.maxPairwiseOverlap * 100)}% (한계 45%)
          </span>
          <span data-testid="fresh-ideas-specificity-readout" className="rounded border border-line bg-card px-2 py-1">
            구체성 토큰 {specificity.concreteTokenCount}개 ({specificity.passed ? "통과" : "보강 필요"})
          </span>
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
            <span className="block font-medium text-fg">
              현재 렌즈({activeLens.indexTag}) 주어 치환 구체성 토큰 및 원문 인용 정합성
            </span>
            <div className="flex flex-wrap gap-1.5">
              {specificity.concreteTokens.map((tok) => (
                <span
                  key={tok}
                  className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-[11px] text-fg-2"
                >
                  {tok}
                </span>
              ))}
            </div>
            <p className="font-mono text-[11px] text-fg-3">
              직접 인용구 원문 일치: {audit.verbatimQuotesVerified ? "검증 통과" : "원문 미일치 인용 감지"}
            </p>
            {audit.violations.length > 0 ? (
              <ul data-testid="fresh-ideas-inspector-violations" className="space-y-1 text-warn">
                {audit.violations.map((v, idx) => (
                  <li key={`${v.code}-${idx}`} className="rounded border border-warn/35 bg-warn/10 px-2 py-1 text-[11px]">
                    <strong className="font-mono">{v.code}</strong> · {v.detailKo}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[11px] text-fg-3">
                감지된 AI 상투어, 장식 이모지, 느낌표, 출처 유실이 없어요.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
