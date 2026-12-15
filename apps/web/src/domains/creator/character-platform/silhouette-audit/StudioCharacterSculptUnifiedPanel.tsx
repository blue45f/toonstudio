import "./character-sculpt-unified.css";

import { useId, useMemo, useRef, useState } from "react";
import { useInRouterContext, useLocation, useNavigate } from "react-router-dom";
import { useT } from "@/shared/lib/i18n";

import {
  applyBodyBasePreset,
  applyHandPose15DofPreset,
  buildCharacterShaperHandoffPayload,
  CHARACTER_BODY_BASE_PRESETS,
  CHARACTER_PROPORTION_AXIS_SPECS,
  computeMetricHeightMeters,
  countHandPoseDof,
  createCharacterShaperUnifiedState,
  HAIR_SCALP_PRESETS,
  HAND_FINGER_ORDER,
  HAND_POSE_15DOF_PRESETS,
  OUTFIT_BASE_OPTIONS,
  OUTFIT_MID_OPTIONS,
  OUTFIT_OUTER_OPTIONS,
  PAGE_CONSOLIDATION_AUDIT_MAP,
  PROP_ITEM_OPTIONS,
  PROP_SOCKET_OPTIONS,
  summarizePageConsolidationAudit,
  updateHairScalpFit,
  updateOutfitLayers,
  updateProportionAxis,
  updatePropSocket,
  validateCharacterExportCompliance,
  type CharacterExportFormat,
  type CharacterHandoffTarget,
  type CharacterShaperHandoffPayload,
  type CharacterShaperUnifiedState,
  type HairScalpPresetId,
  type HandActiveSide,
  type OutfitBaseLayerId,
  type OutfitMidLayerId,
  type OutfitOuterLayerId,
  type PageConsolidationFilter,
  type PropItemId,
  type PropSocketId,
} from "./character-sculpt-unified-engine";
import { characterShaperCanvasLocation } from "../sculpt-workspace/character-sculpt-entry";
import { CharacterShaperAuditTab } from "./CharacterSculptAuditTab";
import { CharacterShaperSilhouettePreview } from "./CharacterSculptSilhouettePreview";

type UnifiedWorkbenchTab = "shaper" | "page-audit";

const HAND_SIDE_LABELS: Record<HandActiveSide, string> = {
  both: "양손 동시",
  left: "왼손만",
  right: "오른손만",
};

const FINGER_LABELS: Record<(typeof HAND_FINGER_ORDER)[number], string> = {
  thumb: "엄지",
  index: "검지",
  middle: "중지",
  ring: "약지",
  pinky: "새끼",
};

function formatAxisReadout(axisId: string, value: number): string {
  if (axisId === "headRatio") return `${value.toFixed(1)}등신`;
  const sign = value > 0 ? "+" : "";
  return `${sign}${Math.round(value * 100)}%`;
}

export const CHARACTER_SHAPER_HANDOFF_STORAGE_KEY = "toonstudio:character-handoff:v1";

function shouldEnableInternalAuditByDefault(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("internalAudit") === "1";
  } catch {
    return false;
  }
}

function RouterHandoffNavigateAction({
  href,
  label,
  payload,
}: {
  readonly href: string;
  readonly label: string;
  readonly payload: CharacterShaperHandoffPayload;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const { search } = characterShaperCanvasLocation(new URLSearchParams(location.search));
  return (
    <button
      type="button"
      className="csu-btn csu-btn--primary mt-2"
      data-testid="csu-handoff-open-target-btn"
      onClick={() => navigate({ pathname: href, search }, { state: { characterHandoff: payload } })}
    >
      {label}
    </button>
  );
}

export interface StudioCharacterShaperUnifiedPanelProps {
  readonly showInternalAudit?: boolean;
}

/**
 * 툰스튜디오 3D 캐릭터 작업실의 빠른 프리셋과 스튜디오 전환 패널.
 *
 * - 한국 웹툰 6종 체형 베이스 · 8축 비율 · 헤어 밀착 · 의상 레이어 · 15-DOF 손 포즈 ·
 *   소품 소켓 · VRM 1.0/GLB 규격 검증 · 캔버스/배경 3D 스테이지 원클릭 전환
 */
export function StudioCharacterShaperUnifiedPanel({
  showInternalAudit,
}: StudioCharacterShaperUnifiedPanelProps = {}) {
  const uid = useId();
  const t = useT();
  const inRouter = useInRouterContext();
  const auditTabEnabled = showInternalAudit ?? shouldEnableInternalAuditByDefault();
  const [activeTab, setActiveTab] = useState<UnifiedWorkbenchTab>("shaper");
  const shaperTab = useRef<HTMLButtonElement>(null);
  const auditTab = useRef<HTMLButtonElement>(null);
  const [shaperState, setShaperState] = useState<CharacterShaperUnifiedState>(() =>
    createCharacterShaperUnifiedState("rofan-noble"),
  );
  const [exportFormat, setExportFormat] = useState<CharacterExportFormat>("vrm-1.0");
  const [prepared, setPrepared] = useState<{
    readonly draft: CharacterShaperUnifiedState;
    readonly payload: CharacterShaperHandoffPayload;
    readonly saved: boolean;
  } | null>(null);
  const lastHandoff = prepared?.draft === shaperState && prepared.payload.exportSpec.format === exportFormat
    ? prepared.payload
    : null;
  const [auditFilter, setAuditFilter] = useState<PageConsolidationFilter>("all");

  const sanitizedHeightMeters = useMemo(
    () => computeMetricHeightMeters(shaperState.proportions),
    [shaperState.proportions],
  );
  const exportReport = useMemo(
    () => validateCharacterExportCompliance(shaperState, exportFormat),
    [shaperState, exportFormat],
  );
  const handDofSummary = useMemo(
    () => countHandPoseDof(shaperState.handPose15Dof),
    [shaperState.handPose15Dof],
  );
  const auditSummary = useMemo(
    () => summarizePageConsolidationAudit(PAGE_CONSOLIDATION_AUDIT_MAP),
    [],
  );

  const activePreset =
    CHARACTER_BODY_BASE_PRESETS.find((preset) => preset.id === shaperState.bodyBaseId) ??
    CHARACTER_BODY_BASE_PRESETS[0]!;

  const handleDispatchHandoff = (target: CharacterHandoffTarget) => {
    const payload = buildCharacterShaperHandoffPayload(shaperState, target, exportFormat);
    let saved: boolean;
    try {
      window.sessionStorage.setItem(CHARACTER_SHAPER_HANDOFF_STORAGE_KEY, JSON.stringify(payload));
      saved = true;
    } catch {
      // 브라우저가 저장을 막아도 현재 탭의 이동 상태로 초안을 전달할 수 있다.
      saved = false;
    }
    setPrepared({ draft: shaperState, payload, saved });
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>) => {
    let next: UnifiedWorkbenchTab;
    switch (event.key) {
      case "Home":
        next = "shaper";
        break;
      case "End":
        next = "page-audit";
        break;
      case "ArrowLeft":
      case "ArrowRight":
        next = event.currentTarget === shaperTab.current ? "page-audit" : "shaper";
        break;
      default:
        return;
    }
    event.preventDefault();
    setActiveTab(next);
    (next === "shaper" ? shaperTab : auditTab).current?.focus();
  };

  return (
    <div className="csu-shell" data-testid="studio-character-shaper-unified-panel">
      <div className="csu-body">
        <header className="csu-header">
          <div>
            <p className="csu-kicker">
              체형 · 손 포즈 · 의상 · 소품
            </p>
            <h2 id={`${uid}-title`} className="csu-title">캐릭터 실루엣 초안</h2>
            <p className="csu-subtitle">
              여섯 가지 체형에서 시작해 키와 등신을 맞춰 보세요. 실제 모델과 의상은 3D 캐릭터에서 고를 수 있어요.
            </p>
          </div>
          <div className="csu-header-badges">
            <span className="csu-badge csu-num" data-testid="csu-height-badge">
              {activePreset.labelKo} · {sanitizedHeightMeters.toFixed(2)}m
            </span>
            <span
              className="csu-badge csu-num"
              data-tone={exportReport.passed ? "good" : "warn"}
              data-testid="csu-compliance-badge"
            >
              {exportReport.passed
                ? `${exportFormat === "vrm-1.0" ? "VRM 1.0" : "GLB 2.0"} 초안 설정 확인`
                : "규격 점검 필요"}
            </span>
          </div>
        </header>

        {auditTabEnabled ? (
          <div className="csu-tablist" role="tablist" aria-label="통합 3D 캐릭터 조형 및 페이지 정본 지도 탭">
            <button
              id={`${uid}-tab-shaper`}
              ref={shaperTab}
              type="button"
              role="tab"
              className="csu-tab"
              aria-selected={activeTab === "shaper"}
              aria-controls={`${uid}-panel-shaper`}
              tabIndex={activeTab === "shaper" ? 0 : -1}
              onClick={() => setActiveTab("shaper")}
              onKeyDown={handleTabKeyDown}
            >
              {t("route.shaper", "3D 캐릭터 작업실")}
            </button>
            <button
              id={`${uid}-tab-audit`}
              ref={auditTab}
              type="button"
              role="tab"
              className="csu-tab"
              aria-selected={activeTab === "page-audit"}
              aria-controls={`${uid}-panel-audit`}
              tabIndex={activeTab === "page-audit" ? 0 : -1}
              onClick={() => setActiveTab("page-audit")}
              onKeyDown={handleTabKeyDown}
            >
              페이지 중복 정리 · 단일 정본 지도 ({auditSummary.groupCount}대 구간)
            </button>
          </div>
        ) : null}

        {!auditTabEnabled || activeTab === "shaper" ? (
          <section
            id={`${uid}-panel-shaper`}
            role={auditTabEnabled ? "tabpanel" : "region"}
            aria-labelledby={auditTabEnabled ? `${uid}-tab-shaper` : `${uid}-title`}
            data-testid="csu-shaper-tabpanel"
            className="csu-shaper-grid"
          >
            <aside className="csu-card">
              <div>
                <h3 className="csu-section-heading">실시간 비율 · 접지 미리보기</h3>
                <p className="csu-section-caption">{activePreset.summaryKo}</p>
              </div>

              <CharacterShaperSilhouettePreview state={shaperState} heightMeters={sanitizedHeightMeters} />

              <div className="csu-stage-meta csu-num">
                <div className="csu-stat-cell">
                  <span className="csu-stat-label">등신 · 신장</span>
                  <span className="csu-stat-value">
                    {shaperState.proportions.headRatio.toFixed(1)}등신 · {sanitizedHeightMeters.toFixed(2)}m
                  </span>
                </div>
                <div className="csu-stat-cell">
                  <span className="csu-stat-label">손 포즈 자유도</span>
                  <span className="csu-stat-value">
                    {handDofSummary.finiteDof}-DOF · 평균 {handDofSummary.averageCurlDeg}°
                  </span>
                </div>
                <div className="csu-stat-cell">
                  <span className="csu-stat-label">헤어 두피 간격</span>
                  <span className="csu-stat-value">
                    {shaperState.hair.scalpOffsetMm.toFixed(1)}mm · ×{shaperState.hair.volumeScale.toFixed(2)}
                  </span>
                </div>
                <div className="csu-stat-cell">
                  <span className="csu-stat-label">의상 클리핑 여유</span>
                  <span className="csu-stat-value">{shaperState.outfit.clothClearanceMm.toFixed(1)}mm</span>
                </div>
              </div>

              <button
                type="button"
                className="csu-btn"
                onClick={() => setShaperState(createCharacterShaperUnifiedState(shaperState.bodyBaseId))}
              >
                현재 베이스 기본값 복원
              </button>
            </aside>

            <div className="flex min-w-0 flex-col gap-4">
              <div className="csu-card">
                <div>
                  <h3 className="csu-section-heading">1. 한국 웹툰 대표 6종 체형 베이스</h3>
                  <p className="csu-section-caption">
                    장르에 맞는 기준 체형을 고르면 8축 비율, 헤어, 의상, 15-DOF 손 포즈·소품이 함께 맞춰져요.
                  </p>
                </div>
                <div className="csu-preset-grid" role="group" aria-label="웹툰 체형 베이스 프리셋">
                  {CHARACTER_BODY_BASE_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      className="csu-chip"
                      aria-pressed={shaperState.bodyBaseId === preset.id}
                      data-testid={`csu-base-${preset.id}`}
                      onClick={() => setShaperState((current) => applyBodyBasePreset(current, preset.id))}
                    >
                      <span>{preset.labelKo}</span>
                      <span className="csu-chip-sub">
                        {preset.genreTagKo} · {preset.proportions.headRatio.toFixed(1)}등신
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="csu-card">
                <div>
                  <h3 className="csu-section-heading">2. 체형·비율 8축 정밀 조절</h3>
                  <p className="csu-section-caption">
                    등신(5.5~8.5)과 상·하체, 얼굴 비율 8축을 조정하면 미터 신장과 접지 규격이 자동 재계산돼요.
                  </p>
                </div>
                <div className="csu-slider-grid">
                  {CHARACTER_PROPORTION_AXIS_SPECS.map((spec) => {
                    const inputId = `${uid}-axis-${spec.id}`;
                    const value = shaperState.proportions[spec.id];
                    return (
                      <div key={spec.id} className="csu-slider-item">
                        <div className="csu-slider-head">
                          <label htmlFor={inputId}>{spec.labelKo}</label>
                          <span className="csu-num" data-testid={`csu-axis-value-${spec.id}`}>
                            {formatAxisReadout(spec.id, value)}
                          </span>
                        </div>
                        <input
                          id={inputId}
                          type="range"
                          className="csu-range"
                          min={spec.min}
                          max={spec.max}
                          step={spec.step}
                          value={value}
                          aria-label={spec.labelKo}
                          onChange={(event) =>
                            setShaperState((current) =>
                              updateProportionAxis(current, spec.id, Number(event.target.value)),
                            )
                          }
                        />
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="csu-detail-grid">
                <div className="csu-card">
                  <h3 className="csu-section-heading">3. 헤어 두피 밀착 · 의상 3단 레이어</h3>
                  <div className="csu-field-row">
                    <label className="csu-field-label" htmlFor={`${uid}-hair-preset`}>
                      헤어 스타일
                    </label>
                    <select
                      id={`${uid}-hair-preset`}
                      className="csu-select"
                      value={shaperState.hair.presetId}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updateHairScalpFit(current, {
                            presetId: event.target.value as HairScalpPresetId,
                          }),
                        )
                      }
                    >
                      {HAIR_SCALP_PRESETS.map((hair) => (
                        <option key={hair.id} value={hair.id}>
                          {hair.labelKo}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="csu-slider-item">
                    <div className="csu-slider-head">
                      <label htmlFor={`${uid}-scalp-offset`}>두피 밀착 간격</label>
                      <span className="csu-num">{shaperState.hair.scalpOffsetMm.toFixed(1)}mm</span>
                    </div>
                    <input
                      id={`${uid}-scalp-offset`}
                      type="range"
                      className="csu-range"
                      min={0.5}
                      max={8}
                      step={0.1}
                      value={shaperState.hair.scalpOffsetMm}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updateHairScalpFit(current, { scalpOffsetMm: Number(event.target.value) }),
                        )
                      }
                    />
                  </div>

                  <div className="csu-field-row">
                    <label className="csu-field-label" htmlFor={`${uid}-outfit-base`}>
                      이너 레이어
                    </label>
                    <select
                      id={`${uid}-outfit-base`}
                      className="csu-select"
                      value={shaperState.outfit.baseLayer}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updateOutfitLayers(current, {
                            baseLayer: event.target.value as OutfitBaseLayerId,
                          }),
                        )
                      }
                    >
                      {OUTFIT_BASE_OPTIONS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.labelKo}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="csu-field-row">
                    <label className="csu-field-label" htmlFor={`${uid}-outfit-mid`}>
                      미들 레이어
                    </label>
                    <select
                      id={`${uid}-outfit-mid`}
                      className="csu-select"
                      value={shaperState.outfit.midLayer}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updateOutfitLayers(current, {
                            midLayer: event.target.value as OutfitMidLayerId,
                          }),
                        )
                      }
                    >
                      {OUTFIT_MID_OPTIONS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.labelKo}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="csu-field-row">
                    <label className="csu-field-label" htmlFor={`${uid}-outfit-outer`}>
                      아우터 레이어
                    </label>
                    <select
                      id={`${uid}-outfit-outer`}
                      className="csu-select"
                      value={shaperState.outfit.outerLayer}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updateOutfitLayers(current, {
                            outerLayer: event.target.value as OutfitOuterLayerId,
                          }),
                        )
                      }
                    >
                      {OUTFIT_OUTER_OPTIONS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.labelKo}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="csu-card">
                  <h3 className="csu-section-heading">4. 15-DOF 손 포즈 · 소품 소켓 장착</h3>
                  <div className="csu-chip-row" role="group" aria-label="15-DOF 손 포즈 프리셋">
                    {HAND_POSE_15DOF_PRESETS.map((pose) => (
                      <button
                        key={pose.id}
                        type="button"
                        className="csu-chip csu-chip--inline"
                        aria-pressed={shaperState.handPose15Dof.presetId === pose.id}
                        data-testid={`csu-hand-${pose.id}`}
                        onClick={() =>
                          setShaperState((current) => applyHandPose15DofPreset(current, pose.id))
                        }
                      >
                        {pose.labelKo}
                      </button>
                    ))}
                  </div>

                  <div className="csu-chip-row" role="group" aria-label="활성 손 방향">
                    {(["both", "left", "right"] as const).map((side) => (
                      <button
                        key={side}
                        type="button"
                        className="csu-chip csu-chip--inline"
                        aria-pressed={shaperState.handPose15Dof.activeHand === side}
                        onClick={() =>
                          setShaperState((current) =>
                            applyHandPose15DofPreset(current, current.handPose15Dof.presetId, side),
                          )
                        }
                      >
                        {HAND_SIDE_LABELS[side]}
                      </button>
                    ))}
                  </div>

                  <p className="csu-section-caption csu-num" data-testid="csu-finger-summary">
                    {HAND_FINGER_ORDER.map(
                      (finger) =>
                        `${FINGER_LABELS[finger]} ${shaperState.handPose15Dof.fingers[finger].proximalCurlDeg}°`,
                    ).join(" · ")}
                  </p>

                  <div className="csu-field-row">
                    <label className="csu-field-label" htmlFor={`${uid}-prop-socket`}>
                      소품 부착 소켓
                    </label>
                    <select
                      id={`${uid}-prop-socket`}
                      className="csu-select"
                      value={shaperState.propSocket.socketId}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updatePropSocket(current, { socketId: event.target.value as PropSocketId }),
                        )
                      }
                    >
                      {PROP_SOCKET_OPTIONS.map((socket) => (
                        <option key={socket.id} value={socket.id}>
                          {socket.labelKo}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="csu-field-row">
                    <label className="csu-field-label" htmlFor={`${uid}-prop-item`}>
                      장착 소품
                    </label>
                    <select
                      id={`${uid}-prop-item`}
                      className="csu-select"
                      value={shaperState.propSocket.propId}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updatePropSocket(current, { propId: event.target.value as PropItemId }),
                        )
                      }
                    >
                      {PROP_ITEM_OPTIONS.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.labelKo}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="csu-slider-item">
                    <div className="csu-slider-head">
                      <label htmlFor={`${uid}-prop-scale`}>소품 배율</label>
                      <span className="csu-num">×{shaperState.propSocket.scale.toFixed(2)}</span>
                    </div>
                    <input
                      id={`${uid}-prop-scale`}
                      type="range"
                      className="csu-range"
                      min={0.5}
                      max={1.8}
                      step={0.05}
                      value={shaperState.propSocket.scale}
                      onChange={(event) =>
                        setShaperState((current) =>
                          updatePropSocket(current, { scale: Number(event.target.value) }),
                        )
                      }
                    />
                  </div>
                </div>
              </div>

              <div className="csu-card">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="csu-section-heading">
                      5. 초안 확인과 작업실 선택
                    </h3>
                    <p className="csu-section-caption">
                      선택한 규격에 맞춰 입력값을 확인해요. 배경에서 키와 등신을 참고할 수 있고, 원고에는 아직 레이어가 추가되지 않아요.
                    </p>
                  </div>
                  <div className="csu-chip-row" role="group" aria-label="초안 형식 선택">
                    {(["vrm-1.0", "glb-2.0"] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        className="csu-chip csu-chip--inline"
                        aria-pressed={exportFormat === fmt}
                        onClick={() => setExportFormat(fmt)}
                      >
                        {fmt === "vrm-1.0" ? "VRM 1.0" : "GLB 2.0"}
                      </button>
                    ))}
                  </div>
                </div>

                <ul className="csu-check-list" aria-label="초안 설정 확인 목록">
                  {exportReport.checks.filter((check) => check.id !== "manifold").map((check) => (
                    <li key={check.id} className="csu-check-item" data-passed={check.passed}>
                      <strong>
                        {check.passed ? "통과" : "주의"} · {check.labelKo}
                      </strong>
                      <span className="csu-chip-sub csu-num">{check.detailKo}</span>
                    </li>
                  ))}
                </ul>

                <div className="csu-action-bar">
                  <button
                    type="button"
                    className="csu-btn csu-btn--primary"
                    data-testid="csu-handoff-canvas-btn"
                    onClick={() => handleDispatchHandoff("studio-canvas-2d")}
                  >
                    2D 원고용 초안 준비
                  </button>
                  <button
                    type="button"
                    className="csu-btn csu-btn--secondary"
                    data-testid="csu-handoff-bg3d-btn"
                    onClick={() => handleDispatchHandoff("studio-bg3d-stage")}
                  >
                    3D 배경용 초안 준비
                  </button>
                </div>

                {lastHandoff ? (
                  <div className="csu-handoff-banner" role="status" data-testid="csu-handoff-status">
                    <p className="m-0 font-bold">
                      {lastHandoff.target === "studio-canvas-2d" ? "2D 원고용" : "3D 배경용"} 초안을
                      {prepared?.saved ? " 이 탭에 저장했어요." : " 준비했어요. 브라우저에 저장할 수 없어 이 화면을 닫으면 사라져요."}
                    </p>
                    <p className="mt-1 mb-0 text-xs text-fg-2 csu-num">
                      {activePreset.labelKo} · {Math.round(lastHandoff.metricHeightMeters * 100)}cm ·{" "}
                      {lastHandoff.proportions.headRatio.toFixed(1)}등신 · {exportFormat === "vrm-1.0" ? "VRM 1.0" : "GLB 2.0"}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      {inRouter ? (
                        <RouterHandoffNavigateAction
                          href={lastHandoff.targetRoute}
                          payload={lastHandoff}
                          label={lastHandoff.target === "studio-canvas-2d" ? "2D 원고 열기" : "3D 배경에서 키와 등신 보기"}
                        />
                      ) : (
                        <a
                          href={lastHandoff.targetRoute}
                          className="csu-btn csu-btn--primary"
                          data-testid="csu-handoff-open-target-btn"
                        >
                          {lastHandoff.target === "studio-canvas-2d" ? "2D 원고 열기" : "3D 배경에서 키와 등신 보기"}
                        </a>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          </section>
        ) : (
          <CharacterShaperAuditTab
            panelId={`${uid}-panel-audit`}
            tabId={`${uid}-tab-audit`}
            auditSummary={auditSummary}
            auditFilter={auditFilter}
            onSelectFilter={setAuditFilter}
          />
        )}
      </div>
    </div>
  );
}
