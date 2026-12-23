/**
 * `.clip` 레이어가 캔버스를 덮는 정도를 담는 성긴 그림.
 *
 * 폴더의 마스크와 클리핑은 여러 레이어를 합친 모양으로 다른 레이어를 가린다. 그 모양을 원본 크기로 만들면 큰 원고에서 메모리가 모자라므로, 캔버스를
 * 정사각형 칸으로 나누고 칸마다 0(덮지 않음)~255(모두 덮음) 하나를 적는다. 칸은 페이지 화소의 절반보다 크지 않아, 페이지에 그릴 때 가장자리가
 * 뭉개지지 않는다.
 */
import type { ClipExtent } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipTimelinePoint } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import type { ClipInk } from "./clip-ink";

/** 캔버스를 나눈 칸. */
export interface ClipPlaneGrid {
  /** 칸 한 변의 길이(캔버스 px). */
  readonly step: number;
  /** 가로와 세로의 칸 수. */
  readonly width: number;
  readonly height: number;
  /** 페이지 1px에 드는 칸 수. */
  readonly density: number;
}

/** 칸마다 적은 값(0~255, 가로 우선). */
export type ClipPlane = Uint8Array;

/** 레이어를 가리는 모양. 레이어 자신의 마스크까지 들어 있다. */
export interface ClipCover {
  readonly grid: ClipPlaneGrid;
  readonly plane: ClipPlane;
}

/** 바이트로 적힌 그림. */
export interface ClipPlaneImage {
  readonly extent: ClipExtent;
  readonly data: Uint8Array;
  /** 화소 하나의 바이트 수. */
  readonly stride: number;
  /** 화소 안에서 값이 있는 바이트의 자리. */
  readonly channel: number;
  /** 그림이 덮지 않는 곳의 값. */
  readonly outside: number;
}

/** 페이지 1px을 나누는 칸 수의 최소. */
const MIN_DENSITY = 2;
/** 칸의 최대 수. 세로로 긴 원고처럼 줄이지 않고 가져오는 캔버스에서도 그림 하나가 이보다 커지지 않는다. */
const MAX_CELLS = 16_777_216;
/** 도형을 칠할 때 칸 하나를 세로로 나누는 수. */
const SUB_ROWS = 4;
/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;

export function clipPlaneGrid(canvas: { readonly width: number; readonly height: number }, scale: number): ClipPlaneGrid {
  const step = Math.max(1, Math.floor(1 / (scale * MIN_DENSITY)), Math.ceil(Math.sqrt((canvas.width * canvas.height) / MAX_CELLS)));
  return { step, width: Math.max(1, Math.ceil(canvas.width / step)), height: Math.max(1, Math.ceil(canvas.height / step)), density: 1 / (scale * step) };
}

/** 캔버스에 그대로 놓인 그림을 칸으로 줄인다. 칸마다 든 화소를 평균한다. */
async function averageImage({ step, width, height }: ClipPlaneGrid, { extent, data, stride, channel, outside }: ClipPlaneImage, pace: () => Promise<void>): Promise<ClipPlane> {
  const plane = new Uint8Array(width * height);
  const sums = new Uint32Array(width);
  const pixels = step * step;
  for (let row = 0; row < height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    sums.fill(0);
    for (let line = 0; line < step; line += 1) {
      const y = row * step + line - extent.y;
      if (y < 0 || y >= extent.height) {
        for (let cell = 0; cell < width; cell += 1) sums[cell]! += outside * step;
        continue;
      }
      let x = -extent.x;
      let at = (y * extent.width + x) * stride + channel;
      for (let cell = 0; cell < width; cell += 1) {
        let sum = 0;
        for (let end = x + step; x < end; x += 1, at += stride) sum += x >= 0 && x < extent.width ? data[at]! : outside;
        sums[cell]! += sum;
      }
    }
    for (let cell = 0; cell < width; cell += 1) plane[row * width + cell] = Math.round(sums[cell]! / pixels);
  }
  return plane;
}

/**
 * 그림을 칸에 옮긴다. `toImage`는 캔버스의 점에 그려진 그림의 점을 준다(식은 곧은 변환이어야 한다). null이면 그림이 캔버스에 그대로 놓여 있다.
 */
export async function clipImagePlane(grid: ClipPlaneGrid, image: ClipPlaneImage, toImage: ((point: ClipTimelinePoint) => ClipTimelinePoint) | null, pace: () => Promise<void>): Promise<ClipPlane> {
  if (toImage === null) return averageImage(grid, image, pace);
  const { step, width, height } = grid;
  const { extent, data, stride, channel, outside } = image;
  const plane = new Uint8Array(width * height).fill(outside);
  const at = (column: number, row: number): ClipTimelinePoint => {
    const point = toImage({ x: (column + 0.5) * step, y: (row + 0.5) * step });
    return { x: point.x - extent.x, y: point.y - extent.y };
  };
  const origin = at(0, 0);
  const across = at(width, 0);
  const down = at(0, height);
  for (let row = 0; row < height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    const rowX = origin.x + ((down.x - origin.x) * row) / height;
    const rowY = origin.y + ((down.y - origin.y) * row) / height;
    for (let cell = 0; cell < width; cell += 1) {
      const x = Math.floor(rowX + ((across.x - origin.x) * cell) / width);
      const y = Math.floor(rowY + ((across.y - origin.y) * cell) / width);
      // 유한하지 않은 자리(배율 0)도 여기서 걸러진다.
      if (x >= 0 && x < extent.width && y >= 0 && y < extent.height) plane[row * width + cell] = data[(y * extent.width + x) * stride + channel]!;
    }
  }
  return plane;
}

/** 두 그림이 모두 덮는 정도. null은 모든 곳을 덮는 그림이다. */
export function multiplyClipPlanes(first: ClipPlane, second: ClipPlane | null): ClipPlane;
export function multiplyClipPlanes(first: ClipPlane | null, second: ClipPlane | null): ClipPlane | null;
export function multiplyClipPlanes(first: ClipPlane | null, second: ClipPlane | null): ClipPlane | null {
  if (first === null || second === null) return first ?? second;
  return first.map((value, index) => Math.round((value * second[index]!) / 255));
}

/** 모든 칸을 같은 비율로 줄인다. */
export function fadeClipPlane(plane: ClipPlane, opacity: number): ClipPlane {
  return opacity >= 1 ? plane : plane.map((value) => Math.round(value * opacity));
}

/** `plane` 위에 다른 그림을 `opacity`만큼 겹친다. */
export function layClipPlane(plane: ClipPlane, added: ClipPlane, opacity: number): void {
  for (let index = 0; index < plane.length; index += 1) {
    const under = plane[index]!;
    const over = added[index]!;
    if (over > 0 && under < 255) plane[index] = Math.round(under + ((255 - under) * over * opacity) / 255);
  }
}

/** 폭 있는 선(페이지 px)을 칠한다. 칸보다 가는 선은 덮는 넓이만큼 연하다. */
export function paintClipInk(plane: ClipPlane, { width, height, density }: ClipPlaneGrid, ink: ClipInk, opacity: number): void {
  const last = ink.x.length - 1;
  for (let segment = 0; segment < Math.max(1, last) && last >= 0; segment += 1) {
    const next = Math.min(last, segment + 1);
    const x = ink.x[segment]! * density;
    const y = ink.y[segment]! * density;
    const radius = ink.radius[segment]! * density;
    const dx = ink.x[next]! * density - x;
    const dy = ink.y[next]! * density - y;
    const growth = ink.radius[next]! * density - radius;
    const square = dx * dx + dy * dy;
    const reach = Math.max(radius, radius + growth) + 1;
    const lowest = Math.min(height, Math.ceil(Math.max(y, y + dy) + reach));
    for (let row = Math.max(0, Math.floor(Math.min(y, y + dy) - reach)); row < lowest; row += 1) {
      const middle = row + 0.5;
      // 이 줄에 닿는 토막만 훑는다. 비스듬한 긴 선의 네모 전체를 훑지 않기 위해서다.
      const near = (side: number): number => (dy === 0 ? (side < 0 ? 0 : 1) : Math.min(1, Math.max(0, (middle + side * Math.sign(dy) * reach - y) / dy)));
      const from = x + dx * near(-1);
      const to = x + dx * near(1);
      const end = Math.min(width, Math.ceil(Math.max(from, to) + reach));
      for (let cell = Math.max(0, Math.floor(Math.min(from, to) - reach)); cell < end; cell += 1) {
        const share = square > 0 ? Math.min(1, Math.max(0, ((cell + 0.5 - x) * dx + (middle - y) * dy) / square)) : 0;
        const own = radius + growth * share;
        const inside = Math.min(1, 2 * own, own + 0.5 - Math.hypot(cell + 0.5 - x - dx * share, middle - y - dy * share));
        if (inside <= 0) continue;
        const at = row * width + cell;
        plane[at] = Math.max(plane[at]!, Math.round(inside * opacity * 255));
      }
    }
  }
}

interface RingEdge {
  readonly top: number;
  readonly bottom: number;
  /** 위쪽 끝의 가로 자리와, 한 줄 내려갈 때 옮겨 가는 거리. */
  readonly x: number;
  readonly slope: number;
  /** 아래로 가면 1, 위로 가면 −1. */
  readonly turn: number;
}

function ringEdges(rings: readonly (readonly number[])[], density: number): readonly RingEdge[] {
  const edges: RingEdge[] = [];
  for (const ring of rings) {
    for (let index = 0; index < ring.length; index += 2) {
      const next = (index + 2) % ring.length;
      const [x0, y0, x1, y1] = [ring[index]! * density, ring[index + 1]! * density, ring[next]! * density, ring[next + 1]! * density];
      if (y0 === y1) continue;
      const slope = (x1 - x0) / (y1 - y0);
      edges.push(y1 > y0 ? { top: y0, bottom: y1, x: x0, slope, turn: 1 } : { top: y1, bottom: y0, x: x1, slope, turn: -1 });
    }
  }
  return edges.sort((a, b) => a.top - b.top);
}

/** 둘레들(페이지 px, x와 y가 번갈아 온다)의 안쪽을 칠한다. */
export function paintClipRings(plane: ClipPlane, { width, height, density }: ClipPlaneGrid, rings: readonly (readonly number[])[], rule: "evenodd" | "nonzero", opacity: number): void {
  const edges = ringEdges(rings, density);
  const covered = new Float32Array(width);
  let waiting = 0;
  let active: RingEdge[] = [];
  const cover = (from: number, to: number): void => {
    const low = Math.max(0, from);
    const high = Math.min(width, to);
    for (let cell = Math.floor(low); cell < high; cell += 1) covered[cell]! += (Math.min(high, cell + 1) - Math.max(low, cell)) / SUB_ROWS;
  };
  for (let row = Math.max(0, Math.floor(edges[0]?.top ?? height)); row < height && (waiting < edges.length || active.length > 0); row += 1) {
    covered.fill(0);
    for (let line = 0; line < SUB_ROWS; line += 1) {
      const y = row + (line + 0.5) / SUB_ROWS;
      for (; waiting < edges.length && edges[waiting]!.top <= y; waiting += 1) active.push(edges[waiting]!);
      active = active.filter(({ bottom }) => bottom > y);
      const crossings = active.map((edge) => ({ x: edge.x + (y - edge.top) * edge.slope, turn: edge.turn })).sort((a, b) => a.x - b.x);
      let winding = 0;
      for (let index = 0; index + 1 < crossings.length; index += 1) {
        winding += rule === "nonzero" ? crossings[index]!.turn : 1;
        if (rule === "nonzero" ? winding !== 0 : winding % 2 === 1) cover(crossings[index]!.x, crossings[index + 1]!.x);
      }
    }
    for (let cell = 0; cell < width; cell += 1) {
      const at = row * width + cell;
      if (covered[cell]! > 0) plane[at] = Math.max(plane[at]!, Math.round(Math.min(1, covered[cell]!) * opacity * 255));
    }
  }
}
