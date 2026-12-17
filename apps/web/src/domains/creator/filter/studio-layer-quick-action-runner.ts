/**
 * 레이어 퀵 액션 실행기.
 *
 * 디코드 → (배경 제거·배경 흐림만) 온디바이스 피사체 모델 → 픽셀 커널 → PNG 인코드를 차례로 잇는다.
 * 단계 사이와 큰 버퍼의 구간 사이마다 화면에 양보하고 중단 신호를 확인한다. DOM·모델 의존은 전부
 * 주입받으므로(기본 구현: studio-layer-quick-action-browser.ts) 이 파일은 node 시험에서 그대로 돈다.
 *
 * 정직성 규약:
 * - 실제로 바뀐 픽셀(캔버스 저장값 기준)이 없으면 인코드하지 않고 `unchanged`로 끝낸다.
 * - 결과는 레이어에 쓸 값(`src` 또는 `maskSrc`)만 돌려준다. 레이어에 쓰고 확인하는 일은 호출부 몫이다.
 * - 실패는 단계별 코드(`StudioQuickActionError`)로, 중단은 AbortError로 끝낸다(부분 결과 없음).
 */
import {
  blendQuickActionRange,
  buildBackgroundBlurField,
  classifySubjectCoverage,
  composeBackgroundBlurRange,
  countVisiblePixels,
  isStudioLayerQuickActionBackgroundId,
  measureSubjectCoverage,
  prepareQuickActionPixels,
  STUDIO_LAYER_QUICK_ACTION_PIXEL_CHUNK,
  STUDIO_LAYER_QUICK_ACTION_STRENGTH,
  type StudioLayerQuickActionId,
  type StudioLayerQuickActionPixelId,
  writeSubjectMaskRange,
} from "./studio-layer-quick-action-kernels";

import type { StudioForegroundConfidenceMask } from "../workspace/bg-remove";

export interface StudioQuickActionRaster {
  readonly width: number;
  readonly height: number;
  /** RGBA 8비트, 길이 width × height × 4. 실행기가 제자리에서 고친다. */
  readonly data: Uint8ClampedArray;
}

export interface StudioQuickActionRunnerDeps {
  /** 원본을 RGBA로 읽는다. 해상도 한도를 넘으면 캔버스를 만들기 전에 `too-large`로 거절한다. */
  readonly decode: (src: string, signal: AbortSignal) => Promise<StudioQuickActionRaster>;
  /** RGBA를 PNG data URL로 만든다. */
  readonly encode: (raster: StudioQuickActionRaster, signal: AbortSignal) => Promise<string>;
  /** 온디바이스 피사체 신뢰도 마스크(0..1). */
  readonly segment: (src: string, signal: AbortSignal) => Promise<StudioForegroundConfidenceMask>;
  /** 화면 그리기·입력 처리를 위해 한 번 양보한다. */
  readonly yieldToUi: () => Promise<void>;
}

export type StudioQuickActionPhase = "reading" | "model" | "processing" | "encoding";

export interface StudioQuickActionRunInput {
  readonly actionId: StudioLayerQuickActionId;
  /** 읽을 수 있는 레이어 원본(보호된 원본이면 읽기용 표현). */
  readonly src: string;
  /** 배경 제거에서 곱할 켜진 기존 마스크. 없으면 null. */
  readonly existingMaskSrc: string | null;
  readonly signal: AbortSignal;
  readonly onPhase?: (phase: StudioQuickActionPhase) => void;
}

export type StudioQuickActionUnchangedReason =
  | "no-visible-pixels"
  | "no-pixel-change"
  | "no-subject"
  | "no-background";

export type StudioQuickActionOutcome =
  | { readonly kind: "pixels"; readonly src: string; readonly changedPixels: number; readonly visiblePixels: number }
  | {
      readonly kind: "mask";
      readonly maskSrc: string;
      readonly hiddenPixels: number;
      readonly visiblePixels: number;
      readonly combinedWithExistingMask: boolean;
    }
  | { readonly kind: "unchanged"; readonly reason: StudioQuickActionUnchangedReason };

export type StudioQuickActionErrorCode =
  | "too-large"
  | "decode-failed"
  | "segment-failed"
  | "encode-failed"
  | "mask-size-mismatch";

export class StudioQuickActionError extends Error {
  readonly code: StudioQuickActionErrorCode;

  constructor(code: StudioQuickActionErrorCode, options: { readonly cause?: unknown } = {}) {
    super(`레이어 퀵 액션 실패: ${code}`, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "StudioQuickActionError";
    this.code = code;
  }
}

export function isStudioQuickActionAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { name?: unknown }).name === "AbortError";
}

function createAbortError(): Error {
  if (typeof DOMException === "function") return new DOMException("퀵 액션을 취소했어요.", "AbortError");
  const error = new Error("퀵 액션을 취소했어요.");
  error.name = "AbortError";
  return error;
}

function throwIfAborted(signal: AbortSignal): void {
  if (signal.aborted) throw createAbortError();
}

/** 의존성 호출을 감싼다: 중단이면 AbortError, 이미 코드가 붙은 오류는 그대로, 나머지는 단계 코드로 바꾼다. */
async function guard<T>(signal: AbortSignal, code: StudioQuickActionErrorCode, task: () => Promise<T>): Promise<T> {
  let value: T;
  try {
    value = await task();
  } catch (error) {
    if (signal.aborted || isStudioQuickActionAbortError(error)) throw createAbortError();
    if (error instanceof StudioQuickActionError) throw error;
    throw new StudioQuickActionError(code, { cause: error });
  }
  throwIfAborted(signal);
  return value;
}

function assertRaster(raster: StudioQuickActionRaster, code: StudioQuickActionErrorCode): void {
  const { width, height, data } = raster;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new StudioQuickActionError(code);
  }
  if (!(data instanceof Uint8ClampedArray) || data.length !== width * height * 4) {
    throw new StudioQuickActionError(code);
  }
}

function assertMask(mask: StudioForegroundConfidenceMask): void {
  const { width, height, confidence } = mask;
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new StudioQuickActionError("segment-failed");
  }
  if (!(confidence instanceof Float32Array) || confidence.length !== width * height) {
    throw new StudioQuickActionError("segment-failed");
  }
}

async function pause(deps: StudioQuickActionRunnerDeps, signal: AbortSignal): Promise<void> {
  await deps.yieldToUi();
  throwIfAborted(signal);
}

function rowsPerChunk(width: number): number {
  return Math.max(1, Math.floor(STUDIO_LAYER_QUICK_ACTION_PIXEL_CHUNK / width));
}

async function runPixelAction(
  input: StudioQuickActionRunInput & { readonly actionId: StudioLayerQuickActionPixelId },
  raster: StudioQuickActionRaster,
  visiblePixels: number,
  deps: StudioQuickActionRunnerDeps,
): Promise<StudioQuickActionOutcome> {
  const { signal } = input;
  input.onPhase?.("processing");
  const plan = prepareQuickActionPixels(input.actionId, raster);
  await pause(deps, signal);
  const strength = STUDIO_LAYER_QUICK_ACTION_STRENGTH[input.actionId];
  const total = raster.width * raster.height;
  let changedPixels = 0;
  let compact = 0;
  for (let start = 0; start < total; start += STUDIO_LAYER_QUICK_ACTION_PIXEL_CHUNK) {
    const end = Math.min(total, start + STUDIO_LAYER_QUICK_ACTION_PIXEL_CHUNK);
    const result = blendQuickActionRange(raster.data, plan, strength, start, end, compact);
    changedPixels += result.changed;
    compact = result.compactNext;
    if (end < total) await pause(deps, signal);
  }
  if (changedPixels === 0) return { kind: "unchanged", reason: "no-pixel-change" };
  input.onPhase?.("encoding");
  const src = await guard(signal, "encode-failed", () => deps.encode(raster, signal));
  return { kind: "pixels", src, changedPixels, visiblePixels };
}

async function runBlurBackground(
  input: StudioQuickActionRunInput,
  raster: StudioQuickActionRaster,
  mask: StudioForegroundConfidenceMask,
  visiblePixels: number,
  deps: StudioQuickActionRunnerDeps,
): Promise<StudioQuickActionOutcome> {
  const { signal } = input;
  const { width, height } = raster;
  input.onPhase?.("processing");
  const field = buildBackgroundBlurField(raster);
  await pause(deps, signal);
  const step = rowsPerChunk(width);
  let changedPixels = 0;
  for (let row = 0; row < height; row += step) {
    const end = Math.min(height, row + step);
    changedPixels += composeBackgroundBlurRange(raster.data, width, height, field, mask, row, end);
    if (end < height) await pause(deps, signal);
  }
  if (changedPixels === 0) return { kind: "unchanged", reason: "no-pixel-change" };
  input.onPhase?.("encoding");
  const src = await guard(signal, "encode-failed", () => deps.encode(raster, signal));
  return { kind: "pixels", src, changedPixels, visiblePixels };
}

async function runRemoveBackground(
  input: StudioQuickActionRunInput,
  raster: StudioQuickActionRaster,
  mask: StudioForegroundConfidenceMask,
  visiblePixels: number,
  deps: StudioQuickActionRunnerDeps,
): Promise<StudioQuickActionOutcome> {
  const { signal, existingMaskSrc } = input;
  const { width, height } = raster;
  let existing: StudioQuickActionRaster | null = null;
  if (existingMaskSrc) {
    existing = await guard(signal, "decode-failed", () => deps.decode(existingMaskSrc, signal));
    assertRaster(existing, "decode-failed");
    if (existing.width !== width || existing.height !== height) throw new StudioQuickActionError("mask-size-mismatch");
  }
  input.onPhase?.("processing");
  const out = new Uint8ClampedArray(width * height * 4);
  const step = rowsPerChunk(width);
  let changed = 0;
  let hiddenPixels = 0;
  for (let row = 0; row < height; row += step) {
    const end = Math.min(height, row + step);
    const result = writeSubjectMaskRange(out, raster.data, width, height, mask, existing?.data ?? null, row, end);
    changed += result.changed;
    hiddenPixels += result.hidden;
    if (end < height) await pause(deps, signal);
  }
  if (changed === 0) return { kind: "unchanged", reason: "no-pixel-change" };
  input.onPhase?.("encoding");
  const maskSrc = await guard(signal, "encode-failed", () => deps.encode({ width, height, data: out }, signal));
  return { kind: "mask", maskSrc, hiddenPixels, visiblePixels, combinedWithExistingMask: existing !== null };
}

/** 퀵 액션 한 번을 실행해 레이어에 쓸 결과를 돌려준다(레이어에 쓰지는 않는다). */
export async function runStudioLayerQuickAction(
  input: StudioQuickActionRunInput,
  deps: StudioQuickActionRunnerDeps,
): Promise<StudioQuickActionOutcome> {
  const { signal, src } = input;
  throwIfAborted(signal);
  input.onPhase?.("reading");
  const raster = await guard(signal, "decode-failed", () => deps.decode(src, signal));
  assertRaster(raster, "decode-failed");
  const visiblePixels = countVisiblePixels(raster.data);
  if (visiblePixels === 0) return { kind: "unchanged", reason: "no-visible-pixels" };

  const actionId = input.actionId;
  if (!isStudioLayerQuickActionBackgroundId(actionId)) {
    return runPixelAction({ ...input, actionId }, raster, visiblePixels, deps);
  }

  input.onPhase?.("model");
  const mask = await guard(signal, "segment-failed", () => deps.segment(src, signal));
  assertMask(mask);
  await pause(deps, signal);
  const coverage = classifySubjectCoverage(measureSubjectCoverage(mask, raster).coverage);
  if (coverage !== "ok") return { kind: "unchanged", reason: coverage };
  return actionId === "remove_background"
    ? runRemoveBackground(input, raster, mask, visiblePixels, deps)
    : runBlurBackground(input, raster, mask, visiblePixels, deps);
}
