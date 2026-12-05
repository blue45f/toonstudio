import { BookOpen, Database, GitMerge, Shield, ShieldCheck, X } from "lucide-react";

import { FRESH_IDEAS_100_CAPABILITIES } from "./fresh-ideas-contracts";
import type { EpisodeTelemetrySnapshot } from "./fresh-ideas-episode-telemetry-adapter";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import type { QualitySafetyAuditReport } from "./fresh-ideas-quality-ecosystem";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export function StudioFreshIdeasTelemetryBar({
  disabled = false,
  promotedHybridLens,
  privacyMaskEnabled = false,
  audit,
  savedRecordCount,
  episodeTelemetry,
  onClearPromotedHybrid,
  onTogglePrivacyMask,
}: {
  readonly disabled?: boolean;
  readonly promotedHybridLens: FreshIdeaLensCardV2 | null;
  readonly privacyMaskEnabled?: boolean;
  readonly audit: QualitySafetyAuditReport;
  readonly savedRecordCount: number;
  readonly episodeTelemetry: EpisodeTelemetrySnapshot;
  readonly onClearPromotedHybrid: () => void;
  readonly onTogglePrivacyMask: () => void;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BookOpen size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
          <span className="text-sm font-medium text-fg">Fresh Ideas v3 에디토리얼 리믹스 워크벤치</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {promotedHybridLens && (
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-active-hybrid-badge"
              onClick={onClearPromotedHybrid}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-accent bg-raised px-2.5 py-1 font-mono text-xs text-fg ${MOTION_BTN}`}
            >
              <GitMerge size={13} strokeWidth={1.5} className="shrink-0 text-accent" aria-hidden />
              <span>결합 활성: {promotedHybridLens.indexTag}</span>
              <X size={12} strokeWidth={1.5} aria-hidden />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            aria-pressed={privacyMaskEnabled}
            data-testid="fresh-ideas-global-privacy-mask-toggle"
            onClick={onTogglePrivacyMask}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 font-mono text-xs ${
              privacyMaskEnabled
                ? "border-accent bg-raised font-medium text-fg"
                : "border-line bg-panel text-fg-3 hover:bg-raised"
            } ${MOTION_BTN}`}
          >
            <Shield size={13} strokeWidth={1.5} className={privacyMaskEnabled ? "shrink-0 text-accent" : "shrink-0"} aria-hidden />
            <span>{privacyMaskEnabled ? "전역 비식별 ON" : "비식별 OFF"}</span>
          </button>
          <span
            data-testid="fresh-ideas-v2-capability-badge"
            className="inline-flex items-center gap-1.5 rounded border border-line bg-raised px-2 py-1 font-mono text-xs tabular-nums text-fg-2"
          >
            <ShieldCheck size={14} strokeWidth={1.5} className={audit.passed ? "shrink-0 text-good" : "shrink-0 text-warn"} aria-hidden />
            {FRESH_IDEAS_100_CAPABILITIES.length}/100 규격 · Unslop {audit.score100}점
          </span>
          <span
            data-testid="fresh-ideas-bank-count"
            className="inline-flex items-center gap-1 rounded border border-line bg-panel px-2 py-1 font-mono text-xs tabular-nums text-fg-3"
          >
            <Database size={12} strokeWidth={1.5} className="shrink-0" aria-hidden />
            뱅크 {savedRecordCount}건
          </span>
        </div>
      </div>

      {audit.violations.length > 0 && (
        <div
          data-testid="fresh-ideas-audit-violations"
          className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-[11px] text-fg-2"
        >
          {audit.violations.map((v, idx) => (
            <p key={`${v.code}-${idx}`} className="font-mono">
              [{v.code}] {v.detailKo}
            </p>
          ))}
        </div>
      )}

      <div
        data-testid="fresh-ideas-v3-episode-telemetry-badge"
        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel px-3 py-2"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="fresh-ideas-v3-telemetry-mode"
            className={`rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${
              episodeTelemetry.isEmptyDocument
                ? "border-warn/40 bg-warn/10 text-warn"
                : "border-accent/40 bg-raised text-fg"
            }`}
          >
            {episodeTelemetry.modeLabelKo}
          </span>
          <span className="text-[11px] text-fg-3">{episodeTelemetry.diagnosticNoteKo}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-fg-2">
          <span data-testid="fresh-ideas-v3-metric-cuts" className="rounded border border-line bg-card px-2 py-0.5">
            컷 {episodeTelemetry.metricsDisplayKo.cutCountKo}
          </span>
          <span data-testid="fresh-ideas-v3-metric-dialogue" className="rounded border border-line bg-card px-2 py-0.5">
            평균 대사 {episodeTelemetry.metricsDisplayKo.averageDialogueCharsKo}
          </span>
          <span data-testid="fresh-ideas-v3-metric-bg3d" className="rounded border border-line bg-card px-2 py-0.5">
            3D 배경 {episodeTelemetry.metricsDisplayKo.bg3dCutRatioKo}
          </span>
          <span data-testid="fresh-ideas-v3-metric-silent" className="rounded border border-line bg-card px-2 py-0.5">
            무대사 액션 {episodeTelemetry.metricsDisplayKo.silentActionCutRatioKo}
          </span>
        </div>
      </div>
    </>
  );
}
