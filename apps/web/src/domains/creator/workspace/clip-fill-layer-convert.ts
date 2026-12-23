/**
 * `.clip` 채움 레이어를 Studio 요소로 바꾼다.
 *
 * 채움 레이어는 캔버스 전체를 한 색이나 그라데이션으로 칠하고, 보이는 모양은 마스크와 클리핑이 정한다. 페이지의 배경으로 옮기지 못하는 용지도 한 색
 * 채움으로 본다. 가리는 것이 없으면 페이지를 덮는 사각형으로 옮겨
 * Studio에서 색을 고칠 수 있게 한다. Studio의 그라데이션은 불투명하고, 색 단계가 다섯 개까지이며, 사각형의 한쪽 끝에서 맞은편 끝까지 이어진다. 그것으로
 * 같은 색이 나오지 않는 그라데이션은 칠한 그림으로 옮긴다. 마스크는 이미지에만 걸리므로, 가려진 채움도 보이는 곳만 오려 낸 이미지가 된다.
 *
 * 색과 자리의 식은 `packages/studio-format-gateway/src/chunked-sqlite-gradient-paint.ts`에 있다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { createClipFillPainter, type ClipFillPainter } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-gradient-paint";
import type { DrawEl, ImageEl } from "../studio-element-model";
import { clipCutout, clipCutoutImage, type ClipCutout } from "./clip-art-cover";
import { clipHexColor } from "./clip-element-meta";
import type { StudioClipRgbaEncoder } from "./clip-image-convert";
import { clipPaperColor } from "./clip-layer-color";
import type { ClipPlane, ClipPlaneGrid } from "./clip-plane";
import { GRADIENT_STOPS_MAX, linearGradientPoints, type GradientStop, type StudioGradientSpec } from "./gradient-engine";

export interface ClipFillSite {
  /** 캔버스를 나눈 칸과, 채움을 가리는 모양. 가리는 것이 없으면 `plane`이 null이다. */
  readonly grid: ClipPlaneGrid;
  readonly plane: ClipPlane | null;
  /** 원본 1px이 페이지에서 차지하는 길이. */
  readonly scale: number;
  /** 페이지의 크기(px). */
  readonly page: { readonly width: number; readonly height: number };
  readonly encodeRgba: StudioClipRgbaEncoder;
}

export interface ClipFillArt {
  /** 요소에서 ID와 레이어 메타를 뺀 칸. */
  readonly fields: Omit<DrawEl, "id"> | Omit<ImageEl, "id">;
  /** 원본과 달라진 점. */
  readonly note: string | null;
}

/** 색을 곧게 이었을 때 원본과 이만큼까지 벌어지는 것은 받아들인다(0~255). 기본 S자 곡선은 네 단계로 이 안에 든다. */
const COLOR_TOLERANCE = 6;
/** Studio의 색 단계를 놓을 자리의 수. */
const STOP_SLOTS = 64;
/** 그림의 긴 변은 이만큼의 화소면 되고, 색이 빠르게 바뀌면 그 구간에 `DETAIL_PIXELS`개가 들게 늘린다. */
const PICTURE_SIDE = 256;
const DETAIL_PIXELS = 16;

const NOTE_FITTED = "채움 그라데이션은 Studio의 그라데이션으로 바꿨어요. 색이 바뀌는 곡선은 색 단계로 나눠 맞췄어요.";
const NOTE_PICTURE = "채움 그라데이션은 Studio의 그라데이션으로 같은 색을 낼 수 없어 이미지로 가져왔어요. 색과 방향은 Studio에서 바꿀 수 없어요.";
const NOTE_PATCH = "마스크나 클리핑으로 가린 단색 채움은 보이는 모양의 이미지로 가져왔어요. 도형처럼 채움 색을 고를 수는 없어요.";

/** 채움 레이어나 용지를 칠할 준비를 한다. 설정을 읽지 못했으면 null이다. */
export function clipFillPainter(layer: ClipLayer): ClipFillPainter | null {
  if (layer.kind === "paper") {
    const { r, g, b } = clipPaperColor(layer);
    return { colors: Uint8Array.of(r, g, b, 255), indexAt: () => 0, detail: Infinity, line: null };
  }
  const { gradient, placement } = layer;
  return gradient === null ? null : createClipFillPainter(gradient, { x: placement.layerOffsetX, y: placement.layerOffsetY });
}

/** 채움이 덮는 모양. 캔버스 전체를 불투명하게 덮으면 null이다. */
export function clipFillPlane({ colors, indexAt }: ClipFillPainter, { step, width, height }: ClipPlaneGrid): ClipPlane | null {
  const plane = new Uint8Array(width * height);
  for (let cell = 0; cell < plane.length; cell += 1) {
    const index = indexAt(((cell % width) + 0.5) * step, (Math.floor(cell / width) + 0.5) * step);
    plane[cell] = index < 0 ? 0 : (colors[index * 4 + 3] ?? 0);
  }
  return plane.every((value) => value === 255) ? null : plane;
}

/** 0부터 `slots`까지 놓인 색들을 곧게 이은 선으로 바꿨을 때, 가장 크게 벌어지는 곳이 가장 작은 색 단계들. 허용치를 넘으면 null이다. */
function fitStops(colors: readonly ArrayLike<number>[]): readonly number[] | null {
  /** `from`과 `to`를 곧게 이었을 때 그 사이의 색이 벌어지는 최대. */
  const strayed = (from: number, to: number): number => {
    let worst = 0;
    for (let slot = from + 1; slot < to; slot += 1) {
      for (let channel = 0; channel < 3; channel += 1) {
        const [start, end] = [colors[from]![channel]!, colors[to]![channel]!];
        worst = Math.max(worst, Math.abs(start + ((end - start) * (slot - from)) / (to - from) - colors[slot]![channel]!));
      }
    }
    return worst;
  };
  let paths = colors.map((_color, end) => ({ slots: [0, end], worst: strayed(0, end) }));
  for (let count = 2; count < GRADIENT_STOPS_MAX && paths.at(-1)!.worst > COLOR_TOLERANCE; count += 1) {
    const shorter = paths;
    paths = shorter.map((path, end) => {
      let best = path;
      for (let from = 1; from < end; from += 1) {
        const worst = Math.max(shorter[from]!.worst, strayed(from, end));
        if (worst < best.worst) best = { slots: [...shorter[from]!.slots, end], worst };
      }
      return best;
    });
  }
  const { slots, worst } = paths.at(-1)!;
  return worst > COLOR_TOLERANCE ? null : slots;
}

/** 페이지를 덮는 사각형에 걸 Studio의 그라데이션. 같은 색을 내지 못하면 null이다. */
function fittedGradient({ colors, indexAt, line }: ClipFillPainter, { scale, page }: ClipFillSite): StudioGradientSpec | null {
  if (line === null) return null;
  const across = line.end.x - line.start.x;
  const down = line.end.y - line.start.y;
  const angleDeg = Math.round(((Math.atan2(across, -down) * 180) / Math.PI + 360) * 1000) / 1000 % 360;
  const axis = linearGradientPoints({ angleDeg }, { x: 0, y: 0, width: page.width / scale, height: page.height / scale });
  const run = { x: axis.end.x - axis.start.x, y: axis.end.y - axis.start.y };
  const shareOf = ({ x, y }: { readonly x: number; readonly y: number }): number =>
    Math.min(1, Math.max(0, ((x - axis.start.x) * run.x + (y - axis.start.y) * run.y) / (run.x * run.x + run.y * run.y)));
  const [from, to] = [shareOf(line.start), shareOf(line.end)];
  const offsets = Array.from({ length: STOP_SLOTS + 1 }, (_value, slot) => from + ((to - from) * slot) / STOP_SLOTS);
  const seen = offsets.map((offset) => {
    const at = indexAt(axis.start.x + run.x * offset, axis.start.y + run.y * offset) * 4;
    return colors.subarray(at, at + 4);
  });
  if (seen.some((color) => color[3] !== 255)) return null;
  const slots = fitStops(seen);
  if (slots === null) return null;
  const stops = slots.map((slot): GradientStop => ({ offset: Math.round(offsets[slot]! * 10_000) / 10_000, color: clipHexColor({ r: seen[slot]![0]!, g: seen[slot]![1]!, b: seen[slot]![2]! }) }));
  return { type: "linear", angleDeg, stops };
}

/** 페이지의 상자(px)를 칠한 그림. */
async function paintedPicture({ colors, indexAt, detail }: ClipFillPainter, { x, y, width, height }: ClipCutout["box"], { grid, scale, encodeRgba }: ClipFillSite): Promise<string> {
  const step = Math.max(grid.step, Math.min(Math.max(width, height) / scale / PICTURE_SIDE, detail / DETAIL_PIXELS));
  const columns = Math.max(1, Math.ceil(width / scale / step));
  const rows = Math.max(1, Math.ceil(height / scale / step));
  const rgba = new Uint8Array(columns * rows * 4);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const index = indexAt((x + ((column + 0.5) * width) / columns) / scale, (y + ((row + 0.5) * height) / rows) / scale);
      if (index >= 0) rgba.set(colors.subarray(index * 4, index * 4 + 4), (row * columns + column) * 4);
    }
  }
  return encodeRgba(rgba, columns, rows);
}

/** 채움을 요소로 옮긴다. `painter.colors`는 레이어 컬러와 얹는 법에 맞춰 바꾼 색이다. */
export async function clipFillArt(painter: ClipFillPainter, site: ClipFillSite): Promise<ClipFillArt> {
  const { colors } = painter;
  const { grid, plane, page, encodeRgba } = site;
  const isSolid = colors.length === 4;
  const whole = { x: 0, y: 0, ...page };
  if (plane === null) {
    const gradient = isSolid ? undefined : fittedGradient(painter, site);
    if (gradient === null) return { fields: { type: "image", src: await paintedPicture(painter, whole, site), ...whole, rotation: 0 }, note: NOTE_PICTURE };
    const fill = clipHexColor({ r: colors[0]!, g: colors[1]!, b: colors[2]! });
    return {
      fields: { type: "draw", kind: "rect", points: [0, 0, page.width, page.height], fill, stroke: "transparent", strokeWidth: 1, ...(gradient === undefined ? {} : { gradient }) },
      note: isSolid ? null : NOTE_FITTED,
    };
  }
  // 모두 가려진 채움도 마스크를 지우면 다시 보이게 남긴다.
  const cutout = clipCutout({ grid, plane }) ?? { alpha: Uint8Array.of(0), columns: 1, rows: 1, box: whole };
  const src = isSolid ? await encodeRgba(colors, 1, 1) : await paintedPicture(painter, cutout.box, site);
  return { fields: await clipCutoutImage(cutout, src, encodeRgba), note: isSolid ? NOTE_PATCH : NOTE_PICTURE };
}
