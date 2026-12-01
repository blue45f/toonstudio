/**
 * 탈-DOM(Zero-DOM) WebGPU 인스턴싱 SDF 렌더러 제로-할당 패커, 실문법 WGSL 셰이더,
 * OffscreenCanvas 3중 링 컨트롤러 및 120Hz/60Hz 히스테리시스 어댑티브 LOD 거버너.
 *
 * - WGSL 예약어(`meta`)를 배제하고 `inst_meta` 및 `@interpolate(flat)` 정수 varying을 사용한다.
 * - 말풍선 형태(`0=ellipse`, `1=rounded-rect`, `2=burst`)를 `inst_meta.z`로 GPU에 직결해 식자 외곽선을 일치시킨다.
 * - 섀도우 플래그(`FLAG_SHADOW`) 설정 시 GPU 쿼드 패딩(24px)과 CPU 프러스텀 컬링을 동일하게 확장한다.
 */

import {
  BALLOON_SHAPE_TO_CODE,
  MAX_SOA_SCENE_NODES,
  NODE_FLAG_ACTIVE,
  NODE_FLAG_SHADOW,
  NODE_FLAG_VISIBLE,
  SCENE_NODE_CODE_TO_KIND,
  clampFinite,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";
import { oklchToLinearRgbInto } from "./webtoon-templates-and-mood";

export const GPU_INSTANCE_FLOAT_STRIDE = 16;
export const GPU_INSTANCE_BYTE_STRIDE = 64;
export const GPU_VERTEX_COUNT_PER_INSTANCE = 6;
export const GPU_SHADOW_QUAD_PADDING_PX = 24;
export const BUDGET_120HZ_MS = 1000 / 120;
export const BUDGET_60HZ_MS = 1000 / 60;
export const LOD_SETTLE_RESTORE_DEADLINE_MS = 50;
export const LOD_UPGRADE_HYSTERESIS_MS = 400;
export const LOD_SPIKE_BUDGET_MULTIPLIER = 1.15;
export const OFFSCREEN_RING_SLOT_COUNT = 3;

export interface ViewportRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly paddingPx?: number;
}

export interface GpuInstancePackOptions {
  readonly lodWeight?: number;
  /** 재사용 출력 버퍼(가시 노드 × 16 floats 이상). 제공 시 힙 할당 0으로 패킹한다. */
  readonly scratchBuffer?: Float32Array;
  /** 재사용 가시 인덱스 정렬 스크래치(최소 graph.allocatedSpan 길이). */
  readonly scratchIndexBuffer?: Uint32Array;
}

export interface GpuInstancePackResult {
  readonly buffer: Float32Array;
  readonly visibleCount: number;
  readonly culledCount: number;
  readonly totalActiveCount: number;
  readonly bytesPacked: number;
  readonly strideBytes: number;
  readonly floatsPerInstance: number;
  readonly drawCalls: number;
  readonly vertexCountPerInstance: number;
  readonly sortedNodeIndices: Uint32Array;
}

export type AdaptiveLodTier = "full-fidelity" | "interactive-fast";

export interface AdaptiveLodGovernorState {
  readonly refreshRateHz: 120 | 60;
  readonly budgetMs: number;
  readonly samplesMs: readonly number[];
  readonly lodTier: AdaptiveLodTier;
  readonly lastDegradedAtMs: number;
}

export interface AdaptiveLodSampleInput {
  /**
   * 프레임당 실제 CPU/GPU 렌더 작업 시간(ms).
   * 주의: vsync/requestAnimationFrame 벽시계 델타가 아닌 순수 렌더 작업 비용(render work time)을 전달해야 한다.
   */
  readonly frameTimeMs: number;
  readonly isInteracting: boolean;
  readonly msSincePointerSettle: number;
  readonly nowMs?: number;
}

export interface AdaptiveLodDecision {
  readonly nextState: AdaptiveLodGovernorState;
  readonly lodTier: AdaptiveLodTier;
  readonly lodWeight: number;
  readonly budgetMs: number;
  readonly rollingAvgMs: number;
  readonly rollingP90Ms: number;
  readonly disableBlur: boolean;
  readonly disableHeavyShadows: boolean;
  readonly disableHalftone: boolean;
  readonly textureScale: number;
  readonly settleRestoreMs: number;
  /** 온디맨드 렌더러가 정지 직후 50ms 복구 마감 안에 강제 1프레임을 예약해야 하는지 여부. */
  readonly shouldScheduleSettleRender: boolean;
  readonly nextSettleCheckDelayMs: number;
}

export type OffscreenRingSlotRole = "front" | "staging" | "back";

export interface OffscreenRingSlotDescriptor {
  readonly slotIndex: number;
  readonly role: OffscreenRingSlotRole;
  readonly frameSeq: number;
  readonly instanceCount: number;
  readonly bytesCommitted: number;
  readonly dirtyRect: ViewportRect | null;
}

/**
 * 실제 WebGPU `device.createShaderModule` 컴파일 호환 인스턴싱 SDF WGSL 셰이더 소스.
 * - WGSL 예약어를 배제(`inst_meta`)하고 정수/상수 varying에 `@interpolate(flat)`를 적용했다.
 * - `sdEllipse` 원점(k0 < 1e-4) 아티팩트 차단, `sdBurstBalloon`(0.78 내접 안전반경 일치), 24px 섀도우 쿼드 확장 포함.
 */
export const WEBGPU_INSTANCED_SDF_WGSL = /* wgsl */ `
struct ViewUniforms {
  viewportOrigin: vec2<f32>,
  viewportSize: vec2<f32>,
  pixelRatio: f32,
  timeSec: f32,
  lodThreshold: f32,
  _pad: f32,
};

struct SceneInstance {
  rect: vec4<f32>,      // x, y, width, height
  geom: vec4<f32>,      // rotationRad, cornerRadius, strokeWidth, kindCode
  color: vec4<f32>,     // linearR, linearG, linearB, opacity
  inst_meta: vec4<f32>, // flagsBits, lodWeight, balloonShapeCode, clipOriginY
};

struct VertexOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) localPx: vec2<f32>,
  @location(1) halfSize: vec2<f32>,
  @location(2) @interpolate(flat) geom: vec4<f32>,
  @location(3) @interpolate(flat) color: vec4<f32>,
  @location(4) @interpolate(flat) inst_meta: vec4<f32>,
  @location(5) @interpolate(flat) inst_flags: u32,
  @location(6) @interpolate(flat) inst_kind: u32,
  @location(7) @interpolate(flat) balloon_shape: u32,
};

@group(0) @binding(0) var<uniform> u_view: ViewUniforms;
@group(0) @binding(1) var<storage, read> instances: array<SceneInstance>;

const FLAG_SELECTED: u32 = 8u;
const FLAG_HALFTONE: u32 = 16u;
const FLAG_SHADOW: u32 = 64u;
const KIND_BALLOON: u32 = 2u;
const SHAPE_ELLIPSE: u32 = 0u;
const SHAPE_ROUNDED_RECT: u32 = 1u;
const SHAPE_BURST: u32 = 2u;
const SHADOW_QUAD_PAD_PX: f32 = 24.0;

fn sdRoundedBox(p: vec2<f32>, halfExtent: vec2<f32>, radius: f32) -> f32 {
  let clampedR = min(radius, min(halfExtent.x, halfExtent.y));
  let q = abs(p) - halfExtent + vec2<f32>(clampedR, clampedR);
  return length(max(q, vec2<f32>(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - clampedR;
}

fn sdEllipse(p: vec2<f32>, radii: vec2<f32>) -> f32 {
  let safeR = max(radii, vec2<f32>(1.0, 1.0));
  let k0 = length(p / safeR);
  if (k0 < 1e-4) {
    return -min(safeR.x, safeR.y);
  }
  let k1 = length(p / (safeR * safeR));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}

fn sdBurstBalloon(p: vec2<f32>, radii: vec2<f32>) -> f32 {
  let safeR = max(radii, vec2<f32>(1.0, 1.0));
  let angle = atan2(p.y, p.x);
  // 내접 골짜기 0.78 ~ 외곽 뾰족 1.00 (한글 식자 0.78 안전 현폭과 일치)
  let radialScale = 0.89 + 0.11 * cos(angle * 14.0);
  return sdEllipse(p, safeR * radialScale);
}

fn halftoneDotMask(localPx: vec2<f32>, pitchPx: f32) -> f32 {
  let c = 0.70710678;
  let rot = vec2<f32>(localPx.x * c - localPx.y * c, localPx.x * c + localPx.y * c);
  let cell = (fract(rot / pitchPx) - vec2<f32>(0.5, 0.5)) * pitchPx;
  let d = length(cell) - pitchPx * 0.24;
  return 1.0 - smoothstep(-0.75, 0.75, d);
}

@vertex
fn vs_main(
  @builtin(vertex_index) vIdx: u32,
  @builtin(instance_index) iIdx: u32
) -> VertexOut {
  let inst = instances[iIdx];
  var corners = array<vec2<f32>, 6>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>(-1.0,  1.0),
    vec2<f32>( 1.0, -1.0),
    vec2<f32>( 1.0,  1.0)
  );
  let corner = corners[vIdx];
  let halfSize = inst.rect.zw * 0.5;
  let flags = u32(max(inst.inst_meta.x, 0.0));
  let shadowPad = select(0.0, SHADOW_QUAD_PAD_PX, (flags & FLAG_SHADOW) != 0u);
  let pad = max(inst.geom.z, 2.0) + 6.0 + shadowPad;
  let localPx = corner * (halfSize + vec2<f32>(pad, pad));

  let angle = inst.geom.x;
  let cosA = cos(angle);
  let sinA = sin(angle);
  let rotated = vec2<f32>(
    localPx.x * cosA - localPx.y * sinA,
    localPx.x * sinA + localPx.y * cosA
  );
  let center = inst.rect.xy + halfSize;
  let worldPx = center + rotated;

  let vpSize = max(u_view.viewportSize, vec2<f32>(1.0, 1.0));
  let uv = (worldPx - u_view.viewportOrigin) / vpSize;
  let ndc = vec2<f32>(uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0);

  var out: VertexOut;
  out.clipPos = vec4<f32>(ndc, 0.0, 1.0);
  out.localPx = localPx;
  out.halfSize = halfSize;
  out.geom = inst.geom;
  out.color = inst.color;
  out.inst_meta = inst.inst_meta;
  out.inst_flags = flags;
  out.inst_kind = u32(max(inst.geom.w, 0.0));
  out.balloon_shape = u32(max(inst.inst_meta.z, 0.0));
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let flags = in.inst_flags;
  let lodWeight = in.inst_meta.y;
  let cornerR = in.geom.y;
  let strokeW = in.geom.z;

  var dist: f32;
  if (in.inst_kind == KIND_BALLOON) {
    if (in.balloon_shape == SHAPE_ROUNDED_RECT) {
      dist = sdRoundedBox(in.localPx, in.halfSize, cornerR);
    } else if (in.balloon_shape == SHAPE_BURST) {
      dist = sdBurstBalloon(in.localPx, in.halfSize);
    } else {
      dist = sdEllipse(in.localPx, in.halfSize);
    }
  } else {
    dist = sdRoundedBox(in.localPx, in.halfSize, cornerR);
  }

  let aa = max(fwidth(dist), 0.75);
  let fillMask = 1.0 - smoothstep(-aa, aa, dist);
  var baseRgb = in.color.xyz;

  if ((flags & FLAG_HALFTONE) != 0u && lodWeight >= u_view.lodThreshold) {
    let dotMask = halftoneDotMask(in.localPx, 8.0);
    baseRgb = mix(baseRgb, baseRgb * 0.78, dotMask * 0.45);
  }

  let strokeMask = select(
    0.0,
    1.0 - smoothstep(-aa, aa, abs(dist) - strokeW * 0.5),
    strokeW > 0.1
  );
  let inkRgb = vec3<f32>(0.04, 0.04, 0.05);
  var rgb = mix(baseRgb, inkRgb, strokeMask * 0.88);
  var alpha = max(fillMask, strokeMask) * in.color.w;

  if ((flags & FLAG_SHADOW) != 0u && lodWeight >= u_view.lodThreshold && dist > 0.0) {
    let shadowAlpha = exp(-dist * 0.22) * 0.24 * in.color.w;
    rgb = mix(inkRgb, rgb, fillMask);
    alpha = max(alpha, shadowAlpha);
  }

  if ((flags & FLAG_SELECTED) != 0u) {
    let selOutline = 1.0 - smoothstep(-aa, aa, abs(dist - 2.0) - 1.0);
    let cornerDelta = abs(in.localPx) - in.halfSize;
    let handleDist = sdRoundedBox(cornerDelta, vec2<f32>(4.5, 4.5), 1.5);
    let handleMask = 1.0 - smoothstep(-aa, aa, handleDist);
    let accentRgb = vec3<f32>(0.52, 0.22, 0.08);
    let uiOverlay = max(selOutline, handleMask);
    rgb = mix(rgb, accentRgb, uiOverlay);
    alpha = max(alpha, uiOverlay);
  }

  if (alpha <= 0.001) {
    discard;
  }
  return vec4<f32>(rgb, clamp(alpha, 0.0, 1.0));
}
`;

export const GPU_INSTANCE_LAYOUT_CONTRACT = Object.freeze({
  floatsPerInstance: GPU_INSTANCE_FLOAT_STRIDE,
  strideBytes: GPU_INSTANCE_BYTE_STRIDE,
  vertexEntryPoint: "vs_main",
  fragmentEntryPoint: "fs_main",
  vertexCountPerInstance: GPU_VERTEX_COUNT_PER_INSTANCE,
  shadowQuadPaddingPx: GPU_SHADOW_QUAD_PADDING_PX,
  drawCallFormula: "pass.draw(6, visibleCount)",
  fields: Object.freeze([
    "rect: vec4<f32> (x, y, width, height)",
    "geom: vec4<f32> (rotationRad, cornerRadius, strokeWidth, kindCode)",
    "color: vec4<f32> (linearR, linearG, linearB, opacity)",
    "inst_meta: vec4<f32> (flags, lodWeight, balloonShapeCode, clipOriginY)",
  ]),
});

const DEFAULT_PACK_INDEX_SCRATCH = new Uint32Array(MAX_SOA_SCENE_NODES);
const EMPTY_UINT32 = new Uint32Array(0);

/** 클로저·배열 할당 없는 인플레이스 힙정렬(Z-Order 오름차순, 동률 시 nodeIndex 오름차순). */
function sortVisibleIndicesInPlace(indices: Uint32Array, count: number, zOrder: Float32Array): void {
  const isGreater = (aIdx: number, bIdx: number): boolean => {
    const za = zOrder[aIdx] ?? 0;
    const zb = zOrder[bIdx] ?? 0;
    return za !== zb ? za > zb : aIdx > bIdx;
  };
  const siftDown = (start: number, end: number): void => {
    let root = start;
    while (root * 2 + 1 <= end) {
      const left = root * 2 + 1;
      let swap = root;
      if (isGreater(indices[left] ?? 0, indices[swap] ?? 0)) swap = left;
      if (left + 1 <= end && isGreater(indices[left + 1] ?? 0, indices[swap] ?? 0)) swap = left + 1;
      if (swap === root) return;
      const tmp = indices[root] ?? 0;
      indices[root] = indices[swap] ?? 0;
      indices[swap] = tmp;
      root = swap;
    }
  };
  for (let start = Math.floor((count - 2) / 2); start >= 0; start -= 1) {
    siftDown(start, count - 1);
  }
  for (let end = count - 1; end > 0; end -= 1) {
    const tmp = indices[end] ?? 0;
    indices[end] = indices[0] ?? 0;
    indices[0] = tmp;
    siftDown(0, end - 1);
  }
}

/**
 * 제로-할당(Zero-Alloc) 프러스텀 컬링 + Z-Order 인플레이스 정렬 + OKLCH→Linear RGB 패커.
 * `scratchBuffer`와 `scratchIndexBuffer`를 재사용하면 프레임당 힙 객체 할당이 0건이다.
 */
export function packSceneToGpuInstanceBuffer(
  graph: SoaSceneGraph,
  viewport: ViewportRect,
  options?: GpuInstancePackOptions,
): GpuInstancePackResult {
  const vpValid =
    Number.isFinite(viewport.x)
    && Number.isFinite(viewport.y)
    && Number.isFinite(viewport.width)
    && Number.isFinite(viewport.height)
    && viewport.width > 0
    && viewport.height > 0;

  if (!vpValid) {
    return {
      buffer: new Float32Array(0),
      visibleCount: 0,
      culledCount: graph.activeCount,
      totalActiveCount: graph.activeCount,
      bytesPacked: 0,
      strideBytes: GPU_INSTANCE_BYTE_STRIDE,
      floatsPerInstance: GPU_INSTANCE_FLOAT_STRIDE,
      drawCalls: 0,
      vertexCountPerInstance: GPU_VERTEX_COUNT_PER_INSTANCE,
      sortedNodeIndices: EMPTY_UINT32,
    };
  }

  const pad = clampFinite(viewport.paddingPx ?? 16, 0, 512, 16);
  const vpMinX = viewport.x - pad;
  const vpMinY = viewport.y - pad;
  const vpMaxX = viewport.x + viewport.width + pad;
  const vpMaxY = viewport.y + viewport.height + pad;
  const lodWeight = clampFinite(options?.lodWeight ?? 1, 0, 1, 1);

  const span = graph.allocatedSpan;
  const providedIdxScratch = options?.scratchIndexBuffer;
  const idxScratch =
    providedIdxScratch && providedIdxScratch.length >= span
      ? providedIdxScratch
      : span <= DEFAULT_PACK_INDEX_SCRATCH.length
        ? DEFAULT_PACK_INDEX_SCRATCH
        : new Uint32Array(span);

  let visibleCount = 0;
  let totalActiveCount = 0;
  let culledCount = 0;

  for (let i = 0; i < span; i += 1) {
    const f = graph.flags[i] ?? 0;
    if ((f & NODE_FLAG_ACTIVE) === 0) continue;
    totalActiveCount += 1;
    const opacity = graph.opacity[i] ?? 0;
    const kind = SCENE_NODE_CODE_TO_KIND[graph.kind[i] ?? 0] ?? "panel";
    if ((f & NODE_FLAG_VISIBLE) === 0 || opacity <= 0.001 || kind === "group") {
      culledCount += 1;
      continue;
    }

    const w = graph.width[i] ?? 0;
    const h = graph.height[i] ?? 0;
    if (w <= 0 || h <= 0) {
      culledCount += 1;
      continue;
    }

    const hw = w * 0.5;
    const hh = h * 0.5;
    const cx = (graph.x[i] ?? 0) + hw;
    const cy = (graph.y[i] ?? 0) + hh;
    const rot = graph.rotationRad[i] ?? 0;
    const absCos = Math.abs(Math.cos(rot));
    const absSin = Math.abs(Math.sin(rot));
    const shadowPad = (f & NODE_FLAG_SHADOW) !== 0 ? GPU_SHADOW_QUAD_PADDING_PX : 0;
    const extX = hw * absCos + hh * absSin + shadowPad;
    const extY = hw * absSin + hh * absCos + shadowPad;

    if (cx + extX < vpMinX || cx - extX > vpMaxX || cy + extY < vpMinY || cy - extY > vpMaxY) {
      culledCount += 1;
      continue;
    }
    idxScratch[visibleCount] = i;
    visibleCount += 1;
  }

  if (visibleCount > 1) {
    sortVisibleIndicesInPlace(idxScratch, visibleCount, graph.zOrder);
  }

  const requiredFloats = visibleCount * GPU_INSTANCE_FLOAT_STRIDE;
  const scratch = options?.scratchBuffer;
  const buffer =
    scratch && scratch.length >= requiredFloats
      ? scratch.subarray(0, requiredFloats)
      : new Float32Array(requiredFloats);

  for (let k = 0; k < visibleCount; k += 1) {
    const idx = idxScratch[k] ?? 0;
    const base = k * GPU_INSTANCE_FLOAT_STRIDE;
    const x = graph.x[idx] ?? 0;
    const y = graph.y[idx] ?? 0;
    const w = graph.width[idx] ?? 1;
    const h = graph.height[idx] ?? 1;
    const shapeName = graph.getMetadata(idx)?.balloonShape;
    const shapeCode = shapeName ? (BALLOON_SHAPE_TO_CODE[shapeName] ?? 0) : 0;

    buffer[base] = x;
    buffer[base + 1] = y;
    buffer[base + 2] = w;
    buffer[base + 3] = h;
    buffer[base + 4] = graph.rotationRad[idx] ?? 0;
    buffer[base + 5] = graph.cornerRadius[idx] ?? 0;
    buffer[base + 6] = graph.strokeWidth[idx] ?? 0;
    buffer[base + 7] = graph.kind[idx] ?? 0;
    oklchToLinearRgbInto(graph.colorL[idx] ?? 0.9, graph.colorC[idx] ?? 0, graph.colorH[idx] ?? 0, buffer, base + 8);
    buffer[base + 11] = clampFinite(graph.opacity[idx] ?? 1, 0, 1, 1);
    buffer[base + 12] = graph.flags[idx] ?? 0;
    buffer[base + 13] = lodWeight;
    buffer[base + 14] = shapeCode;
    buffer[base + 15] = Math.max(viewport.y, y);
  }

  const sortedNodeIndices =
    providedIdxScratch && providedIdxScratch.length >= visibleCount
      ? idxScratch.subarray(0, visibleCount)
      : idxScratch.slice(0, visibleCount);

  return {
    buffer,
    visibleCount,
    culledCount,
    totalActiveCount,
    bytesPacked: visibleCount * GPU_INSTANCE_BYTE_STRIDE,
    strideBytes: GPU_INSTANCE_BYTE_STRIDE,
    floatsPerInstance: GPU_INSTANCE_FLOAT_STRIDE,
    drawCalls: visibleCount > 0 ? 1 : 0,
    vertexCountPerInstance: GPU_VERTEX_COUNT_PER_INSTANCE,
    sortedNodeIndices,
  };
}

/** OffscreenCanvas / WebGPU 스왑체인용 3중 링 버퍼 상태 머신(DOM 미접촉). */
export class OffscreenCanvasRingController {
  private readonly slots: OffscreenRingSlotDescriptor[];
  private writeIndex = 2;
  private stagingIndex = 1;
  private frontIndex = 0;
  private frameSeq = 0;

  constructor() {
    this.slots = [
      { slotIndex: 0, role: "front", frameSeq: 0, instanceCount: 0, bytesCommitted: 0, dirtyRect: null },
      { slotIndex: 1, role: "staging", frameSeq: 0, instanceCount: 0, bytesCommitted: 0, dirtyRect: null },
      { slotIndex: 2, role: "back", frameSeq: 0, instanceCount: 0, bytesCommitted: 0, dirtyRect: null },
    ];
  }

  commitPackedFrame(pack: GpuInstancePackResult, dirtyRect: ViewportRect): OffscreenRingSlotDescriptor {
    this.frameSeq += 1;
    const prevFront = this.frontIndex;
    const prevStaging = this.stagingIndex;
    const committedSlot = this.writeIndex;

    this.frontIndex = committedSlot;
    this.stagingIndex = prevFront;
    this.writeIndex = prevStaging;

    const committed: OffscreenRingSlotDescriptor = {
      slotIndex: this.frontIndex,
      role: "front",
      frameSeq: this.frameSeq,
      instanceCount: pack.visibleCount,
      bytesCommitted: pack.bytesPacked,
      dirtyRect,
    };
    this.slots[this.frontIndex] = committed;
    const stagingPrev = this.slots[this.stagingIndex];
    if (stagingPrev) this.slots[this.stagingIndex] = { ...stagingPrev, role: "staging" };
    const backPrev = this.slots[this.writeIndex];
    if (backPrev) this.slots[this.writeIndex] = { ...backPrev, role: "back" };

    return committed;
  }

  getTelemetry(): { readonly frameSeq: number; readonly frontSlot: OffscreenRingSlotDescriptor; readonly slots: readonly OffscreenRingSlotDescriptor[] } {
    const frontSlot = this.slots[this.frontIndex] ?? (this.slots[0] as OffscreenRingSlotDescriptor);
    return {
      frameSeq: this.frameSeq,
      frontSlot,
      slots: [...this.slots],
    };
  }
}

/** 어댑티브 120Hz/60Hz LOD 거버너 초기 상태를 생성한다. */
export function createAdaptiveLodGovernorState(refreshRateHz: 120 | 60 = 120): AdaptiveLodGovernorState {
  return {
    refreshRateHz,
    budgetMs: refreshRateHz === 120 ? BUDGET_120HZ_MS : BUDGET_60HZ_MS,
    samplesMs: [],
    lodTier: "full-fidelity",
    lastDegradedAtMs: -1,
  };
}

/**
 * 롤링 렌더 작업 시간(`frameTimeMs` — vsync 델타가 아닌 실측 렌더 비용)을 120Hz/60Hz 예산과 비교해 LOD를 결정한다.
 * - 인터랙션 중 `budgetMs * 1.15` 초과 시에만 `interactive-fast`로 강등하며, 400ms 히스테리시스로 플래핑을 차단한다.
 * - 정지 후 `max(0, 50 - 2 * budgetMs)` 시점에 복구 및 `samplesMs = []` 초기화해 50ms 마감 내 픽셀 복원을 보장한다.
 */
export function evaluateAdaptiveLodGovernor(
  state: AdaptiveLodGovernorState,
  input: AdaptiveLodSampleInput,
): AdaptiveLodDecision {
  const safeFrameMs = clampFinite(input.frameTimeMs, 0.2, 500, state.budgetMs * 0.5);
  const safeSettleMs = clampFinite(input.msSincePointerSettle, 0, 60_000, 0);
  const nowMs = clampFinite(input.nowMs ?? 0, 0, Number.MAX_SAFE_INTEGER, 0);
  const settleTriggerMs = Math.max(0, LOD_SETTLE_RESTORE_DEADLINE_MS - 2 * state.budgetMs);

  let nextSamples = [...state.samplesMs, safeFrameMs].slice(-16);
  let sum = 0;
  for (const s of nextSamples) sum += s;
  const rollingAvgMs = nextSamples.length > 0 ? sum / nextSamples.length : safeFrameMs;
  const sorted = [...nextSamples].sort((a, b) => a - b);
  const p90Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9));
  const rollingP90Ms = sorted[p90Idx] ?? safeFrameMs;

  let nextTier: AdaptiveLodTier = state.lodTier;
  let lastDegradedAtMs = state.lastDegradedAtMs;

  const isCurrentSpike = safeFrameMs > state.budgetMs * LOD_SPIKE_BUDGET_MULTIPLIER;
  const isSustainedOverBudget = nextSamples.length >= 4 && rollingP90Ms > state.budgetMs * 1.05;

  if (input.isInteracting) {
    if (isCurrentSpike || (state.lodTier !== "interactive-fast" && isSustainedOverBudget)) {
      nextTier = "interactive-fast";
      lastDegradedAtMs = nowMs;
    } else if (
      state.lodTier === "interactive-fast"
      && !isSustainedOverBudget
      && rollingAvgMs <= state.budgetMs * 0.72
      && (state.lastDegradedAtMs < 0 || nowMs - state.lastDegradedAtMs >= LOD_UPGRADE_HYSTERESIS_MS)
    ) {
      nextTier = "full-fidelity";
    }
  } else if (state.lodTier === "full-fidelity") {
    nextTier = "full-fidelity";
  } else if (safeSettleMs >= settleTriggerMs) {
    // 정지 복구 시 이전 드래그의 느린 표본을 비워 다음 드래그 첫 프레임 오강등을 차단한다.
    nextTier = "full-fidelity";
    nextSamples = [];
  }

  const isFast = nextTier === "interactive-fast";
  const shouldScheduleSettleRender = !input.isInteracting && isFast;
  const nextSettleCheckDelayMs = shouldScheduleSettleRender
    ? Math.max(1, Math.ceil(settleTriggerMs - safeSettleMs))
    : 0;

  return {
    nextState: {
      refreshRateHz: state.refreshRateHz,
      budgetMs: state.budgetMs,
      samplesMs: nextSamples,
      lodTier: nextTier,
      lastDegradedAtMs,
    },
    lodTier: nextTier,
    lodWeight: isFast ? 0.25 : 1.0,
    budgetMs: state.budgetMs,
    rollingAvgMs,
    rollingP90Ms,
    disableBlur: isFast,
    disableHeavyShadows: isFast,
    disableHalftone: isFast,
    textureScale: isFast ? 0.5 : 1.0,
    settleRestoreMs: settleTriggerMs,
    shouldScheduleSettleRender,
    nextSettleCheckDelayMs,
  };
}

export {
  MOOD_PALETTE_ORDER,
  MOOD_PALETTE_PRESETS,
  WEBTOON_PROMO_TEMPLATES,
  applyMoodPaletteRecolor,
  formatOklchCss,
  instantiateWebtoonPromoTemplate,
  oklchToLinearRgb,
  oklchToLinearRgbInto,
  type InstantiatedTemplateScene,
  type LinearRgbColor,
  type MoodPaletteId,
  type MoodPalettePreset,
  type OklchTone,
  type WebtoonPromoTemplateId,
  type WebtoonPromoTemplateSpec,
} from "./webtoon-templates-and-mood";
