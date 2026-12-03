/**
 * 리퀴파이 복원·매끄럽게 세션의 필드 계산 — 누적 역방향 변위 필드의 합성과 보정.
 *
 * 이 모듈은 리퀴파이 Worker(와 명시적으로 고른 direct 실행)에서만 지연 로드된다. 메인 스레드는
 * 세션 상태 계약(`studio-liquify-session-state.ts`)만 읽고 필드 계산을 하지 않는다.
 *
 * 공개 문서와 표준 그래픽스만 근거로 한 독자 구현이다.
 * - Procreate Handbook, Adjustments › Liquify: Reconstruct 는 리퀴파이 효과 아래의 원본을 복원하고
 *   Adjust 의 Amount 로 효과의 양을 되돌린다.
 *   https://help.procreate.com/procreate/handbook/adjustments/adjustments-liquify
 * - GIMP 사용자 설명서 Warp Transform: 지우기는 적용한 왜곡을 일부 제거하고, 매끄럽게는 변형을
 *   평평하게 만든다. https://docs.gimp.org/en/gimp-tool-warp.html
 * - 역방향 매핑: 결과(x) = 원본(x − D(x)). 스트로크 필드 d 를 이미 굽힌 결과 위에 굽히면
 *   결과₂(x) = 결과₁(x − d(x)) 이므로 누적 필드는 D₂(x) = (x − p) + D(p), p = clamp(x − d(x)) 다.
 *   클램프는 `applyLiquifyDisplacement` 의 가장자리 반복 표본과 같아 합성이 굽기와 어긋나지 않는다.
 * - 매끄럽게: 상자 필터를 세 번 거듭하면 가우시안에 가깝다(중심극한). 반경은 브러시 반경에 맞춰
 *   필드의 굴곡(브러시 크기 규모)을 실제로 펴고, 필드 밖은 변위 0 이라는 계약대로 0 으로 채운다.
 */
import { LIQUIFY_MAX_FIELD_CELLS } from "../studio-liquify-contract";

import type { LiquifyDisplacementField } from "../studio-liquify";
import {
  STUDIO_LIQUIFY_SMOOTH_BOX_PASSES,
  studioLiquifySmoothBoxRadius,
  studioLiquifySmoothMarginPx,
} from "./studio-liquify-smooth-kernel";

import type { StudioLiquifySessionRefineMode } from "./studio-liquify-session-state";

/** 이보다 작은 변위(자연 px)는 0으로 본다. 복원을 거듭하면 정확히 원본(변위 없음)에 닿는다. */
const NEGLIGIBLE_DISPLACEMENT_PX = 1 / 64;

export interface StudioLiquifySessionRefineRequest {
  readonly mode: StudioLiquifySessionRefineMode;
  /** 0..1. 복원·매끄럽게는 패널 강도(0이면 필드를 바꾸지 않는다), 효과 양은 기준 필드에 곱할 비율이다. */
  readonly amount: number;
  /** 브러시 반경(자연 px). 매끄럽게의 커널 크기를 정한다. */
  readonly radiusPx: number;
}

function allocateField(
  originX: number,
  originY: number,
  width: number,
  height: number,
): LiquifyDisplacementField | null {
  const cells = width * height;
  if (!Number.isSafeInteger(cells) || width <= 0 || height <= 0 || cells > LIQUIFY_MAX_FIELD_CELLS) return null;
  try {
    return { originX, originY, width, height, dx: new Float32Array(cells), dy: new Float32Array(cells) };
  } catch {
    return null;
  }
}

export function studioLiquifyFieldHasDisplacement(field: LiquifyDisplacementField): boolean {
  for (let index = 0; index < field.dx.length; index += 1) {
    if (field.dx[index] !== 0 || field.dy[index] !== 0) return true;
  }
  return false;
}

/** 필드 밖은 변위 0인 계약을 그대로 따르는 bilinear 표본. */
function sampleField(field: LiquifyDisplacementField, x: number, y: number): readonly [number, number] {
  const localX = x - field.originX;
  const localY = y - field.originY;
  const x0 = Math.floor(localX);
  const y0 = Math.floor(localY);
  const tx = localX - x0;
  const ty = localY - y0;
  let sumX = 0;
  let sumY = 0;
  for (let offsetY = 0; offsetY <= 1; offsetY += 1) {
    const row = y0 + offsetY;
    if (row < 0 || row >= field.height) continue;
    const weightY = offsetY === 0 ? 1 - ty : ty;
    for (let offsetX = 0; offsetX <= 1; offsetX += 1) {
      const column = x0 + offsetX;
      if (column < 0 || column >= field.width) continue;
      const weight = weightY * (offsetX === 0 ? 1 - tx : tx);
      if (weight === 0) continue;
      const index = row * field.width + column;
      sumX += (field.dx[index] ?? 0) * weight;
      sumY += (field.dy[index] ?? 0) * weight;
    }
  }
  return [sumX, sumY];
}

/**
 * 누적 필드 위에 새 스트로크 필드를 합성한다. 결과 범위는 두 필드의 합집합 사각형이고, 셀 수가
 * 안전 한도를 넘거나 크기가 비정상이면 null 이다(호출자는 이 획부터 새 세션을 연다).
 */
export function composeStudioLiquifyDisplacementFields(
  accumulated: LiquifyDisplacementField,
  stroke: LiquifyDisplacementField,
  canvasWidth: number,
  canvasHeight: number,
): LiquifyDisplacementField | null {
  if (!(canvasWidth > 0) || !(canvasHeight > 0)) return null;
  const originX = Math.min(accumulated.originX, stroke.originX);
  const originY = Math.min(accumulated.originY, stroke.originY);
  const width = Math.max(accumulated.originX + accumulated.width, stroke.originX + stroke.width) - originX;
  const height = Math.max(accumulated.originY + accumulated.height, stroke.originY + stroke.height) - originY;
  const out = allocateField(originX, originY, width, height);
  if (!out) return null;
  for (let row = 0; row < accumulated.height; row += 1) {
    const from = row * accumulated.width;
    const to = (accumulated.originY - originY + row) * width + (accumulated.originX - originX);
    out.dx.set(accumulated.dx.subarray(from, from + accumulated.width), to);
    out.dy.set(accumulated.dy.subarray(from, from + accumulated.width), to);
  }
  for (let row = 0; row < stroke.height; row += 1) {
    const y = stroke.originY + row;
    for (let column = 0; column < stroke.width; column += 1) {
      const index = row * stroke.width + column;
      const strokeX = stroke.dx[index] ?? 0;
      const strokeY = stroke.dy[index] ?? 0;
      if (!Number.isFinite(strokeX) || !Number.isFinite(strokeY) || (strokeX === 0 && strokeY === 0)) continue;
      const x = stroke.originX + column;
      const sourceX = Math.min(canvasWidth - 1, Math.max(0, x - strokeX));
      const sourceY = Math.min(canvasHeight - 1, Math.max(0, y - strokeY));
      const [previousX, previousY] = sampleField(accumulated, sourceX, sourceY);
      const target = (y - originY) * width + (x - originX);
      out.dx[target] = x - sourceX + previousX;
      out.dy[target] = y - sourceY + previousY;
    }
  }
  return out;
}

function snapNegligible(values: Float32Array): void {
  for (let index = 0; index < values.length; index += 1) {
    if (Math.abs(values[index] ?? 0) < NEGLIGIBLE_DISPLACEMENT_PX) values[index] = 0;
  }
}

/** 한 줄(stride 간격) 상자 평균. 범위 밖은 0 이다. 누적합이라 반경과 무관하게 O(n). */
function boxBlurLine(
  source: Float32Array,
  target: Float32Array,
  start: number,
  stride: number,
  length: number,
  radius: number,
): void {
  const span = radius * 2 + 1;
  let sum = 0;
  for (let index = 0; index <= Math.min(radius, length - 1); index += 1) sum += source[start + index * stride] ?? 0;
  for (let index = 0; index < length; index += 1) {
    target[start + index * stride] = sum / span;
    const enter = index + radius + 1;
    const leave = index - radius;
    if (enter < length) sum += source[start + enter * stride] ?? 0;
    if (leave >= 0) sum -= source[start + leave * stride] ?? 0;
  }
}

function boxBlurPlane(plane: Float32Array, scratch: Float32Array, width: number, height: number, radius: number): void {
  for (let row = 0; row < height; row += 1) boxBlurLine(plane, scratch, row * width, 1, width, radius);
  for (let column = 0; column < width; column += 1) boxBlurLine(scratch, plane, column, width, height, radius);
}

function smoothField(
  field: LiquifyDisplacementField,
  amount: number,
  radiusPx: number,
  canvasWidth: number,
  canvasHeight: number,
): LiquifyDisplacementField | null {
  const radius = studioLiquifySmoothBoxRadius(radiusPx);
  // 커널이 필드 가장자리 밖으로 퍼질 수 있게 범위를 넓힌다(캔버스·셀 한도 안에서).
  const margin = studioLiquifySmoothMarginPx(radiusPx);
  const originX = Math.max(0, field.originX - margin);
  const originY = Math.max(0, field.originY - margin);
  const fieldRight = field.originX + field.width;
  const fieldBottom = field.originY + field.height;
  const right = Math.max(fieldRight, Math.min(canvasWidth, fieldRight + margin));
  const bottom = Math.max(fieldBottom, Math.min(canvasHeight, fieldBottom + margin));
  const grown = allocateField(originX, originY, right - originX, bottom - originY)
    ?? allocateField(field.originX, field.originY, field.width, field.height);
  if (!grown) return null;
  for (let row = 0; row < field.height; row += 1) {
    const from = row * field.width;
    const to = (field.originY - grown.originY + row) * grown.width + (field.originX - grown.originX);
    grown.dx.set(field.dx.subarray(from, from + field.width), to);
    grown.dy.set(field.dy.subarray(from, from + field.width), to);
  }
  let blurredX: Float32Array;
  let blurredY: Float32Array;
  let scratch: Float32Array;
  try {
    blurredX = grown.dx.slice();
    blurredY = grown.dy.slice();
    scratch = new Float32Array(grown.dx.length);
  } catch {
    return null;
  }
  for (let pass = 0; pass < STUDIO_LIQUIFY_SMOOTH_BOX_PASSES; pass += 1) {
    boxBlurPlane(blurredX, scratch, grown.width, grown.height, radius);
    boxBlurPlane(blurredY, scratch, grown.width, grown.height, radius);
  }
  for (let index = 0; index < grown.dx.length; index += 1) {
    const x = grown.dx[index] ?? 0;
    const y = grown.dy[index] ?? 0;
    grown.dx[index] = x + ((blurredX[index] ?? 0) - x) * amount;
    grown.dy[index] = y + ((blurredY[index] ?? 0) - y) * amount;
  }
  snapNegligible(grown.dx);
  snapNegligible(grown.dy);
  return grown;
}

/**
 * 패널 강도로 누적 필드 전체를 복원하거나 매끄럽게 한 새 필드, 또는 효과 양 비율만큼 둔 새 필드. 입력
 * 필드는 바꾸지 않는다. 복원은 모든 변위를 강도만큼 원본 쪽으로 줄이고(100%면 0), 매끄럽게는 브러시 크기
 * 규모로 흐린 필드 쪽으로 강도만큼 옮긴다. 효과 양(adjust)은 받은 기준 필드에 비율을 곱한다(0이면 변위 0,
 * 1이면 기준 그대로). 복원·매끄럽게의 강도가 0이거나 입력이 비정상이면 null.
 */
export function refineStudioLiquifySessionField(
  field: LiquifyDisplacementField,
  request: StudioLiquifySessionRefineRequest,
  canvasWidth: number,
  canvasHeight: number,
): LiquifyDisplacementField | null {
  if (!Number.isFinite(request.amount) || !(canvasWidth > 0) || !(canvasHeight > 0)) return null;
  const amount = Math.min(1, Math.max(0, request.amount));
  const adjusting = request.mode === "adjust";
  if (!adjusting && amount <= 0) return null;
  if (request.mode === "smooth") return smoothField(field, amount, request.radiusPx, canvasWidth, canvasHeight);
  const out = allocateField(field.originX, field.originY, field.width, field.height);
  if (!out) return null;
  const keep = adjusting ? amount : 1 - amount;
  for (let index = 0; index < field.dx.length; index += 1) {
    out.dx[index] = (field.dx[index] ?? 0) * keep;
    out.dy[index] = (field.dy[index] ?? 0) * keep;
  }
  // 효과 양 100% 는 기준과 똑같아야 해서 작은 변위를 0 으로 붙이는 것은 복원만 한다.
  if (!adjusting) {
    snapNegligible(out.dx);
    snapNegligible(out.dy);
  }
  return out;
}

export interface StudioLiquifySessionRunInput {
  /** 이 요청이 만든 스트로크 필드(스트로크 요청) 또는 받은 필드(필드 요청). */
  readonly field: LiquifyDisplacementField | null;
  readonly isStroke: boolean;
  readonly returnField: boolean;
  readonly accumulate?: LiquifyDisplacementField;
  readonly refine?: StudioLiquifySessionRefineRequest;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
}

export interface StudioLiquifySessionRunPlan {
  /** 이미지에 굽을 필드. null 이면 굽지 않는다(dst 는 원본 그대로). */
  readonly applyField: LiquifyDisplacementField | null;
  /** 응답으로 돌려줄 세션 필드(합성·보정 결과 또는 새 획 필드). */
  readonly sessionField?: LiquifyDisplacementField;
  /** true 면 sessionField 가 accumulate 위에 합성된 것, false 면 이 획부터 새 세션. */
  readonly composed?: boolean;
  readonly hasDisplacement?: boolean;
}

/**
 * Worker 와 direct 실행이 함께 쓰는 세션 처리. 스트로크는 획 필드로 굽고 세션 필드를 합성해 돌려주며,
 * 보정 요청은 받은 누적 필드를 고쳐 그 결과로 원본을 굽는다. 세션 옵션이 없으면 예전 동작 그대로다.
 */
export function planStudioLiquifySessionRun(input: StudioLiquifySessionRunInput): StudioLiquifySessionRunPlan {
  const { field } = input;
  if (!input.isStroke && input.refine) {
    if (!field) return { applyField: null };
    const refined = refineStudioLiquifySessionField(field, input.refine, input.canvasWidth, input.canvasHeight);
    if (!refined) return { applyField: null };
    const hasDisplacement = studioLiquifyFieldHasDisplacement(refined);
    return { applyField: hasDisplacement ? refined : null, sessionField: refined, hasDisplacement };
  }
  if (!input.isStroke || !input.returnField || !field) return { applyField: field };
  const composedField = input.accumulate
    ? composeStudioLiquifyDisplacementFields(input.accumulate, field, input.canvasWidth, input.canvasHeight)
    : null;
  const sessionField = composedField ?? field;
  return {
    applyField: field,
    sessionField,
    composed: composedField !== null,
    hasDisplacement: studioLiquifyFieldHasDisplacement(sessionField),
  };
}
