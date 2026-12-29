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
import { createRetouchDabPath, hasRetouchDabWeights, RETOUCH_MOST_DABS, type RetouchDab } from "./retouch-dab-path";
import {
  EMPTY_RETOUCH_STROKE_SESSION,
  trackRetouchTouchedArea,
  type RetouchStrokeSession,
  type RetouchStrokeSessionOptions,
} from "./retouch-stroke-session";

import { createSmudgeGround, SMUDGE_GROUND_SCALE } from "./smudge-ground";
import { smudgeStride, type SmudgePixelPoint } from "./smudge-path";
import { openRetouchTip, type RetouchTip } from "./retouch-tip";

/** 색 섞기 방식 — "rgb" 는 RGBA 보간, "pigment" 는 자체 7밴드 Kubelka–Munk 물감 혼색. */
export type SmudgeMixModel = "rgb" | "pigment";

export const SMUDGE_RADIUS_RANGE = { min: 8, max: 120, step: 1 } as const; // 캔버스 표시 px
export const SMUDGE_STRENGTH_RANGE = { min: 0, max: 100, step: 1 } as const; // %(UI); 코어엔 /100 한 0..1 로 넘긴다

/** 섞는 양이 이보다 작으면 8비트 색이 한 단계도 바뀌지 않는다. */
const SMUDGE_LEAST_AMOUNT = 1 / 512;
/** 읽은 색끼리의 차이에 섞는 양을 곱한 값이 이보다 작으면, 물감으로 섞으나 그대로 평균내나 눈에 띄지 않는다(0..255). */
const SMUDGE_LEAST_PIGMENT_SHIFT = 6;

/** 읽은 색의 합을 0..255 로 되돌리는 배율. */
const GROUND_SHARE = 1 / SMUDGE_GROUND_SCALE;
/** 읽은 자리가 모두 불투명할 때 알파의 합. */
const GROUND_OPAQUE = 255 * SMUDGE_GROUND_SCALE;

function clampInt(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** 알파가 이 값 이하인 색은 물감으로 치지 않는다. 8비트 알파 한 계단(1/255 ≈ 0.0039)보다 작아, 보이는 픽셀을 빼놓지 않는다. */
const SMUDGE_PREMULTIPLY_EPSILON = 1 / 1020;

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
  /** 그리기 브러시에서 빌린 붓끝. 있으면 둥근 감쇠와 hardness 대신 쓴다. */
  readonly tip?: RetouchTip;
  /**
   * CSP / Procreate / Krita "손가락 끝 색 섞기(Finger Painting)" 초기 전경 안료 색.
   * 지정되면 스트로크 시작 시점에 이 색이 손끝에 묻어 나와 기존 캔버스 픽셀과 함께 블렌딩된다.
   */
  readonly fingerPaintColor?: SmudgeFingerPaintColor;
  /** 손가락 끝 초기 전경색 주입 강도(0..1). 기본 0(비활성). */
  readonly fingerPaintAmount?: number;
  /** 획이 반지름의 0.35배를 갈 때마다 손가락 끝 전경색이 옅어지는 비율(0..1). 기본 0.18(획이 진행될수록 순수 스머지로 자연 감쇠). */
  readonly fingerPaintDecay?: number;
  /**
   * 색 섞기 방식. 생략·"rgb" 는 알파를 곱한 RGB 보간이다. "pigment" 는 뚜렷이 다른 두 색을 물감처럼 섞는다(파랑 + 노랑 = 초록).
   * 알파 결과는 두 방식이 같다.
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
 * 두 색을 물감처럼 섞어 SMUDGE_PIGMENT_SCRATCH 에 담는다. 두 색이 모두 보이고(알파 > 엡실론) 한 채널이라도 8(0..255) 넘게 다를 때만
 * 7밴드 KM 혼색을 하고 true 를 돌려준다. 아니면 false 를 돌려줘 부르는 쪽이 알파를 곱한 보간을 쓰게 한다.
 * 소스 물감 비율 f = srcA·amount / (destA·(1 − amount) + srcA·amount) 는 그 보간이 색에 주는 가중치와 같다.
 * KM7 코어는 t 가 0·1 바로 안쪽이면 반사율 바닥 탓에 검정을 7 안팎으로 들뜨게 하므로, f 가 끝에서 EDGE_START
 * 안쪽이면 false, EDGE_FULL 까지는 같은 f 의 보간과 부드럽게 섞어 붓 가장자리에 계단이 생기지 않게 한다.
 */
function mixSmudgePigment(
  destR: number, destG: number, destB: number, destAlpha: number,
  srcR: number, srcG: number, srcB: number, srcAlpha: number,
  amount: number,
): boolean {
  if (destAlpha <= SMUDGE_PREMULTIPLY_EPSILON || srcAlpha <= SMUDGE_PREMULTIPLY_EPSILON) return false;
  if (Math.abs(destR - srcR) <= 8 && Math.abs(destG - srcG) <= 8 && Math.abs(destB - srcB) <= 8) return false;
  const paint = srcAlpha * amount;
  const f = paint / (destAlpha * (1 - amount) + paint);
  const edge = f < 0.5 ? f : 1 - f;
  if (edge <= SMUDGE_PIGMENT_EDGE_START) return false;
  mixKm7SpectralSrgb8Into(destR, destG, destB, srcR, srcG, srcB, f, SMUDGE_PIGMENT_SCRATCH);
  if (edge >= SMUDGE_PIGMENT_EDGE_FULL) return true;
  const x = (edge - SMUDGE_PIGMENT_EDGE_START) / (SMUDGE_PIGMENT_EDGE_FULL - SMUDGE_PIGMENT_EDGE_START);
  const k = x * x * (3 - 2 * x);
  const lerpR = destR + (srcR - destR) * f;
  const lerpG = destG + (srcG - destG) * f;
  const lerpB = destB + (srcB - destB) * f;
  SMUDGE_PIGMENT_SCRATCH[0] = lerpR + (SMUDGE_PIGMENT_SCRATCH[0]! - lerpR) * k;
  SMUDGE_PIGMENT_SCRATCH[1] = lerpG + (SMUDGE_PIGMENT_SCRATCH[1]! - lerpG) * k;
  SMUDGE_PIGMENT_SCRATCH[2] = lerpB + (SMUDGE_PIGMENT_SCRATCH[2]! - lerpB) * k;
  return true;
}

/** 가장 가까운 픽셀. 그림의 일부만 떼어 계산하면 좌표가 아주 조금 달라지므로, 두 픽셀의 한가운데는 늘 같은 쪽으로 간다. */
function nearestPixel(value: number): number {
  return Math.floor(value + 0.5 + 1e-6);
}

/** 앞 두 도장과 이 도장이 거의 한 줄로 이어지는가(약 25° 안쪽). */
function comesStraight(before: RetouchDab | undefined, prev: RetouchDab, curr: RetouchDab): boolean {
  if (!before) return false;
  const fromX = prev.x - before.x, fromY = prev.y - before.y, toX = curr.x - prev.x, toY = curr.y - prev.y;
  return fromX * toX + fromY * toY > 0.9 * Math.hypot(fromX, fromY) * Math.hypot(toX, toY);
}

const SMUDGE_REST_TILE_SHIFT = 6;
const SMUDGE_REST_TILE_MASK = (1 << SMUDGE_REST_TILE_SHIFT) - 1;
const SMUDGE_REST_TILE_BYTES = 64 * 64 * 4;

interface SmudgeRestTiles {
  readonly tilesX: number;
  readonly pages: (Int8Array | undefined)[];
}

function createSmudgeRestTiles(w: number, h: number): SmudgeRestTiles {
  const tilesX = (w + SMUDGE_REST_TILE_MASK) >> SMUDGE_REST_TILE_SHIFT;
  const tilesY = (h + SMUDGE_REST_TILE_MASK) >> SMUDGE_REST_TILE_SHIFT;
  return { tilesX, pages: new Array<Int8Array | undefined>(tilesX * tilesY) };
}

/** 저장된 값에, 저장하면서 버린 끝수(1/256 단계)를 더한 값. */
function exactly(data: Uint8ClampedArray, tile: Int8Array | undefined, at: number, tileAt: number): number {
  return ((data[at]! << 8) + (tile ? tile[tileAt]! : 0)) / 256;
}

function store(
  data: Uint8ClampedArray,
  rest: SmudgeRestTiles,
  tileIdx: number,
  cachedTile: Int8Array | undefined,
  at: number,
  tileAt: number,
  value: number,
): Int8Array | undefined {
  const fine = Math.trunc(value * 256 + 0.5), whole = (fine + 128) >> 8;
  data[at] = whole;
  const rem = fine - (whole << 8);
  let tile = cachedTile;
  if (!tile) {
    if (rem === 0) return undefined;
    tile = new Int8Array(SMUDGE_REST_TILE_BYTES);
    rest.pages[tileIdx] = tile;
  }
  tile[tileAt] = rem;
  return tile;
}

/** 한 채널을 color 쪽으로 amount 만큼 옮긴다. */
function pull(
  data: Uint8ClampedArray,
  rest: SmudgeRestTiles,
  tileIdx: number,
  cachedTile: Int8Array | undefined,
  at: number,
  tileAt: number,
  color: number,
  amount: number,
): Int8Array | undefined {
  const own = exactly(data, cachedTile, at, tileAt);
  return store(data, rest, tileIdx, cachedTile, at, tileAt, own + (color - own) * amount);
}

/** 손끝 색의 세기와 감쇠는 획이 반지름의 이 배를 갈 때를 기준으로 정한 값이다. */
const SMUDGE_FINGER_TRAVEL_RATIO = 0.35;

/** 도장 하나가 끌어온 색에 손끝 색을 섞는 비율. 도장을 얼마나 촘촘히 찍든, 같은 거리를 가면 같은 만큼 묻고 옅어진다. */
function smudgeFingerMix(amount: number, decay: number, travelled: number, stride: number, radius: number): number {
  const reference = radius * SMUDGE_FINGER_TRAVEL_RATIO;
  const mix = 1 - (1 - amount * Math.pow(1 - decay, travelled / reference)) ** (stride / reference);
  return mix > 1e-5 ? mix : 0;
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
 * 긋는 동안 이어서 문지른다. 도장마다 지나온 자리의 색(`smudge-ground`)을 끌어온다. 도장은 앞에서부터 차례로 찍고 앞 도장 자리만 보므로,
 * 점을 어떻게 나눠 넣어도 결과는 같다.
 */
export function createSmudgeStrokeSession(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  radiusPx: number,
  strength: number,
  options?: SmudgeStrokeOptions,
  { dabLimit = RETOUCH_MOST_DABS, beforeDab }: RetouchStrokeSessionOptions = {},
): RetouchStrokeSession {
  if (strength <= 0 || w <= 0 || h <= 0) return EMPTY_RETOUCH_STROKE_SESSION;
  // sanitizePositive(studio-node-edit.ts) 와 동일한 정신 — 비양수/NaN 반경은 최소 1px 로.
  const safeRadius = Number.isFinite(radiusPx) ? Math.max(1, radiusPx) : 1;
  const hardness = options?.hardness;
  const pigment = options?.mixModel === "pigment";
  const {
    amount: fingerAmount0, decay: fingerDecay, r: fingerR, g: fingerG, b: fingerB, a: fingerA,
  } = resolveSmudgeFinger(options);
  const stride = smudgeStride(safeRadius);
  const path = createRetouchDabPath(stride, dabLimit);
  const tip = options?.tip ? openRetouchTip(options.tip, path.dabs, { radius: safeRadius, gap: stride, width: w, height: h }) : null;
  // 붓끝은 앞 도장에서 이 도장까지 쓸고 가므로 도장 하나가 그만큼 길다.
  const ground = createSmudgeGround(tip ? safeRadius + stride + 1 : safeRadius, stride, w, h);
  const { held, packed, redBlue, greenAlpha } = ground;
  // 저장하면서 버린 끝수(1/256 단계)를 64×64 타일(16KB) 단위로 지연 할당한다.
  // 4K 캔버스에서 전체 67.1MB 선할당 대신 실제 붓이 닿은 타일만 할당하고, 끝수 누적 결과는 비트 동일하다.
  const rest = createSmudgeRestTiles(w, h);

  const radiusOf = (i: number): number => Math.max(1, safeRadius * path.dabs[i]!.size);
  const smearInto = (i: number): void => {
    const prev = path.dabs[i - 1]!;
    const curr = path.dabs[i]!;
    const laid = tip?.lay(i); // 문지를 거리가 없는 도장에서도 붓끝은 획을 따라 돈다.
    // 앞 도장 쪽으로 가는 이동. 두 자리를 반올림한 뒤 빼므로, 도장이 한 픽셀보다 촘촘해도 색이 획을 벗어나지 않는다.
    const shiftX = nearestPixel(prev.x) - nearestPixel(curr.x);
    const shiftY = nearestPixel(prev.y) - nearestPixel(curr.y);
    const fingerMix = fingerAmount0 > 0 ? smudgeFingerMix(fingerAmount0, fingerDecay, (i - 1) * stride, stride, safeRadius) : 0;
    if (shiftX === 0 && shiftY === 0 && fingerMix <= 0) return;

    const radius = radiusOf(i);
    const reach = Math.ceil(radius);
    const { minX, maxX, minY, maxY } = laid ?? {
      minX: clampInt(Math.floor(curr.x - reach), 0, w - 1), maxX: clampInt(Math.ceil(curr.x + reach), 0, w - 1),
      minY: clampInt(Math.floor(curr.y - reach), 0, h - 1), maxY: clampInt(Math.ceil(curr.y + reach), 0, h - 1),
    };
    if (minX > maxX || minY > maxY) return;
    // 쓰기 전에 통째로 떠 둔다. 그러지 않으면 방금 쓴 픽셀을 다시 읽어 훑는 방향으로 줄이 생긴다.
    ground.take(data, { minX, minY, maxX, maxY }, shiftX, shiftY, comesStraight(path.dabs[i - 2], prev, curr));
    const { left, top, across, near, far, behind } = ground;
    const plain = !pigment && fingerMix <= 0;

    // getImageData 는 알파를 곱하지 않은 RGBA 이고 투명 픽셀의 RGB 는 의미 없는 0 이다. 그대로 섞으면 "없는 검정"이 섞여 빈 곳으로
    // 문지른 꼬리가 거뭇해지므로, 색에 알파를 곱해 섞고 나서 되돌린다.
    const dabStrength = strength * curr.strength;
    for (let y = minY, cell = 0; y <= maxY; y += 1) {
      const rowTileBase = (y >> SMUDGE_REST_TILE_SHIFT) * rest.tilesX;
      const localRow = (y & SMUDGE_REST_TILE_MASK) << SMUDGE_REST_TILE_SHIFT;
      const rowPix = y * w;
      let cachedTx = -1;
      let cachedTileIdx = -1;
      let cachedTile: Int8Array | undefined;
      for (let x = minX; x <= maxX; x += 1, cell += 1) {
        if (laid && laid.weights[cell] === 0) continue; // 붓끝의 빈 곳이다.
        const at = (y - top) * across + x - left;
        const nearRb = redBlue[at + near]!, nearGa = greenAlpha[at + near]!;
        const farRb = redBlue[at + far]!, farGa = greenAlpha[at + far]!;
        // 불투명하고 고른 색은 끌어와도 그대로다. 만화의 넓은 면은 대부분 여기서 끝난다.
        const own = packed[at]!;
        if (nearRb === farRb && nearGa === farGa && nearRb === (own & 0x00ff_00ff) * SMUDGE_GROUND_SCALE
          && nearGa === ((own >>> 8) & 0x00ff_00ff) * SMUDGE_GROUND_SCALE && own >= 0xff00_0000 && fingerMix <= 0) continue;
        const amount = dabStrength * (laid ? laid.weights[cell]! : smudgeBrushWeight(x - curr.x, y - curr.y, radius, hardness));
        if (amount < SMUDGE_LEAST_AMOUNT) continue;
        const to = (rowPix + x) * 4;
        const tx = x >> SMUDGE_REST_TILE_SHIFT;
        if (tx !== cachedTx) {
          cachedTx = tx;
          cachedTileIdx = rowTileBase + tx;
          cachedTile = rest.pages[cachedTileIdx];
        }
        const tileAt = (localRow | (x & SMUDGE_REST_TILE_MASK)) << 2;
        if (plain && own >= 0xff00_0000 && nearGa >>> 16 === GROUND_OPAQUE && farGa >>> 16 === GROUND_OPAQUE
          && (amount <= 0.5 || packed[at + behind]! >= 0xff00_0000)) {
          // 모두 불투명하면 알파를 곱하고 나눌 일이 없다. 만화는 대부분 이쪽이다. 아래의 식에서 알파를 1로 둔 것과 같다.
          const prior = packed[at + behind]!;
          const stuck = amount > 0.5 ? (2 * amount - 1) ** 2 : 0;
          const r = ((nearRb & 0xffff) + (farRb & 0xffff)) * GROUND_SHARE / 2, g = ((nearGa & 0xffff) + (farGa & 0xffff)) * GROUND_SHARE / 2;
          const b = ((nearRb >>> 16) + (farRb >>> 16)) * GROUND_SHARE / 2;
          cachedTile = pull(data, rest, cachedTileIdx, cachedTile, to, tileAt, r + ((prior & 255) - r) * stuck, amount);
          cachedTile = pull(data, rest, cachedTileIdx, cachedTile, to + 1, tileAt + 1, g + (((prior >>> 8) & 255) - g) * stuck, amount);
          cachedTile = pull(data, rest, cachedTileIdx, cachedTile, to + 2, tileAt + 2, b + (((prior >>> 16) & 255) - b) * stuck, amount);
          continue;
        }

        const nearR = (nearRb & 0xffff) * GROUND_SHARE, nearG = (nearGa & 0xffff) * GROUND_SHARE, nearB = (nearRb >>> 16) * GROUND_SHARE;
        const farR = (farRb & 0xffff) * GROUND_SHARE, farG = (farGa & 0xffff) * GROUND_SHARE, farB = (farRb >>> 16) * GROUND_SHARE;
        const nearA = ((nearGa >>> 16) * GROUND_SHARE) / 255, farA = ((farGa >>> 16) * GROUND_SHARE) / 255;
        let r = (nearR + farR) / 2, g = (nearG + farG) / 2, b = (nearB + farB) / 2, a = (nearA + farA) / 2;
        if (pigment) {
          // 두 절반의 색이 다르면 그것도 물감으로 섞는다. 붓 가장자리처럼 섞는 양이 적어 표가 나지 않는 곳은 그대로 평균낸다.
          const apart = Math.max(Math.abs(nearR - farR), Math.abs(nearG - farG), Math.abs(nearB - farB));
          if (apart * amount > SMUDGE_LEAST_PIGMENT_SHIFT && mixSmudgePigment(
            nearR / nearA, nearG / nearA, nearB / nearA, nearA, farR / farA, farG / farA, farB / farA, farA, 0.5,
          )) {
            r = SMUDGE_PIGMENT_SCRATCH[0]! * a;
            g = SMUDGE_PIGMENT_SCRATCH[1]! * a;
            b = SMUDGE_PIGMENT_SCRATCH[2]! * a;
          }
        }
        if (amount > 0.5) {
          // 세게 끌수록 색이 붓에 붙어 가므로, 평균내지 않은 앞 도장 자리의 색에 가까워진다. 100% 면 번지지 않고 그대로 끌려간다.
          const stuck = (2 * amount - 1) ** 2;
          const from = (at + behind) * 4;
          const alpha = held[from + 3]! / 255;
          r += (held[from]! * alpha - r) * stuck;
          g += (held[from + 1]! * alpha - g) * stuck;
          b += (held[from + 2]! * alpha - b) * stuck;
          a += (alpha - a) * stuck;
        }
        if (fingerMix > 0) {
          const alpha = fingerA / 255;
          r += (fingerR * alpha - r) * fingerMix;
          g += (fingerG * alpha - g) * fingerMix;
          b += (fingerB * alpha - b) * fingerMix;
          a += (alpha - a) * fingerMix;
        }

        const destA = exactly(data, cachedTile, to + 3, tileAt + 3) / 255;
        const outA = destA + (a - destA) * amount;
        if (outA > 0) {
          const destR = exactly(data, cachedTile, to, tileAt);
          const destG = exactly(data, cachedTile, to + 1, tileAt + 1);
          const destB = exactly(data, cachedTile, to + 2, tileAt + 2);
          if (pigment && mixSmudgePigment(destR, destG, destB, destA, r / a, g / a, b / a, a, amount)) {
            cachedTile = store(data, rest, cachedTileIdx, cachedTile, to, tileAt, SMUDGE_PIGMENT_SCRATCH[0]!);
            cachedTile = store(data, rest, cachedTileIdx, cachedTile, to + 1, tileAt + 1, SMUDGE_PIGMENT_SCRATCH[1]!);
            cachedTile = store(data, rest, cachedTileIdx, cachedTile, to + 2, tileAt + 2, SMUDGE_PIGMENT_SCRATCH[2]!);
          } else {
            const inverse = 1 / outA;
            cachedTile = store(data, rest, cachedTileIdx, cachedTile, to, tileAt, (destR * destA + (r - destR * destA) * amount) * inverse);
            cachedTile = store(data, rest, cachedTileIdx, cachedTile, to + 1, tileAt + 1, (destG * destA + (g - destG * destA) * amount) * inverse);
            cachedTile = store(data, rest, cachedTileIdx, cachedTile, to + 2, tileAt + 2, (destB * destA + (b - destB * destA) * amount) * inverse);
          }
        }
        cachedTile = store(data, rest, cachedTileIdx, cachedTile, to + 3, tileAt + 3, outA * 255);
      }
    }
  };

  const area = trackRetouchTouchedArea(w, h, Math.ceil(safeRadius), beforeDab);
  let smeared = 1; // 첫 자리는 문지를 방향이 없어 색만 떠 온다.
  const smearNew = () => {
    for (; smeared < path.dabs.length; smeared += 1) {
      const reach = Math.ceil(radiusOf(smeared));
      if (tip) area.touch(path.dabs[smeared - 1]!, reach);
      area.touch(path.dabs[smeared]!, reach);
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

// Rust WASM64 커널(`wasm_smudge_stroke_rgba`) 안전 가드:
// - 2,000 dab 한도 및 Float32 좌표 안전 범위(|coord| <= 1e7)를 넘는 입력은 JS 세션으로 폴백한다.
// - Rust 커널은 1/256 서브-LSB 잔차(rest)와 amount > 0.5의 stuck 끌기 항이 없으므로
//   중간 강도(0.15..0.5) 구간에서만 고속 경로를 사용하고, 약한/강한 강도는 JS 세션으로 폴백한다.
const RUST_SMUDGE_STEP_RATIO = 0.35;
const RUST_SMUDGE_MOST_DABS = 2_000;
const RUST_SMUDGE_MIN_STRENGTH = 0.15;
const RUST_SMUDGE_MAX_STRENGTH = 0.5;
const RUST_SMUDGE_MAX_COORD = 1e7;
let smudgeWasmPointsScratch: Float32Array | null = null;

function smudgeStrokeLength(points: readonly SmudgePixelPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1]!, curr = points[i]!;
    total += Math.hypot(curr.x - prev.x, curr.y - prev.y);
  }
  return total;
}

/**
 * 획 하나를 처음부터 끝까지 문지른다. data(RGBA, w*h*4)를 제자리에서 바꾸고 같은 참조를 돌려준다.
 *
 * points 는 원래 픽셀 좌표의 획이다(화면에서 뒤집은 그림이면 부르는 쪽이 되돌려 넘긴다). 자리가 하나뿐이면 문지를 방향이 없어 그대로다.
 * 다음 도장은 앞 도장이 써 놓은 색을 다시 읽으므로, 길게 그을수록 색이 꼬리에서 머리로 밀려간다.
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
  if (points.length < 2 || !Number.isFinite(strength) || strength <= 0 || w <= 0 || h <= 0) return data;
  const safeRadius = Number.isFinite(radiusPx) ? Math.max(1, radiusPx) : 1;
  // WASM64 스머지 커널은 둥근 RGB · 균일 필압 · 중간 강도(0.15..0.5) · 2,000 dab 이내의 고속 경로다.
  if (
    !options?.tip
    && options?.mixModel !== "pigment"
    && !hasRetouchDabWeights(points)
    && strength >= RUST_SMUDGE_MIN_STRENGTH
    && strength <= RUST_SMUDGE_MAX_STRENGTH
    && Number.isInteger(w)
    && Number.isInteger(h)
    && data.length >= w * h * 4
    && points.every(
      (pt) => Number.isFinite(pt.x) && Number.isFinite(pt.y)
        && Math.abs(pt.x) <= RUST_SMUDGE_MAX_COORD && Math.abs(pt.y) <= RUST_SMUDGE_MAX_COORD,
    )
    && smudgeStrokeLength(points) < safeRadius * RUST_SMUDGE_STEP_RATIO * (RUST_SMUDGE_MOST_DABS - 2)
  ) {
    const coordCount = points.length * 2;
    const ptsXy = coordCount <= 4096
      ? (smudgeWasmPointsScratch && smudgeWasmPointsScratch.length >= coordCount
        ? smudgeWasmPointsScratch
        : (smudgeWasmPointsScratch = new Float32Array(Math.max(coordCount, 256)))).subarray(0, coordCount)
      : new Float32Array(coordCount);
    for (let i = 0; i < points.length; i += 1) {
      ptsXy[i * 2] = points[i]!.x;
      ptsXy[i * 2 + 1] = points[i]!.y;
    }
    const finger = resolveSmudgeFinger(options);
    if (
      tryWasmSmudgeStrokeInPlace(data.subarray(0, w * h * 4), w, h, ptsXy, {
        radiusPx: safeRadius,
        strength,
        ...(options?.hardness !== undefined && Number.isFinite(options.hardness) ? { hardness: options.hardness } : {}),
        ...(finger.amount > 0
          ? { fingerRgba: [finger.r, finger.g, finger.b, finger.a] as const, fingerAmount: finger.amount, fingerDecay: finger.decay }
          : {}),
      })
    ) {
      return data;
    }
  }
  const session = createSmudgeStrokeSession(data, w, h, radiusPx, strength, options);
  session.extend(points);
  session.finish();
  return data;
}
