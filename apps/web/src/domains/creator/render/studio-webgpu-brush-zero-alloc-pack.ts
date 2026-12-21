/**
 * WebGPU 브러시 핫패스 제로-할당 단일 패스 검증·패킹·핑거프린팅 엔진 및
 * `16x16` 워크그룹(`256x256` 코어 + `8px` 헤일로 = `272x272`) 38밴드 Kubelka-Munk 타일 컴퓨트 파이프라인.
 *
 * - 프레임마다 발생하던 `dabs.map(copyDab)`, `batches.map(copyBatch)`, `new DataView(new ArrayBuffer(8))`
 *   힙 할당을 `0`건으로 제거하고, 적대적 `Proxy` getter를 단일 읽기(Read-Once) 스칼라 캡처로 차단한다.
 */

import type {
  StudioCanonicalWebGpuAnalyticShape,
  StudioCanonicalWebGpuLinearColorSpace,
  StudioCanonicalWebGpuPorterDuff,
} from "../brush/canonical-brush-webgpu-lowering";
import type { StudioEngineWebGpuBrushFrame } from "./studio-engine-webgpu-brush-runtime";

export {
  STUDIO_WEBGPU_TILE_KM_COMPUTE_SHADER,
  adaptDisplayP3PlanOklabSoftGamut,
  createStudioWebGpuTileKmComputePipeline,
  mapDisplayP3BatchToWorkingLinearSrgb,
  mapDisplayP3DabToWorkingLinearSrgb,
} from "./studio-webgpu-tile-km-shader";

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

const HEX_BYTE_LUT: readonly string[] = Object.freeze(
  Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0")),
);

function formatPlanFingerprint(dabCount: number, batchCount: number, h: number): string {
  return (
    `${dabCount}:${batchCount}:`
    + HEX_BYTE_LUT[(h >>> 24) & 0xff]!
    + HEX_BYTE_LUT[(h >>> 16) & 0xff]!
    + HEX_BYTE_LUT[(h >>> 8) & 0xff]!
    + HEX_BYTE_LUT[h & 0xff]!
  );
}

const REJECTED_INVALID_RASTER_RECT: ZeroAllocFramePackResult = Object.freeze({
  status: "rejected",
  reason: "invalid-raster-rect",
});
const REJECTED_INVALID_PLAN: ZeroAllocFramePackResult = Object.freeze({
  status: "rejected",
  reason: "invalid-plan",
});
const REJECTED_REQUEST_LIMIT: ZeroAllocFramePackResult = Object.freeze({
  status: "rejected",
  reason: "request-limit",
});

interface MutableZeroAllocReadyResult {
  status: "ready";
  requestSequence: number;
  resizeEpoch: number;
  rectX: number;
  rectY: number;
  rectWidth: number;
  rectHeight: number;
  mode: "append" | "rebuild";
  strokeId: string;
  loweringVersion: number;
  dabCount: number;
  batchCount: number;
  packedInstances: Float32Array;
  batchTriples: Int32Array;
  batchOrder: readonly StudioCanonicalWebGpuPorterDuff[];
  planFingerprint: string;
}

/** 런타임 인스턴스당 1회 생성되어 용량 확장만 수행하는 핫패스 재사용 스크래치. */
export interface WebGpuZeroAllocHotpathScratch {
  stagingF32: Float32Array;
  /** 배치당 3개 정수: `[isDestinationOut (0|1), firstInstance, instanceCount]`. */
  batchTriplesI32: Int32Array;
  dabPorterDuffCodesU8: Uint8Array;
  packedView?: Float32Array;
  batchTriplesView?: Int32Array;
  readySlot?: MutableZeroAllocReadyResult;
}

export function createWebGpuZeroAllocHotpathScratch(): WebGpuZeroAllocHotpathScratch {
  const stagingF32 = new Float32Array(256 * WEBGP_BRUSH_INSTANCE_FLOATS);
  const batchTriplesI32 = new Int32Array(64 * 3);
  const packedView = stagingF32.subarray(0, 0);
  const batchTriplesView = batchTriplesI32.subarray(0, 0);
  return {
    stagingF32,
    batchTriplesI32,
    dabPorterDuffCodesU8: new Uint8Array(256),
    packedView,
    batchTriplesView,
    readySlot: {
      status: "ready",
      requestSequence: 0,
      resizeEpoch: 0,
      rectX: 0,
      rectY: 0,
      rectWidth: 0,
      rectHeight: 0,
      mode: "rebuild",
      strokeId: "",
      loweringVersion: 1,
      dabCount: 0,
      batchCount: 0,
      packedInstances: packedView,
      batchTriples: batchTriplesView,
      batchOrder: FROZEN_EMPTY_BATCH_ORDER,
      planFingerprint: "",
    },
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
      return REJECTED_INVALID_RASTER_RECT;
    }

    const update = input.update;
    const dabs = update.dabs;
    if (!Array.isArray(dabs)) {
      return REJECTED_INVALID_PLAN;
    }
    const dabCount = dabs.length;
    if (dabCount > maxDabs) {
      return REJECTED_REQUEST_LIMIT;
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
      return REJECTED_INVALID_PLAN;
    }

    const requiredFloats = dabCount * WEBGP_BRUSH_INSTANCE_FLOATS;
    if (scratch.stagingF32.length < requiredFloats) {
      let cap = Math.max(256 * WEBGP_BRUSH_INSTANCE_FLOATS, scratch.stagingF32.length);
      while (cap < requiredFloats) cap *= 2;
      scratch.stagingF32 = new Float32Array(cap);
      scratch.packedView = undefined;
    }
    if (scratch.dabPorterDuffCodesU8.length < dabCount) {
      let cap = Math.max(256, scratch.dabPorterDuffCodesU8.length);
      while (cap < dabCount) cap *= 2;
      scratch.dabPorterDuffCodesU8 = new Uint8Array(cap);
    }

    let packed = scratch.packedView;
    if (
      !packed ||
      packed.buffer !== scratch.stagingF32.buffer ||
      packed.byteOffset !== scratch.stagingF32.byteOffset ||
      packed.length !== requiredFloats
    ) {
      packed = scratch.stagingF32.subarray(0, requiredFloats);
      scratch.packedView = packed;
    }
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
      if (!dab) return REJECTED_INVALID_PLAN;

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
        return REJECTED_INVALID_PLAN;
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
        return REJECTED_INVALID_PLAN;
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
        return REJECTED_INVALID_PLAN;
      }

      const f0 = Math.fround(b0);
      const f1 = Math.fround(b1);
      const f2 = Math.fround(b2);
      const f3 = Math.fround(b3);
      if (Math.fround(f0 * f3 - f1 * f2) === 0) {
        return REJECTED_INVALID_PLAN;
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
    const requiredBatchInts = batchCount * 3;
    if (scratch.batchTriplesI32.length < requiredBatchInts) {
      let cap = Math.max(64 * 3, scratch.batchTriplesI32.length);
      while (cap < requiredBatchInts) cap *= 2;
      scratch.batchTriplesI32 = new Int32Array(cap);
      scratch.batchTriplesView = undefined;
    }
    let batchTriples = scratch.batchTriplesView;
    if (
      !batchTriples ||
      batchTriples.buffer !== scratch.batchTriplesI32.buffer ||
      batchTriples.byteOffset !== scratch.batchTriplesI32.byteOffset ||
      batchTriples.length !== requiredBatchInts
    ) {
      batchTriples = scratch.batchTriplesI32.subarray(0, requiredBatchInts);
      scratch.batchTriplesView = batchTriples;
    }
    const multiBatchOrder =
      batchCount > 1 ? new Array<StudioCanonicalWebGpuPorterDuff>(batchCount) : null;
    let singlePd: StudioCanonicalWebGpuPorterDuff = "source-over";

    let nextInstance = 0;
    for (let bIdx = 0; bIdx < batchCount; bIdx += 1) {
      const batch = batches[bIdx];
      if (!batch || !batch.composite) {
        return REJECTED_INVALID_PLAN;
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
        return REJECTED_INVALID_PLAN;
      }

      const expectedCode = bPd === "destination-out" ? 1 : 0;
      const end = firstInstance + instanceCount;
      for (let k = firstInstance; k < end; k += 1) {
        if (pdCodes[k] !== expectedCode) {
          return REJECTED_INVALID_PLAN;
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
      return REJECTED_INVALID_PLAN;
    }

    const batchOrder: readonly StudioCanonicalWebGpuPorterDuff[] = multiBatchOrder
      ? Object.freeze(multiBatchOrder)
      : batchCount === 0
        ? FROZEN_EMPTY_BATCH_ORDER
        : singlePd === "destination-out"
          ? FROZEN_SINGLE_DEST_OUT
          : FROZEN_SINGLE_SOURCE_OVER;

    const planFingerprint = formatPlanFingerprint(dabCount, batchCount, h);
    const slot = scratch.readySlot;
    if (slot) {
      slot.requestSequence = requestSequence;
      slot.resizeEpoch = resizeEpoch;
      slot.rectX = rx;
      slot.rectY = ry;
      slot.rectWidth = rw;
      slot.rectHeight = rh;
      slot.mode = mode;
      slot.strokeId = strokeId;
      slot.loweringVersion = loweringVersion;
      slot.dabCount = dabCount;
      slot.batchCount = batchCount;
      slot.packedInstances = packed;
      slot.batchTriples = batchTriples;
      slot.batchOrder = batchOrder;
      slot.planFingerprint = planFingerprint;
      return slot;
    }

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
      planFingerprint,
    };
  } catch {
    return REJECTED_INVALID_PLAN;
  }
}


