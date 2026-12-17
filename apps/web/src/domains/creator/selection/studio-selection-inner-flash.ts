/**
 * 선택 범위 안쪽 플래시: 선택 경계에서 안쪽으로 뻗는 선의 덮임 정도를 계산한다(Worker 에서만 쓰는 순수 함수).
 *
 * MediBang Paint 공개 안내 "Save Time with Filters ! PART 3 Urchin Flash"
 * (https://medibangpaint.com/en/use/2022/09/save-time-with-filters-3/)의 설정 이름과 뜻만 보고 새로 구현했다:
 * 선은 선택 모양에 맞춰 경계에서 안쪽으로 자라고(길수록 안쪽 빈 곳이 줄어든다), 길이·길이 무작위·선 굵기·
 * 밀도·밀도 무작위·시작 위치 무작위·가장 굵은 곳을 고른다. 아래 규칙과 범위·기본값은 모두 ToonStudio 가 정했다.
 *
 * - 간격 규칙: 경계 픽셀을 모양 번호로 섞은 순서로 훑으며, 이미 고른 점과 제 반지름보다 가까운 점은 버린다.
 * - 안쪽 방향: 둘레 반지름 6px 원 안에 있는 선택 픽셀의 무게중심 쪽이다.
 * - 선마다 깊이 기준: 선이 안쪽으로 반 픽셀씩 나아가며 만나는 가장 깊은 곳(선택 밖까지의 거리)이다. 길이 100% 는
 *   그 선이 놓인 부분의 가운데까지 닿는다. 선은 선택 밖(빈틈·구멍)을 건너지 않고, 가운데 능선을 넘지 않는다.
 * - 굵기 윤곽: 가장 굵은 곳에서 양 끝으로 곧게 가늘어지는 방추형이다(0 이면 경계 쪽 끝, 100 이면 안쪽 끝이 가장
 *   굵다). 겹치는 곳은 큰 값을 남기고, 끝으로 선택 마스크 알파를 곱해 선택 밖에는 칠하지 않는다. 페더는 쓰지 않는다.
 * - 같은 마스크·설정·모양 번호는 늘 같은 바이트를 낸다. 그래서 무작위 수는 모양 번호를 열쇠로 한 해시에서만 얻고,
 *   계산은 사칙연산·제곱근·내림·올림·반올림·최소·최대·절댓값·정수 곱만 쓴다. 아래 식의 연산 순서를 바꾸지 않는다.
 */
import {
  isStudioSelectionInnerFlashGeometry,
  type StudioSelectionInnerFlashGeometry,
  type StudioSelectionInnerFlashOptions,
} from "./studio-selection-inner-flash-options";

import { studioSelectionSquaredDistancesTo } from "./selection-border";
import { buildSelectionMaskPlan, type PixelSelection, type SelectionMaskPlan } from "../studio-selection-tools";

export interface StudioSelectionInnerFlashLimits {
  /** 고를 수 있는 선의 최대 개수. */
  readonly maxLines: number;
  /** 래스터화할 때 훑는 픽셀 수 추정의 상한. 넘기 전에 계획을 멈춘다. */
  readonly workBudget: number;
}

export const STUDIO_SELECTION_INNER_FLASH_LIMITS: StudioSelectionInnerFlashLimits = Object.freeze({
  maxLines: 20_000,
  workBudget: 64_000_000,
});

export interface StudioSelectionInnerFlashLine {
  /** 선을 고른 경계 픽셀의 중심. */
  readonly edgeX: number;
  readonly edgeY: number;
  /** 경계 쪽 끝. */
  readonly startX: number;
  readonly startY: number;
  /** 안쪽 끝. */
  readonly endX: number;
  readonly endY: number;
}

/** 깊이(거리) 지도를 이 픽셀 수 이하로 줄여 잰다. 1MP 까지는 줄이지 않는다. */
const DEPTH_TARGET_PIXELS = 1_048_576;
/** 지나온 가장 깊은 곳보다 이만큼(블록 단위) 얕아지면 능선을 넘은 것으로 본다. */
const RIDGE_TOLERANCE_BLOCKS = 1.5;
/** 안쪽 방향을 잴 둘레 반지름(px). */
const NORMAL_RADIUS_PX = 6;
/** 안쪽으로 나아가는 한 걸음(px). 이보다 짧은 선은 그리지 않는다. */
const STEP_PX = 0.5;

/** 해시 용도 칸: 순서 섞기, 간격 반지름, 길이 무작위, 시작 위치 무작위. */
const ORDER_CHANNEL = 1;
const RADIUS_CHANNEL = 2;
const LENGTH_CHANNEL = 3;
const OFFSET_CHANNEL = 4;

/** 32비트 정수를 고르게 섞는다(MurmurHash3 의 마무리 섞기). */
function mix32(value: number): number {
  let h = value >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** 모양 번호·번호·용도 칸으로 [0, 1) 의 수를 만든다. 같은 입력은 늘 같은 수다. */
const unitHash = (seed: number, index: number, channel: number): number =>
  mix32(mix32(mix32(seed ^ 0x9e3779b9) ^ index) ^ channel) / 4_294_967_296;

const clampUnit = (value: number) => (value <= 0 ? 0 : value >= 1 ? 1 : value);

type SelectedAt = (x: number, y: number) => boolean;

/** 선택을 캔버스 크기의 굳은 마스크 계획으로 바꾼다(여백·페더 없음, 뒤집기 반영). 쓸 선택이 없으면 null. */
export function planStudioSelectionInnerFlashMask(
  selection: PixelSelection,
  geometry: Pick<StudioSelectionInnerFlashGeometry, "width" | "height">,
  flips: { readonly flipX?: boolean; readonly flipY?: boolean } = {},
): SelectionMaskPlan | null {
  return buildSelectionMaskPlan({ ...selection, featherPx: 0 }, geometry.width, geometry.height, {
    flipX: flips.flipX === true,
    flipY: flips.flipY === true,
  });
}

/** 4-이웃 가운데 하나라도 선택 밖(캔버스 밖 포함)인 선택 픽셀의 래스터 번호를 래스터 순서로 모은다. */
function collectEdgePixels(selected: SelectedAt, width: number, height: number): Int32Array {
  const isEdge = (x: number, y: number) => selected(x, y)
    && (!selected(x - 1, y) || !selected(x + 1, y) || !selected(x, y - 1) || !selected(x, y + 1));
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) if (isEdge(x, y)) count += 1;
  }
  const edges = new Int32Array(count);
  let next = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!isEdge(x, y)) continue;
      edges[next] = y * width + x;
      next += 1;
    }
  }
  return edges;
}

/**
 * 선택 밖까지의 거리(원래 px)를 돌려주는 조회 함수를 만든다. 크면 f×f 블록으로 줄여 재고, 블록은 모든 픽셀이
 * 선택이고 캔버스 안에 다 들어올 때만 선택으로 본다.
 */
function createDepthField(maskAlpha: Uint8ClampedArray, width: number, height: number) {
  const blockSize = Math.max(1, Math.ceil(Math.sqrt((width * height) / DEPTH_TARGET_PIXELS)));
  const downWidth = Math.ceil(width / blockSize);
  const downHeight = Math.ceil(height / blockSize);
  const down = new Uint8ClampedArray(downWidth * downHeight);
  for (let by = 0; by < downHeight; by += 1) {
    for (let bx = 0; bx < downWidth; bx += 1) {
      if ((bx + 1) * blockSize > width || (by + 1) * blockSize > height) continue;
      let full = true;
      for (let y = by * blockSize; full && y < (by + 1) * blockSize; y += 1) {
        for (let x = bx * blockSize; x < (bx + 1) * blockSize; x += 1) {
          if (maskAlpha[y * width + x] < 128) {
            full = false;
            break;
          }
        }
      }
      if (full) down[by * downWidth + bx] = 255;
    }
  }
  const squared = studioSelectionSquaredDistancesTo({ width: downWidth, height: downHeight, alpha: down }, false, blockSize, blockSize);
  const depthAt = (x: number, y: number) => Math.sqrt(squared[(Math.floor(y / blockSize) + 1) * (downWidth + 2) + Math.floor(x / blockSize) + 1]);
  return { blockSize, depthAt };
}

/** 모양 번호로 순서를 섞는다(피셔–예이츠, 자리 번호를 열쇠로 쓴다). */
function shuffleBySeed(order: Int32Array, seed: number): void {
  for (let i = order.length - 1; i >= 1; i -= 1) {
    const j = Math.floor(unitHash(seed, i, ORDER_CHANNEL) * (i + 1));
    const swap = order[i];
    order[i] = order[j];
    order[j] = swap;
  }
}

interface AcceptedEdges {
  readonly count: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly edge: Int32Array;
}

/**
 * 섞은 순서로 경계 점을 훑으며 이미 고른 모든 점과 제 반지름 이상 떨어진 점만 고른다. 반지름의 기준 0.75 는
 * 1차원 무작위 주차 상수(약 0.7476)에 가까워 평균 간격이 경계 100px / 밀도 쯤이 된다. 격자로 이웃 칸만 본다.
 */
function acceptSpacedEdges(order: Int32Array, width: number, height: number, flash: StudioSelectionInnerFlashOptions, maxLines: number): AcceptedEdges {
  const s0 = 100 / flash.density;
  const r0 = 0.75 * s0;
  const rho = flash.densityJitter / 100;
  const cell = Math.max(r0 * (1 + 0.75 * rho), 4);
  const gridWidth = Math.ceil(width / cell);
  const gridHeight = Math.ceil(height / cell);
  const head = new Int32Array(gridWidth * gridHeight).fill(-1);
  const capacity = Math.min(maxLines, order.length);
  const next = new Int32Array(capacity);
  const ax = new Float64Array(capacity);
  const ay = new Float64Array(capacity);
  const ae = new Int32Array(capacity);
  let count = 0;
  for (let i = 0; i < order.length && count < capacity; i += 1) {
    const e = order[i];
    const px = (e % width) + 0.5;
    const py = Math.floor(e / width) + 0.5;
    const r = r0 * (1 + 0.75 * rho * (2 * unitHash(flash.seed, e, RADIUS_CHANNEL) - 1));
    const cx = Math.floor(px / cell);
    const cy = Math.floor(py / cell);
    let far = true;
    for (let gy = Math.max(0, cy - 1); far && gy <= Math.min(gridHeight - 1, cy + 1); gy += 1) {
      for (let gx = Math.max(0, cx - 1); far && gx <= Math.min(gridWidth - 1, cx + 1); gx += 1) {
        for (let q = head[gy * gridWidth + gx]; q !== -1; q = next[q]) {
          const dx = ax[q] - px;
          const dy = ay[q] - py;
          if (dx * dx + dy * dy < r * r) {
            far = false;
            break;
          }
        }
      }
    }
    if (!far) continue;
    ax[count] = px;
    ay[count] = py;
    ae[count] = e;
    next[count] = head[cy * gridWidth + cx];
    head[cy * gridWidth + cx] = count;
    count += 1;
  }
  return { count, x: ax, y: ay, edge: ae };
}

/** 둘레 원 안 선택 픽셀의 무게중심 쪽 단위 벡터. 둘레가 고르게 차 있으면(1px 짜리 가는 곳) null. */
function inwardDirection(selected: SelectedAt, x0: number, y0: number): { readonly x: number; readonly y: number } | null {
  let mx = 0;
  let my = 0;
  for (let dy = -NORMAL_RADIUS_PX; dy <= NORMAL_RADIUS_PX; dy += 1) {
    for (let dx = -NORMAL_RADIUS_PX; dx <= NORMAL_RADIUS_PX; dx += 1) {
      if (dx * dx + dy * dy > NORMAL_RADIUS_PX * NORMAL_RADIUS_PX || !selected(x0 + dx, y0 + dy)) continue;
      mx += dx;
      my += dy;
    }
  }
  if (mx === 0 && my === 0) return null;
  const length = Math.sqrt(mx * mx + my * my);
  return { x: mx / length, y: my / length };
}

/**
 * 선택 알파(0..255, 반전·뒤집기 반영, 페더 없음)에서 그릴 선을 고른다. 순서가 무작위라서 개수·작업량 상한에
 * 걸려도 남는 선은 고르게 흩어진 일부다.
 */
export function planStudioSelectionInnerFlashLines(
  maskAlpha: Uint8ClampedArray,
  geometry: StudioSelectionInnerFlashGeometry,
  limits: StudioSelectionInnerFlashLimits = STUDIO_SELECTION_INNER_FLASH_LIMITS,
): readonly StudioSelectionInnerFlashLine[] {
  if (!isStudioSelectionInnerFlashGeometry(geometry)) throw new RangeError("안쪽 플래시 요청이 올바르지 않아요.");
  const { width: w, height: h, flash: o } = geometry;
  if (maskAlpha.length !== w * h) throw new RangeError("안쪽 플래시 마스크 크기가 맞지 않아요.");
  const selected: SelectedAt = (x, y) => x >= 0 && y >= 0 && x < w && y < h && maskAlpha[y * w + x] >= 128;
  const order = collectEdgePixels(selected, w, h);
  if (order.length === 0) return [];
  const { blockSize, depthAt } = createDepthField(maskAlpha, w, h);
  shuffleBySeed(order, o.seed);
  const accepted = acceptSpacedEdges(order, w, h, o, limits.maxLines);
  const R = o.lineWidthPx / 2 + 1;
  const maxSteps = 2 * (w + h);
  const lines: StudioSelectionInnerFlashLine[] = [];
  let spent = 0;
  for (let k = 0; k < accepted.count; k += 1) {
    const e = accepted.edge[k];
    const x0 = e % w;
    const y0 = Math.floor(e / w);
    const px = accepted.x[k];
    const py = accepted.y[k];
    const direction = inwardDirection(selected, x0, y0);
    if (!direction) continue;
    const nx = direction.x;
    const ny = direction.y;
    // 안쪽으로 나아가며 가장 깊은 곳을 찾는다. 선택 밖을 만나거나 능선을 넘으면 그 자리에서 멈춘다.
    let dmax = depthAt(x0, y0);
    let tStop = STEP_PX * maxSteps;
    for (let s = 1; s <= maxSteps; s += 1) {
      const t = STEP_PX * s;
      const qx = Math.floor(px + nx * t);
      const qy = Math.floor(py + ny * t);
      if (!selected(qx, qy)) {
        tStop = t;
        break;
      }
      const d = depthAt(qx, qy);
      if (d > dmax) {
        dmax = d;
      } else if (d < dmax - RIDGE_TOLERANCE_BLOCKS * blockSize) {
        tStop = t;
        break;
      }
    }
    const L = (dmax * o.lengthPercent) / 100;
    const Li = L * (1 - (o.lengthJitter / 100) * unitHash(o.seed, e, LENGTH_CHANNEL));
    const oi = L * (o.offsetJitter / 100) * unitHash(o.seed, e, OFFSET_CHANNEL);
    const a = oi;
    const b = Math.min(oi + Li, tStop);
    if (b - a < STEP_PX) continue;
    const startX = px + nx * a;
    const startY = py + ny * a;
    const endX = px + nx * b;
    const endY = py + ny * b;
    // 래스터화할 때 훑을 픽셀 수를 미리 어림해 상한을 넘기 전에 멈춘다.
    const ell = b - a;
    const major = Math.max(Math.abs(endX - startX), Math.abs(endY - startY));
    const band = (R * ell) / major;
    const cost = (Math.ceil(major + 2 * R) + 1) * (Math.ceil(2 * band) + 2);
    if (spent + cost > limits.workBudget) break;
    spent += cost;
    lines.push({ edgeX: px, edgeY: py, startX, startY, endX, endY });
  }
  return lines;
}

/** 방추형 선 하나를 덮임 정도로 그린다. 겹치면 큰 값을 남겨 그리는 순서와 무관하다. */
function rasteriseLine(acc: Uint8ClampedArray, width: number, height: number, line: StudioSelectionInnerFlashLine, lineWidthPx: number, phi: number): void {
  const Ax = line.startX;
  const Ay = line.startY;
  const Bx = line.endX;
  const By = line.endY;
  const dx = Bx - Ax;
  const dy = By - Ay;
  const ell = Math.sqrt(dx * dx + dy * dy);
  const ux = dx / ell;
  const uy = dy / ell;
  const W = lineWidthPx;
  const R = W / 2 + 1;
  const plot = (x: number, y: number) => {
    const qx = x + 0.5;
    const qy = y + 0.5;
    const tau = clampUnit(((qx - Ax) * ux + (qy - Ay) * uy) / ell);
    const cx = Ax + ux * ell * tau;
    const cy = Ay + uy * ell * tau;
    const dist = Math.sqrt((qx - cx) * (qx - cx) + (qy - cy) * (qy - cy));
    const profile = phi === 0 ? 1 - tau : phi === 1 ? tau : tau <= phi ? tau / phi : (1 - tau) / (1 - phi);
    const hw = (W / 2) * profile;
    const c = clampUnit(hw >= 0.5 ? hw + 0.5 - dist : (1 - dist) * 2 * hw);
    const value = Math.round(255 * c);
    const index = y * width + x;
    if (value > acc[index]) acc[index] = value;
  };
  // 선분에서 R 안에 드는 모든 픽셀 중심을 덮는 띠만 훑는다(둥근 끝 포함).
  if (Math.abs(dx) >= Math.abs(dy)) {
    const band = (R * ell) / Math.abs(dx);
    const x1 = Math.max(0, Math.floor(Math.min(Ax, Bx) - R));
    const x2 = Math.min(width - 1, Math.floor(Math.max(Ax, Bx) + R));
    for (let x = x1; x <= x2; x += 1) {
      const yc = Ay + ((x + 0.5 - Ax) * dy) / dx;
      const y1 = Math.max(0, Math.floor(yc - band));
      const y2 = Math.min(height - 1, Math.floor(yc + band));
      for (let y = y1; y <= y2; y += 1) plot(x, y);
    }
    return;
  }
  const band = (R * ell) / Math.abs(dy);
  const y1 = Math.max(0, Math.floor(Math.min(Ay, By) - R));
  const y2 = Math.min(height - 1, Math.floor(Math.max(Ay, By) + R));
  for (let y = y1; y <= y2; y += 1) {
    const xc = Ax + ((y + 0.5 - Ay) * dx) / dy;
    const x1 = Math.max(0, Math.floor(xc - band));
    const x2 = Math.min(width - 1, Math.floor(xc + band));
    for (let x = x1; x <= x2; x += 1) plot(x, y);
  }
}

/** 고른 선을 그리고 선택 알파를 곱한 캔버스 크기의 덮임 정도(0..255)를 낸다. 선이 없으면 모두 0 이다. */
export function computeStudioSelectionInnerFlashCoverage(
  maskAlpha: Uint8ClampedArray,
  geometry: StudioSelectionInnerFlashGeometry,
  limits: StudioSelectionInnerFlashLimits = STUDIO_SELECTION_INNER_FLASH_LIMITS,
): Uint8ClampedArray {
  const lines = planStudioSelectionInnerFlashLines(maskAlpha, geometry, limits);
  const { width, height, flash } = geometry;
  const acc = new Uint8ClampedArray(width * height);
  const phi = flash.taperPosition / 100;
  for (const line of lines) rasteriseLine(acc, width, height, line, flash.lineWidthPx, phi);
  const coverage = new Uint8ClampedArray(width * height);
  for (let index = 0; index < coverage.length; index += 1) coverage[index] = Math.round((acc[index] * maskAlpha[index]) / 255);
  return coverage;
}
