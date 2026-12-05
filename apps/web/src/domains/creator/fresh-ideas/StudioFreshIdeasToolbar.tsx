/**
 * Workbench Header & Mode Toolbar Chrome for StudioFreshIdeasV2WorkbenchCard.
 * Enforces the 5-9 primary visible action budget by folding Cross-Labs & Extended Lens Pack (06~14)
 * into a progressive disclosure `<details>` with an active-override count badge.
 */

import type { ReactNode } from "react";
import { BookOpen, ChevronDown, Database, GitMerge, Layers, Shield, ShieldCheck, SlidersHorizontal, X } from "lucide-react";

import {
  FRESH_IDEAS_100_CAPABILITIES,
  type ExtendedLensId,
  type FreshIdeasMode,
} from "./fresh-ideas-contracts";
import { EXTENDED_LENS_PACK } from "./fresh-ideas-extended-lenses-pack";
import type { FreshIdeaLensCardV2 } from "./fresh-ideas-lenses-engine";
import type { QualitySafetyAuditReport } from "./fresh-ideas-quality-ecosystem";

const MOTION_BTN =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

export interface StudioFreshIdeasToolbarProps {
  readonly disabled?: boolean;
  readonly activeMode: FreshIdeasMode;
  readonly promotedHybridLens: FreshIdeaLensCardV2 | null;
  readonly privacyMaskEnabled: boolean;
  readonly audit: QualitySafetyAuditReport;
  readonly savedRecordsCount: number;
  readonly crossLabsUnified: boolean;
  readonly crossLabsTelemetryState: "live" | "missing" | "off";
  readonly includeExtendedLens: boolean;
  readonly swapCoreWithExtended: boolean;
  readonly swapLabel: ExtendedLensId;
  readonly onClearPromotedHybrid: () => void;
  readonly onTogglePrivacyMask: () => void;
  readonly onSelectMode: (modeId: FreshIdeasMode, labelKo: string) => void;
  readonly onToggleCrossLabs: () => void;
  readonly onSelectExtendedLensId: (lensId: ExtendedLensId) => void;
  readonly onToggleIncludeExtendedLens: () => void;
  readonly onToggleSwapExtendedLens: () => void;
  readonly children?: ReactNode;
}

export function StudioFreshIdeasToolbar({
  disabled = false,
  activeMode,
  promotedHybridLens,
  privacyMaskEnabled,
  audit,
  savedRecordsCount,
  crossLabsUnified,
  crossLabsTelemetryState,
  includeExtendedLens,
  swapCoreWithExtended,
  swapLabel,
  onClearPromotedHybrid,
  onTogglePrivacyMask,
  onSelectMode,
  onToggleCrossLabs,
  onSelectExtendedLensId,
  onToggleIncludeExtendedLens,
  onToggleSwapExtendedLens,
  children,
}: StudioFreshIdeasToolbarProps) {
  const activeAdvancedCount =
    (crossLabsUnified ? 1 : 0) + (includeExtendedLens ? 1 : 0) + (swapCoreWithExtended ? 1 : 0);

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
            뱅크 {savedRecordsCount}건
          </span>
        </div>
      </div>

      {audit.violations.length > 0 && (
        <div
          data-testid="fresh-ideas-audit-violations"
          className="rounded-lg border border-warn/40 bg-warn/10 px-3 py-2 text-xs text-fg-2"
        >
          {audit.violations.map((v, idx) => (
            <p key={`${v.code}-${idx}`} className="font-mono">
              [{v.code}] {v.detailKo}
            </p>
          ))}
        </div>
      )}

      {children}

      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Fresh Ideas 실행 모드">
          {(
            [
              ["mode-a-5-lens", "Mode A · 5대 렌즈"],
              ["mode-b-channel-draft", "Mode B · 12종 채널·스펙"],
              ["mode-c-ecosystem", "Mode C · 결합·OSMU·내보내기"],
            ] as const
          ).map(([modeId, label]) => (
            <button
              key={modeId}
              type="button"
              role="tab"
              aria-selected={activeMode === modeId}
              disabled={disabled}
              data-testid={`fresh-ideas-mode-${modeId}`}
              onClick={() => onSelectMode(modeId, label)}
              className={`min-h-11 rounded-lg border px-3 py-1.5 text-xs font-medium ${
                activeMode === modeId
                  ? "border-accent bg-raised text-fg"
                  : "border-line bg-panel text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              {label}
            </button>
          ))}
        </div>

        <details
          data-testid="fresh-ideas-advanced-lenses-disclosure"
          className="group rounded-xl border border-line bg-panel p-1.5"
        >
          <summary
            data-testid="fresh-ideas-advanced-lenses-summary"
            className={`inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-fg-2 hover:bg-raised ${MOTION_BTN}`}
          >
            <SlidersHorizontal size={14} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            <span>확장 렌즈·3대 랩스</span>
            <span
              data-testid="fresh-ideas-advanced-lenses-count-badge"
              className={`rounded border px-1.5 py-0.5 font-mono text-xs tabular-nums ${
                activeAdvancedCount > 0
                  ? "border-accent bg-raised text-fg"
                  : "border-line bg-card text-fg-3"
              }`}
            >
              {activeAdvancedCount}개 활성
            </span>
            <ChevronDown
              size={13}
              strokeWidth={1.5}
              className="shrink-0 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
              aria-hidden
            />
          </summary>

          <div className="mt-2 flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
            <button
              type="button"
              disabled={disabled}
              data-testid="fresh-ideas-toggle-cross-labs"
              onClick={onToggleCrossLabs}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                crossLabsUnified ? "border-accent bg-raised text-fg" : "border-line bg-card text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              <Layers size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>3대 랩스 통합 리믹스</span>
              {crossLabsTelemetryState === "missing" && (
                <span
                  data-testid="fresh-ideas-cross-labs-status-badge"
                  className="rounded border border-warn/40 bg-warn/10 px-1.5 py-0.5 font-mono text-xs text-warn"
                >
                  [측정 필요]
                </span>
              )}
            </button>

            <select
              aria-label="확장 렌즈 팩 선택 (06~14)"
              disabled={disabled || crossLabsTelemetryState === "live"}
              data-testid="fresh-ideas-extended-lens-select"
              value={swapLabel}
              onChange={(e) => onSelectExtendedLensId(e.target.value as ExtendedLensId)}
              className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs text-fg-2"
            >
              {EXTENDED_LENS_PACK.map((ext) => (
                <option key={ext.id} value={ext.id}>
                  {ext.indexTag} · {ext.labelKo}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={disabled || crossLabsTelemetryState === "live"}
              data-testid="fresh-ideas-toggle-extended-lens"
              onClick={onToggleIncludeExtendedLens}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                includeExtendedLens ? "border-accent bg-raised text-fg" : "border-line bg-card text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              <SlidersHorizontal size={14} strokeWidth={1.5} className="shrink-0" aria-hidden />
              <span>확장 렌즈 추가 ({swapLabel})</span>
            </button>

            <button
              type="button"
              disabled={disabled || crossLabsTelemetryState === "live"}
              data-testid="fresh-ideas-swap-extended-btn"
              onClick={onToggleSwapExtendedLens}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs ${
                swapCoreWithExtended ? "border-accent bg-raised text-fg" : "border-line bg-card text-fg-3 hover:bg-raised"
              } ${MOTION_BTN}`}
            >
              <span>추천 스왑</span>
            </button>
          </div>
        </details>
      </div>
    </>
  );
}
