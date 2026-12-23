/**
 * `.clip` 레이어 효과 '테두리'를 Studio로 옮긴다.
 *
 * CSP는 레이어를 얹을 때마다 그림에 테두리를 두르고 그 위에 그림을 얹는다. 두르는 식은 `packages/studio-format-gateway/src/chunked-sqlite-edge-paint.ts`에
 * 있다. Studio의 경계 효과는 굵기의 한도와 겹치는 차례가 달라 쓰지 않고, 레이어의 종류에 따라 셋으로 나눠 옮긴다.
 *
 * - 그림으로 옮기는 레이어는 테두리를 그림에 합친다. 요소가 하나로 남아 함께 움직이고, 다른 레이어를 자르는 기준도 될 수 있다.
 * - 획·말풍선·채움·폴더에는 합칠 그림이 없다. 레이어를 가리는 모양과 같은 칸(`clip-plane.ts`)에 테두리를 그려, 한 가지 색의 이미지로 레이어 아래에 놓는다.
 * - 말풍선에 들지 않은 글자는 글자 자신의 테두리로 옮긴다(`clip-text-convert.ts`). 글을 고치면 테두리도 따라 바뀐다.
 */
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import {
  clipLayerEdge,
  paintClipEdge,
  type ClipEdge,
  type ClipEdgePicture,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-edge-paint";
import { clipLayerEffectKindName } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-effects";
import { clipLayerLine } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-line-paint";
import { mapClipColor } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-layer-color";
import { clipOuterColors } from "./clip-layer-color";
import type { ClipLayerPicture } from "./clip-layer-picture";
import type { ClipPlane, ClipPlaneGrid } from "./clip-plane";

/** 테두리를 옮긴 방법마다 사용자에게 알릴 말. */
export const CLIP_EDGE_NOTE = {
  joined: "테두리 효과는 그림에 합쳐 가져왔어요. Studio에서는 끄거나 굵기를 바꿀 수 없어요.",
  beneath: "테두리 효과는 따로 그린 이미지로 레이어 아래에 놓았어요. 레이어를 고치거나 옮겨도 테두리는 따라가지 않아요.",
  lettering: "테두리 효과는 글자의 테두리로 가져왔어요.",
  covered: "글자에 이미 테두리가 있어, 그 글자에는 레이어의 테두리 효과를 걸지 않았어요.",
  blended: "합성 모드가 걸린 레이어여서, 테두리와 그림이 겹친 곳의 색이 원본과 다를 수 있어요.",
} as const;

/** 레이어의 그림을 화소마다 바꿔 옮기는 방법: 톤이나 수채 경계나 선 추출을 그림에 걸거나(`merged`), 오버레이 텍스처의 결로 쓴다(`texture`). 없으면 null이다. */
export type ClipBakedEffect = "merged" | "texture" | null;

/** 레이어 효과 가운데 옮기지 못한 것을 알릴 말. 없으면 null이다. */
export function clipMissingEffectNote(layer: Pick<ClipLayer, "kind" | "effectsAttached" | "effects" | "expressionColor" | "previewColor">, baked: ClipBakedEffect): string | null {
  if (!layer.effectsAttached) return null;
  if (layer.effects === null) return "레이어 효과의 설정을 읽지 못해 효과 없이 가져왔어요.";
  const missing = layer.effects.enabled.filter((kind) => {
    if (baked === "texture") return kind !== "texture-map" && kind !== "tone";
    if (kind === "edge") return clipLayerEdge(layer) === null;
    return baked === null || kind === "texture-map" || (kind === "line" && (layer.kind === "fill" || clipLayerLine(layer) === null));
  });
  return missing.length === 0 ? null : `${missing.map(clipLayerEffectKindName).join("·")} 효과는 적용하지 않고 원본 그대로 가져왔어요.`;
}

/** 레이어에 두를 테두리. 색에는 바깥 폴더의 레이어 컬러까지 걸려 있다. 없으면 null이다. */
export function clipShownEdge(layers: readonly ClipLayer[], layer: ClipLayer): ClipEdge | null {
  const edge = clipLayerEdge(layer);
  return edge === null ? null : { ...edge, color: mapClipColor(edge.color, clipOuterColors(layers, layer)) };
}

/** 마스크로 자른 그림에 효과를 거는지. 그러면 마스크는 테두리와 망점과 수채 경계와 찾은 선을 자르지 않는다. `isMerged`는 그림을 화소마다 바꾸는 효과가 있는지다. */
export function isClipMaskedBeforeEffects(layer: ClipLayer, isMerged: boolean): boolean {
  return layer.masksBeforeEffects && layer.mask?.enabled === true && (isMerged || clipLayerEdge(layer) !== null);
}

/** 테두리의 바깥이 그림의 둘레에서 떨어진 거리(캔버스 px). */
export function clipEdgeReach({ width, followsOpacity }: ClipEdge): number {
  return Math.max(0, followsOpacity ? width - 0.5 : width + 0.5);
}

/** 칸에 그린 모양에 테두리를 두른다. 보이는 테두리가 없으면 null이다. */
export async function clipEdgePlane(shape: ClipPlane, grid: ClipPlaneGrid, edge: ClipEdge, pace: () => Promise<void>): Promise<ClipPlane | null> {
  // 칸이 화소보다 크면 딱 자른 테두리도 덮는 넓이만큼 옅게 남긴다.
  const around = await paintClipEdge({ width: grid.width, height: grid.height, data: shape }, { ...edge, isAliased: edge.isAliased && grid.step === 1 }, 1 / grid.step, pace);
  if (around === null) return null;
  const plane = new Uint8Array(shape.length);
  const [left, right] = [Math.max(0, around.x), Math.min(grid.width, around.x + around.width)];
  for (let row = Math.max(0, around.y); row < Math.min(grid.height, around.y + around.height); row += 1) {
    const from = (row - around.y) * around.width - around.x;
    plane.set(around.data.subarray(from + left, from + right), row * grid.width + left);
  }
  return plane;
}

/**
 * 따로 놓는 테두리를 그림이 가리는 곳에서 옅게 한다. CSP는 테두리와 그림을 바깥 폴더의 그림에 `inner`만큼씩 얹은 뒤 한꺼번에 `outer`만큼 얹는다.
 * Studio는 둘을 페이지에 `inner × outer`만큼씩 얹으므로, 그대로 두면 옅은 그림에 테두리가 더 비친다. `content`가 null이면 그림이 모든 곳을 덮는다.
 */
export function dimClipEdgeUnder(edge: ClipPlane, content: ClipPlane | null, { inner, outer }: { readonly inner: number; readonly outer: number }): ClipPlane {
  if (outer >= 1) return edge;
  return edge.map((value, index) => {
    const covered = ((content === null ? 255 : content[index]!) / 255) * inner;
    return Math.round((value * (1 - covered)) / (1 - covered * outer));
  });
}

/** 캔버스 1px이 그림에서 차지하는 화소 수. 그림이 넓이를 잃는 변환이면 null이다. */
function pixelsPerCanvas(transforms: ClipLayerPicture["transforms"]): number | null {
  const area = transforms.reduce((product, { scaleX, scaleY }) => product * Math.abs(scaleX * scaleY), 1);
  return area > 0 && Number.isFinite(area) ? 1 / Math.sqrt(area) : null;
}

export interface ClipEdgedPicture {
  readonly extent: ClipExtent;
  /** RGBA8(직선 알파). */
  readonly data: Uint8Array;
}

/** 테두리 위에 그림을 얹어 한 장으로 만든다. `opacity`가 1보다 작으면, 테두리와 그림을 하나씩 그만큼 옅게 얹은 것과 같은 그림이 된다. */
function layOverEdge({ extent, data }: ClipEdgedPicture, mask: Uint8Array | undefined, around: ClipEdgePicture, { r, g, b }: ClipEdge["color"], opacity: number): Uint8Array {
  const { width, height } = around;
  const joined = new Uint8Array(width * height * 4);
  for (let row = 0, to = 0; row < height; row += 1) {
    const y = row + around.y;
    const isInside = y >= 0 && y < extent.height;
    for (let column = 0; column < width; column += 1, to += 4) {
      const x = column + around.x;
      const at = isInside && x >= 0 && x < extent.width ? y * extent.width + x : -1;
      const over = at < 0 ? 0 : (data[at * 4 + 3]! * (mask === undefined ? 255 : mask[at]!) * opacity) / 255;
      const under = around.data[row * width + column]! * opacity * (1 - over / 255);
      const alpha = over + under;
      if (alpha === 0) continue;
      const share = over / alpha;
      joined[to] = Math.round(r + (over === 0 ? 0 : data[at * 4]! - r) * share);
      joined[to + 1] = Math.round(g + (over === 0 ? 0 : data[at * 4 + 1]! - g) * share);
      joined[to + 2] = Math.round(b + (over === 0 ? 0 : data[at * 4 + 2]! - b) * share);
      joined[to + 3] = Math.round(alpha);
    }
  }
  return joined;
}

export interface ClipEdgeJoin {
  /** 화면에 보이는 색으로 바꾸기 전의 그림. */
  readonly picture: Pick<ClipLayerPicture, "extent" | "data" | "transforms">;
  /** 화면에 보이는 색으로 바꾼 그림(같은 칸). */
  readonly shown: Uint8Array;
  /** 테두리를 두르기 전에 그림을 자를 마스크(같은 칸, 화소마다 하나). */
  readonly mask: Uint8Array | undefined;
  /** 톤이나 선 추출이 `shown` 대신 얹는 그림. 테두리는 바꾸기 전의 그림에 두르고, 그 위에는 이것을 얹는다. 마스크는 이미 걸려 있다. */
  readonly replaced?: Uint8Array | undefined;
  /** 테두리와 그림에 미리 걸 불투명도. */
  readonly opacity: number;
}

/** 그림에 테두리를 합친다. 보이는 테두리가 없으면 null이다. */
export async function joinClipEdge(edge: ClipEdge, { picture, shown, mask, replaced, opacity }: ClipEdgeJoin, pace: () => Promise<void>): Promise<ClipEdgedPicture | null> {
  const { extent, transforms } = picture;
  const scale = pixelsPerCanvas(transforms);
  if (scale === null) return null;
  const from = edge.followsPreviewColor ? shown : picture.data;
  const alpha = new Uint8Array(extent.width * extent.height);
  for (let index = 0; index < alpha.length; index += 1) {
    const value = from[index * 4 + 3]!;
    alpha[index] = mask === undefined ? value : Math.round((value * mask[index]!) / 255);
  }
  const around = await paintClipEdge({ width: extent.width, height: extent.height, data: alpha }, edge, scale, pace);
  if (around === null) return null;
  return {
    extent: { x: extent.x + around.x, y: extent.y + around.y, width: around.width, height: around.height },
    data: layOverEdge({ extent, data: replaced ?? shown }, replaced === undefined ? mask : undefined, around, edge.color, opacity),
  };
}
