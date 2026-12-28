import {
  inspectMeshIntegrity,
  raycastMeshClosest,
  type Vec3,
} from "./studio-mesh-integrity-bvh";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { StudioAsset3dRigFilePanel } from "./StudioAsset3dRigFilePanel";
import { useState, type CSSProperties, type ReactElement } from "react";

import type {
  StudioAsset3dTwoBoneIkResult,
  evaluateAsset3dMultiViewFramePlan,
} from "./studio-asset3d-decal-ik-turntable-engine";
import {
  STUDIO_ASSET3D_BONE_VISUALIZER_METRICS,
  computeAsset3dUvSeamLineIndices,
  computeAsset3dWireframeLineIndices,
  evaluateAsset3dEnvironmentMatcapTint,
} from "./studio-asset3d-geometry-rig-engine";
import {
  STUDIO_ASSET3D_DCC_BRIDGE_PORTS,
  STUDIO_ASSET3D_REMESH_UNWRAP_METRICS,
  STUDIO_ASSET3D_SLICER_SPECS,
  computeAsset3dDagEdgeBezierGeometry,
  evaluateAsset3dAiUnwrapPlan,
  evaluateAsset3dRemeshConfig,
  resolveAsset3dPivotToBottom,
  scheduleAsset3dDagTopologicalWave,
  selectAsset3dBestTrackingBone,
  type StudioAsset3dAssetOutputType,
  type StudioAsset3dSlicerName,
} from "./studio-asset3d-map-adjust-bridge-dag-engine";
import {
  STUDIO_ASSET3D_SKIN_WEIGHT_BRUSH_METRICS,
  detectAsset3dMultiviewPosition,
  type StudioAsset3dMeshNormalAuditReport,
  type StudioAsset3dSubmeshExtractionResult,
  type StudioAsset3dWeightBrushMode,
} from "./studio-asset3d-weight-paint-pbr-engine";
import type {
  StudioAsset3dWorkbenchMode,
} from "./StudioAsset3dInspectorWorkbench";
import {
  StudioAsset3dWorkflowMcpExportSection,
  type StudioAsset3dWorkflowMcpExportSectionProps,
} from "./StudioAsset3dWorkflowMcpExportSection";

const WEIGHT_BRUSH_MODES: ReadonlyArray<{
  readonly id: StudioAsset3dWeightBrushMode;
  readonly labelKo: string;
}> = Object.freeze([
  { id: "add", labelKo: "더하기 (Add)" },
  { id: "subtract", labelKo: "빼기 (Sub)" },
  { id: "smooth", labelKo: "스무스 (Smooth)" },
  { id: "set", labelKo: "고정값 (Set)" },
]);

const ANIMATION_CLIPS = Object.freeze([
  { id: "idle_breath", labelKo: "기본 호흡 (Idle Breath)", family: "locomotion" },
  { id: "webtoon_run", labelKo: "질주 액션 (Sprint)", family: "action" },
  { id: "sword_slash", labelKo: "검술 베기 (Sword Slash)", family: "combat" },
  { id: "dramatic_turn", labelKo: "드라마틱 뒤돌아보기", family: "drama" },
]);

const MULTIVIEW_SAMPLE_FILES = Object.freeze([
  "hero_front_ortho.png",
  "hero_left_side.png",
  "hero_right_side.png",
  "hero_back_cape.png",
]);

const SAMPLE_UV_SEAM_INDICES = computeAsset3dUvSeamLineIndices(
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
  [0, 0, 1, 0, 0, 1, 0.2, 0.2, 1, 1, 0.2, 0.9],
);
const SAMPLE_QUAD_WIREFRAME_INDICES = computeAsset3dWireframeLineIndices({
  vertexCount: 6,
  faceTopology: "quad",
});
const SAMPLE_ENV_MATCAP_TINT = evaluateAsset3dEnvironmentMatcapTint(
  [0.82, 0.78, 0.75],
  [0.95, 0.88, 0.76],
  0.85,
);

const DEFAULT_TRACKING_CANDIDATES = Object.freeze([
  { boneName: "mixamorig:Hips", hierarchyDepth: 1, values: [0, 1, 0, 0, 1, 1.4, 0, 1, 2.8] },
  { boneName: "mixamorig:Spine", hierarchyDepth: 2, values: [0, 1.2, 0, 0, 1.2, 2.5] },
  { boneName: "mixamorig:Head", hierarchyDepth: 4, values: [0, 1.7, 0, 0, 1.7, 4.0] },
]);

const DAG_SAMPLE_NODES = Object.freeze([
  { id: "concept_img", x: 12, y: 18, width: 108, height: 44 },
  { id: "varco_mesh", x: 164, y: 18, width: 108, height: 44 },
  { id: "auto_rig", x: 316, y: 18, width: 108, height: 44 },
]);

const DAG_SAMPLE_EDGES = Object.freeze([
  { from: "concept_img", to: "varco_mesh" },
  { from: "varco_mesh", to: "auto_rig" },
]);

function createRangeTrackStyle(min: number, max: number, extra?: CSSProperties): CSSProperties {
  return {
    "--attr-min": String(min),
    "--attr-max": String(max),
    ...extra,
  } as CSSProperties;
}

export interface StudioAsset3dWorkbenchSecondaryPanelsProps {
  readonly baseId: string;
  readonly studioMode: StudioAsset3dWorkbenchMode;
  readonly weightBrushMode: StudioAsset3dWeightBrushMode;
  readonly onWeightBrushModeChange: (mode: StudioAsset3dWeightBrushMode) => void;
  readonly weightBrushSizePx: number;
  readonly onWeightBrushSizePxChange: (sizePx: number) => void;
  readonly weightBrushStrength: number;
  readonly onWeightBrushStrengthChange: (strength: number) => void;
  readonly weightBrushTarget: number;
  readonly onWeightBrushTargetChange: (target: number) => void;
  readonly weightRampGradientCss: string;
  readonly selectedPartFaceCount: number;
  readonly onTogglePartFaceCount: () => void;
  readonly partExtractionPreview: {
    readonly part: StudioAsset3dSubmeshExtractionResult;
    readonly normalAudit: StudioAsset3dMeshNormalAuditReport;
  };
  readonly canEditRig: boolean;
  readonly selectedClipId: string;
  readonly onSelectClipId: (clipId: string) => void;
  readonly isInPlaceAnimation: boolean;
  readonly onInPlaceAnimationChange: (inPlace: boolean) => void;
  readonly ikTargetY: number;
  readonly onIkTargetYChange: (targetY: number) => void;
  readonly ikSolution: StudioAsset3dTwoBoneIkResult;
  readonly cameraSyncEnabled: boolean;
  readonly onCameraSyncEnabledChange: (enabled: boolean) => void;
  readonly comparerSplitPercent: number;
  readonly onComparerSplitPercentChange: (percent: number) => void;
  readonly multiViewPlan: ReturnType<typeof evaluateAsset3dMultiViewFramePlan>;
  readonly onApplyMannequinBodySliders?: StudioAsset3dWorkflowMcpExportSectionProps["onApplyMannequinBodySliders"];
}

export function StudioAsset3dWorkbenchSecondaryPanels(
  props: StudioAsset3dWorkbenchSecondaryPanelsProps,
): ReactElement {
  const { baseId, studioMode } = props;
  const accordionGroupName = `${baseId}-pipeline-accordion`;

  const [remeshPolygonCount, setRemeshPolygonCount] = useState<number>(50_000);
  const [remeshTopology, setRemeshTopology] = useState<"tri" | "quad">("quad");
  const [unwrapInputFaces, setUnwrapInputFaces] = useState<number>(75_000);
  const [outputType, setOutputType] = useState<StudioAsset3dAssetOutputType>("rigged-mesh");
  const [selectedSlicer, setSelectedSlicer] = useState<StudioAsset3dSlicerName>("Bambu Studio");

  const remeshEval = evaluateAsset3dRemeshConfig({
    requestedPolygonCount: remeshPolygonCount,
    topology: remeshTopology,
    customMode: false,
  });
  const unwrapPlan = evaluateAsset3dAiUnwrapPlan(unwrapInputFaces);
  const pivotToBottom = resolveAsset3dPivotToBottom(outputType);
  const trackingBone = selectAsset3dBestTrackingBone(DEFAULT_TRACKING_CANDIDATES);
  const dagSchedule = scheduleAsset3dDagTopologicalWave({
    nodes: DAG_SAMPLE_NODES,
    edges: DAG_SAMPLE_EDGES,
    startTimestampMs: 0,
  });
  const firstEdgeGeom = computeAsset3dDagEdgeBezierGeometry(
    DAG_SAMPLE_NODES[0],
    DAG_SAMPLE_NODES[1],
  );
  const bt = useBilingual("StudioAsset3dWorkbenchSecondaryPanels");
  const slicerSpec = STUDIO_ASSET3D_SLICER_SPECS.find((item) => item.name === selectedSlicer);

  return (
    <div className="flex flex-col gap-3">
      {studioMode === "Rigging" ? (
        <div
          data-testid="varco3d-workbench-panel-rigging"
          className="grid grid-cols-1 gap-3 rounded-xl border border-line/70 bg-panel/60 p-3 md:grid-cols-2"
        >
          <StudioAsset3dRigFilePanel />
          <div className="flex flex-col justify-between gap-2 rounded-lg border border-line/60 bg-card p-2.5 text-xs text-fg-2">
            <div className="flex flex-col gap-2">
              <p>브러시 모양과 강도를 견본에서 확인할 수 있어요. GLB의 정점은 ‘스킨 웨이트 옮기기’에서 편집하세요.</p>
              <div className="flex items-center justify-between">
                <span className="font-semibold text-fg">
                  웨이트 브러시 미리보기 ([ / ] 크기 조절)
                </span>
                <span
                  data-testid="varco3d-weight-brush-size-readout"
                  className="rounded bg-panel px-1.5 py-0.5 text-xs font-semibold text-fg"
                >
                  {props.weightBrushSizePx}px
                </span>
              </div>

              <div
                role="group"
                aria-label="스킨 웨이트 브러시 모드"
                className="grid grid-cols-4 gap-1"
              >
                {WEIGHT_BRUSH_MODES.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`varco3d-weight-mode-${m.id}`}
                    aria-pressed={props.weightBrushMode === m.id}
                    onClick={() => props.onWeightBrushModeChange(m.id)}
                    className={`min-h-11 rounded border px-1.5 py-1 text-xs font-medium [word-break:keep-all] ${
                      props.weightBrushMode === m.id
                        ? "border-accent bg-accent-soft text-fg"
                        : "border-line bg-card text-fg-2"
                    }`}
                  >
                    {m.labelKo}
                  </button>
                ))}
              </div>

              <label
                htmlFor={`${baseId}-weight-size`}
                className="flex flex-col gap-1 text-xs"
              >
                <span>브러시 크기 ({props.weightBrushSizePx}px · [ / ] 로 ±2px 조절)</span>
                <input
                  id={`${baseId}-weight-size`}
                  data-testid="varco3d-weight-size-slider"
                  type="range"
                  min={STUDIO_ASSET3D_SKIN_WEIGHT_BRUSH_METRICS.brushMinSizePx}
                  max={STUDIO_ASSET3D_SKIN_WEIGHT_BRUSH_METRICS.brushMaxSizePx}
                  step={1}
                  value={props.weightBrushSizePx}
                  style={createRangeTrackStyle(1, 100)}
                  onChange={(e) => props.onWeightBrushSizePxChange(Number(e.target.value))}
                />
              </label>

              <label
                htmlFor={`${baseId}-weight-strength`}
                className="flex flex-col gap-1 text-xs"
              >
                <span>브러시 강도 ({Math.round(props.weightBrushStrength * 100)}%)</span>
                <input
                  id={`${baseId}-weight-strength`}
                  data-testid="varco3d-weight-strength-slider"
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={Math.round(props.weightBrushStrength * 100)}
                  style={createRangeTrackStyle(5, 100)}
                  onChange={(e) => props.onWeightBrushStrengthChange(Number(e.target.value) / 100)}
                />
              </label>

              <label
                htmlFor={`${baseId}-weight-target`}
                className="flex flex-col gap-1 text-xs"
              >
                <span>목표 웨이트 히트맵 ({Math.round(props.weightBrushTarget * 100)}%)</span>
                <div
                  data-testid="varco3d-weight-heatmap-ramp"
                  className="h-2 w-full rounded-full"
                  style={{ background: props.weightRampGradientCss }}
                />
                <input
                  id={`${baseId}-weight-target`}
                  data-testid="varco3d-weight-target-slider"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round(props.weightBrushTarget * 100)}
                  style={createRangeTrackStyle(0, 100)}
                  onChange={(e) => props.onWeightBrushTargetChange(Number(e.target.value) / 100)}
                />
              </label>
            </div>


          </div>
        </div>
      ) : null}

      {studioMode === "Part" ? (
        <div
          data-testid="varco3d-workbench-panel-part"
          className="flex flex-col gap-2 rounded-xl border border-line/70 bg-panel/60 p-3 text-xs text-fg-2"
        >
          {(() => {
            const sampleVerts: readonly Vec3[] = [
              [-0.5, 0.2, -0.5],
              [0.5, 0.2, -0.5],
              [0.5, 0.2, 0.5],
              [-0.5, 0.2, 0.5],
            ];
            const sampleIndices = props.selectedPartFaceCount === 1 ? [0, 1, 2] : [0, 1, 2, 0, 2, 3];
            const integrity = inspectMeshIntegrity(sampleVerts, sampleIndices);
            const rayHit = raycastMeshClosest(sampleVerts, sampleIndices, {
              origin: [0, 2, 0],
              dir: [0, -1, 0],
            });
            return (
              <>
                <h3 className="font-semibold text-fg [word-break:keep-all]">
                  서브메시 파트 분리 · 다양체 무결성 · 레이 교차 감사
                </h3>
                <p className="[word-break:keep-all]">
                  추출된 서브메시 정점:{" "}
                  <strong data-testid="varco3d-part-vertex-count">
                    {props.partExtractionPreview.part.extractedVertexCount}개
                  </strong>{" "}
                  · 추출된 삼각형:{" "}
                  <strong>{props.partExtractionPreview.part.extractedTriangleCount}개</strong> · 매니폴드
                  에지 일관성:{" "}
                  <strong>
                    {props.partExtractionPreview.normalAudit.shouldFlipWinding ? "반전 권고" : "정상"}
                  </strong>
                </p>
                <p className="font-mono text-xs text-fg-3 tabular-nums [word-break:keep-all]">
                  비다양체 {integrity.nonManifoldEdgeCount} · 퇴화 {integrity.degenerateTriangleCount} · 바닥 보정{" "}
                  {integrity.groundYOffset.toFixed(2)}m · 피킹 거리 {rayHit ? `${rayHit.distance.toFixed(2)}m` : "없음"}
                </p>
              </>
            );
          })()}
          <div className="flex gap-2">
            <button
              type="button"
              data-testid="varco3d-part-toggle-faces"
              onClick={props.onTogglePartFaceCount}
              className="min-h-11 rounded-lg border border-line bg-card px-3 py-1 text-xs font-medium text-fg"
            >
              선택 삼각형 전환 ({props.selectedPartFaceCount}개 선택됨)
            </button>
          </div>
        </div>
      ) : null}

      {studioMode === "Animation" ? (
        <div
          data-testid="varco3d-workbench-panel-animation"
          className="grid grid-cols-1 gap-3 rounded-xl border border-line/70 bg-panel/60 p-3 md:grid-cols-2"
        >
          <div className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold text-fg">
              모션 리타겟팅 & 애니메이션 클립 ({props.canEditRig ? "휴머노이드 호환" : "제한됨"})
            </h3>
            <div className="flex flex-wrap gap-1">
              {ANIMATION_CLIPS.map((clip) => (
                <button
                  key={clip.id}
                  type="button"
                  data-testid={`varco3d-anim-clip-${clip.id}`}
                  aria-pressed={props.selectedClipId === clip.id}
                  onClick={() => props.onSelectClipId(clip.id)}
                  className={`min-h-11 rounded-lg border px-2.5 py-1 text-xs font-medium [word-break:keep-all] ${
                    props.selectedClipId === clip.id
                      ? "border-accent bg-accent-soft text-fg"
                      : "border-line bg-card text-fg-2"
                  }`}
                >
                  {clip.labelKo}
                </button>
              ))}
            </div>
            <label className="flex min-h-11 items-center gap-2 text-xs text-fg-2 [word-break:keep-all]">
              <input
                type="checkbox"
                data-testid="varco3d-anim-inplace-checkbox"
                checked={props.isInPlaceAnimation}
                onChange={(e) => props.onInPlaceAnimationChange(e.target.checked)}
              />
              <span>제자리 재생 (In-Place Root Lock)</span>
            </label>
            <div className="text-xs text-fg-3">
              카메라 자동 추적 본 (findBestTrackingBone):{" "}
              <strong data-testid="varco3d-best-tracking-bone" className="text-fg">
                {trackingBone.bestBoneName ?? "없음"}
              </strong>{" "}
              (점수 {trackingBone.bestScore.toFixed(2)})
            </div>
          </div>

          <div className="flex flex-col gap-2 rounded-lg border border-line/60 bg-card p-2.5 text-xs text-fg-2">
            <div className="font-semibold text-fg">코사인 제2법칙 2-Bone 해석적 IK 솔버</div>
            <p>
              중간 관절(팔꿈치) 해석 위치:{" "}
              <strong data-testid="varco3d-ik-mid-pos">
                ({props.ikSolution.desiredMidPosition.x.toFixed(2)},{" "}
                {props.ikSolution.desiredMidPosition.y.toFixed(2)},{" "}
                {props.ikSolution.desiredMidPosition.z.toFixed(2)})
              </strong>
            </p>
            <p>
              클램프 도달 거리:{" "}
              <strong>{props.ikSolution.solvedDistance.toFixed(3)}m</strong> · 핸들 반경:{" "}
              <strong>{props.ikSolution.controlScale.toFixed(3)}m</strong>
            </p>
            <label htmlFor={`${baseId}-ik-target-y`} className="flex flex-col gap-1 text-xs">
              <span>IK 이펙터 목표 높이 Y ({props.ikTargetY.toFixed(2)}m)</span>
              <input
                id={`${baseId}-ik-target-y`}
                data-testid="varco3d-ik-target-y-slider"
                type="range"
                min={100}
                max={170}
                step={5}
                value={Math.round(props.ikTargetY * 100)}
                style={createRangeTrackStyle(100, 170)}
                onChange={(e) => props.onIkTargetYChange(Number(e.target.value) / 100)}
              />
            </label>
          </div>
        </div>
      ) : null}

      {studioMode === "Comparer" ? (
        <div
          data-testid="varco3d-workbench-panel-comparer"
          className="grid grid-cols-1 gap-3 rounded-xl border border-line/70 bg-panel/60 p-3 md:grid-cols-2"
        >
          <div className="flex flex-col gap-2 text-xs text-fg-2">
            <h3 className="font-semibold text-fg">
              듀얼 비교 뷰포트 & BroadcastChannel 카메라 동기화
            </h3>
            <label className="flex min-h-11 items-center gap-2 [word-break:keep-all]">
              <input
                type="checkbox"
                data-testid="varco3d-comparer-camera-sync"
                checked={props.cameraSyncEnabled}
                onChange={(e) => props.onCameraSyncEnabledChange(e.target.checked)}
              />
              <span>CameraSyncService 실시간 시점 동기화 활성</span>
            </label>
            <label
              htmlFor={`${baseId}-comparer-split`}
              className="flex flex-col gap-1 text-xs"
            >
              <span>비교 분할선 위치: {props.comparerSplitPercent}%</span>
              <input
                id={`${baseId}-comparer-split`}
                data-testid="varco3d-comparer-split-slider"
                type="range"
                min={10}
                max={90}
                step={5}
                value={props.comparerSplitPercent}
                style={createRangeTrackStyle(10, 90)}
                onChange={(e) => props.onComparerSplitPercentChange(Number(e.target.value))}
              />
            </label>
          </div>

          <div className="flex flex-col gap-1.5 rounded-lg border border-line/60 bg-card p-2.5 text-xs text-fg-2">
            <div className="font-semibold text-fg">
              멀티뷰 4방위 자동 감지 & Scissor 렌더 플랜 ({props.multiViewPlan.scissorPasses.length}뷰)
            </div>
            <div className="grid grid-cols-2 gap-1">
              {MULTIVIEW_SAMPLE_FILES.map((filename) => {
                const dir = detectAsset3dMultiviewPosition(filename);
                return (
                  <div
                    key={filename}
                    data-testid={`varco3d-multiview-slot-${dir ?? "unknown"}`}
                    className="flex items-center justify-between rounded border border-line/50 px-2 py-1 text-xs"
                  >
                    <span className="truncate">{filename}</span>
                    <span className="font-semibold uppercase text-accent">{dir}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Exclusive <details name="..."> accordion group for Remesh/Unwrap, DCC Bridge/Slicers, and DAG Pipeline */}
      <div
        data-testid="varco3d-pipeline-accordion-group"
        className="flex flex-col gap-1.5 rounded-xl border border-line/70 bg-panel/40 p-2 text-xs"
      >
        <details
          name={accordionGroupName}
          open
          data-testid="varco3d-details-remesh-unwrap"
          className="rounded-lg border border-line/60 bg-card px-3 py-1"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-fg [word-break:keep-all]">
            <span>리메시 · AI 언랩 · 바닥 피벗</span>
            <span className="shrink-0 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-fg-3">
              {remeshPolygonCount / 1000}K · {remeshTopology.toUpperCase()}
            </span>
          </summary>
          <div className="mb-2 mt-2 grid grid-cols-1 gap-2.5 text-xs text-fg-2 md:grid-cols-3">
            <div className="flex flex-col gap-1">
              <span className="font-medium text-fg [word-break:keep-all]">타깃 폴리곤 프리셋 & 토폴로지</span>
              <div className="flex flex-wrap gap-1">
                {STUDIO_ASSET3D_REMESH_UNWRAP_METRICS.presetPolygonCounts.map((count) => (
                  <button
                    key={count}
                    type="button"
                    data-testid={`varco3d-remesh-preset-${count}`}
                    aria-pressed={remeshPolygonCount === count}
                    onClick={() => setRemeshPolygonCount(count)}
                    className={`min-h-11 min-w-11 rounded border px-2 py-1 text-xs tabular-nums ${
                      remeshPolygonCount === count
                        ? "border-accent bg-accent-soft font-semibold text-fg"
                        : "border-line bg-panel text-fg-2"
                    }`}
                  >
                    {count / 1000}K
                  </button>
                ))}
                {(["tri", "quad"] as const).map((topo) => (
                  <button
                    key={topo}
                    type="button"
                    data-testid={`varco3d-remesh-topology-${topo}`}
                    aria-pressed={remeshTopology === topo}
                    onClick={() => setRemeshTopology(topo)}
                    className={`min-h-11 min-w-11 rounded border px-2.5 py-1 text-xs uppercase ${
                      remeshTopology === topo
                        ? "border-accent bg-accent-soft font-semibold text-fg"
                        : "border-line bg-panel text-fg-2"
                    }`}
                  >
                    {topo}
                  </button>
                ))}
              </div>
              <span data-testid="varco3d-remesh-readout" className="text-xs text-fg-3 tabular-nums">
                유효 리메시: {remeshEval.effectivePolygonCount.toLocaleString()}면 (
                {remeshEval.effectiveTopology.toUpperCase()})
              </span>
            </div>

            <div className="flex flex-col gap-1">
              <label htmlFor={`${baseId}-unwrap-faces`} className="font-medium text-fg tabular-nums [word-break:keep-all]">
                AI UV 언랩 입력 면 수 ({unwrapInputFaces.toLocaleString()}면)
              </label>
              <input
                id={`${baseId}-unwrap-faces`}
                data-testid="varco3d-unwrap-faces-slider"
                type="range"
                min={10000}
                max={100000}
                step={5000}
                value={unwrapInputFaces}
                style={createRangeTrackStyle(10000, 100000)}
                onChange={(e) => setUnwrapInputFaces(Number(e.target.value))}
              />
              <span data-testid="varco3d-unwrap-plan-readout" className="text-xs text-fg-3 tabular-nums [word-break:keep-all]">
                {bt("예상 언랩 면 수", "Estimated unwrap faces")} {unwrapPlan.effectiveUnwrapFaceCount.toLocaleString()}{" "}
                {unwrapPlan.autoReducedTo20k ? "(50K 초과 → 20K 자동 감축)" : "(원본 유지)"}
              </span>
            </div>

            <div className="flex flex-col gap-1 [word-break:keep-all]">
              <span className="font-medium text-fg">출력 형태별 바닥 기준 정렬</span>
              <div className="flex flex-wrap gap-1">
                {(["mesh", "rigged-mesh", "animated-mesh"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    data-testid={`varco3d-output-type-${type}`}
                    aria-pressed={outputType === type}
                    onClick={() => setOutputType(type)}
                    className={`min-h-11 rounded border px-2.5 py-1 text-xs [word-break:keep-all] ${
                      outputType === type
                        ? "border-accent bg-accent-soft font-semibold text-fg"
                        : "border-line bg-panel text-fg-2"
                    }`}
                  >
                    {type === "mesh"
                      ? "단일 3D 모델"
                      : type === "rigged-mesh"
                        ? "관절 포함 3D"
                        : "애니메이션 3D"}
                  </button>
                ))}
              </div>
              <span data-testid="varco3d-pivot-bottom-readout" className="text-xs text-fg-3">
                바닥 원점 자동 맞추기: {pivotToBottom ? "켜짐 (발바닥 바닥 닿기)" : "꺼짐 (원본 중심)"}
              </span>
            </div>
          </div>
        </details>

        <details
          name={accordionGroupName}
          data-testid="varco3d-details-geometry-rig-telemetry"
          className="rounded-lg border border-line/60 bg-card px-3 py-1"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-fg [word-break:keep-all]">
            <span>메시·관절 기술 수치</span>
            <span className="shrink-0 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-fg-3">
              {SAMPLE_UV_SEAM_INDICES.length / 2} 심 · 쿼드
            </span>
          </summary>
          <div data-testid="varco3d-geometry-rig-telemetry" className="mb-2 mt-1.5 text-xs text-fg-3 tabular-nums [word-break:keep-all]">
            UV 심 선분: {SAMPLE_UV_SEAM_INDICES.length / 2}개 · 쿼드 와이어프레임 인덱스:{" "}
            {SAMPLE_QUAD_WIREFRAME_INDICES.length} · 환경 반사 색조: (
            {SAMPLE_ENV_MATCAP_TINT.join(", ")}) · 본 채도 감쇠:{" "}
            {Math.round((1 - STUDIO_ASSET3D_BONE_VISUALIZER_METRICS.rigDimSaturationMix) * 100)}%
          </div>
        </details>

        <details
          name={accordionGroupName}
          data-testid="varco3d-details-dcc-slicers"
          className="rounded-lg border border-line/60 bg-card px-3 py-1"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-fg [word-break:keep-all]">
            <span>정밀 모델러 외부 연동 & 3D 프린팅 슬라이서</span>
            <span className="shrink-0 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-fg-3">
              {STUDIO_ASSET3D_DCC_BRIDGE_PORTS.length} 포트 · {STUDIO_ASSET3D_SLICER_SPECS.length} 슬라이서
            </span>
          </summary>
          <div className="mb-2 mt-2 grid grid-cols-1 gap-2.5 text-xs text-fg-2 md:grid-cols-2">
            <div className="flex flex-col gap-1">
              <span className="font-medium text-fg [word-break:keep-all]">
                DCC 로컬호스트 원클릭 임포트 포트 (GET /status · POST /import)
              </span>
              <div className="flex flex-wrap gap-1">
                {STUDIO_ASSET3D_DCC_BRIDGE_PORTS.map((dcc) => (
                  <span
                    key={dcc.name}
                    data-testid={`varco3d-dcc-port-${dcc.port}`}
                    className="rounded border border-line/70 bg-panel px-2 py-0.5 text-xs tabular-nums"
                  >
                    {dcc.name}: <strong>:{dcc.port}</strong>
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <span className="font-medium text-fg [word-break:keep-all]">{bt("슬라이서별 파일 형식", "File format by slicer")}</span>
              <div className="flex flex-wrap gap-1">
                {STUDIO_ASSET3D_SLICER_SPECS.map((slicer) => (
                  <button
                    key={slicer.name}
                    type="button"
                    data-testid={`varco3d-slicer-btn-${slicer.format}-${slicer.name.replace(/\s+/g, "-")}`}
                    aria-pressed={selectedSlicer === slicer.name}
                    onClick={() => setSelectedSlicer(slicer.name)}
                    className={`min-h-11 rounded border px-2.5 py-1 text-xs ${
                      selectedSlicer === slicer.name
                        ? "border-accent bg-accent-soft font-semibold text-fg"
                        : "border-line bg-panel text-fg-2"
                    }`}
                  >
                    {slicer.name} (.{slicer.format})
                  </button>
                ))}
              </div>
              <span data-testid="varco3d-slicer-format" aria-live="polite" className="text-xs text-fg-2">
                {slicerSpec?.name} · {bt("준비할 파일", "Required file")} .{slicerSpec?.format}
              </span>
            </div>
          </div>
        </details>

        <details
          name={accordionGroupName}
          data-testid="varco3d-details-dag-pipeline"
          className="rounded-lg border border-line/60 bg-card px-3 py-1"
        >
          <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-2 font-semibold text-fg [word-break:keep-all]">
            <span>자동 제작 단계 연결 (이미지 → 3D 모델 → 관절 심기)</span>
            <span className="shrink-0 rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums text-fg-3">
              {dagSchedule.scheduledNodes.length}단계
            </span>
          </summary>
          <div className="mb-2 mt-2 flex flex-col gap-1.5 text-xs text-fg-2 tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              {dagSchedule.scheduledNodes.map((n) => (
                <span
                  key={n.id}
                  data-testid={`varco3d-dag-node-${n.id}`}
                  className="rounded border border-line bg-panel px-2 py-0.5 text-xs"
                >
                  {n.id} (등장: <strong>{n.appearAtMs}ms</strong>)
                </span>
              ))}
            </div>
            <div className="text-xs text-fg-3">
              첫 번째 엣지 SVG 경로:{" "}
              <code data-testid="varco3d-dag-first-edge-path">{firstEdgeGeom.pathSvg}</code>
            </div>
          </div>
        </details>

        <StudioAsset3dWorkflowMcpExportSection
          accordionGroupName={accordionGroupName}
          onApplyMannequinBodySliders={props.onApplyMannequinBodySliders}
        />
      </div>
    </div>
  );
}
