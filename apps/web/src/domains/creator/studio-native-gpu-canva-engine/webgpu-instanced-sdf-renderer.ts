/**
 * 탈-DOM(Zero-DOM) WebGPU 인스턴싱 SDF 렌더러 패커, 실문법 WGSL 셰이더,
 * OffscreenCanvas 3중 링 컨트롤러 및 120Hz 어댑티브 LOD 거버너.
 */

import {
  NODE_FLAG_ACTIVE,
  NODE_FLAG_VISIBLE,
  SCENE_NODE_CODE_TO_KIND,
  clampFinite,
  type SoaSceneGraph,
} from "./soa-scene-graph-and-hit-test";
import { oklchToLinearRgb } from "./webtoon-templates-and-mood";

export const GPU_INSTANCE_FLOAT_STRIDE = 16;
export const GPU_INSTANCE_BYTE_STRIDE = 64;
export const GPU_VERTEX_COUNT_PER_INSTANCE = 6;
export const BUDGET_120HZ_MS = 1000 / 120;
export const BUDGET_60HZ_MS = 1000 / 60;
export const LOD_SETTLE_RESTORE_DEADLINE_MS = 50;
export const LOD_SETTLE_RESTORE_TRIGGER_MS = 45;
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
  readonly scratchBuffer?: Float32Array;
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
  readonly sortedNodeIndices: readonly number[];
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
 * 실제 WebGPU 파이프라인에 바로 컴파일 가능한 인스턴싱 SDF WGSL 셰이더 소스.
 * DOM/SVG 노드 없이 단일 `pass.draw(6, visibleCount)`로 라운드 컷, 말풍선, 선택 핸들,
 * 스크린톤 하프톤 패턴을 GPU에서 직접 안티앨리어싱 렌더링한다.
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
  rect: vec4<f32>,  // x, y, width, height
  geom: vec4<f32>,  // rotationRad, cornerRadius, strokeWidth, kindCode
  color: vec4<f32>, // linearR, linearG, linearB, opacity
  meta: vec4<f32>,  // flagsBits, lodWeight, clipOriginX, clipOriginY
};

struct VertexOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) localPx: vec2<f32>,
  @location(1) halfSize: vec2<f32>,
  @location(2) geom: vec4<f32>,
  @location(3) color: vec4<f32>,
  @location(4) meta: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u_view: ViewUniforms;
@group(0) @binding(1) var<storage, read> instances: array<SceneInstance>;

const FLAG_SELECTED: u32 = 8u;
const FLAG_HALFTONE: u32 = 16u;
const FLAG_SHADOW: u32 = 64u;
const KIND_BALLOON: f32 = 2.0;

fn sdRoundedBox(p: vec2<f32>, halfExtent: vec2<f32>, radius: f32) -> f32 {
  let clampedR = min(radius, min(halfExtent.x, halfExtent.y));
  let q = abs(p) - halfExtent + vec2<f32>(clampedR, clampedR);
  return length(max(q, vec2<f32>(0.0, 0.0))) + min(max(q.x, q.y), 0.0) - clampedR;
}

fn sdEllipse(p: vec2<f32>, radii: vec2<f32>) -> f32 {
  let safeR = max(radii, vec2<f32>(1.0, 1.0));
  let k0 = length(p / safeR);
  let k1 = length(p / (safeR * safeR));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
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
  let pad = max(inst.geom.z, 2.0) + 6.0;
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
  out.meta = inst.meta;
  return out;
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
  let flags = u32(max(in.meta.x, 0.0));
  let lodWeight = in.meta.y;
  let cornerR = in.geom.y;
  let strokeW = in.geom.z;
  let kindCode = in.geom.w;

  var dist: f32;
  if (abs(kindCode - KIND_BALLOON) < 0.25) {
    dist = sdEllipse(in.localPx, in.halfSize);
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
  drawCallFormula: "pass.draw(6, visibleCount)",
  fields: Object.freeze([
    "rect: vec4<f32> (x, y, width, height)",
    "geom: vec4<f32> (rotationRad, cornerRadius, strokeWidth, kindCode)",
    "color: vec4<f32> (linearR, linearG, linearB, opacity)",
    "meta: vec4<f32> (flags, lodWeight, clipOriginX, clipOriginY)",
  ]),
});

/**
 * 프러스텀 컬링 + Z-Order 정렬 + OKLCH→Linear RGB 변환을 거쳐
 * 단일 `pass.draw(6, visibleCount)`용 64B 스트라이드 Float32Array로 패킹한다.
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
      sortedNodeIndices: [],
    };
  }

  const pad = clampFinite(viewport.paddingPx ?? 16, 0, 512, 16);
  const vpMinX = viewport.x - pad;
  const vpMinY = viewport.y - pad;
  const vpMaxX = viewport.x + viewport.width + pad;
  const vpMaxY = viewport.y + viewport.height + pad;
  const lodWeight = clampFinite(options?.lodWeight ?? 1, 0, 1, 1);

  const visibleIndices: number[] = [];
  let totalActiveCount = 0;
  let culledCount = 0;
  const span = graph.allocatedSpan;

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
    const extX = hw * absCos + hh * absSin;
    const extY = hw * absSin + hh * absCos;

    if (cx + extX < vpMinX || cx - extX > vpMaxX || cy + extY < vpMinY || cy - extY > vpMaxY) {
      culledCount += 1;
      continue;
    }
    visibleIndices.push(i);
  }

  visibleIndices.sort((a, b) => {
    const dz = (graph.zOrder[a] ?? 0) - (graph.zOrder[b] ?? 0);
    return dz !== 0 ? dz : a - b;
  });

  const visibleCount = visibleIndices.length;
  const requiredFloats = visibleCount * GPU_INSTANCE_FLOAT_STRIDE;
  const scratch = options?.scratchBuffer;
  const buffer =
    scratch && scratch.length >= requiredFloats
      ? scratch.subarray(0, requiredFloats)
      : new Float32Array(requiredFloats);

  for (let k = 0; k < visibleCount; k += 1) {
    const idx = visibleIndices[k] ?? 0;
    const base = k * GPU_INSTANCE_FLOAT_STRIDE;
    const x = graph.x[idx] ?? 0;
    const y = graph.y[idx] ?? 0;
    const w = graph.width[idx] ?? 1;
    const h = graph.height[idx] ?? 1;
    const lin = oklchToLinearRgb(graph.colorL[idx] ?? 0.9, graph.colorC[idx] ?? 0, graph.colorH[idx] ?? 0);

    buffer[base] = x;
    buffer[base + 1] = y;
    buffer[base + 2] = w;
    buffer[base + 3] = h;
    buffer[base + 4] = graph.rotationRad[idx] ?? 0;
    buffer[base + 5] = graph.cornerRadius[idx] ?? 0;
    buffer[base + 6] = graph.strokeWidth[idx] ?? 0;
    buffer[base + 7] = graph.kind[idx] ?? 0;
    buffer[base + 8] = lin.r;
    buffer[base + 9] = lin.g;
    buffer[base + 10] = lin.b;
    buffer[base + 11] = clampFinite(graph.opacity[idx] ?? 1, 0, 1, 1);
    buffer[base + 12] = graph.flags[idx] ?? 0;
    buffer[base + 13] = lodWeight;
    buffer[base + 14] = Math.max(viewport.x, x);
    buffer[base + 15] = Math.max(viewport.y, y);
  }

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
    sortedNodeIndices: visibleIndices,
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
    const frontSlot = this.slots[this.frontIndex] ?? this.slots[0] as OffscreenRingSlotDescriptor;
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
 * 롤링 프레임 시간(ms)을 8.33ms(120Hz) 또는 16.67ms(60Hz) 예산과 비교해 LOD를 결정한다.
 * - 팬/드래그/줌 인터랙션 중에만 예산 초과 시 `interactive-fast`로 강등한다.
 * - 포인터 정지 후 50ms 이내(`msSincePointerSettle >= 45ms`)에 `full-fidelity`로 복구한다.
 */
export function evaluateAdaptiveLodGovernor(
  state: AdaptiveLodGovernorState,
  input: AdaptiveLodSampleInput,
): AdaptiveLodDecision {
  const safeFrameMs = clampFinite(input.frameTimeMs, 0.2, 500, state.budgetMs * 0.5);
  const safeSettleMs = clampFinite(input.msSincePointerSettle, 0, 60_000, 0);
  const nextSamples = [...state.samplesMs, safeFrameMs].slice(-16);

  let sum = 0;
  for (const s of nextSamples) sum += s;
  const rollingAvgMs = nextSamples.length > 0 ? sum / nextSamples.length : safeFrameMs;
  const sorted = [...nextSamples].sort((a, b) => a - b);
  const p90Idx = Math.min(sorted.length - 1, Math.floor(sorted.length * 0.9));
  const rollingP90Ms = sorted[p90Idx] ?? safeFrameMs;

  let nextTier: AdaptiveLodTier = state.lodTier;
  let lastDegradedAtMs = state.lastDegradedAtMs;
  const nowMs = clampFinite(input.nowMs ?? 0, 0, Number.MAX_SAFE_INTEGER, 0);

  if (input.isInteracting) {
    if (safeFrameMs > state.budgetMs || rollingP90Ms > state.budgetMs * 0.95) {
      nextTier = "interactive-fast";
      lastDegradedAtMs = nowMs;
    } else if (rollingAvgMs <= state.budgetMs * 0.72) {
      nextTier = "full-fidelity";
    }
  } else if (state.lodTier === "full-fidelity" || safeSettleMs >= LOD_SETTLE_RESTORE_TRIGGER_MS) {
    nextTier = "full-fidelity";
  }

  const isFast = nextTier === "interactive-fast";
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
    settleRestoreMs: LOD_SETTLE_RESTORE_TRIGGER_MS,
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
  type InstantiatedTemplateScene,
  type LinearRgbColor,
  type MoodPaletteId,
  type MoodPalettePreset,
  type OklchTone,
  type WebtoonPromoTemplateId,
  type WebtoonPromoTemplateSpec,
} from "./webtoon-templates-and-mood";
