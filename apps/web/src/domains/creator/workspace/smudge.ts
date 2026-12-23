/**
 * Studio Smudge — "문지르기" 브러시 순수 코어.
 * 스트로크를 따라 꼬리(이전) 픽셀 색을 머리(현재) 픽셀에 섞어 넣어, 손가락으로 문지른 듯한
 * 블렌드를 만든다. studio-brush.ts 의 점 처리 관례(리샘플·최소 간격)를 따르고,
 * studio-flood-fill.ts/studio-magic-wand.ts 의 로더·좌표 반전 헬퍼를 재사용한다(중복 금지).
 *
 * DOM 의존성 없음 — 이 파일 전체가 순수하다. 캔버스/Image/Worker 오케스트레이션(smudgeStrokeImage)은
 * studio-smudge-browser.ts 가 담당한다(studio-magic-wand.ts/studio-magic-wand-browser.ts 와
 * 동일한 분리 — Worker 클라이언트가 이 파일을 폴백용으로 import해야 하는데, 오케스트레이션
 * 함수가 여기 있으면 다시 Worker 클라이언트를 import해 순환 참조가 된다).
 */

import { mixKm7SpectralSrgb8Into } from "../render/studio-webgpu-km7-spectral-core";
import { tryWasmSmudgeStrokeInPlace } from "../wasm64/runtime-bridge/studio-wasm64-drawing-tools-bridge";
import { createRetouchDabPath } from "./retouch-dab-path";
import {
  EMPTY_RETOUCH_STROKE_SESSION,
  trackRetouchTouchedArea,
  type RetouchStrokeSession,
  type RetouchStrokeSessionOptions,
} from "./retouch-stroke-session";

// 픽셀 공간(원본 자연 해상도) 좌표 — SelPoint(정규화 0..1)와는 다른 개념이니 재사용 금지.
export type SmudgePixelPoint = { x: number; y: number };

/** 색 섞기 방식 — "rgb" 는 기존 RGBA 보간, "pigment" 는 자체 7밴드 Kubelka–Munk 물감 혼색. */
export type SmudgeMixModel = "rgb" | "pigment";

export const SMUDGE_RADIUS_RANGE = { min: 8, max: 120, step: 1 } as const; // 캔버스 표시 px
// SELECTION_BRUSH_RADIUS_DEFAULT 와 동일값(다른 픽셀 브러시류와 첫 느낌 통일).
export const SMUDGE_RADIUS_DEFAULT = 28;
export const SMUDGE_STRENGTH_RANGE = { min: 0, max: 100, step: 1 } as const; // %(UI); 코어엔 /100 한 0..1 로 넘긴다
export const SMUDGE_STRENGTH_DEFAULT = 45;

// 리샘플 간격 = radiusPx * 이 비율. 촘촘할수록(작을수록) 부드럽지만 스텝(=쓰기 패스) 수가 늘어 느려진다.
const SMUDGE_STEP_RATIO = 0.35;
// 병적으로 길거나 루프도는 스트로크 방어 상한 — MAGIC_WAND_MAX_LOOPS 와 같은 정신의 안전판.
const SMUDGE_MAX_RESAMPLED_POINTS = 2000;

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** 0..255 채널 선형 보간 — Uint8ClampedArray 대입 시 자동으로 반올림+클램프된다. */
function lerpChannel(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * 프리멀티플라이드 결과 알파가 이 값 이하이면 색을 되돌리지 않고 0으로 둔다.
 * 8비트 알파 한 계단(1/255 ≈ 0.0039)보다 작아, 보이는 픽셀을 0으로 만들지 않는다.
 */
const SMUDGE_PREMULTIPLY_EPSILON = 1 / 1020;

/**
 * 폴리라인을 일정 간격(step, 픽셀)으로 리샘플 — screentoneDotsForStroke(studio-brush.ts)와 동일 기법.
 * 0/1점 입력은 그대로 반환. 순수, 결정적. 길이 0인(정지된 두 점 사이) 구간은 건너뛰어 중복/NaN
 * 점을 만들지 않는다. 결과는 SMUDGE_MAX_RESAMPLED_POINTS 개로 상한(병적으로 길거나 루프도는 입력 방어).
 */
export function resampleSmudgePath(points: readonly SmudgePixelPoint[], step: number): SmudgePixelPoint[] {
  const path = createRetouchDabPath(step, SMUDGE_MAX_RESAMPLED_POINTS);
  path.extend(points);
  path.end();
  return [...path.dabs];
}

export interface SmudgeFingerPaintColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a?: number;
}

export interface SmudgeStrokeOptions {
  /**
   * 브러시 경계 경도(0..1). 생략 시 기존 2차 감쇠(t^2)를 그대로 사용하며,
   * 지정 시 중심 코어(radius * hardness * 0.8)는 가중치 1을 유지하고 외곽으로 부드럽게 감쇠한다.
   */
  readonly hardness?: number;
  /**
   * CSP / Procreate / Krita "손가락 끝 색 섞기(Finger Painting)" 초기 전경 안료 색.
   * 지정되면 스트로크 시작 시점에 이 색이 손끝에 묻어 나와 기존 캔버스 픽셀과 함께 블렌딩된다.
   */
  readonly fingerPaintColor?: SmudgeFingerPaintColor;
  /** 손가락 끝 초기 전경색 주입 강도(0..1). 기본 0(비활성). */
  readonly fingerPaintAmount?: number;
  /** 도장(dab) 1개당 손가락 끝 전경색 감쇠율(0..1). 기본 0.18(획이 진행될수록 순수 스머지로 자연 감쇠). */
  readonly fingerPaintDecay?: number;
  /**
   * 색 섞기 방식. 생략·"rgb" 는 기존 경로(WASM 빠른 경로 포함) 그대로다. "pigment" 는 JS 루프에서
   * 뚜렷이 다른 두 색을 물감처럼 섞는다(파랑 + 노랑 = 초록). 알파 결과는 두 방식이 같다.
   */
  readonly mixModel?: SmudgeMixModel;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * 브러시 중심에서 (dx,dy) 만큼 떨어진 픽셀의 블렌드 가중치(0..1) — 부드러운(2차) 원형 감쇠.
 * 하드 서클(스탬프)이 아니라 소프트 에지를 쓰는 이유: "손가락으로 문지른 듯" 이라는 목표에는
 * 경계가 뚝 끊기는 스탬프보다, 페더 선택·글로우 등 이 앱이 이미 쓰는 "부드러운 경계" 미학이
 * 더 어울린다. hardness 가 주어지면 중심 코어 반경(r * hardness * 0.8)까지는 1을 유지한다.
 * radiusPx 이상이면 0. 순수.
 */
export function smudgeBrushWeight(
  dx: number,
  dy: number,
  radiusPx: number,
  hardness?: number,
): number {
  const r = Number.isFinite(radiusPx) && radiusPx > 0 ? radiusPx : 0;
  if (r <= 0) return 0;
  // Math.hypot 는 정확하지만 dab 내 픽셀마다 호출되는 이 루프에서는 측정 가능한 병목이다.
  // 제곱거리로 먼저 잘라내고(Math.hypot 대비 수 배 빠름) 안쪽 원에만 sqrt 를 쓴다.
  const dist2 = dx * dx + dy * dy;
  if (dist2 >= r * r) return 0;
  const dist = Math.sqrt(dist2);
  if (hardness === undefined) {
    const t = 1 - dist / r; // 0..1, 1=중심
    return t * t;
  }
  const coreRatio = clamp01(hardness) * 0.8;
  const normDist = dist / r;
  if (normDist <= coreRatio) return 1;
  const u = 1 - (normDist - coreRatio) / Math.max(1e-6, 1 - coreRatio);
  return u * u;
}

const SMUDGE_PIGMENT_SCRATCH = new Float64Array(3);
const SMUDGE_PIGMENT_EDGE_START = 1 / 64;
const SMUDGE_PIGMENT_EDGE_FULL = 1 / 16;

/**
 * 물감 혼색 한 픽셀. 두 색이 모두 보이고(알파 > 엡실론) 한 채널이라도 8(0..255) 넘게 다르면 dest 색을
 * 7밴드 KM 혼색으로 바꾸고 true 를 돌려준다. 아니면 그대로 두고 false 를 돌려줘 기존 보간을 쓰게 한다.
 * 소스 물감 비율 f = srcA·amount / (destA·(1 − amount) + srcA·amount) 는 기존 식이 색에 주는 가중치와 같다.
 * KM7 코어는 t 가 0·1 바로 안쪽이면 반사율 바닥 탓에 검정을 7 안팎으로 들뜨게 하므로, f 가 끝에서 EDGE_START
 * 안쪽이면 false, EDGE_FULL 까지는 같은 f 의 보간과 부드럽게 섞어 붓 가장자리에 계단이 생기지 않게 한다.
 */
function mixSmudgePigment(
  data: Uint8ClampedArray,
  destIdx: number,
  snapshot: Uint8ClampedArray,
  srcIdx: number,
  destAlpha: number,
  srcAlpha: number,
  amount: number,
): boolean {
  if (destAlpha <= SMUDGE_PREMULTIPLY_EPSILON || srcAlpha <= SMUDGE_PREMULTIPLY_EPSILON) return false;
  const destR = data[destIdx]!;
  const destG = data[destIdx + 1]!;
  const destB = data[destIdx + 2]!;
  const srcR = snapshot[srcIdx]!;
  const srcG = snapshot[srcIdx + 1]!;
  const srcB = snapshot[srcIdx + 2]!;
  if (Math.abs(destR - srcR) <= 8 && Math.abs(destG - srcG) <= 8 && Math.abs(destB - srcB) <= 8) return false;
  const paint = srcAlpha * amount;
  const f = paint / (destAlpha * (1 - amount) + paint);
  const edge = f < 0.5 ? f : 1 - f;
  if (edge <= SMUDGE_PIGMENT_EDGE_START) return false;
  mixKm7SpectralSrgb8Into(destR, destG, destB, srcR, srcG, srcB, f, SMUDGE_PIGMENT_SCRATCH);
  if (edge >= SMUDGE_PIGMENT_EDGE_FULL) {
    data[destIdx] = SMUDGE_PIGMENT_SCRATCH[0]!;
    data[destIdx + 1] = SMUDGE_PIGMENT_SCRATCH[1]!;
    data[destIdx + 2] = SMUDGE_PIGMENT_SCRATCH[2]!;
    return true;
  }
  const x = (edge - SMUDGE_PIGMENT_EDGE_START) / (SMUDGE_PIGMENT_EDGE_FULL - SMUDGE_PIGMENT_EDGE_START);
  const k = x * x * (3 - 2 * x);
  const lerpR = destR + (srcR - destR) * f;
  const lerpG = destG + (srcG - destG) * f;
  const lerpB = destB + (srcB - destB) * f;
  data[destIdx] = lerpR + (SMUDGE_PIGMENT_SCRATCH[0]! - lerpR) * k;
  data[destIdx + 1] = lerpG + (SMUDGE_PIGMENT_SCRATCH[1]! - lerpG) * k;
  data[destIdx + 2] = lerpB + (SMUDGE_PIGMENT_SCRATCH[2]! - lerpB) * k;
  return true;
}

/** 손끝에 처음 묻은 색과 그 세기·감쇠. 색을 주지 않으면 세기 0. */
function resolveSmudgeFinger(options: SmudgeStrokeOptions | undefined) {
  const color = options?.fingerPaintColor;
  return {
    amount: color ? clamp01(options?.fingerPaintAmount ?? 0) : 0,
    decay: clamp01(options?.fingerPaintDecay ?? 0.18),
    r: color ? clampByte(color.r) : 0,
    g: color ? clampByte(color.g) : 0,
    b: color ? clampByte(color.b) : 0,
    a: color ? clampByte(color.a ?? 255) : 255,
  };
}

/**
 * 긋는 동안 이어서 문지른다. 도장마다 바로 앞 도장 자리의 색만 읽으므로, 점을 어떻게 나눠 넣어도 결과는 같다.
 * WASM 커널은 획 전체를 한 번에 받으므로 여기서는 쓰지 않는다.
 */
export function createSmudgeStrokeSession(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  radiusPx: number,
  strength: number,
  options?: SmudgeStrokeOptions,
  { dabLimit = SMUDGE_MAX_RESAMPLED_POINTS, beforeDab }: RetouchStrokeSessionOptions = {},
): RetouchStrokeSession {
  if (strength <= 0 || w <= 0 || h <= 0) return EMPTY_RETOUCH_STROKE_SESSION;
  // sanitizePositive(studio-node-edit.ts) 와 동일한 정신 — 비양수/NaN 반경은 최소 1px 로.
  const safeRadius = Number.isFinite(radiusPx) ? Math.max(1, radiusPx) : 1;
  const hardness = options?.hardness;
  const pigment = options?.mixModel === "pigment";
  const {
    amount: fingerAmount0, decay: fingerDecay, r: fingerR, g: fingerG, b: fingerB, a: fingerA,
  } = resolveSmudgeFinger(options);
  const path = createRetouchDabPath(safeRadius * SMUDGE_STEP_RATIO, dabLimit);

  const rCeil = Math.ceil(safeRadius);
  // 긴 획에서 dab마다 수천 개의 임시 TypedArray를 만들면 Worker에서도 GC 정지가 누적된다.
  // 가장 큰 발자국 하나를 스트로크 동안 재사용하고, 각 dab의 실제 boxW*boxH 구간은 아래
  // snapshot 루프가 전부 덮어쓴다. 픽셀 연산/결과는 기존과 동일하고 할당만 O(dabs)→O(1)이다.
  // Fractional dab centres can make floor(left)..ceil(right) one pixel wider than 2r+1.
  const maximumSnapshotWidth = Math.min(w, rCeil * 2 + 2);
  const maximumSnapshotHeight = Math.min(h, rCeil * 2 + 2);
  const snapshot = new Uint8ClampedArray(
    maximumSnapshotWidth * maximumSnapshotHeight * 4,
  );

  const smearInto = (i: number): void => {
    const prev = path.dabs[i - 1]!;
    const curr = path.dabs[i]!;
    // 소스는 "같은 오프셋만큼 prev 쪽으로 당긴" 좌표 — dest(px,py) = curr + (dx,dy) 라면
    // src = prev + (dx,dy) = dest + (prev - curr).
    const offX = prev.x - curr.x;
    const offY = prev.y - curr.y;

    const minX = clampInt(Math.floor(curr.x - rCeil), 0, w - 1);
    const maxX = clampInt(Math.ceil(curr.x + rCeil), 0, w - 1);
    const minY = clampInt(Math.floor(curr.y - rCeil), 0, h - 1);
    const maxY = clampInt(Math.ceil(curr.y + rCeil), 0, h - 1);
    if (minX > maxX || minY > maxY) return;

    const boxW = maxX - minX + 1;
    const boxH = maxY - minY + 1;
    const stepFingerMix =
      fingerAmount0 > 0 ? fingerAmount0 * Math.pow(1 - fingerDecay, i - 1) : 0;

    // 1) 이번 스텝이 읽을 소스 영역을 먼저 통째로 스냅샷(쓰기 전에!) — 스캔 방향 줄무늬 방지.
    for (let sy = 0; sy < boxH; sy++) {
      const destY = minY + sy;
      for (let sx = 0; sx < boxW; sx++) {
        const destX = minX + sx;
        const srcX = clampInt(Math.round(destX + offX), 0, w - 1); // 클램프-투-엣지
        const srcY = clampInt(Math.round(destY + offY), 0, h - 1);
        const srcIdx = (srcY * w + srcX) * 4;
        const outIdx = (sy * boxW + sx) * 4;
        if (stepFingerMix <= 1e-5) {
          snapshot[outIdx] = data[srcIdx]!;
          snapshot[outIdx + 1] = data[srcIdx + 1]!;
          snapshot[outIdx + 2] = data[srcIdx + 2]!;
          snapshot[outIdx + 3] = data[srcIdx + 3]!;
        } else {
          const baseA = data[srcIdx + 3]! / 255;
          const fgA = fingerA / 255;
          const mixedA = baseA + (fgA - baseA) * stepFingerMix;
          if (mixedA > SMUDGE_PREMULTIPLY_EPSILON) {
            const inv = 1 / mixedA;
            snapshot[outIdx] =
              (data[srcIdx]! * baseA * (1 - stepFingerMix) + fingerR * fgA * stepFingerMix) * inv;
            snapshot[outIdx + 1] =
              (data[srcIdx + 1]! * baseA * (1 - stepFingerMix) + fingerG * fgA * stepFingerMix) * inv;
            snapshot[outIdx + 2] =
              (data[srcIdx + 2]! * baseA * (1 - stepFingerMix) + fingerB * fgA * stepFingerMix) * inv;
          } else {
            snapshot[outIdx] = 0;
            snapshot[outIdx + 1] = 0;
            snapshot[outIdx + 2] = 0;
          }
          snapshot[outIdx + 3] = lerpChannel(data[srcIdx + 3]!, fingerA, stepFingerMix);
        }
      }
    }

    // 2) 스냅샷을 소스로 dest 를 블렌드(4채널 모두 — 알파 포함).
    for (let sy = 0; sy < boxH; sy++) {
      const destY = minY + sy;
      for (let sx = 0; sx < boxW; sx++) {
        const destX = minX + sx;
        const weight = smudgeBrushWeight(destX - curr.x, destY - curr.y, safeRadius, hardness);
        if (weight <= 0) continue;
        const amount = strength * weight;
        if (amount <= 0) continue;
        const destIdx = (destY * w + destX) * 4;
        const srcIdx = (sy * boxW + sx) * 4;
        // getImageData 는 straight(비-프리멀티플라이드) RGBA 다. 투명 픽셀의 RGB 는 의미가 없는
        // 0,0,0 이라 그대로 보간하면 "없는 검정"이 섞여, 빈 캔버스 쪽으로 문지른 꼬리가 옅어지는
        // 대신 거뭇해진다. 안료를 알파로 가중해 섞고 나서 되돌린다. 양쪽이 불투명하면 이 식은
        // 기존 straight 보간과 정확히 같은 값이므로 불투명 영역은 한 비트도 바뀌지 않는다.
        const destAlpha = data[destIdx + 3]! / 255;
        const srcAlpha = snapshot[srcIdx + 3]! / 255;
        const outAlpha = destAlpha + (srcAlpha - destAlpha) * amount;
        if (
          outAlpha > SMUDGE_PREMULTIPLY_EPSILON &&
          !(pigment && mixSmudgePigment(data, destIdx, snapshot, srcIdx, destAlpha, srcAlpha, amount))
        ) {
          const inverse = 1 / outAlpha;
          for (let channel = 0; channel < 3; channel += 1) {
            const destPremultiplied = data[destIdx + channel]! * destAlpha;
            const srcPremultiplied = snapshot[srcIdx + channel]! * srcAlpha;
            data[destIdx + channel] =
              (destPremultiplied + (srcPremultiplied - destPremultiplied) * amount) * inverse;
          }
        }
        data[destIdx + 3] = lerpChannel(data[destIdx + 3]!, snapshot[srcIdx + 3]!, amount);
      }
    }
  };

  const area = trackRetouchTouchedArea(w, h, rCeil, beforeDab);
  let smeared = 1; // 첫 자리는 문지를 방향이 없어 색만 떠 온다.
  const smearNew = () => {
    for (; smeared < path.dabs.length; smeared += 1) {
      area.touch(path.dabs[smeared]!);
      smearInto(smeared);
    }
    return area.take();
  };
  return {
    extend(added) {
      path.extend(added);
      return smearNew();
    },
    finish() {
      path.end();
      return smearNew();
    },
  };
}

/**
 * 문지르기 코어 — data(RGBA Uint8ClampedArray, w*h*4)를 제자리에서 변형하고 같은 참조를 반환한다
 * (scanFloodRegionMask 관례와 동일 — 호출부가 imageData.data 를 그대로 넘기고 그대로 쓴다).
 *
 * points 는 리샘플 전 원시 스트로크(자연 픽셀 좌표, 화면에서 반전이 이미 걷힌 상태로 넘어와야
 * 한다 — 반전 처리는 wrapper 책임). points.length < 2 또는 strength <= 0 또는 radiusPx <= 0 이면
 * 그냥 data 를 반환한다(무변화, No-op).
 *
 * 알고리즘: resampleSmudgePath 로 균등 간격 점을 얻은 뒤, 연속한 두 점(prev→curr)마다 curr 중심
 * 반경 radiusPx 원 내부의 각 픽셀에 대해:
 *   1) 같은 오프셋만큼 prev 쪽으로 당긴 "소스" 좌표를 계산(클램프-투-엣지).
 *   2) 이번 스텝이 읽을 소스 영역 전체를 쓰기 전에 먼저 스냅샷한다(**필수** — 안 그러면 같은
 *      스텝 안에서 방금 쓴 픽셀을 다시 읽어버려 스캔 방향으로 치우친 줄무늬 아티팩트가 생긴다).
 *   3) dest = lerp(현재 dest 색, 스냅샷된 소스 색, strength * smudgeBrushWeight(...)) — r/g/b/a 4채널 모두.
 * 다음 스텝은 이전 스텝이 써 놓은 값을 다시 소스로 읽을 수 있어(제자리 누적), 드래그가 길어질수록
 * 색이 꼬리에서 머리로 밀려나가는 핑거페인팅 효과가 만들어진다.
 *
 * options.mixModel 이 "pigment" 면 3)의 색(r/g/b)만 mixSmudgePigment 조건에 맞는 픽셀에서 물감 혼색으로
 * 바꾼다. 2)의 손끝 색 주입과 알파는 방식과 무관하게 기존 식 그대로다.
 */
export function smudgeStroke(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  points: readonly SmudgePixelPoint[],
  radiusPx: number,
  strength: number,
  options?: SmudgeStrokeOptions,
): Uint8ClampedArray {
  if (points.length < 2 || strength <= 0) return data;
  // sanitizePositive(studio-node-edit.ts) 와 동일한 정신 — 비양수/NaN 반경은 최소 1px 로.
  const safeRadius = Number.isFinite(radiusPx) ? Math.max(1, radiusPx) : 1;
  if (w <= 0 || h <= 0) return data;

  // 도장 자리가 하나뿐(정지 탭 등)이면 문지를 방향이 없다.
  if (resampleSmudgePath(points, safeRadius * SMUDGE_STEP_RATIO).length < 2) return data;

  // Rust 커널에는 물감 혼색이 없어 "pigment" 는 WASM 빠른 경로를 건너뛰고 JS 루프로 계산한다.
  const pigment = options?.mixModel === "pigment";

  if (
    !pigment &&
    Number.isInteger(w) &&
    Number.isInteger(h) &&
    data.length >= w * h * 4 &&
    points.every((pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y))
  ) {
    const ptsXy = new Float32Array(points.length * 2);
    for (let k = 0; k < points.length; k += 1) {
      ptsXy[k * 2] = points[k]!.x;
      ptsXy[k * 2 + 1] = points[k]!.y;
    }
    const finger = resolveSmudgeFinger(options);
    if (
      tryWasmSmudgeStrokeInPlace(data.subarray(0, w * h * 4), w, h, ptsXy, {
        radiusPx: safeRadius,
        strength,
        hardness: options?.hardness,
        fingerRgba: [finger.r, finger.g, finger.b, finger.a],
        fingerAmount: finger.amount,
        fingerDecay: finger.decay,
      })
    ) {
      return data;
    }
  }

  const session = createSmudgeStrokeSession(data, w, h, safeRadius, strength, options);
  session.extend(points);
  session.finish();
  return data;
}
