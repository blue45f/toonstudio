/**
 * @file chunked-sqlite-line-paint.ts
 * @description 레이어 효과 '선 추출'을 CLIP STUDIO PAINT 5.1.5(macOS)가 거는 식대로 그림에 건다(35차 개정, 설계 문서 3.24절).
 *
 * 선 추출을 켜면 CSP는 레이어의 그림 대신 선 그림을 얹는다. 그림이 있던 곳은 흰 바탕이 되고, 그 위에 찾은 선과 아주 진한 곳을 검게 그린다. 바탕은 그림의
 * 불투명도를 따른다. 색이 없고 덮은 정도만 있는 그림에서는 바탕 없이 선만 남는다. 레이어 컬러와 표현색 미리보기, 불투명도와 합성 모드는 선 그림에 걸린다.
 *
 * 선을 찾는 법은 둘이다. 하나는 방향마다 3×3 화소의 진한 정도를 견줘, 문턱보다 크게 진해지는 곳을 그 차이만큼 진하게 칠한다. 다른 하나는 캐니이고
 * (`chunked-sqlite-line-canny.ts`), 선이 굵기 1px의 검정이나 투명뿐이다.
 *
 * 식은 R1에서 읽었다. R0에는 선 추출을 켠 레이어가 없고, 흰 바탕과 검은 선은 CSP의 화면을 담은 공개 자료로 확인했다. 디컴파일한 코드는 옮기지 않았다.
 */
import { clipBrightness } from "./chunked-sqlite-layer-color";
import { findClipCannyLines, type ClipCannySearch } from "./chunked-sqlite-line-canny";
import { clipDarkness, clipPosterizeTable } from "./chunked-sqlite-posterize";

import type { ClipLayer } from "./chunked-sqlite-document-types";
import type { ClipPicture } from "./chunked-sqlite-picture";

/** 방향마다 진한 정도의 차이를 보는 법. */
export interface ClipStepSearch {
  readonly kind: "steps";
  /** 차이가 이보다 큰 곳만 선이다. */
  readonly threshold: number;
  /** 아래, 위, 오른쪽, 왼쪽이 더 진한 곳을 찾는지. */
  readonly directions: readonly [down: boolean, up: boolean, right: boolean, left: boolean];
}

/** 레이어에 걸 선 추출. */
export interface ClipLineExtraction {
  /** 선을 찾기 전에 거는 표: 어두운 정도(0~255)를 농도(0~255)로 바꾼다. 포스터화하지 않으면 null이다. */
  readonly posterize: Uint8Array | null;
  /** 이만큼 진한 곳부터 검게 칠한다(1~255). 칠하지 않으면 null이다. */
  readonly blackFrom: number | null;
  /** 선을 늘리는 단계 수. 음수면 줄인다. */
  readonly widen: number;
  readonly search: ClipStepSearch | ClipCannySearch;
}

export interface ClipLineSite {
  /** 색이 없고 덮은 정도만 있는 그림이면 그 색의 밝기(검정 0, 흰색 255). 색이 있으면 null이다. */
  readonly coverage: 0 | 255 | null;
  /** 흰 바탕 없이 선만 그리는지. 톤과 함께 거는 선은 톤에 곱해지므로 바탕이 보이지 않는다. */
  readonly isBare: boolean;
  /** 그림이 원래 크기에서 반으로 줄인 횟수. 줄인 그림에서는 선이 그만큼 옅고 덜 늘어난다. */
  readonly halvings: number;
}

/** 이보다 많이 늘리거나 줄이지 않는다. CSP의 화면에서 고를 수 있는 값보다 넉넉하다. */
const MAX_WIDEN = 32;
/** 선을 늘리거나 줄일 때 옮겨 겹치는 차례. */
const SHIFTS = [[1, 0], [0, 1], [-1, 0], [0, -1], [-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;

/** 캐니의 문턱(0~10)을 비율로. 수가 아니면 0이다. */
const share = (value: number): number => (value > 0 ? Math.min(1, value / 10) : 0);

/** 레이어에 걸 선 추출. 꺼져 있거나 설정을 읽지 못했으면 null이다. */
export function clipLayerLine({ effects }: Pick<ClipLayer, "effects">): ClipLineExtraction | null {
  const line = effects?.line;
  if (line?.enabled !== true) return null;
  return {
    posterize: clipPosterizeTable(line.posterize),
    blackFrom: line.black.enabled ? Math.max(1, line.black.threshold) : null,
    widen: Math.min(MAX_WIDEN, Math.max(-MAX_WIDEN, line.widthTune)),
    search: line.algorithm === 0
      ? { kind: "steps", threshold: line.threshold, directions: line.directions }
      : { kind: "canny", high: share(line.canny.high), low: share(line.canny.low) },
  };
}

/** 알파 `under` 위에 `over`를 겹친 알파. */
const lay = (under: number, over: number): number => under + Math.floor(((255 - under) * over + 127) / 255);

/** 화소마다 진한 정도(0~255). 투명한 만큼 옅다. */
function densityPlane({ data }: ClipPicture, { posterize, search }: ClipLineExtraction, coverage: ClipLineSite["coverage"]): Uint8Array {
  const plane = new Uint8Array(data.length / 4);
  for (let index = 0, at = 0; index < plane.length; index += 1, at += 4) {
    const stored = data[at + 3]!;
    if (stored === 0) continue;
    const alpha = posterize === null ? stored : posterize[stored]!;
    if (coverage !== null) {
      plane[index] = alpha;
      continue;
    }
    const r = data[at]!;
    const g = data[at + 1]!;
    const b = data[at + 2]!;
    const dark = clipDarkness(r, g, b);
    const depth = posterize === null ? dark : posterize[dark]!;
    if (search.kind === "steps") {
      plane[index] = Math.trunc((alpha * depth) / 255);
      continue;
    }
    // 캐니에 줄 때는 32비트로 펼쳐 곱한 값의 위 8비트를 쓴다.
    const bright = posterize === null ? clipBrightness(r, g, b) : 255 - depth;
    plane[index] = Math.floor(((1 - bright / 255) * alpha * 0x0101_0101 + 0.5) / 0x100_0000);
  }
  return plane;
}

/** 방향마다 이웃과 견줘 찾은 선. 여러 방향에서 찾은 곳은 겹쳐서 더 진하다. */
async function findSteps(density: Uint8Array, { width, height }: ClipPicture, { threshold, directions: [down, up, right, left] }: ClipStepSearch, halvings: number, pace: () => Promise<void>): Promise<Uint8Array> {
  const lines = new Uint8Array(density.length);
  const strength = 2 ** -halvings;
  const deeper = (found: number, step: number): number => {
    const depth = Math.min(255, step);
    return depth > threshold ? Math.max(found, Math.trunc(depth * strength)) : found;
  };
  for (let y = 0; y < height; y += 1) {
    if (y % PACED_ROWS === 0) await pace();
    const row = y * width;
    const above = y === 0 ? row : row - width;
    const below = y === height - 1 ? row : row + width;
    for (let x = 0; x < width; x += 1) {
      const before = x === 0 ? x : x - 1;
      const after = x === width - 1 ? x : x + 1;
      const leftTop = density[above + before]!;
      const rightTop = density[above + after]!;
      const leftBottom = density[below + before]!;
      const rightBottom = density[below + after]!;
      const top = density[above + x]!;
      const bottom = density[below + x]!;
      const leftSide = density[row + before]!;
      const rightSide = density[row + after]!;
      const center = density[row + x]!;
      const downward = leftBottom + bottom + rightBottom - leftTop - top - rightTop;
      const rightward = rightTop + rightSide + rightBottom - leftTop - leftSide - leftBottom;
      // 양옆이나 위아래보다 진한 만큼 더한다. 가는 선은 이것으로 찾는다.
      const alongRow = 2 * center - leftSide - rightSide;
      const alongColumn = 2 * center - top - bottom;
      let found = 0;
      let laid = 0;
      if (down) laid = lay(laid, (found = deeper(found, downward + alongRow)));
      if (up) laid = lay(laid, (found = deeper(found, alongRow - downward)));
      if (right) laid = lay(laid, (found = deeper(found, rightward + alongColumn)));
      if (left) laid = lay(laid, deeper(found, alongColumn - rightward));
      lines[row + x] = laid;
    }
  }
  return lines;
}

/** `from`만큼 진한 곳부터 검게 채운다. */
function fillDeep(lines: Uint8Array, density: Uint8Array, from: number): void {
  for (let index = 0; index < lines.length; index += 1) if (density[index]! >= from) lines[index] = 255;
}

/** 선을 이웃 화소로 하나씩 옮겨 겹쳐 늘리거나, 옮긴 만큼 지워 줄인다. */
async function tuneWidth(lines: Uint8Array, { width, height }: ClipPicture, widen: number, halvings: number, pace: () => Promise<void>): Promise<void> {
  const original = lines.slice();
  let rest = Math.abs(widen) * 2 ** -halvings;
  for (let step = 0; rest > 0; step += 1, rest -= 1) {
    const strength = Math.trunc(Math.min(1, rest) * 256);
    const [dx, dy] = SHIFTS[step % SHIFTS.length]!;
    await pace();
    for (let y = Math.max(0, dy); y < Math.min(height, height + dy); y += 1) {
      for (let x = Math.max(0, dx); x < Math.min(width, width + dx); x += 1) {
        const over = (original[(y - dy) * width + x - dx]! * strength) >> 8;
        if (over === 0) continue;
        const at = y * width + x;
        lines[at] = widen > 0 ? lay(lines[at]!, over) : Math.floor(((255 - over) * lines[at]! + 127) / 255);
      }
    }
  }
}

/** 찾은 선을 바탕에 얹은 그림. 바탕의 불투명도는 `body`를 따른다. */
function drawLines(lines: Uint8Array, { data: body }: ClipPicture, posterize: Uint8Array | null, coverage: ClipLineSite["coverage"], isBare: boolean): Uint8Array {
  const painted = new Uint8Array(body.length);
  for (let index = 0, at = 0; index < lines.length; index += 1, at += 4) {
    const drawn = lines[index]!;
    let level = 0;
    let alpha = drawn;
    if (coverage !== null) level = coverage;
    else {
      const stored = body[at + 3]!;
      alpha = posterize === null ? stored : posterize[stored]!;
      if (isBare) alpha = Math.round((alpha * drawn) / 255);
      else level = 255 - drawn;
    }
    if (alpha === 0) continue;
    painted[at] = level;
    painted[at + 1] = level;
    painted[at + 2] = level;
    painted[at + 3] = alpha;
  }
  return painted;
}

/** 그림에서 찾은 선으로 새 그림을 그린다(RGBA8, 직선 알파, 받은 그림과 같은 크기). */
export async function paintClipLine(picture: ClipPicture, line: ClipLineExtraction, { coverage, isBare, halvings }: ClipLineSite, pace: () => Promise<void>): Promise<Uint8Array> {
  const { posterize, blackFrom, widen, search } = line;
  const density = densityPlane(picture, line, coverage);
  const lines = search.kind === "steps" ? await findSteps(density, picture, search, halvings, pace) : await findClipCannyLines(density, picture, search, pace);
  if (blackFrom !== null) fillDeep(lines, density, blackFrom);
  if (widen !== 0) await tuneWidth(lines, picture, widen, halvings, pace);
  return drawLines(lines, picture, posterize, coverage, isBare);
}

/** 0에서 먼 쪽으로 반올림한다. */
const roundAway = (value: number): number => Math.trunc(value + (value < 0 ? -0.5 : 0.5));

/**
 * 놓은 그림의 네 변을 따라 선 그림을 지운다. 이미지 소재의 가장자리가 선으로 남지 않게 한다. `corners`는 변을 따라 도는 차례의 네 귀퉁이이고, 그림의 왼쪽
 * 위에서 잰 원래 크기의 자리다.
 */
export function clearClipLineFrame({ width, height, data }: ClipPicture, corners: readonly { readonly x: number; readonly y: number }[], halvings: number): void {
  const scale = 2 ** -halvings;
  // 점마다 왼쪽 위로 `reach`px, 오른쪽 아래로 2px까지 지운다.
  const reach = halvings === 0 ? 3 : 2;
  const points = corners.map(({ x, y }) => [roundAway(x * scale), roundAway(y * scale)] as const);
  points.forEach(([fromX, fromY], index) => {
    const [toX, toY] = points[(index + 1) % points.length]!;
    const [across, down] = [Math.abs(toX - fromX), Math.abs(toY - fromY)];
    const steps = Math.max(across, down);
    for (let step = 0; step <= steps; step += 1) {
      const [x, y] = steps === 0 ? [fromX, fromY] : [Math.round(fromX + ((toX - fromX) * step) / steps), Math.round(fromY + ((toY - fromY) * step) / steps)];
      for (let row = Math.max(0, y - reach); row <= Math.min(height - 1, y + 2); row += 1) {
        for (let column = Math.max(0, x - reach); column <= Math.min(width - 1, x + 2); column += 1) data[(row * width + column) * 4 + 3] = 0;
      }
    }
  });
}
