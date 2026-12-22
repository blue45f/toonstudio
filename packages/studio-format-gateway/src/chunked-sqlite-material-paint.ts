/**
 * @file chunked-sqlite-material-paint.ts
 * @description 이미지 소재 레이어를 CSP처럼 놓아 그린다(31차 개정, 설계 문서 3.18절). 놓는 법은 `chunked-sqlite-material.ts`가 읽는다.
 *
 * 근거: CLIP STUDIO PAINT 5.1.5(macOS)의 그리기 함수를 정적 분석해 알아낸 규칙이다(R1, 디컴파일한 코드는 옮기지 않았다). R0의 소재 13개는 모두 회전과
 * 원근이 없어서, 바로 놓는 경우와 두 방향의 되풀이만 CSP가 저장한 미리보기로 확인했다. 회전·원근·되접기·뒤집기는 R1만의 규칙이다.
 *
 * - 회전도 원근도 없으면 원본의 두 귀퉁이를 놓은 사각형의 변을 정수로 반올림하고 그 크기에 맞춰 늘인다. 되풀이의 간격도 반올림한 크기다.
 * - 배율이 1보다 작으면 원본을 반씩 줄인 그림 가운데 그 배율보다 작지 않은 가장 작은 것에서 화소를 뽑는다.
 * - 되풀이는 원본의 화소 번호를 되돌려 잇는다. 그래서 이음매에서도 화소가 이어진다. 되풀이하지 않는 방향으로 원본을 벗어난 화소는 투명하다.
 * - 섞을 때는 색에 알파를 곱해 섞는다.
 */

import { applyClipTimelineTransform, type ClipTimelinePoint, type ClipTimelineTransform } from "./chunked-sqlite-keyframe";

import type { ClipExtent, ClipLayer } from "./chunked-sqlite-document-types";
import type { ClipMaterialInfo, ClipMaterialTile } from "./chunked-sqlite-material";

/** CSP가 같다고 보는 차이. */
const TOLERANCE = 1e-8;
/** 줄인 원본의 단계 수와, 그 긴 변의 하한(px). */
const MAX_REDUCTIONS = 8;
const REDUCED_SIDE_MIN = 64;
/** 되풀이하는 그림의 두 변은 이보다 작게 줄이지 않는다. */
const TILE_SIDE_MIN = 4;
/** 이벤트 루프에 양보하는 줄 간격. */
const PACE_ROWS = 16;
/** 면적 평균으로 돌리거나 원근으로 놓을 때 화소 하나를 나누는 수(한 방향). */
const AVERAGE_STEPS = 3;

/** 원본의 귀퉁이가 오는 자리: 왼쪽 위, 오른쪽 위, 왼쪽 아래, 오른쪽 아래. */
export type ClipMaterialCorners = readonly [ClipTimelinePoint, ClipTimelinePoint, ClipTimelinePoint, ClipTimelinePoint];

/** 원본을 레이어 화소 좌표에 놓는 법. */
export interface ClipMaterialLayout {
  /** 원본 화소 좌표의 점을 레이어 화소 좌표로 옮기는 변환. */
  readonly transform: ClipTimelineTransform;
  /** 원근으로 놓였으면 네 귀퉁이의 자리(레이어 화소 좌표). 그때 `transform`은 줄인 원본을 고르는 데만 쓰인다. */
  readonly corners: ClipMaterialCorners | null;
}

/** 직선 알파 RGBA8 그림. */
export interface ClipMaterialPicture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface ClipMaterialPaintJob {
  readonly picture: ClipMaterialPicture;
  readonly layout: ClipMaterialLayout;
  readonly tile: ClipMaterialTile | null;
  readonly qualityCode: number;
  readonly reducesPerspective: boolean;
  /** 그릴 범위(레이어 화소 좌표). 그림이 오지 않는 곳은 투명하게 둔다. */
  readonly area: ClipExtent;
}

const minus = (a: ClipTimelinePoint, b: ClipTimelinePoint): ClipTimelinePoint => ({ x: a.x - b.x, y: a.y - b.y });

/** 레이어의 이미지 소재를 놓는 법. 픽셀이 놓기 전의 원본이 아니면 null이다. 메시와 퍼펫은 변형하지 않은 원본의 자리를 돌려준다. */
export function clipMaterialLayout({ material, transform: keyed, placement }: Pick<ClipLayer, "material" | "transform" | "placement">): ClipMaterialLayout | null {
  if (material === null || material.original === null) return null;
  const { origin, placement: stored } = material.original;
  const onCanvas = stored ?? keyed ?? { center: origin, position: origin, scaleX: 1, scaleY: 1, rotationDegrees: 0 };
  const offset = { x: placement.layerOffsetX, y: placement.layerOffsetY };
  const transform = { ...onCanvas, center: minus(onCanvas.center, origin), position: minus(onCanvas.position, offset) };
  return { transform, corners: perspectiveCorners(material, stored === null ? transform : null) };
}

/** 두 벡터 가운데 긴 것의 방향. 둘 다 길이가 없으면 null이다. */
function direction(a: ClipTimelinePoint, b: ClipTimelinePoint): ClipTimelinePoint | null {
  const longer = Math.hypot(a.x, a.y) < Math.hypot(b.x, b.y) ? b : a;
  const length = Math.hypot(longer.x, longer.y);
  return length ** 2 < TOLERANCE ? null : { x: longer.x / length, y: longer.y / length };
}

/**
 * 원근의 네 귀퉁이. 키프레임이 놓는 자리를 바꾸면(`keyed`) 저장된 귀퉁이를 두 변의 방향으로 나눠 배율의 비만큼 늘이고, 회전의 차만큼 돌려 새 자리로
 * 옮긴다.
 */
function perspectiveCorners({ shape, columns, vertices, position, scaleX, scaleY, rotationDegrees }: ClipMaterialInfo, keyed: ClipTimelineTransform | null): ClipMaterialCorners | null {
  const [leftTop, rightTop, leftBottom, rightBottom] = [vertices[0], vertices[1], vertices[columns], vertices[columns + 1]];
  if (shape !== "perspective" || columns < 2 || leftTop === undefined || rightTop === undefined || leftBottom === undefined || rightBottom === undefined) return null;
  const stored: ClipMaterialCorners = [leftTop, rightTop, leftBottom, rightBottom];
  if (keyed === null) return stored;
  const across = direction(minus(rightTop, leftTop), minus(rightBottom, leftBottom));
  const down = direction(minus(leftBottom, leftTop), minus(rightBottom, rightTop));
  const cross = across === null || down === null ? 0 : across.x * down.y - down.x * across.y;
  const isFlat = across === null || down === null || Math.abs(cross) <= TOLERANCE || Math.abs(scaleX) <= TOLERANCE || Math.abs(scaleY) <= TOLERANCE;
  const turned = { center: { x: 0, y: 0 }, position: keyed.position, scaleX: 1, scaleY: 1, rotationDegrees: isFlat ? 0 : keyed.rotationDegrees - rotationDegrees };
  const move = (corner: ClipTimelinePoint): ClipTimelinePoint => {
    const from = minus(corner, position);
    if (isFlat) return applyClipTimelineTransform(turned, from);
    const a = (((from.x * down.y - from.y * down.x) / cross) * keyed.scaleX) / scaleX;
    const b = (((across.x * from.y - from.x * across.y) / cross) * keyed.scaleY) / scaleY;
    return applyClipTimelineTransform(turned, { x: a * across.x + b * down.x, y: a * across.y + b * down.y });
  };
  return [move(leftTop), move(rightTop), move(leftBottom), move(rightBottom)];
}

/** 회전도 원근도 없이 놓이는지. */
export function isClipMaterialUpright({ transform, corners }: ClipMaterialLayout): boolean {
  return corners === null && Math.abs(transform.rotationDegrees) <= TOLERANCE;
}

/** 원본의 귀퉁이가 레이어에서 오는 자리. */
function placedCorners({ transform, corners }: ClipMaterialLayout, width: number, height: number): ClipMaterialCorners {
  const put = (x: number, y: number): ClipTimelinePoint => applyClipTimelineTransform(transform, { x, y });
  return corners ?? [put(0, 0), put(width, 0), put(0, height), put(width, height)];
}

/** 놓인 그림이 차지하는 칸(되풀이는 빼고, 레이어 화소 좌표). 바로 놓이면 CSP가 반올림한 사각형이다. */
export function clipMaterialBounds(layout: ClipMaterialLayout, width: number, height: number): ClipExtent {
  const corners = placedCorners(layout, width, height);
  if (isClipMaterialUpright(layout)) {
    const [across, down] = [span(corners[0].x, corners[3].x), span(corners[0].y, corners[3].y)];
    return { x: across.start, y: down.start, width: across.size, height: down.size };
  }
  // 섞어 뽑은 가장자리가 반 화소 번진다.
  const [xs, ys] = [corners.map((corner) => corner.x), corners.map((corner) => corner.y)];
  const [left, top] = [Math.floor(Math.min(...xs) - 0.5), Math.floor(Math.min(...ys) - 0.5)];
  return { x: left, y: top, width: Math.ceil(Math.max(...xs) + 0.5) - left, height: Math.ceil(Math.max(...ys) + 0.5) - top };
}

/** 한 방향으로 원본이 놓인 칸. */
interface Span {
  readonly start: number;
  readonly size: number;
  readonly isFlipped: boolean;
}

/** 원본의 처음과 끝이 놓인 자리를 CSP처럼 가장 가까운 정수로(반이면 0에서 먼 쪽으로) 맞춘다. */
function span(from: number, to: number): Span {
  const round = (value: number): number => Math.trunc(value + (value < 0 ? -0.50000001 : 0.50000001));
  const start = round(Math.min(from, to));
  return { start, size: round(Math.max(from, to)) - start, isFlipped: to < from };
}

// ---------------------------------------------------------------------------
// 원본의 화소
// ---------------------------------------------------------------------------

/** 가로·세로를 반으로 줄인다. 색은 알파로 무게를 둔 평균이다. */
function halve({ width, height, data }: ClipMaterialPicture): ClipMaterialPicture {
  const [halfWidth, halfHeight, stride] = [width >> 1, height >> 1, width * 4];
  const half = new Uint8Array(halfWidth * halfHeight * 4);
  for (let y = 0, o = 0; y < halfHeight; y += 1) {
    for (let x = 0, p = y * 2 * stride; x < halfWidth; x += 1, o += 4, p += 8) {
      const [a, b, c, d] = [data[p + 3]!, data[p + 7]!, data[p + stride + 3]!, data[p + stride + 7]!];
      const alpha = a + b + c + d;
      if (alpha === 0) continue;
      for (let k = 0; k < 3; k += 1) half[o + k] = Math.round((a * data[p + k]! + b * data[p + 4 + k]! + c * data[p + stride + k]! + d * data[p + stride + 4 + k]!) / alpha);
      half[o + 3] = (alpha + 2) >> 2;
    }
  }
  return { width: halfWidth, height: halfHeight, data: half };
}

/** 놓는 배율보다 작지 않은 가장 작은 단계로 줄인 원본. */
function reduced({ picture, layout, tile, reducesPerspective }: ClipMaterialPaintJob): ClipMaterialPicture {
  if (layout.corners !== null && (tile !== null || !reducesPerspective)) return picture;
  const scale = Math.max(Math.abs(layout.transform.scaleX), Math.abs(layout.transform.scaleY));
  let level = picture;
  for (let step = 1; step <= MAX_REDUCTIONS && scale <= 2 ** -step; step += 1) {
    const [width, height] = [level.width >> 1, level.height >> 1];
    if (Math.max(width, height) < REDUCED_SIDE_MIN || Math.min(width, height) < (tile === null ? 1 : TILE_SIDE_MIN)) break;
    level = halve(level);
  }
  return level;
}

/** 원본을 벗어난 화소 번호를 되풀이해 안으로 돌린다. 되풀이하지 않으면 -1(투명)이다. */
type Wrap = (index: number) => number;

function wrapping(size: number, repeats: boolean, folds: boolean, isFlipped: boolean): Wrap {
  return (index) => {
    const turn = Math.floor(index / size);
    if (turn !== 0 && !repeats) return -1;
    const inside = index - turn * size;
    return isFlipped !== (folds && (turn & 1) !== 0) ? size - 1 - inside : inside;
  };
}

function wraps(tile: ClipMaterialTile | null, { width, height }: ClipMaterialPicture): readonly [across: Wrap, down: Wrap] {
  const folds = tile?.fold === true;
  return [wrapping(width, tile?.across === true, folds, tile?.flip === "horizontal"), wrapping(height, tile?.down === true, folds, tile?.flip === "vertical")];
}

// ---------------------------------------------------------------------------
// 뽑는 법
// ---------------------------------------------------------------------------

type Kernel = "nearest" | "bilinear" | "bicubic" | "average";

const UPRIGHT_KERNELS: readonly (Kernel | undefined)[] = [undefined, "nearest", undefined, "bilinear", "bicubic", "average"];
const TURNED_KERNELS: readonly Kernel[] = ["bilinear", "nearest", "bicubic", "bilinear", "bicubic", "average"];

/** 배율이 1이면 원본의 화소를 그대로 옮긴다. */
const keepsSize = ({ scaleX, scaleY }: ClipTimelineTransform): boolean => Math.abs(Math.abs(scaleX) - 1) <= TOLERANCE && Math.abs(Math.abs(scaleY) - 1) <= TOLERANCE;

/** 바로 놓을 때 뽑는 법. 품질이 자동이면 원본과 결과의 크기 비로 정한다. */
function uprightKernel(qualityCode: number, ratio: number, isPlain: boolean): Kernel {
  const chosen = UPRIGHT_KERNELS[qualityCode];
  if (chosen !== undefined) return chosen;
  if (!isPlain || (ratio >= 0.5 && ratio <= 2)) return "bilinear";
  return ratio < 0.5 ? "nearest" : "average";
}

/** 돌리거나 원근으로 놓을 때 뽑는 법. */
const turnedKernel = (qualityCode: number): Kernel => TURNED_KERNELS[qualityCode] ?? "nearest";

/** 원래 크기로 90도씩만 돌린 그림은 화소를 그대로 옮긴다. */
function copiesPixels({ transform, corners }: ClipMaterialLayout): boolean {
  return corners === null && keepsSize(transform) && Math.abs(Math.sin((transform.rotationDegrees * Math.PI) / 90)) <= TOLERANCE;
}

/** 되풀이하지 않는 원본을 CSP가 섞지 않고 키워 화소가 네모나게 보이는지. */
export function isClipMaterialPixelated(layout: ClipMaterialLayout, qualityCode: number): boolean {
  if (copiesPixels(layout)) return false;
  const { scaleX, scaleY } = layout.transform;
  const kernel = isClipMaterialUpright(layout) ? uprightKernel(qualityCode, (1 / Math.abs(scaleX) + 1 / Math.abs(scaleY)) / 2, scaleX > 0 && scaleY > 0) : turnedKernel(qualityCode);
  return kernel === "nearest";
}

/** 연속 좌표 `at`에서 섞을 첫 화소의 번호를 돌려주고 무게를 `weights`에 적는다. 화소 i의 가운데는 i + 0.5다. */
function tapsAt(kernel: "bilinear" | "bicubic", at: number, weights: Float32Array | Float64Array, from: number): number {
  const first = Math.floor(at - 0.5);
  const share = at - 0.5 - first;
  if (kernel === "bilinear") {
    weights[from] = 1 - share;
    weights[from + 1] = share;
    return first;
  }
  // 계수가 -1인 3차 회선 핵.
  const near = (t: number): number => (t - 2) * t * t + 1;
  const far = (t: number): number => ((5 - t) * t - 8) * t + 4;
  weights[from] = far(1 + share);
  weights[from + 1] = near(share);
  weights[from + 2] = near(1 - share);
  weights[from + 3] = far(2 - share);
  return first - 1;
}

/** 결과의 칸마다 섞을 원본의 화소와 무게. */
interface Taps {
  readonly count: number;
  readonly indexes: Int32Array;
  readonly weights: Float32Array;
}

/** `first`부터 `length`칸이 뽑을 화소. `size`는 원본의 화소 수다. */
function taps(kernel: Kernel, { start, size: placed, isFlipped }: Span, first: number, length: number, size: number, repeats: boolean, wrap: Wrap): Taps {
  const ratio = size / placed;
  const count = kernel === "nearest" ? 1 : kernel === "bilinear" ? 2 : kernel === "bicubic" ? 4 : Math.ceil(ratio) + 1;
  const indexes = new Int32Array(length * count).fill(-1);
  const weights = new Float32Array(length * count);
  for (let cell = 0, o = 0; cell < length; cell += 1, o += count) {
    const at = first + cell - start;
    if (!repeats && (at < 0 || at >= placed)) continue;
    const source = (offset: number): number => (isFlipped ? size - (at + offset) * ratio : (at + offset) * ratio);
    if (kernel === "average") {
      const [low, high] = isFlipped ? [source(1), source(0)] : [source(0), source(1)];
      for (let k = 0, index = Math.floor(low); k < count && index < high; k += 1, index += 1) {
        indexes[o + k] = wrap(index);
        weights[o + k] = (Math.min(high, index + 1) - Math.max(low, index)) / ratio;
      }
      continue;
    }
    if (kernel === "nearest") {
      indexes[o] = wrap(Math.floor(source(0.5)));
      weights[o] = 1;
      continue;
    }
    const index = tapsAt(kernel, source(0.5), weights, o);
    for (let k = 0; k < count; k += 1) indexes[o + k] = wrap(index + k);
  }
  return { count, indexes, weights };
}

const byte = (value: number): number => (value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value));

// ---------------------------------------------------------------------------
// 그리기
// ---------------------------------------------------------------------------

/** 이미지 소재를 놓아 `area`의 칸을 채운 직선 알파 RGBA8을 만든다. `pace`는 몇 줄마다 부른다(양보하거나 중단할 수 있다). */
export async function paintClipMaterial(job: ClipMaterialPaintJob, pace: () => Promise<void>): Promise<Uint8Array> {
  const source = reduced(job);
  const data = new Uint8Array(job.area.width * job.area.height * 4);
  if (source.width <= 0 || source.height <= 0 || data.length === 0) return data;
  await (isClipMaterialUpright(job.layout) ? paintUpright(job, source, data, pace) : paintTurned(job, source, data, pace));
  return data;
}

/** 이미 채운 앞쪽 `filled`바이트를 되풀이해 `length`바이트까지 채운다. */
function repeatForward(data: Uint8Array, start: number, filled: number, length: number): void {
  for (let done = filled; done < length; done *= 2) data.copyWithin(start + done, start, start + Math.min(done, length - done));
}

/** 바로 놓은 그림. 가로와 세로를 따로 뽑고, 되풀이하는 방향으로는 한 번 되풀이할 만큼만 계산한다. */
async function paintUpright({ picture, layout, tile, qualityCode, area }: ClipMaterialPaintJob, source: ClipMaterialPicture, data: Uint8Array, pace: () => Promise<void>): Promise<void> {
  const [from, , , to] = placedCorners(layout, picture.width, picture.height);
  const [across, down] = [span(from.x, to.x), span(from.y, to.y)];
  if (across.size <= 0 || down.size <= 0) return;
  const isPlain = tile === null && !across.isFlipped && !down.isFlipped;
  const kernel = copiesPixels(layout) ? "nearest" : uprightKernel(qualityCode, (source.width / across.size + source.height / down.size) / 2, isPlain);
  const [wrapAcross, wrapDown] = wraps(tile, source);
  const lap = tile?.fold === true ? 2 : 1;
  const width = tile?.across === true ? Math.min(area.width, across.size * lap) : area.width;
  const height = tile?.down === true ? Math.min(area.height, down.size * lap) : area.height;
  const columns = taps(kernel, across, area.x, width, source.width, tile?.across === true, wrapAcross);
  const rows = taps(kernel, down, area.y, height, source.height, tile?.down === true, wrapDown);

  const rowBytes = area.width * 4;
  const paintRow = kernel === "nearest" ? copiedRow(source, columns, rows, width) : mixedRow(source, columns, rows, width);
  for (let y = 0; y < height; y += 1) {
    if (y % PACE_ROWS === 0) await pace();
    paintRow(y, data, y * rowBytes);
    repeatForward(data, y * rowBytes, width * 4, rowBytes);
  }
  await pace();
  repeatForward(data, 0, height * rowBytes, data.length);
}

type PaintRow = (y: number, data: Uint8Array, start: number) => void;

function copiedRow({ width: stride, data: source }: ClipMaterialPicture, columns: Taps, rows: Taps, width: number): PaintRow {
  return (y, data, start) => {
    const row = rows.indexes[y]!;
    if (row < 0) return;
    for (let x = 0, o = start; x < width; x += 1, o += 4) {
      const column = columns.indexes[x]!;
      if (column < 0) continue;
      const p = (row * stride + column) * 4;
      data[o] = source[p]!;
      data[o + 1] = source[p + 1]!;
      data[o + 2] = source[p + 2]!;
      data[o + 3] = source[p + 3]!;
    }
  };
}

/** 원본의 줄마다 가로로 섞은 것(알파를 곱한 값)을 만들어 두고, 그 줄들을 세로로 섞는다. */
function mixedRow({ width: stride, data: source }: ClipMaterialPicture, columns: Taps, rows: Taps, width: number): PaintRow {
  const lines = new Map<number, Float32Array>();
  const line = (row: number): Float32Array => {
    const kept = lines.get(row);
    if (kept !== undefined) return kept;
    const mixed = new Float32Array(width * 4);
    for (let x = 0, o = 0; x < width; x += 1, o += 4) {
      for (let k = x * columns.count, end = k + columns.count; k < end; k += 1) {
        const column = columns.indexes[k]!;
        if (column < 0) continue;
        const p = (row * stride + column) * 4;
        const share = columns.weights[k]! * source[p + 3]!;
        mixed[o] += share * source[p]!;
        mixed[o + 1] += share * source[p + 1]!;
        mixed[o + 2] += share * source[p + 2]!;
        mixed[o + 3] += share;
      }
    }
    lines.set(row, mixed);
    return mixed;
  };
  return (y, data, start) => {
    const used = Array.from({ length: rows.count }, (_, k) => ({ row: rows.indexes[y * rows.count + k]!, weight: rows.weights[y * rows.count + k]! })).filter(({ row, weight }) => row >= 0 && weight !== 0);
    for (const row of lines.keys()) if (!used.some((tap) => tap.row === row)) lines.delete(row);
    const mixes = used.map(({ row, weight }) => ({ mixed: line(row), weight }));
    for (let x = 0; x < width; x += 1) {
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      for (const { mixed, weight } of mixes) {
        red += weight * mixed[x * 4]!;
        green += weight * mixed[x * 4 + 1]!;
        blue += weight * mixed[x * 4 + 2]!;
        alpha += weight * mixed[x * 4 + 3]!;
      }
      putMixed(data, start + x * 4, red, green, blue, alpha);
    }
  };
}

/** 알파를 곱해 섞은 값을 직선 알파의 화소로 적는다. */
function putMixed(data: Uint8Array, at: number, red: number, green: number, blue: number, alpha: number): void {
  const opacity = byte(alpha);
  if (opacity === 0) return;
  data[at] = byte(red / alpha);
  data[at + 1] = byte(green / alpha);
  data[at + 2] = byte(blue / alpha);
  data[at + 3] = opacity;
}

/** 레이어 화소 좌표를 원본의 단위 좌표(귀퉁이가 0과 1)로 되돌리는 사영 변환의 행 우선 계수 아홉. 되돌릴 수 없으면 null이다. */
function backToSource([leftTop, rightTop, leftBottom, rightBottom]: ClipMaterialCorners): readonly number[] | null {
  const [p, q, s] = [minus(rightTop, rightBottom), minus(leftBottom, rightBottom), { x: leftTop.x - rightTop.x + rightBottom.x - leftBottom.x, y: leftTop.y - rightTop.y + rightBottom.y - leftBottom.y }];
  const cross = p.x * q.y - q.x * p.y;
  const g = (s.x * q.y - q.x * s.y) / cross;
  const h = (p.x * s.y - s.x * p.y) / cross;
  const [a, b, c] = [rightTop.x * (1 + g) - leftTop.x, leftBottom.x * (1 + h) - leftTop.x, leftTop.x];
  const [d, e, f] = [rightTop.y * (1 + g) - leftTop.y, leftBottom.y * (1 + h) - leftTop.y, leftTop.y];
  // 역행렬은 배수만 달라도 같은 변환이라 여인수만 쓴다. 부호는 원본 가운데의 분모가 양수가 되게 맞춘다.
  const inverse = [e - f * h, c * h - b, b * f - c * e, f * g - d, a - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  const determinant = a * inverse[0]! + b * inverse[3]! + c * inverse[6]!;
  const sign = Math.sign(determinant * (1 + (g + h) / 2));
  return Number.isFinite(determinant) && sign !== 0 ? inverse.map((value) => value * sign) : null;
}

/** 돌리거나 원근으로 놓은 그림. 칸마다 원본의 자리를 되짚어 뽑는다. */
async function paintTurned({ picture, layout, tile, qualityCode, area }: ClipMaterialPaintJob, source: ClipMaterialPicture, data: Uint8Array, pace: () => Promise<void>): Promise<void> {
  const back = backToSource(placedCorners(layout, picture.width, picture.height));
  if (back === null) return;
  const [m0, m1, m2, m3, m4, m5, m6, m7, m8] = back as readonly [number, number, number, number, number, number, number, number, number];
  const kernel = copiesPixels(layout) ? "nearest" : turnedKernel(qualityCode);
  const { width, height, data: pixels } = source;
  const [wrapAcross, wrapDown] = wraps(tile, source);
  const [weightsAcross, weightsDown] = [new Float64Array(4), new Float64Array(4)];
  const reach = kernel === "bicubic" ? 2 : 1;
  const steps = kernel === "average" ? AVERAGE_STEPS : 1;
  const count = kernel === "bilinear" ? 2 : kernel === "bicubic" ? 4 : 1;
  for (let y = 0, o = 0; y < area.height; y += 1) {
    if (y % PACE_ROWS === 0) await pace();
    for (let x = 0; x < area.width; x += 1, o += 4) {
      let red = 0;
      let green = 0;
      let blue = 0;
      let alpha = 0;
      for (let step = 0; step < steps * steps; step += 1) {
        const X = area.x + x + ((step % steps) + 0.5) / steps;
        const Y = area.y + y + (Math.floor(step / steps) + 0.5) / steps;
        const depth = m6 * X + m7 * Y + m8;
        if (depth <= 0) continue;
        const u = ((m0 * X + m1 * Y + m2) / depth) * width;
        const v = ((m3 * X + m4 * Y + m5) / depth) * height;
        if (tile === null && (u <= -reach || v <= -reach || u >= width + reach || v >= height + reach)) continue;
        const column = count === 1 ? Math.floor(u) : tapsAt(kernel === "bicubic" ? "bicubic" : "bilinear", u, weightsAcross, 0);
        const row = count === 1 ? Math.floor(v) : tapsAt(kernel === "bicubic" ? "bicubic" : "bilinear", v, weightsDown, 0);
        for (let j = 0; j < count; j += 1) {
          const sourceRow = wrapDown(row + j);
          if (sourceRow < 0) continue;
          for (let i = 0; i < count; i += 1) {
            const sourceColumn = wrapAcross(column + i);
            if (sourceColumn < 0) continue;
            const p = (sourceRow * width + sourceColumn) * 4;
            const share = count === 1 ? pixels[p + 3]! / (steps * steps) : weightsAcross[i]! * weightsDown[j]! * pixels[p + 3]!;
            red += share * pixels[p]!;
            green += share * pixels[p + 1]!;
            blue += share * pixels[p + 2]!;
            alpha += share;
          }
        }
      }
      putMixed(data, o, red, green, blue, alpha);
    }
  }
}
