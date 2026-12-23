/**
 * `.clip` 레이어 효과 '톤'을 Studio로 옮긴다.
 *
 * CSP는 톤을 건 레이어의 그림을 망점으로 바꿔 얹는다. 찍는 식은 `packages/studio-format-gateway/src/chunked-sqlite-tone-paint.ts`에 있다. Studio의 무늬 채우기는
 * 선 수와 각도와 농도를 정할 수 없으므로, 원본 해상도로 찍은 이미지로 옮긴다. 채움과 벡터 레이어에는 저장된 그림이 없어, 먼저 원본 해상도로 칠한다.
 *
 * 글자와 폴더에는 톤을 걸지 않는다. 글자는 고칠 수 있게 남기고, 폴더의 톤은 안에 든 것을 한 장으로 합쳐야 걸 수 있다.
 */
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { ClipFillPainter } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-gradient-paint";
import { clipLayerTone, type ClipTone } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-tone-paint";
import { clipCutout } from "./clip-art-cover";
import { clipEnclosingFolders } from "./clip-folder-groups";
import { clipInkBounds } from "./clip-ink";
import { paintClipInk, paintClipRings, type ClipCover, type ClipPlaneGrid } from "./clip-plane";
import type { ClipArtPiece } from "./clip-vector-convert";

/** 원본 해상도로 칠한 그림(RGBA8, 직선 알파). */
export interface ClipPaintedLayer {
  readonly extent: ClipExtent;
  readonly data: Uint8Array;
}

export interface ClipTones {
  /** 문서의 레이어. 불투명도를 톤의 농도에 넣는 레이어는 불투명하게 바꾼 것이다. */
  readonly layers: readonly ClipLayer[];
  /** 레이어에 찍을 톤. 톤이 없거나 옮기지 않으면 null이다. */
  readonly toneOf: (layer: ClipLayer) => ClipTone | null;
}

interface ClipCanvas {
  readonly width: number;
  readonly height: number;
}

/** 저장된 그림으로 옮기는 종류. */
const PICTURE_KINDS: ReadonlySet<ClipLayer["kind"]> = new Set(["raster", "keyframe", "model3d", "image-material", "other"]);
/** 톤을 걸려고 새로 칠하는 종류. */
const PAINTED_KINDS: ReadonlySet<ClipLayer["kind"]> = new Set(["fill", "vector"]);
/** 새로 칠할 그림의 최대 화소 수(B4 600dpi가 들어간다). */
const MAX_PAINTED_PIXELS = 1 << 26;
/** 쉴지 확인하는 간격(줄). */
const PACED_ROWS = 64;

const NOTE_PAINTED = "톤 효과는 망점을 찍은 이미지로 가져왔어요. Studio에서는 농도나 선 수, 각도를 바꿀 수 없어요.";
const NOTE_SUBSTITUTED = "꽃이나 하트처럼 그림으로 된 망점은 옮기지 못해 둥근 점으로 찍었어요.";

/** 톤을 걸 수 있는 레이어인지. 새로 칠하는 레이어에는 키프레임의 변환을 걸지 않으므로 톤도 걸지 않는다. */
function isToneable(layers: readonly ClipLayer[], layer: ClipLayer, { width, height }: ClipCanvas): boolean {
  if (PICTURE_KINDS.has(layer.kind)) return true;
  return PAINTED_KINDS.has(layer.kind) && width * height <= MAX_PAINTED_PIXELS && [layer, ...clipEnclosingFolders(layers, layer)].every(({ transform }) => transform === null);
}

/** 레이어마다 찍을 톤을 정한다. */
export function createClipTones(layers: readonly ClipLayer[], canvas: ClipCanvas): ClipTones {
  const tones = new Map<number, ClipTone>();
  for (const layer of layers) {
    const tone = isToneable(layers, layer, canvas) ? clipLayerTone(layer) : null;
    if (tone !== null) tones.set(layer.index, tone);
  }
  const toneOf: ClipTones["toneOf"] = ({ index }) => tones.get(index) ?? null;
  return { layers: layers.map((layer) => ((toneOf(layer)?.opacity ?? 1) < 1 ? { ...layer, opacity: 1 } : layer)), toneOf };
}

/** 톤을 옮긴 방법을 알릴 말. */
export function clipToneNotes({ screen }: ClipTone): readonly string[] {
  return screen.isSubstituted ? [NOTE_PAINTED, NOTE_SUBSTITUTED] : [NOTE_PAINTED];
}

/** 가리는 모양에서 보이는 곳을 감싸는 캔버스의 칸. 가리는 것이 없으면 캔버스 전체이고, 보이는 곳이 없으면 null이다. */
export function clipShownArea(cover: ClipCover | null, canvas: ClipCanvas, scale: number): ClipExtent | null {
  if (cover === null) return { x: 0, y: 0, ...canvas };
  const box = clipCutout(cover)?.box;
  if (box === undefined) return null;
  const [x, y] = [Math.round(box.x / scale), Math.round(box.y / scale)];
  return { x, y, width: Math.min(canvas.width, Math.round((box.x + box.width) / scale)) - x, height: Math.min(canvas.height, Math.round((box.y + box.height) / scale)) - y };
}

/** 채움을 `extent`에 칠한다. */
export async function paintClipFill({ colors, indexAt }: ClipFillPainter, extent: ClipExtent, pace: () => Promise<void>): Promise<ClipPaintedLayer> {
  const { x, y, width, height } = extent;
  const data = new Uint8Array(width * height * 4);
  const isSolid = colors.length === 4;
  for (let row = 0, at = 0; row < height; row += 1) {
    if (row % PACED_ROWS === 0) await pace();
    for (let column = 0; column < width; column += 1, at += 4) {
      const color = (isSolid ? 0 : indexAt(x + column, y + row)) * 4;
      if (color < 0) continue;
      data[at] = colors[color]!;
      data[at + 1] = colors[color + 1]!;
      data[at + 2] = colors[color + 2]!;
      data[at + 3] = colors[color + 3]!;
    }
  }
  return { extent, data };
}

/** 네 변(페이지 px). */
interface PageBounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function pieceBounds(piece: ClipArtPiece): PageBounds {
  if (piece.kind === "ink") return clipInkBounds(piece.ink);
  if (piece.kind === "picture") {
    const { x, y, pixel, width, height } = piece.picture;
    return { left: x, top: y, right: x + width * pixel, bottom: y + height * pixel };
  }
  const { points } = piece.shape;
  return clipInkBounds({ x: points.filter((_value, index) => index % 2 === 0), y: points.filter((_value, index) => index % 2 === 1), radius: new Array<number>(points.length / 2).fill(0) });
}

export interface ClipArtSite {
  /** 원본 1px이 페이지에서 차지하는 길이. */
  readonly scale: number;
  readonly canvas: ClipCanvas;
  readonly pace: () => Promise<void>;
}

/** 획과 도형과 그림을 뒤의 것부터 겹쳐 칠한다. 캔버스 안에 보이는 것이 없으면 null이다. */
export async function paintClipArt(pieces: readonly ClipArtPiece[], { scale, canvas, pace }: ClipArtSite): Promise<ClipPaintedLayer | null> {
  /** 네 변을 캔버스의 화소로 넓혀 맞추고 캔버스 밖을 잘라 낸다. */
  const cellsOf = ({ left, top, right, bottom }: PageBounds): PageBounds => ({
    left: Math.max(0, Math.floor(left / scale) - 1),
    top: Math.max(0, Math.floor(top / scale) - 1),
    right: Math.min(canvas.width, Math.ceil(right / scale) + 1),
    bottom: Math.min(canvas.height, Math.ceil(bottom / scale) + 1),
  });
  const shown = pieces.map((piece) => ({ piece, cells: cellsOf(pieceBounds(piece)) })).filter(({ cells }) => cells.left < cells.right && cells.top < cells.bottom);
  if (shown.length === 0) return null;
  const x = shown.reduce((least, { cells }) => Math.min(least, cells.left), Infinity);
  const y = shown.reduce((least, { cells }) => Math.min(least, cells.top), Infinity);
  const width = shown.reduce((most, { cells }) => Math.max(most, cells.right), 0) - x;
  const height = shown.reduce((most, { cells }) => Math.max(most, cells.bottom), 0) - y;
  const grid: ClipPlaneGrid = { step: 1, width, height, density: 1 / scale };
  const [left, top] = [x * scale, y * scale];
  const data = new Uint8Array(width * height * 4);
  const plane = new Uint8Array(width * height);

  /** 자리 `at`의 화소에 색을 `alpha`(0~255)만큼 겹친다. */
  const lay = (at: number, r: number, g: number, b: number, alpha: number): void => {
    const under = (data[at + 3]! * (255 - alpha)) / 255;
    const whole = alpha + under;
    data[at] = Math.round((r * alpha + data[at]! * under) / whole);
    data[at + 1] = Math.round((g * alpha + data[at + 1]! * under) / whole);
    data[at + 2] = Math.round((b * alpha + data[at + 2]! * under) / whole);
    data[at + 3] = Math.round(whole);
  };

  for (const { piece, cells } of shown) {
    await pace();
    if (piece.kind === "shape") paintClipRings(plane, grid, [piece.shape.points.map((value, index) => value - (index % 2 === 0 ? left : top))], "evenodd", piece.shape.opacity);
    else if (piece.kind === "ink") paintClipInk(plane, grid, { x: piece.ink.x.map((value) => value - left), y: piece.ink.y.map((value) => value - top), radius: piece.ink.radius }, piece.opacity);
    const color = piece.kind === "picture" ? 0 : Number.parseInt((piece.kind === "shape" ? piece.shape.color : piece.color).slice(1), 16);
    for (let row = cells.top - y; row < cells.bottom - y; row += 1) {
      for (let column = cells.left - x; column < cells.right - x; column += 1) {
        const at = row * width + column;
        if (piece.kind === "picture") {
          const { picture, opacity } = piece;
          const [u, v] = [Math.floor(((x + column + 0.5) * scale - picture.x) / picture.pixel), Math.floor(((y + row + 0.5) * scale - picture.y) / picture.pixel)];
          if (u < 0 || v < 0 || u >= picture.width || v >= picture.height) continue;
          const from = (v * picture.width + u) * 4;
          const alpha = Math.round(picture.data[from + 3]! * opacity);
          if (alpha > 0) lay(at * 4, picture.data[from]!, picture.data[from + 1]!, picture.data[from + 2]!, alpha);
          continue;
        }
        const alpha = plane[at]!;
        if (alpha === 0) continue;
        lay(at * 4, color >> 16, (color >> 8) & 255, color & 255, alpha);
        plane[at] = 0;
      }
    }
  }
  return { extent: { x, y, width, height }, data };
}
