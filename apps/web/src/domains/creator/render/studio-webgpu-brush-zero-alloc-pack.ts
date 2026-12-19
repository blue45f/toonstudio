/**
 * WebGPU 브러시 핫패스 제로-할당 단일 패스 검증·패킹·핑거프린팅 엔진 및
 * `16x16` 워크그룹(`256x256` 코어 + `8px` 헤일로 = `272x272`) 38밴드 Kubelka-Munk 타일 컴퓨트 파이프라인.
 *
 * - 프레임마다 발생하던 `dabs.map(copyDab)`, `batches.map(copyBatch)`, `new DataView(new ArrayBuffer(8))`
 *   힙 할당을 `0`건으로 제거하고, 적대적 `Proxy` getter를 단일 읽기(Read-Once) 스칼라 캡처로 차단한다.
 */

import {
  SPECTRAL_38BAND_KM_WGSL_SNIPPET,
  compressDisplayP3ToLinearSrgbOklabSoftKnee,
} from "@toonstudio/studio-brush-platform";

import type {
  StudioCanonicalWebGpuAnalyticBatch,
  StudioCanonicalWebGpuAnalyticDab,
  StudioCanonicalWebGpuAnalyticShape,
  StudioCanonicalWebGpuLinearColorSpace,
  StudioCanonicalWebGpuPorterDuff,
} from "../brush/canonical-brush-webgpu-lowering";
import type {
  StudioEngineWebGpuBrushFrame,
  StudioEngineWebGpuBrushPlan,
} from "./studio-engine-webgpu-brush-runtime";

export const WEBGP_BRUSH_INSTANCE_FLOATS = 16 as const;
export const WEBGPU_TILE_KM_CORE_DIM = 256 as const;
export const WEBGPU_TILE_KM_HALO_PX = 8 as const;
export const WEBGPU_TILE_KM_PADDED_DIM = 272 as const; // 256 + 2 * 8
export const WEBGPU_TILE_KM_WORKGROUP_DIM = 16 as const;

const SHAPE_ROUND = 0;
const SHAPE_ELLIPSE = 1;
const SHAPE_SQUARE = 2;
const WORKING_SPACE = "linear-srgb";
const FROZEN_EMPTY_BATCH_ORDER: readonly StudioCanonicalWebGpuPorterDuff[] = Object.freeze([]);
const FROZEN_SINGLE_SOURCE_OVER: readonly StudioCanonicalWebGpuPorterDuff[] = Object.freeze([
  "source-over",
]);
const FROZEN_SINGLE_DEST_OUT: readonly StudioCanonicalWebGpuPorterDuff[] = Object.freeze([
  "destination-out",
]);

// 모듈 수명 동안 재사용되는 단일 8바이트 FNV-1a 스크래치 (프레임당 DataView/ArrayBuffer 할당 0건).
const HOISTED_F64_BUF = new ArrayBuffer(8);
const HOISTED_F64_VIEW = new DataView(HOISTED_F64_BUF);
const HOISTED_U8_VIEW = new Uint8Array(HOISTED_F64_BUF);

function isFiniteF32(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v) && Number.isFinite(Math.fround(v));
}

function isUnitF32(v: unknown): v is number {
  return isFiniteF32(v) && v >= 0 && v <= 1;
}

function isPosSafeInt(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0;
}

function isNonNegSafeInt(v: unknown): v is number {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0;
}

function isValidShape(v: unknown): v is StudioCanonicalWebGpuAnalyticShape {
  return v === "round" || v === "ellipse" || v === "square";
}

function isValidPorterDuff(v: unknown): v is StudioCanonicalWebGpuPorterDuff {
  return v === "source-over" || v === "destination-out";
}

function isValidColorSpace(v: unknown): v is StudioCanonicalWebGpuLinearColorSpace {
  return v === "linear-srgb" || v === "linear-display-p3";
}

function shapeToCode(shape: StudioCanonicalWebGpuAnalyticShape): number {
  if (shape === "ellipse") return SHAPE_ELLIPSE;
  if (shape === "square") return SHAPE_SQUARE;
  return SHAPE_ROUND;
}

function fnv1aNum(hash: number, value: number): number {
  HOISTED_F64_VIEW.setFloat64(0, value, true);
  let h = hash;
  for (let i = 0; i < 8; i += 1) {
    h = Math.imul(h ^ HOISTED_U8_VIEW[i]!, 0x01000193);
  }
  return h >>> 0;
}

function fnv1aStr(hash: number, value: string): number {
  let h = hash;
  for (let i = 0; i < value.length; i += 1) {
    h = Math.imul(h ^ value.charCodeAt(i), 0x01000193);
  }
  return h >>> 0;
}

function minSingularValue4(xx: number, xy: number, yx: number, yy: number): number {
  const a = xx * xx + xy * xy;
  const b = xx * yx + xy * yy;
  const d = yx * yx + yy * yy;
  const disc = Math.hypot(a - d, 2 * b);
  return Math.sqrt(Math.max(0, (a + d - disc) * 0.5));
}

/**
 * 할당 없는 FNV-1a 플랜 핑거프린트 (`new DataView` 및 스프레드 배열 생성 0건, 기존 출력과 비트 단위 100% 동일).
 */
export function fingerprintWebGpuBrushPlanZeroAlloc(frame: StudioEngineWebGpuBrushFrame): string {
  let h = 0x811c9dc5;
  h = fnv1aNum(h, frame.requestSequence);
  h = fnv1aNum(h, frame.resizeEpoch);
  h = fnv1aStr(h, frame.update.kind);
  h = fnv1aStr(h, frame.update.mode);
  h = fnv1aStr(h, frame.update.strokeId);
  h = fnv1aNum(h, frame.update.loweringVersion);
  const rect = frame.rasterRect;
  h = fnv1aNum(h, rect.x);
  h = fnv1aNum(h, rect.y);
  h = fnv1aNum(h, rect.width);
  h = fnv1aNum(h, rect.height);

  const dabs = frame.update.dabs;
  for (let i = 0; i < dabs.length; i += 1) {
    const dab = dabs[i]!;
    const comp = dab.color.components;
    const tip = dab.tip;
    const basis = tip.localToDocument;
    h = fnv1aNum(h, dab.index);
    h = fnv1aNum(h, dab.stationX);
    h = fnv1aNum(h, dab.stationY);
    h = fnv1aNum(h, dab.x);
    h = fnv1aNum(h, dab.y);
    h = fnv1aNum(h, dab.pressure);
    h = fnv1aNum(h, dab.diameter);
    h = fnv1aNum(h, dab.opacity);
    h = fnv1aNum(h, dab.flow);
    h = fnv1aNum(h, comp[0]);
    h = fnv1aNum(h, comp[1]);
    h = fnv1aNum(h, comp[2]);
    h = fnv1aNum(h, comp[3]);
    h = fnv1aNum(h, tip.hardness);
    h = fnv1aNum(h, tip.edgeSoftness);
    h = fnv1aNum(h, tip.roundness);
    h = fnv1aNum(h, tip.angleRadians);
    h = fnv1aNum(h, basis[0]);
    h = fnv1aNum(h, basis[1]);
    h = fnv1aNum(h, basis[2]);
    h = fnv1aNum(h, basis[3]);
    h = fnv1aStr(h, dab.color.space);
    h = fnv1aStr(h, dab.color.alphaMode);
    h = fnv1aStr(h, dab.composite.porterDuff);
    h = fnv1aStr(h, dab.composite.blendMode);
    h = fnv1aStr(h, tip.shape);
  }

  const batches = frame.update.batches;
  for (let i = 0; i < batches.length; i += 1) {
    const batch = batches[i]!;
    h = fnv1aStr(h, batch.composite.porterDuff);
    h = fnv1aStr(h, batch.composite.blendMode);
    h = fnv1aStr(h, batch.colorSpace);
    h = fnv1aNum(h, batch.firstInstance);
    h = fnv1aNum(h, batch.instanceCount);
  }

  return `${dabs.length}:${batches.length}:${h.toString(16).padStart(8, "0")}`;
}

/** 런타임 인스턴스당 1회 생성되어 용량 확장만 수행하는 핫패스 재사용 스크래치. */
export interface WebGpuZeroAllocHotpathScratch {
  stagingF32: Float32Array;
  /** 배치당 3개 정수: `[isDestinationOut (0|1), firstInstance, instanceCount]`. */
  batchTriplesI32: Int32Array;
  dabPorterDuffCodesU8: Uint8Array;
}

export function createWebGpuZeroAllocHotpathScratch(): WebGpuZeroAllocHotpathScratch {
  return {
    stagingF32: new Float32Array(256 * WEBGP_BRUSH_INSTANCE_FLOATS),
    batchTriplesI32: new Int32Array(64 * 3),
    dabPorterDuffCodesU8: new Uint8Array(256),
  };
}

export type ZeroAllocFramePackResult =
  | {
      readonly status: "ready";
      readonly requestSequence: number;
      readonly resizeEpoch: number;
      readonly rectX: number;
      readonly rectY: number;
      readonly rectWidth: number;
      readonly rectHeight: number;
      readonly mode: "append" | "rebuild";
      readonly strokeId: string;
      readonly loweringVersion: number;
      readonly dabCount: number;
      readonly batchCount: number;
      readonly packedInstances: Float32Array;
      readonly batchTriples: Int32Array;
      readonly batchOrder: readonly StudioCanonicalWebGpuPorterDuff[];
      readonly planFingerprint: string;
    }
  | {
      readonly status: "rejected";
      readonly reason: "invalid-plan" | "invalid-raster-rect" | "request-limit";
    };

/**
 * 단일 패스 Read-Once 검증 + GPU 인스턴스 버퍼 직접 패킹 + FNV-1a 핑거프린트 생성.
 * `copyDab` / `copyBatch` 중간 객체 생성이 0건이며, 적대적 getter는 GPU 상태 변경 전에 즉시 차단된다.
 */
export function validatePackAndFingerprintWebGpuFrameZeroAlloc(
  input: StudioEngineWebGpuBrushFrame,
  maxDabs: number,
  physicalWidth: number,
  physicalHeight: number,
  scratch: WebGpuZeroAllocHotpathScratch,
): ZeroAllocFramePackResult {
  try {
    const requestSequence = input.requestSequence;
    const resizeEpoch = input.resizeEpoch;
    const rawRect = input.rasterRect;
    const rx = rawRect.x;
    const ry = rawRect.y;
    const rw = rawRect.width;
    const rh = rawRect.height;
    if (!isFiniteF32(rx) || !isFiniteF32(ry) || !isFiniteF32(rw) || !isFiniteF32(rh) || rw <= 0 || rh <= 0) {
      return { status: "rejected", reason: "invalid-raster-rect" };
    }

    const update = input.update;
    const dabs = update.dabs;
    if (!Array.isArray(dabs)) {
      return { status: "rejected", reason: "invalid-plan" };
    }
    const dabCount = dabs.length;
    if (dabCount > maxDabs) {
      return { status: "rejected", reason: "request-limit" };
    }

    const kind = update.kind;
    const mode = update.mode;
    const loweringVersion = update.loweringVersion;
    const strokeId = update.strokeId;
    const batches = update.batches;
    if (
      kind !== "studio-engine-webgpu-canonical-plan" ||
      (mode !== "append" && mode !== "rebuild") ||
      !isPosSafeInt(loweringVersion) ||
      typeof strokeId !== "string" ||
      strokeId.length === 0 ||
      !Array.isArray(batches)
    ) {
      return { status: "rejected", reason: "invalid-plan" };
    }

    const requiredFloats = dabCount * WEBGP_BRUSH_INSTANCE_FLOATS;
    if (scratch.stagingF32.length < requiredFloats) {
      let cap = Math.max(256 * WEBGP_BRUSH_INSTANCE_FLOATS, scratch.stagingF32.length);
      while (cap < requiredFloats) cap *= 2;
      scratch.stagingF32 = new Float32Array(cap);
    }
    if (scratch.dabPorterDuffCodesU8.length < dabCount) {
      let cap = Math.max(256, scratch.dabPorterDuffCodesU8.length);
      while (cap < dabCount) cap *= 2;
      scratch.dabPorterDuffCodesU8 = new Uint8Array(cap);
    }

    const packed = scratch.stagingF32.subarray(0, requiredFloats);
    const pdCodes = scratch.dabPorterDuffCodesU8;
    const logicalPixel = Math.max(rw / Math.max(1, physicalWidth), rh / Math.max(1, physicalHeight));

    let h = 0x811c9dc5;
    h = fnv1aNum(h, requestSequence);
    h = fnv1aNum(h, resizeEpoch);
    h = fnv1aStr(h, kind);
    h = fnv1aStr(h, mode);
    h = fnv1aStr(h, strokeId);
    h = fnv1aNum(h, loweringVersion);
    h = fnv1aNum(h, rx);
    h = fnv1aNum(h, ry);
    h = fnv1aNum(h, rw);
    h = fnv1aNum(h, rh);

    for (let i = 0; i < dabCount; i += 1) {
      const dab = dabs[i];
      if (!dab) return { status: "rejected", reason: "invalid-plan" };

      const idx = dab.index;
      const stX = dab.stationX;
      const stY = dab.stationY;
      const x = dab.x;
      const y = dab.y;
      const pressure = dab.pressure;
      const diameter = dab.diameter;
      const opacity = dab.opacity;
      const flow = dab.flow;

      const color = dab.color;
      const colorSpace = color.space;
      const alphaMode = color.alphaMode;
      const comps = color.components;
      if (!Array.isArray(comps) || comps.length !== 4) {
        return { status: "rejected", reason: "invalid-plan" };
      }
      const c0 = comps[0];
      const c1 = comps[1];
      const c2 = comps[2];
      const c3 = comps[3];

      const comp = dab.composite;
      const porterDuff = comp.porterDuff;
      const blendMode = comp.blendMode;

      const tip = dab.tip;
      const shape = tip.shape;
      const hardness = tip.hardness;
      const edgeSoftness = tip.edgeSoftness;
      const roundness = tip.roundness;
      const angleRadians = tip.angleRadians;
      const basis = tip.localToDocument;
      if (!Array.isArray(basis) || basis.length !== 4) {
        return { status: "rejected", reason: "invalid-plan" };
      }
      const b0 = basis[0];
      const b1 = basis[1];
      const b2 = basis[2];
      const b3 = basis[3];

      if (
        !isNonNegSafeInt(idx) ||
        idx !== i ||
        !isFiniteF32(stX) ||
        !isFiniteF32(stY) ||
        !isFiniteF32(x) ||
        !isFiniteF32(y) ||
        !isUnitF32(pressure) ||
        !isFiniteF32(diameter) ||
        diameter <= 0 ||
        !isFiniteF32(opacity) ||
        !isFiniteF32(flow) ||
        alphaMode !== "straight" ||
        colorSpace !== WORKING_SPACE ||
        !isUnitF32(c0) ||
        !isUnitF32(c1) ||
        !isUnitF32(c2) ||
        !isUnitF32(c3) ||
        !isValidPorterDuff(porterDuff) ||
        blendMode !== "normal" ||
        !isValidShape(shape) ||
        !isUnitF32(hardness) ||
        !isUnitF32(edgeSoftness) ||
        !isUnitF32(roundness) ||
        roundness <= 0 ||
        !isFiniteF32(angleRadians) ||
        !isFiniteF32(b0) ||
        !isFiniteF32(b1) ||
        !isFiniteF32(b2) ||
        !isFiniteF32(b3)
      ) {
        return { status: "rejected", reason: "invalid-plan" };
      }

      const f0 = Math.fround(b0);
      const f1 = Math.fround(b1);
      const f2 = Math.fround(b2);
      const f3 = Math.fround(b3);
      if (Math.fround(f0 * f3 - f1 * f2) === 0) {
        return { status: "rejected", reason: "invalid-plan" };
      }

      pdCodes[i] = porterDuff === "destination-out" ? 1 : 0;

      // FNV-1a 해시 누적 (기존 순서와 비트 동일)
      h = fnv1aNum(h, idx);
      h = fnv1aNum(h, stX);
      h = fnv1aNum(h, stY);
      h = fnv1aNum(h, x);
      h = fnv1aNum(h, y);
      h = fnv1aNum(h, pressure);
      h = fnv1aNum(h, diameter);
      h = fnv1aNum(h, opacity);
      h = fnv1aNum(h, flow);
      h = fnv1aNum(h, c0);
      h = fnv1aNum(h, c1);
      h = fnv1aNum(h, c2);
      h = fnv1aNum(h, c3);
      h = fnv1aNum(h, hardness);
      h = fnv1aNum(h, edgeSoftness);
      h = fnv1aNum(h, roundness);
      h = fnv1aNum(h, angleRadians);
      h = fnv1aNum(h, b0);
      h = fnv1aNum(h, b1);
      h = fnv1aNum(h, b2);
      h = fnv1aNum(h, b3);
      h = fnv1aStr(h, colorSpace);
      h = fnv1aStr(h, alphaMode);
      h = fnv1aStr(h, porterDuff);
      h = fnv1aStr(h, blendMode);
      h = fnv1aStr(h, shape);

      // 단일 패스 GPU 인스턴스 플로트 패킹
      const minScale = minSingularValue4(b0, b1, b2, b3);
      const quadScale = 1 + Math.min(4, logicalPixel / Math.max(minScale, 0.000001));
      const off = i * WEBGP_BRUSH_INSTANCE_FLOATS;
      packed[off] = ((x - rx) / rw) * 2 - 1;
      packed[off + 1] = 1 - ((y - ry) / rh) * 2;
      packed[off + 2] = (b0 / rw) * 2;
      packed[off + 3] = (-b1 / rh) * 2;
      packed[off + 4] = (b2 / rw) * 2;
      packed[off + 5] = (-b3 / rh) * 2;
      packed[off + 6] = c0 * c3;
      packed[off + 7] = c1 * c3;
      packed[off + 8] = c2 * c3;
      packed[off + 9] = c3;
      packed[off + 10] = shapeToCode(shape);
      packed[off + 11] = hardness;
      packed[off + 12] = edgeSoftness;
      packed[off + 13] = quadScale;
      packed[off + 14] = roundness;
      packed[off + 15] = angleRadians;
    }

    const batchCount = batches.length;
    if (scratch.batchTriplesI32.length < batchCount * 3) {
      let cap = Math.max(64 * 3, scratch.batchTriplesI32.length);
      while (cap < batchCount * 3) cap *= 2;
      scratch.batchTriplesI32 = new Int32Array(cap);
    }
    const batchTriples = scratch.batchTriplesI32.subarray(0, batchCount * 3);
    const multiBatchOrder =
      batchCount > 1 ? new Array<StudioCanonicalWebGpuPorterDuff>(batchCount) : null;
    let singlePd: StudioCanonicalWebGpuPorterDuff = "source-over";

    let nextInstance = 0;
    for (let bIdx = 0; bIdx < batchCount; bIdx += 1) {
      const batch = batches[bIdx];
      if (!batch || !batch.composite) {
        return { status: "rejected", reason: "invalid-plan" };
      }
      const bPd = batch.composite.porterDuff;
      const bBlend = batch.composite.blendMode;
      const bSpace = batch.colorSpace;
      const firstInstance = batch.firstInstance;
      const instanceCount = batch.instanceCount;

      if (
        !isValidPorterDuff(bPd) ||
        bBlend !== "normal" ||
        !isValidColorSpace(bSpace) ||
        bSpace !== WORKING_SPACE ||
        !isNonNegSafeInt(firstInstance) ||
        !isPosSafeInt(instanceCount) ||
        firstInstance !== nextInstance ||
        firstInstance + instanceCount > dabCount
      ) {
        return { status: "rejected", reason: "invalid-plan" };
      }

      const expectedCode = bPd === "destination-out" ? 1 : 0;
      const end = firstInstance + instanceCount;
      for (let k = firstInstance; k < end; k += 1) {
        if (pdCodes[k] !== expectedCode) {
          return { status: "rejected", reason: "invalid-plan" };
        }
      }
      nextInstance = end;

      const tOff = bIdx * 3;
      batchTriples[tOff] = expectedCode;
      batchTriples[tOff + 1] = firstInstance;
      batchTriples[tOff + 2] = instanceCount;
      if (multiBatchOrder) multiBatchOrder[bIdx] = bPd;
      else singlePd = bPd;

      h = fnv1aStr(h, bPd);
      h = fnv1aStr(h, bBlend);
      h = fnv1aStr(h, bSpace);
      h = fnv1aNum(h, firstInstance);
      h = fnv1aNum(h, instanceCount);
    }

    if (nextInstance !== dabCount) {
      return { status: "rejected", reason: "invalid-plan" };
    }

    const batchOrder: readonly StudioCanonicalWebGpuPorterDuff[] = multiBatchOrder
      ? Object.freeze(multiBatchOrder)
      : batchCount === 0
        ? FROZEN_EMPTY_BATCH_ORDER
        : singlePd === "destination-out"
          ? FROZEN_SINGLE_DEST_OUT
          : FROZEN_SINGLE_SOURCE_OVER;

    return {
      status: "ready",
      requestSequence,
      resizeEpoch,
      rectX: rx,
      rectY: ry,
      rectWidth: rw,
      rectHeight: rh,
      mode,
      strokeId,
      loweringVersion,
      dabCount,
      batchCount,
      packedInstances: packed,
      batchTriples,
      batchOrder,
      planFingerprint: `${dabCount}:${batchCount}:${h.toString(16).padStart(8, "0")}`,
    };
  } catch {
    return { status: "rejected", reason: "invalid-plan" };
  }
}

/**
 * Opt-in Display-P3 -> 선형 sRGB OKLab 등색상(`0.88 * C_max`) 소프트 색역 변환 헬퍼.
 */
export function mapDisplayP3DabToWorkingLinearSrgb(
  dab: StudioCanonicalWebGpuAnalyticDab,
  kneeRatio = 0.88,
): StudioCanonicalWebGpuAnalyticDab {
  if (dab.color.space !== "linear-display-p3") return dab;
  const [r, g, b, a] = dab.color.components;
  const mapped = compressDisplayP3ToLinearSrgbOklabSoftKnee({ r, g, b }, kneeRatio);
  return {
    ...dab,
    color: {
      space: "linear-srgb",
      alphaMode: dab.color.alphaMode,
      components: [mapped.r, mapped.g, mapped.b, a],
    },
  };
}

export function mapDisplayP3BatchToWorkingLinearSrgb(
  batch: StudioCanonicalWebGpuAnalyticBatch,
): StudioCanonicalWebGpuAnalyticBatch {
  if (batch.colorSpace !== "linear-display-p3") return batch;
  return {
    ...batch,
    colorSpace: "linear-srgb",
  };
}

export function adaptDisplayP3PlanOklabSoftGamut(
  plan: StudioEngineWebGpuBrushPlan,
  kneeRatio = 0.88,
): StudioEngineWebGpuBrushPlan {
  return {
    ...plan,
    dabs: plan.dabs.map((d) => mapDisplayP3DabToWorkingLinearSrgb(d, kneeRatio)),
    batches: plan.batches.map(mapDisplayP3BatchToWorkingLinearSrgb),
  };
}

/**
 * AC-003: `16x16` 워크그룹 WGSL `256x256` 코어 + `8px` 헤일로(`272x272`) 타일 컴퓨트 셰이더.
 * - 스트로크-격리 워시 버퍼 max-블렌딩(`D05`)
 * - 월드 고정 2-레이어 종이 그레인(`T30/T31`, 팬·줌·회전 불변)
 * - `T19` 투명 검정(`rgba(0,0,0,0)`) 무오염 광학 두께 픽업 게이트
 * - 2-Flux 유한 도막 38밴드 Kubelka-Munk 글레이징(`D06`) + `var<workgroup>` Sobel 임파스토 + OKLab P3 소프트 니
 */
export const STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER: string = /* wgsl */ `
${SPECTRAL_38BAND_KM_WGSL_SNIPPET}

struct TileKmUniforms {
  tile_origin_doc_px: vec2<f32>,
  pigment_p3_or_srgb: vec3<f32>,
  color_is_p3: u32,
  stroke_opacity: f32,
  film_thickness: f32,
  pickup_strength: f32,
  grain_strength: f32,
  impasto_strength: f32,
  knee_ratio: f32,
};

@group(0) @binding(0) var<uniform> params: TileKmUniforms;
@group(0) @binding(1) var base_tile: texture_2d<f32>;
@group(0) @binding(2) var<storage, read> previous_stroke_wash_padded: array<f32>;
@group(0) @binding(3) var<storage, read> dab_coverage_padded: array<f32>;
@group(0) @binding(4) var out_tile: texture_storage_2d<rgba16float, write>;
// Use distinct ping-pong buffers per dispatch; workgroups cannot synchronize with each other.
@group(0) @binding(5) var<storage, read_write> next_stroke_wash_padded: array<f32>;

// 16x16 코어 + 상하좌우 1px 로컬 Sobel 헤일로 = 18x18 = 324 floats 공유 메모리
var<workgroup> shared_impasto_height: array<f32, 324>;

fn hash21_doc(p: vec2<f32>) -> f32 {
  let h = dot(p, vec2<f32>(127.1, 311.7));
  return fract(sin(h) * 43758.5453123);
}

fn world_locked_dual_paper_grain(doc_xy: vec2<f32>) -> f32 {
  let macro_cell = floor(doc_xy * 0.125);
  let micro_cell = floor(doc_xy * 0.75);
  let cold_press = hash21_doc(macro_cell);
  let cotton_fiber = hash21_doc(micro_cell);
  return clamp(0.65 * cold_press + 0.35 * cotton_fiber, 0.0, 1.0);
}

fn merged_wash_at(p: vec2<u32>) -> f32 {
  let index = p.y * 272u + p.x;
  let doc_xy = params.tile_origin_doc_px + vec2<f32>(p) - vec2<f32>(7.5);
  let grain = mix(1.0, world_locked_dual_paper_grain(doc_xy), clamp(params.grain_strength, 0.0, 1.0));
  let incoming = clamp(dab_coverage_padded[index] * grain, 0.0, 1.0);
  return max(previous_stroke_wash_padded[index], incoming);
}

@compute @workgroup_size(16, 16, 1)
fn cs_tile_km_main(
  @builtin(global_invocation_id) gid: vec3<u32>,
  @builtin(local_invocation_id) lid: vec3<u32>,
) {
  let core_x = gid.x;
  let core_y = gid.y;
  let pad_x = core_x + 8u;
  let pad_y = core_y + 8u;
  let pad_idx = pad_y * 272u + pad_x;

  // Each invocation writes only its core pixel and derives halo values from the same immutable inputs.
  let merged_wash = merged_wash_at(vec2<u32>(pad_x, pad_y));
  if (core_x < 256u && core_y < 256u) {
    next_stroke_wash_padded[pad_idx] = merged_wash;
  }
  let sx = lid.x + 1u;
  let sy = lid.y + 1u;
  shared_impasto_height[sy * 18u + sx] = merged_wash * params.film_thickness;
  if (lid.x == 0u) {
    shared_impasto_height[sy * 18u] = merged_wash_at(vec2<u32>(pad_x - 1u, pad_y)) * params.film_thickness;
  }
  if (lid.x == 15u) {
    shared_impasto_height[sy * 18u + 17u] = merged_wash_at(vec2<u32>(pad_x + 1u, pad_y)) * params.film_thickness;
  }
  if (lid.y == 0u) {
    shared_impasto_height[sx] = merged_wash_at(vec2<u32>(pad_x, pad_y - 1u)) * params.film_thickness;
  }
  if (lid.y == 15u) {
    shared_impasto_height[17u * 18u + sx] = merged_wash_at(vec2<u32>(pad_x, pad_y + 1u)) * params.film_thickness;
  }
  workgroupBarrier();

  if (core_x >= 256u || core_y >= 256u) {
    return;
  }

  let base_px = textureLoad(base_tile, vec2<i32>(i32(core_x), i32(core_y)), 0);
  let base_alpha = clamp(base_px.a, 0.0, 1.0);
  let base_straight = select(vec3<f32>(1.0), clamp(base_px.rgb / max(base_alpha, 0.00001), vec3<f32>(0.0), vec3<f32>(1.0)), base_alpha > 0.00001);

  let working_pigment = select(
    clamp(params.pigment_p3_or_srgb, vec3<f32>(0.0), vec3<f32>(1.0)),
    spectral38_p3_lin_to_srgb_lin_soft_knee(params.pigment_p3_or_srgb, params.knee_ratio),
    params.color_is_p3 != 0u,
  );

  // T19: 투명 검정(alpha == 0) 그을음 유입이 0인 광학 두께 게이트 픽업
  let loaded_pigment = spectral38_wet_pickup_safe_lin(
    working_pigment,
    base_px.rgb,
    base_alpha,
    base_alpha * 1.5,
    params.pickup_strength,
  );

  // D06: 2-Flux 유한 도막 38밴드 Kubelka-Munk 글레이징
  let glazed_lin = spectral38_glaze_over_substrate_lin(
    loaded_pigment,
    base_straight,
    merged_wash,
    params.stroke_opacity,
    params.film_thickness,
  );

  // 2.5D Sobel 임파스토 미세 법선 조명
  let h_l = shared_impasto_height[sy * 18u + (sx - 1u)];
  let h_r = shared_impasto_height[sy * 18u + (sx + 1u)];
  let h_u = shared_impasto_height[(sy - 1u) * 18u + sx];
  let h_d = shared_impasto_height[(sy + 1u) * 18u + sx];
  let n_impasto = normalize(vec3<f32>((h_l - h_r) * params.impasto_strength, (h_u - h_d) * params.impasto_strength, 1.0));
  let light_dir = normalize(vec3<f32>(-0.45, -0.55, 0.703));
  let relief = clamp(dot(n_impasto, light_dir) / 0.703, 0.88, 1.14);

  let out_alpha = clamp(base_alpha + merged_wash * params.stroke_opacity * (1.0 - base_alpha), 0.0, 1.0);
  let lit_lin = clamp(glazed_lin * mix(1.0, relief, clamp(params.impasto_strength, 0.0, 1.0)), vec3<f32>(0.0), vec3<f32>(1.0));
  textureStore(out_tile, vec2<i32>(i32(core_x), i32(core_y)), vec4<f32>(lit_lin * out_alpha, out_alpha));
}
`;

export function createStudioWebGpuTileKmComputePipeline(device: GPUDevice): GPUComputePipeline {
  const module = device.createShaderModule({
    label: "Studio Engine Worker 16x16 38-band K-M tile compute shader",
    code: STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER,
  });
  return device.createComputePipeline({
    label: "Studio Engine Worker 16x16 38-band K-M tile compute pipeline",
    layout: "auto",
    compute: {
      module,
      entryPoint: "cs_tile_km_main",
    },
  });
}
