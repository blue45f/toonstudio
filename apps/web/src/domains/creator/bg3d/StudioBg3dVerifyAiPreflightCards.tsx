/**
 * StudioBg3dVerifyAiPreflightCards.tsx
 *
 * BG3D Verify AI 프리플라이트(S_CD · BRI · PRS), 8-Pass PSD, Rights BOM,
 * 세로 스크롤(B_SZ), Cross-Labs 실측 상태, 원클릭 자동 보정 카드를 묶은 하위 컴포넌트.
 */
import {
  CheckCircle2,
  Cpu,
  FileCheck2,
  Layers,
  Link2,
  MessageSquare,
  Wand2,
  Wrench,
} from "lucide-react";

import type {
  MultiPassToonPsdExportPlan,
  RightsBomCommercialAuditResult,
  ToonRenderQualityTier,
  VerifyAiAutoRemediationPlan,
} from "./studio-bg3d-multipass-rights-remediation";
import type {
  BlenderLiveSceneSyncBridge,
  VerticalScrollCutPacingPlan,
} from "./studio-bg3d-scroll-pacing-live-sync";
import type {
  VerifyAiPreflightGateReport,
  WebtoonCutArchetypeId,
} from "./studio-bg3d-shot-continuity-linked-ink";
import type { CrossLabsUnifiedProductionReport } from "./studio-cross-labs-production-bridge";

const MOTION_PRESS =
  "transition-[background-color,border-color,color,opacity,transform] duration-150 ease-[cubic-bezier(0.22,1,0.36,1)] enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none";

const CUT_ARCHETYPE_OPTIONS: readonly {
  readonly id: WebtoonCutArchetypeId;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "dialogue-medium", labelKo: "일상 대화·미디엄" },
  { id: "emotion-closeup", labelKo: "감정 클로즈업·회상" },
  { id: "rofan-salon-closeup", labelKo: "로판 연회·1.35px 세공" },
  { id: "action-impact", labelKo: "액션 타격·클라이맥스" },
  { id: "horror-pressure", labelKo: "호러·심리적 압박" },
]);

const QUALITY_TIER_OPTIONS: readonly {
  readonly id: ToonRenderQualityTier;
  readonly labelKo: string;
}[] = Object.freeze([
  { id: "draft", labelKo: "Draft (콘티용)" },
  { id: "interactive", labelKo: "Interactive (편집용)" },
  { id: "final", labelKo: "Final (출판 원고용)" },
]);

export interface StudioBg3dVerifyAiPreflightCardsProps {
  readonly disabled?: boolean;
  readonly preflightReport: VerifyAiPreflightGateReport;
  readonly selectedArchetypeId: WebtoonCutArchetypeId;
  readonly artisticOverride: boolean;
  readonly renderQualityTier: ToonRenderQualityTier;
  readonly multiPassPlan: MultiPassToonPsdExportPlan;
  readonly rightsBomAudit: RightsBomCommercialAuditResult;
  readonly autoRemediationPlan: VerifyAiAutoRemediationPlan;
  readonly remediationAppliedCount: number;
  readonly scrollPacingPlan: VerticalScrollCutPacingPlan;
  readonly liveSyncBridge: BlenderLiveSceneSyncBridge;
  readonly crossLabsReport: CrossLabsUnifiedProductionReport | null;
  readonly characterStatusSummaryKo: string;
  readonly brushStatusSummaryKo: string;
  readonly onSelectArchetypeId: (archetypeId: WebtoonCutArchetypeId) => void;
  readonly onToggleArtisticOverride: (enabled: boolean) => void;
  readonly onSelectRenderQualityTier: (tier: ToonRenderQualityTier) => void;
  readonly onApplyAutoRemediation: () => void;
  readonly onApplyArchetypePreset?: (archetypeId: WebtoonCutArchetypeId) => void;
  readonly onStatusChange?: (summaryKo: string) => void;
}

export function StudioBg3dVerifyAiPreflightCards({
  disabled = false,
  preflightReport,
  selectedArchetypeId,
  artisticOverride,
  renderQualityTier,
  multiPassPlan,
  rightsBomAudit,
  autoRemediationPlan,
  remediationAppliedCount,
  scrollPacingPlan,
  liveSyncBridge,
  crossLabsReport,
  characterStatusSummaryKo,
  brushStatusSummaryKo,
  onSelectArchetypeId,
  onToggleArtisticOverride,
  onSelectRenderQualityTier,
  onApplyAutoRemediation,
  onApplyArchetypePreset,
  onStatusChange,
}: StudioBg3dVerifyAiPreflightCardsProps) {
  return (
    <>
      <div
        data-testid="bg3d-blender-phase2-preflight-panel"
        className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-semibold text-fg">
            <Layers size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            <span>샷 오버라이드 연속성(S_CD) · Linked Ink 브리지(BRI) · 컷 아키타입 추천(PRS)</span>
          </span>
          <span
            data-testid="bg3d-blender-preflight-summary-badge"
            className="rounded-md border border-line bg-raised px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2"
          >
            {preflightReport.summaryBadgeKo}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-fg-2">콘티 아키타입:</span>
            {CUT_ARCHETYPE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={disabled}
                data-testid={`bg3d-blender-archetype-${opt.id}`}
                onClick={() => {
                  onSelectArchetypeId(opt.id);
                  onApplyArchetypePreset?.(opt.id);
                }}
                className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs ${
                  selectedArchetypeId === opt.id
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised"
                } ${MOTION_PRESS}`}
              >
                {opt.labelKo}
              </button>
            ))}
          </div>

          <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 py-1 text-xs">
            <input
              type="checkbox"
              disabled={disabled}
              data-testid="bg3d-blender-artistic-override-checkbox"
              checked={artisticOverride}
              onChange={(e) => onToggleArtisticOverride(e.target.checked)}
              className="accent-accent"
            />
            <Wand2 size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
            <span>예술적 허용(과장 구도) 오버라이드</span>
          </label>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <div
            data-testid="bg3d-blender-scd-readout"
            className="rounded-lg border border-line bg-panel/60 p-2.5"
          >
            <div className="font-medium tabular-nums text-fg">
              1. Shot 연속성 (S_CD = {preflightReport.shotContinuity.continuityDriftScore})
            </div>
            <p className="mt-1 text-xs leading-5 text-fg-2">
              {preflightReport.shotContinuity.remediationKo}
            </p>
          </div>

          <div
            data-testid="bg3d-blender-bri-readout"
            className="rounded-lg border border-line bg-panel/60 p-2.5"
          >
            <div className="inline-flex items-center gap-1.5 font-medium tabular-nums text-fg">
              <Link2 size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
              <span>
                2. Linked Ink (BRI = {preflightReport.linkedInkBridge.bridgeReliabilityIndex})
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-fg-2">
              {preflightReport.linkedInkBridge.remediationKo}
            </p>
          </div>

          <div
            data-testid="bg3d-blender-prs-readout"
            className="rounded-lg border border-line bg-panel/60 p-2.5"
          >
            <div className="inline-flex items-center gap-1.5 font-medium tabular-nums text-fg">
              <CheckCircle2 size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
              <span>
                3. 추천 매칭 (PRS = {preflightReport.archetypeRecommendation.presetRecommendationScore}점)
              </span>
            </div>
            <p className="mt-1 text-xs leading-5 text-fg-2">
              {preflightReport.archetypeRecommendation.rationaleKo}
            </p>
          </div>
        </div>
      </div>

      <div
        data-testid="bg3d-blender-phase3-multipass-rights-panel"
        className="flex flex-col gap-2 rounded-xl border border-line bg-card p-3 text-xs [word-break:keep-all]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-semibold text-fg">
            <FileCheck2 size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            <span>8-Pass PSD · Rights BOM · 세로 스크롤(B_SZ) · 3대 랩스 정합성(X_LABS)</span>
          </span>
          <span
            data-testid="bg3d-blender-rights-bom-badge"
            className="rounded-md border border-line bg-raised px-2 py-0.5 font-mono text-xs tabular-nums text-fg-2"
          >
            {rightsBomAudit.summaryKo}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-fg-2">PSD 렌더 품질:</span>
            {QUALITY_TIER_OPTIONS.map((tier) => (
              <button
                key={tier.id}
                type="button"
                disabled={disabled}
                data-testid={`bg3d-blender-psd-tier-${tier.id}`}
                onClick={() => {
                  onSelectRenderQualityTier(tier.id);
                  onStatusChange?.(`PSD 렌더 품질 전환: ${tier.labelKo}`);
                }}
                className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs ${
                  renderQualityTier === tier.id
                    ? "border-accent bg-raised font-medium text-fg"
                    : "border-line bg-panel text-fg-2 hover:bg-raised"
                } ${MOTION_PRESS}`}
              >
                {tier.labelKo}
              </button>
            ))}
          </div>

          <span
            data-testid="bg3d-blender-multipass-readout"
            className="font-mono text-xs tabular-nums text-fg-2"
          >
            {multiPassPlan.summaryKo}
          </span>
        </div>

        <div
          data-testid="bg3d-blender-phase4-scroll-pacing-readout"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel/50 px-3 py-2 text-xs"
        >
          <span className="inline-flex items-center gap-2 font-medium tabular-nums text-fg">
            <MessageSquare size={16} strokeWidth={1.5} className="shrink-0 text-fg-3" aria-hidden />
            {scrollPacingPlan.summaryKo}
          </span>
          <span
            data-testid="bg3d-blender-live-sync-readout"
            className="font-mono tabular-nums text-fg-2"
          >
            {liveSyncBridge.summaryKo}
          </span>
        </div>

        <div
          data-testid="bg3d-blender-cross-labs-bridge-readout"
          data-telemetry-status={crossLabsReport ? "measured" : "pending"}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-raised/60 px-3 py-2 text-xs"
        >
          <span className="inline-flex items-center gap-2 font-medium text-fg">
            <Cpu size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            {crossLabsReport
              ? crossLabsReport.summaryBadgeKo
              : `Cross-Labs 실측 대기 (pending) · ${characterStatusSummaryKo} · ${brushStatusSummaryKo}`}
          </span>
          <span className="font-mono tabular-nums text-fg-2">
            {crossLabsReport
              ? crossLabsReport.productionReadySummaryKo
              : "캐릭터 작업실·브러시 랩 실측 완료 시 X_LABS 지수 자동 산출"}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-panel/60 px-3 py-2">
          <div className="flex flex-col gap-0.5">
            <span
              data-testid="bg3d-blender-remediation-readout"
              className="font-medium tabular-nums text-fg"
            >
              {autoRemediationPlan.summaryKo}
              {remediationAppliedCount > 0
                ? ` · 보정 적용 ${remediationAppliedCount}회 완료`
                : ""}
            </span>
            <span className="text-xs text-fg-3">
              자동 크레딧: {rightsBomAudit.autoAttributionCreditsKo.join(" · ")}
            </span>
          </div>

          <button
            type="button"
            disabled={disabled}
            data-testid="bg3d-blender-auto-remediation-btn"
            onClick={() => {
              onApplyAutoRemediation();
              onStatusChange?.(autoRemediationPlan.summaryKo);
            }}
            className={`inline-flex min-h-11 items-center gap-2 rounded-lg border border-line bg-raised px-3 py-1.5 text-xs font-medium text-fg hover:border-accent ${MOTION_PRESS}`}
          >
            <Wrench size={16} strokeWidth={1.5} className="shrink-0 text-fg-2" aria-hidden />
            <span>원클릭 자동 보정(Auto-Remediation) 적용</span>
          </button>
        </div>
      </div>
    </>
  );
}
