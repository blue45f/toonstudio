/**
 * 탈-DOM(Zero-DOM) · 서버 비용 ₩0 · Direct WebGPU 인스턴싱 & WASM64-SoA 레이아웃,
 * 스마트 자석 스냅, 매직 리사이즈, 한국어 말풍선 식자 엔진 공개 배럴 및 자가 진단 엔트리.
 */

import {
  MAGIC_RESIZE_FORMAT_ORDER,
  applyMagicResizeToSceneGraph,
  extractSnapNeighborsFromScene,
  solveSmartMagneticGuides,
  wrapKoreanTextInBalloonShape,
} from "./smart-guides-and-magic-resize";
import {
  SOA_NODE_BYTE_STRIDE,
} from "./soa-scene-graph-and-hit-test";
import { hitTestPointObb } from "./soa-obb-hit-test-and-transform";
import { BinaryDeltaHistoryRing, captureSoaNodeStates } from "./soa-binary-delta-history";
import {
  GPU_INSTANCE_BYTE_STRIDE,
  WEBGPU_INSTANCED_SDF_WGSL,
  applyMoodPaletteRecolor,
  createAdaptiveLodGovernorState,
  evaluateAdaptiveLodGovernor,
  instantiateWebtoonPromoTemplate,
  packSceneToGpuInstanceBuffer,
} from "./webgpu-instanced-sdf-renderer";

export {
  BALLOON_SHAPE_TO_CODE,
  MAX_NODE_DIMENSION,
  MAX_SCENE_NODE_KIND_CODE,
  MAX_SOA_SCENE_NODES,
  MAX_WORLD_COORD,
  NODE_FLAG_ACTIVE,
  NODE_FLAG_HALFTONE,
  NODE_FLAG_LOCKED,
  NODE_FLAG_PROTECT_ASPECT,
  NODE_FLAG_SELECTED,
  NODE_FLAG_SHADOW,
  NODE_FLAG_VISIBLE,
  NO_PARENT_INDEX,
  SCENE_NODE_CODE_TO_KIND,
  SCENE_NODE_KIND_TO_CODE,
  SOA_NODE_BYTE_STRIDE,
  SOA_NODE_FLOAT_LANES,
  SOA_NODE_UINT_LANES,
  SoaSceneGraph,
  VALID_NODE_FLAGS_MASK,
  clampFinite,
  normalizeAngleRad,
  type BalloonShapeKind,
  type SceneNodeInsertInput,
  type SceneNodeKindName,
  type SceneNodeMetadata,
  type SoaMemoryLayoutContract,
} from "./soa-scene-graph-and-hit-test";
export {
  applyGroupRigidTransform,
  hitTestMarqueeObb,
  hitTestPointObb,
  type GroupRigidTransformInput,
  type GroupRigidTransformResult,
  type MarqueeRect,
  type ObbHitTestOptions,
  type ObbMarqueeOptions,
  type ObbPointHitResult,
} from "./soa-obb-hit-test-and-transform";
export {
  BINARY_DELTA_MAGIC,
  BINARY_DELTA_VERSION,
  BinaryDeltaHistoryRing,
  DELTA_FLOAT_PAYLOAD_SIZE,
  DELTA_META_PAYLOAD_SIZE,
  captureSoaNodeStates,
  computeFnv1a32,
  deserializeBinaryDeltaStep,
  mergeRemoteBinaryDeltaConflictFree,
  serializeBinaryDeltaStep,
  type BinaryDeltaDecodeErrorCode,
  type BinaryDeltaDecodeResult,
  type BinaryDeltaStep,
  type ConflictFreeMergeOptions,
  type ConflictFreeMergeResult,
  type NodeStateCapture,
} from "./soa-binary-delta-history";

export {
  DEFAULT_EQUAL_SPACING_TOLERANCE_PX,
  DEFAULT_SNAP_TOLERANCE_PX,
  KOREAN_LINE_START_FORBIDDEN_CHARS,
  MAGIC_RESIZE_FORMATS,
  MAGIC_RESIZE_FORMAT_ORDER,
  MIN_READABLE_FONT_SIZE_PX,
  applyMagicResizeToSceneGraph,
  computeBalloonLineChordWidth,
  computeMagicResizeReflow,
  extractSnapNeighborsFromScene,
  measureKoreanTextWidthPx,
  solveSmartMagneticGuides,
  wrapKoreanTextInBalloonShape,
  type BalloonWrapInput,
  type EqualSpacingSpan,
  type KoreanBalloonWrapResult,
  type MagicResizeDiagnostics,
  type MagicResizeFormatId,
  type MagicResizeFormatSpec,
  type MagicResizeReflowResult,
  type MagicResizeSourceSize,
  type RectBounds,
  type ReflowSceneNodeInput,
  type ReflowedSceneNode,
  type SmartAlignmentGuide,
  type SmartEqualSpacingGuide,
  type SmartGuideKind,
  type SmartMagneticSnapResult,
  type SmartSnapCanvasConfig,
  type SmartSnapOptions,
  type SnapNeighborRect,
  type WrappedBalloonLine,
} from "./smart-guides-and-magic-resize";

export { MAX_READABLE_FONT_SIZE_PX } from "./magic-resize-reflow";

export {
  BUDGET_120HZ_MS,
  BUDGET_60HZ_MS,
  GPU_INSTANCE_BYTE_STRIDE,
  GPU_INSTANCE_FLOAT_STRIDE,
  GPU_INSTANCE_LAYOUT_CONTRACT,
  GPU_SHADOW_QUAD_PADDING_PX,
  GPU_VERTEX_COUNT_PER_INSTANCE,
  LOD_SETTLE_RESTORE_DEADLINE_MS,
  LOD_SPIKE_BUDGET_MULTIPLIER,
  LOD_UPGRADE_HYSTERESIS_MS,
  MOOD_PALETTE_ORDER,
  MOOD_PALETTE_PRESETS,
  OFFSCREEN_RING_SLOT_COUNT,
  OffscreenCanvasRingController,
  WEBGPU_INSTANCED_SDF_WGSL,
  WEBTOON_PROMO_TEMPLATES,
  applyMoodPaletteRecolor,
  createAdaptiveLodGovernorState,
  evaluateAdaptiveLodGovernor,
  formatOklchCss,
  instantiateWebtoonPromoTemplate,
  oklchToLinearRgb,
  oklchToLinearRgbInto,
  packSceneToGpuInstanceBuffer,
  type AdaptiveLodDecision,
  type AdaptiveLodGovernorState,
  type AdaptiveLodSampleInput,
  type AdaptiveLodTier,
  type GpuInstancePackOptions,
  type GpuInstancePackResult,
  type InstantiatedTemplateScene,
  type LinearRgbColor,
  type MoodPaletteId,
  type MoodPalettePreset,
  type OffscreenRingSlotDescriptor,
  type OffscreenRingSlotRole,
  type OklchTone,
  type ViewportRect,
  type WebtoonPromoTemplateId,
  type WebtoonPromoTemplateSpec,
} from "./webgpu-instanced-sdf-renderer";

export {
  StudioGpuLayoutScenePanel,
  StudioGpuLayoutScenePanel as StudioNativeGpuCanvaPanel,
  type StudioGpuLayoutScenePanelProps,
  type StudioGpuLayoutScenePanelProps as StudioNativeGpuCanvaPanelProps,
} from "./StudioGpuLayoutScenePanel";

export interface NativeGpuCanvaSelfCheckItem {
  readonly id: string;
  readonly ok: boolean;
  readonly detail: string;
}

export interface NativeGpuCanvaSelfCheckReport {
  readonly ok: boolean;
  readonly checks: readonly NativeGpuCanvaSelfCheckItem[];
  readonly summaryKo: string;
}

/**
 * 탈-DOM WebGPU 인스턴싱 씬 그래프 · 스마트 스냅 · 매직 리사이즈 · 한글 식자 ·
 * 120Hz 어댑티브 LOD 파이프라인 전체를 결정론적으로 자가 진단한다.
 */
export function runNativeGpuCanvaSelfCheck(): NativeGpuCanvaSelfCheckReport {
  const checks: NativeGpuCanvaSelfCheckItem[] = [];

  const inst = instantiateWebtoonPromoTemplate("serial-notice", "insta-4x5", "daylight");
  const layoutOk =
    inst.graph.backingBuffer.byteLength === inst.graph.capacity * SOA_NODE_BYTE_STRIDE
    && inst.graph.layout.storageLayout === "columnar-soa";
  const heroCx = (inst.graph.x[inst.heroNodeIndex] ?? 0) + (inst.graph.width[inst.heroNodeIndex] ?? 0) * 0.5;
  const heroCy = (inst.graph.y[inst.heroNodeIndex] ?? 0) + (inst.graph.height[inst.heroNodeIndex] ?? 0) * 0.5;
  const obbHit = hitTestPointObb(inst.graph, heroCx, heroCy);
  const ring = new BinaryDeltaHistoryRing(16);
  const before = captureSoaNodeStates(inst.graph, [inst.heroNodeIndex]);
  const origX = inst.graph.x[inst.heroNodeIndex] ?? 0;
  inst.graph.x[inst.heroNodeIndex] = origX + 24;
  const step = ring.commitDelta(inst.graph, before, "self-check-move", 100);
  ring.undo(inst.graph);
  const undoneOk = Math.abs((inst.graph.x[inst.heroNodeIndex] ?? 0) - origX) < 1e-4;
  ring.redo(inst.graph);
  const redoneOk = Math.abs((inst.graph.x[inst.heroNodeIndex] ?? 0) - (origX + 24)) < 1e-4;
  ring.undo(inst.graph);
  checks.push({
    id: "soa-obb-and-delta-ring",
    ok: layoutOk && obbHit !== null && step !== null && undoneOk && redoneOk,
    detail: `logicalBytes=${SOA_NODE_BYTE_STRIDE}B, hit=${obbHit?.nodeIndex ?? -1}, deltaUndoRedo=${undoneOk && redoneOk}`,
  });

  const neighbors = extractSnapNeighborsFromScene(inst.graph, new Set([inst.heroNodeIndex]));
  const snap = solveSmartMagneticGuides(
    {
      x: (inst.canvasWidth - (inst.graph.width[inst.heroNodeIndex] ?? 100)) * 0.5 + 3,
      y: inst.graph.y[inst.heroNodeIndex] ?? 0,
      width: inst.graph.width[inst.heroNodeIndex] ?? 100,
      height: inst.graph.height[inst.heroNodeIndex] ?? 100,
    },
    neighbors,
    { width: inst.canvasWidth, height: inst.canvasHeight, marginPx: 48, gutterPx: 24 },
  );
  let allFormatsClean = true;
  for (const fmt of MAGIC_RESIZE_FORMAT_ORDER) {
    const temp = instantiateWebtoonPromoTemplate("serial-notice", "insta-4x5", "daylight");
    const reflow = applyMagicResizeToSceneGraph(temp.graph, { width: temp.canvasWidth, height: temp.canvasHeight }, fmt);
    if (
      reflow.diagnostics.clippedNodeCount !== 0
      || reflow.diagnostics.minFontSizePx < 12
      || reflow.diagnostics.maxAspectDrift > 1e-3
    ) {
      allFormatsClean = false;
    }
  }
  const wrapped = wrapKoreanTextInBalloonShape("이번 화부터 새 시즌이 시작돼요! 마지막 컷까지 놓치지 마세요.", {
    shape: "ellipse",
    width: 300,
    height: 160,
    fontSizePx: 18,
  });
  checks.push({
    id: "smart-snap-magic-resize-korean-wrap",
    ok: snap.didSnapX && allFormatsClean && wrapped.lines.length > 0 && wrapped.forbiddenStartViolations === 0,
    detail: `snapX=${snap.didSnapX}, formatsClean=${allFormatsClean}, lines=${wrapped.lines.length}`,
  });

  const recolor = applyMoodPaletteRecolor(inst.graph, "noir-mono");
  const packed = packSceneToGpuInstanceBuffer(inst.graph, {
    x: 0,
    y: 0,
    width: inst.canvasWidth,
    height: inst.canvasHeight,
  });
  const lod0 = createAdaptiveLodGovernorState(120);
  const lodDrag = evaluateAdaptiveLodGovernor(lod0, { frameTimeMs: 11.2, isInteracting: true, msSincePointerSettle: 0, nowMs: 100 });
  const lodSettled = evaluateAdaptiveLodGovernor(lodDrag.nextState, { frameTimeMs: 4.5, isInteracting: false, msSincePointerSettle: 50, nowMs: 150 });
  const wgslOk =
    WEBGPU_INSTANCED_SDF_WGSL.includes("@vertex")
    && WEBGPU_INSTANCED_SDF_WGSL.includes("@fragment")
    && WEBGPU_INSTANCED_SDF_WGSL.includes("inst_meta")
    && !/\bmeta\b/u.test(WEBGPU_INSTANCED_SDF_WGSL);
  checks.push({
    id: "webgpu-packer-wgsl-lod-recolor",
    ok:
      recolor.updatedCount === inst.graph.activeCount
      && packed.drawCalls === 1
      && packed.strideBytes === GPU_INSTANCE_BYTE_STRIDE
      && lodDrag.lodTier === "interactive-fast"
      && lodSettled.lodTier === "full-fidelity"
      && wgslOk,
    detail: `drawCalls=${packed.drawCalls}, bytes=${packed.bytesPacked}, lod=${lodDrag.lodTier}->${lodSettled.lodTier}`,
  });

  const ok = checks.every((c) => c.ok);
  return {
    ok,
    checks,
    summaryKo: ok
      ? "탈-DOM WebGPU 씬 그래프·스마트 스냅·매직 리사이즈·한글 식자 자가 진단 통과"
      : "자가 진단 항목 중 실패가 감지되었습니다.",
  };
}
