import { CheckCircle2, Scissors, ShieldAlert, Compass } from "lucide-react";
import { useMemo, useState } from "react";

import {
  applyCc0AssetSubstitutions,
  FIVE_PLATFORM_PREFLIGHT_PRESETS,
  planSmartCutSafeSlices,
  runUnifiedFivePlatformPreflight,
  SMART_SLICE_DEFAULT_TARGET_HEIGHT_PX,
  type EpisodeCutInput,
  type PreflightRightsBomAsset,
  type RightsBomSubstitutionRecord,
  type UnifiedPreflightPresetId,
} from "./platform-preflight-reflow-engine";
import { StudioStripStitchAndProvenanceCard } from "./StudioStripStitchAndProvenanceCard";

export interface StudioSmartSliceAndRightsSectionProps {
  readonly cuts: readonly EpisodeCutInput[];
  readonly initialRightsBomAssets?: readonly PreflightRightsBomAsset[];
}

function presetBadgeClass(status: "READY" | "NEEDS_FIX" | "BLOCKED"): string {
  if (status === "READY") return "ppf-badge ppf-badge-good";
  if (status === "NEEDS_FIX") return "ppf-badge ppf-badge-warn";
  return "ppf-badge ppf-badge-bad";
}

/**
 * 5대 통합 출판 프리플라이트 프리셋 · Rights BOM 비상업/미확인 차단 및 CC0 1클릭 대체 ·
 * 1,280px 스마트 컷-세이프 슬라이서 관제 섹션.
 */
export function StudioSmartSliceAndRightsSection({
  cuts,
  initialRightsBomAssets,
}: StudioSmartSliceAndRightsSectionProps) {
  const [presetId, setPresetId] = useState<UnifiedPreflightPresetId>("naver");
  const [cc0Replaced, setCc0Replaced] = useState(false);

  const baseRightsAssets = useMemo<readonly PreflightRightsBomAsset[]>(
    () => initialRightsBomAssets ?? [],
    [initialRightsBomAssets],
  );
  const hasConnectedRightsAssets = baseRightsAssets.length > 0;

  const substitutionOutcome = useMemo(
    () => applyCc0AssetSubstitutions(baseRightsAssets),
    [baseRightsAssets],
  );

  const activeRightsAssets = cc0Replaced ? substitutionOutcome.updatedAssets : baseRightsAssets;
  const appliedSubstitutions: readonly RightsBomSubstitutionRecord[] = cc0Replaced
    ? substitutionOutcome.substitutions
    : [];

  const unifiedResult = useMemo(
    () =>
      runUnifiedFivePlatformPreflight({
        presetId,
        cuts,
        rightsBomAssets: activeRightsAssets,
      }),
    [activeRightsAssets, cuts, presetId],
  );

  const smartSliceSummary = useMemo(
    () =>
      unifiedResult.smartSlicePlan ??
      planSmartCutSafeSlices(cuts, {
        targetSliceHeightPx: SMART_SLICE_DEFAULT_TARGET_HEIGHT_PX,
        maxSliceHeightPx: SMART_SLICE_DEFAULT_TARGET_HEIGHT_PX,
      }),
    [cuts, unifiedResult.smartSlicePlan],
  );

  return (
    <div className="ppf-section" data-testid="ppf-smart-slice-rights-section">
      {/* 주요 플랫폼 출고 기준 */}
      <article className="ppf-card" data-testid="ppf-five-presets">
        <div className="ppf-header">
          <div>
            <h4 className="ppf-title [word-break:keep-all]">주요 플랫폼 출고 기준 한 번에 보기</h4>
            <p className="ppf-subtitle [word-break:keep-all]" data-testid="ppf-five-preset-summary">
              {unifiedResult.preset.summaryKo}
            </p>
          </div>
          <span
            className={
              !hasConnectedRightsAssets && unifiedResult.status === "READY"
                ? "ppf-badge ppf-badge-warn"
                : presetBadgeClass(unifiedResult.status)
            }
            data-testid="ppf-five-preset-status"
          >
            {unifiedResult.status === "BLOCKED"
              ? "소재 사용권 확인 필요"
              : !hasConnectedRightsAssets
                ? "소재 미확인"
                : unifiedResult.status === "READY"
                  ? "출고 가능"
                  : "규격 변환 필요"}
          </span>
        </div>

        <div className="ppf-chip-row" role="group" aria-label="주요 플랫폼 출고 기준 선택">
          {FIVE_PLATFORM_PREFLIGHT_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className="ppf-chip min-h-11 [word-break:keep-all]"
              aria-pressed={presetId === preset.id}
              data-testid={`ppf-five-preset-${preset.id}`}
              onClick={() => setPresetId(preset.id)}
            >
              {preset.labelKo}
            </button>
          ))}
        </div>

        <ul className="ppf-list" aria-label="선택한 플랫폼 출고 점검 결과">
          {unifiedResult.blockingReasonsKo.map((reason, idx) => (
            <li key={`block-${idx}`} className="ppf-list-item">
              <span>{reason}</span>
              <span className="ppf-badge ppf-badge-bad">출고 차단</span>
            </li>
          ))}
          {unifiedResult.checkMessagesKo.map((msg, idx) => (
            <li key={`chk-${idx}`} className="ppf-list-item">
              <span>{msg}</span>
              <span className="ppf-badge ppf-badge-info">{unifiedResult.preset.requiredColorSpace}</span>
            </li>
          ))}
        </ul>
      </article>

      {/* 상업 출고 불가 소재 확인 & 무료(CC0) 대체 추천 */}
      <article className="ppf-card" data-testid="ppf-rights-bom-section">
        <div className="ppf-header">
          <div>
            <h4 className="ppf-title [word-break:keep-all]">상업 출고 불가 소재 확인 · 무료(CC0) 대체 추천</h4>
            <p className="ppf-subtitle [word-break:keep-all]" data-testid="ppf-rights-bom-summary">
              {hasConnectedRightsAssets
                ? unifiedResult.rightsBomAudit.summaryKo
                : "실제 원고 소재를 연결해 점검하세요. 연결된 소재 출처가 없어 통과로 간주하지 않아요."}
            </p>
          </div>
          <span
            className={
              unifiedResult.rightsBomAudit.exportBlocked
                ? "ppf-badge ppf-badge-bad tabular-nums"
                : hasConnectedRightsAssets
                  ? "ppf-badge ppf-badge-good tabular-nums"
                  : "ppf-badge ppf-badge-warn tabular-nums"
            }
            data-testid="ppf-rights-bom-status"
          >
            {unifiedResult.rightsBomAudit.exportBlocked ? (
              <>
                <ShieldAlert size={13} aria-hidden="true" />
                차단 {unifiedResult.rightsBomAudit.blockedCount}건
              </>
            ) : hasConnectedRightsAssets ? (
              <>
                <CheckCircle2 size={13} aria-hidden="true" />
                전체 통과
              </>
            ) : (
              <>
                <ShieldAlert size={13} aria-hidden="true" />
                소재 미연결
              </>
            )}
          </span>
        </div>

        <div className="ppf-chip-row">
          <button
            type="button"
            className={cc0Replaced || substitutionOutcome.substitutions.length === 0 ? "ppf-btn min-h-11 [word-break:keep-all]" : "ppf-btn ppf-btn-primary min-h-11 [word-break:keep-all]"}
            data-testid="ppf-rights-apply-cc0"
            disabled={!cc0Replaced && substitutionOutcome.substitutions.length === 0}
            onClick={() => setCc0Replaced((prev) => !prev)}
          >
            <Compass size={14} aria-hidden="true" />
            {cc0Replaced
              ? "원래 소재 목록으로 되돌리기"
              : `출고 불가 소재 ${substitutionOutcome.substitutions.length}건을 무료(CC0) 소재로 바꾸기`}
          </button>
        </div>

        {hasConnectedRightsAssets ? (
          <ul className="ppf-list" aria-label="사용 소재 권리 점검 목록">
            {unifiedResult.rightsBomAudit.items.map((item) => (
              <li key={item.asset.assetId} className="ppf-list-item">
                <span>
                  <strong>{item.asset.name}</strong> ({item.asset.licenseCode})
                  {item.recommendedCc0
                    ? ` → 추천 무료 소재(CC0): ${item.recommendedCc0.nameKo} (${item.matchReasonKo})`
                    : " · 상업 출고 가능"}
                </span>
                <span
                  className={
                    item.status === "BLOCKED" ? "ppf-badge ppf-badge-bad" : "ppf-badge ppf-badge-good"
                  }
                >
                  {item.status === "BLOCKED" ? "출고 차단" : "통과"}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ppf-kpi-meta [word-break:keep-all]" data-testid="ppf-rights-bom-empty">
            실제 원고 소재를 연결해 점검하세요. 현재 등록된 Rights BOM 소재가 없어 출고 통과로 판정하지 않아요.
          </p>
        )}

        {appliedSubstitutions.length > 0 ? (
          <p className="ppf-kpi-meta [word-break:keep-all]" data-testid="ppf-rights-substitution-log">
            무료(CC0) 대체 적용: {appliedSubstitutions.map((s) => `${s.originalName} → ${s.replacedByNameKo}`).join(" / ")}
          </p>
        ) : null}
      </article>

      {/* 말풍선·얼굴 피해 자동 세로 자르기 */}
      <article className="ppf-card" data-testid="ppf-smart-slicer-section">
        <div className="ppf-header">
          <div>
            <h4 className="ppf-title [word-break:keep-all]">말풍선·얼굴 피해 자동 세로 자르기</h4>
            <p className="ppf-subtitle [word-break:keep-all]">
              말풍선과 인물 얼굴을 자르지 않도록 빈 여백을 찾아 세로 원고를 자동으로 나눠요.
            </p>
          </div>
          <span className="ppf-badge ppf-badge-info tabular-nums" data-testid="ppf-smart-slicer-count">
            <Scissors size={13} aria-hidden="true" />
            {smartSliceSummary.totalSlices}장 분할
          </span>
        </div>

        <div className="ppf-kpi-grid">
          <div className="ppf-kpi-card">
            <span className="ppf-kpi-label">말풍선 잘림 피함</span>
            <span className="ppf-kpi-value tabular-nums" data-testid="ppf-smart-balloon-avoid">
              {smartSliceSummary.balloonAvoidanceCount}건
            </span>
            <span className="ppf-kpi-meta tabular-nums">16px 안전 여백 확보</span>
          </div>
          <div className="ppf-kpi-card">
            <span className="ppf-kpi-label">인물 눈높이 보호</span>
            <span className="ppf-kpi-value tabular-nums" data-testid="ppf-smart-eye-avoid">
              {smartSliceSummary.eyeLevelAvoidanceCount}건
            </span>
            <span className="ppf-kpi-meta tabular-nums">20px 얼굴 보호 여백</span>
          </div>
          <div className="ppf-kpi-card">
            <span className="ppf-kpi-label">여백 맞춤 분할</span>
            <span className="ppf-kpi-value tabular-nums" data-testid="ppf-smart-gutter-snap">
              {smartSliceSummary.gutterSnappedCount}건
            </span>
            <span className="ppf-kpi-meta tabular-nums">여백 안정도 {smartSliceSummary.averageSeamEnergy}</span>
          </div>
          <div className="ppf-kpi-card">
            <span className="ppf-kpi-label">분할 확인 번호</span>
            <span className="ppf-kpi-value font-mono tabular-nums">{smartSliceSummary.fingerprint.slice(0, 12)}</span>
            <span className="ppf-kpi-meta tabular-nums">최대 높이 ≤ {smartSliceSummary.maxSliceHeightPx}px</span>
          </div>
        </div>
      </article>

      <StudioStripStitchAndProvenanceCard cuts={cuts} />
    </div>
  );
}
