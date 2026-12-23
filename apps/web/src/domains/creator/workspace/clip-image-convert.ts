/**
 * `.clip` 레이어의 저장된 그림을 Studio 이미지 요소의 칸과 마스크로 바꾼다.
 *
 * 그림은 보통 캔버스에 놓인 그대로 저장되어 있다. 키프레임이 켜진 레이어와 이미지 소재만 변환 전 그림이라(`clip-layer-picture.ts`), 레이어의 변환과 바깥
 * 폴더들의 변환을 차례로 걸어 이미지 요소의 자리·회전·기울기·뒤집기로 푼다. 식은
 * `packages/studio-format-gateway/src/chunked-sqlite-keyframe.ts`에 있다.
 *
 * Studio의 마스크 그림은 이미지와 같은 칸에 펼쳐지고 알파만 쓰인다. 그래서 그림의 화소마다 마스크 값을 하나씩 뽑아 흰색에 알파로 싣는다. 바깥 폴더의
 * 마스크와 클리핑이 레이어를 가리면(`clip-coverage.ts`) 레이어 자신의 마스크까지 곱한 모양을 성긴 칸으로 뽑아 싣는다.
 *
 * 레이어 효과의 톤은 그림을 망점으로(`clip-tone-convert.ts`), 선 추출은 찾은 선으로(`clip-line-convert.ts`) 바꾸고, 수채 경계와 테두리는 그림에
 * 합친다(`clip-water-edge-convert.ts`, `clip-edge-convert.ts`). 테두리와 흐린 수채 경계만큼 칸이 넓어진다.
 */
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import {
  applyClipTimelineTransform,
  invertClipTimelineTransform,
  type ClipTimelinePoint,
  type ClipTimelineTransform,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import { paintClipTone } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-tone-paint";
import { bakeClipAlpha, type ClipBlendMode } from "./clip-blend-mode";
import { clipShownEdge, isClipMaskedBeforeEffects, joinClipEdge } from "./clip-edge-convert";
import { clipEnclosingFolders } from "./clip-folder-groups";
import { clipLayerColors, clipOwnOpacity, clipShownPixels } from "./clip-layer-color";
import type { ClipLayerPicture, ClipPictures, StudioClipLayerMedia } from "./clip-layer-picture";
import type { ClipCover } from "./clip-plane";
import { clipLineNotes, clipShownLine, paintClipPictureLine } from "./clip-line-convert";
import { layClipPainted, type ClipCanvas, type ClipPaintedLayer } from "./clip-painted-layer";
import { clipToneNotes, type ClipTones } from "./clip-tone-convert";
import { CLIP_WATER_EDGE_NOTE, clipShownWaterEdge, paintClipPictureWaterEdge } from "./clip-water-edge-convert";
import { SKEW_MAX_DEG, serializeSkewValue } from "./skew";

/** RGBA 버퍼를 데이터 URL PNG로 인코딩한다(주입 지점). 원본의 화소를 그대로 담은 그림은 화소 하나가 페이지에서 차지하는 크기(`pixel`, px)를 함께 넘긴다. */
export type StudioClipRgbaEncoder = (rgba: Uint8Array, width: number, height: number, pixel?: number) => Promise<string>;

export interface ClipImageContext {
  readonly layers: readonly ClipLayer[];
  readonly canvas: ClipCanvas;
  /** 원본 1px이 페이지에서 차지하는 길이. */
  readonly scale: number;
  readonly pictures: ClipPictures;
  readonly toneOf: ClipTones["toneOf"];
  /** 레이어의 마스크. */
  readonly mediaByLayerIndex: ReadonlyMap<number, StudioClipLayerMedia>;
  readonly encodeRgba: StudioClipRgbaEncoder;
  readonly pace: () => Promise<void>;
}

/** 이미지 요소의 칸. 회전과 기울기의 기준은 왼쪽 위다. */
export interface ClipImageBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly rotation: number;
  readonly skewX?: number;
  readonly flipped?: true;
  readonly flippedY?: true;
}

export interface ClipLayerImage {
  readonly src: string;
  readonly maskSrc: string | undefined;
  /** 레이어의 마스크를 꺼 두었으면 false. */
  readonly maskEnabled?: false;
  readonly box: ClipImageBox;
  /** 그림을 얹는 법. `src`의 색은 여기에 맞춰 바꾼 뒤다. */
  readonly blend: ClipBlendMode;
  /** 얹을 때 쓸 레이어 자신의 불투명도(0~1). 그림에 이미 걸었으면 1이다. */
  readonly opacity: number;
  /** 레이어 효과의 테두리를 그림에 합쳤는지. */
  readonly isEdged: boolean;
  /** 그림에 건 톤과 수채 경계와 선 추출을 알릴 말. */
  readonly effectNotes: readonly string[];
}

/** 그림을 얹는 법과, 그림이 있을 때만 구하는 것. */
export interface ClipImagePlan {
  /** 저장된 그림 대신 옮길, 새로 칠한 그림. 레이어 컬러는 아직 걸지 않은 것이다. */
  readonly painted?: ClipPaintedLayer;
  /** 레이어를 가리는 모양. 바깥에서 가리는 것이 없으면 null이다. */
  readonly coverOf: () => Promise<ClipCover | null>;
  readonly blend: ClipBlendMode;
  /** 레이어보다 먼저 그려져 레이어와 섞일 것이 덮는 모양. 모든 곳을 덮으면 null이다. 알파를 색에 넣어 얹을 때만 묻는다. */
  readonly groundOf: () => Promise<ClipCover | null>;
}

/** 칸의 가장 작은 변(px). 현재 프레임에서 크기가 0인 레이어도 요소로 남긴다. */
const MIN_BOX_SIDE = 0.001;

const NOTE_MASK_OFF = "꺼 둔 레이어 마스크는 폴더의 마스크나 클리핑과 함께 적을 수 없어 빼고 가져왔어요.";

/** 0.001 단위로 맞춘다. 정수로 맞추면 레이어마다 반 픽셀까지 어긋난다. */
const toMilli = (value: number): number => Math.round(value * 1000) / 1000 + 0;

/** 레이어의 내용에 걸리는 변환들. 안쪽 것부터 차례로 건다. 레이어 자신의 변환은 보통 키프레임의 것이고, 그림이면 `own`으로 준다. */
export function clipLayerTransforms(layers: readonly ClipLayer[], layer: ClipLayer, own: readonly ClipTimelineTransform[] = layer.transform === null ? [] : [layer.transform]): readonly ClipTimelineTransform[] {
  return [...own, ...clipEnclosingFolders(layers, layer).flatMap(({ transform }) => transform ?? [])];
}

/** 캔버스의 사각형을 변환들로 옮긴 자리. 이미지 요소의 칸으로 풀리지 않는 기울기는 한계에 맞추고 `notes`에 알린다. */
export function clipImageBox(extent: ClipExtent, transforms: readonly ClipTimelineTransform[], scale: number, notes: Set<string>): ClipImageBox {
  const corner = (x: number, y: number): ClipTimelinePoint => transforms.reduce((point, transform) => applyClipTimelineTransform(transform, point), { x, y });
  const right = extent.x + extent.width;
  const bottom = extent.y + extent.height;
  const leftTop = corner(extent.x, extent.y);
  const rightTop = corner(right, extent.y);
  const leftBottom = corner(extent.x, bottom);
  let across = { x: rightTop.x - leftTop.x, y: rightTop.y - leftTop.y };
  let down = { x: leftBottom.x - leftTop.x, y: leftBottom.y - leftTop.y };
  let origin = leftTop;
  const area = across.x * down.y - across.y * down.x;
  // 뒤집힌 그림은 회전이 작아지는 축을 뒤집은 것으로 본다.
  const flipped = area < 0 && across.x < 0;
  const flippedY = area < 0 && !flipped;
  if (flipped) {
    origin = rightTop;
    across = { x: -across.x, y: -across.y };
  } else if (flippedY) {
    origin = leftBottom;
    down = { x: -down.x, y: -down.y };
  }
  const width = Math.hypot(across.x, across.y);
  const height = area === 0 ? Math.hypot(down.x, down.y) : Math.abs(area) / width;
  const skewDegrees = area === 0 ? 0 : (Math.atan((across.x * down.x + across.y * down.y) / Math.abs(area)) * 180) / Math.PI;
  if (Math.abs(skewDegrees) > SKEW_MAX_DEG) notes.add(`키프레임 변환의 기울기가 Studio 범위(±${SKEW_MAX_DEG}°)를 넘어 ${SKEW_MAX_DEG}°로 맞췄어요.`);
  const skewX = serializeSkewValue(skewDegrees);
  return {
    x: toMilli(origin.x * scale),
    y: toMilli(origin.y * scale),
    width: Math.max(MIN_BOX_SIDE, toMilli(width * scale)),
    height: Math.max(MIN_BOX_SIDE, toMilli(height * scale)),
    rotation: toMilli((Math.atan2(across.y, across.x) * 180) / Math.PI),
    ...(skewX === undefined ? {} : { skewX }),
    ...(flipped ? { flipped } : {}),
    ...(flippedY ? { flippedY } : {}),
  };
}

/**
 * 그림의 화소마다 뽑은 마스크 값. 마스크가 덮지 않는 곳은 기본값이다. 그림(`transforms`)과 마스크의 변환이 다르면 화소의 가운데가 놓이는 자리의 값을
 * 뽑는다. 바깥 폴더의 변환은 둘에 똑같이 걸리므로 보지 않는다.
 */
export function clipMaskAlpha(
  extent: ClipExtent,
  mask: { readonly extent: ClipExtent; readonly data: Uint8Array },
  { transforms, maskTransform, defaultValue }: Pick<ClipLayerPicture, "transforms"> & Pick<ClipLayer, "maskTransform"> & { readonly defaultValue: number },
): Uint8Array {
  const { width, height } = extent;
  const alpha = new Uint8Array(width * height).fill(defaultValue);
  const inMask = (x: number, y: number): ClipTimelinePoint => {
    const drawn = transforms.reduce<ClipTimelinePoint>((point, transform) => applyClipTimelineTransform(transform, point), { x: extent.x + x + 0.5, y: extent.y + y + 0.5 });
    const stored = maskTransform === null ? drawn : invertClipTimelineTransform(maskTransform, drawn);
    return { x: stored.x - mask.extent.x, y: stored.y - mask.extent.y };
  };
  const origin = inMask(0, 0);
  const across = inMask(width, 0);
  const down = inMask(0, height);
  for (let y = 0; y < height; y += 1) {
    const rowX = origin.x + ((down.x - origin.x) * y) / height;
    const rowY = origin.y + ((down.y - origin.y) * y) / height;
    for (let x = 0; x < width; x += 1) {
      const maskX = Math.floor(rowX + ((across.x - origin.x) * x) / width);
      const maskY = Math.floor(rowY + ((across.y - origin.y) * x) / width);
      // 유한하지 않은 자리(배율 0)도 여기서 걸러진다.
      if (!(maskX >= 0 && maskX < mask.extent.width && maskY >= 0 && maskY < mask.extent.height)) continue;
      alpha[y * width + x] = mask.data[maskY * mask.extent.width + maskX] ?? defaultValue;
    }
  }
  return alpha;
}

/** 알파만 다른 흰 그림. */
function whiteWithAlpha(alpha: Uint8Array): Uint8Array {
  const rgba = new Uint8Array(alpha.length * 4).fill(255);
  for (let index = 0; index < alpha.length; index += 1) rgba[index * 4 + 3] = alpha[index] ?? 0;
  return rgba;
}

/** 레이어 마스크를 레이어의 그림과 같은 칸에 펼친 값. 마스크나 그림이 없으면 undefined다. */
function layerMaskAlpha(layer: ClipLayer, { extent, transforms }: Pick<ClipLayerPicture, "extent" | "transforms">, { mediaByLayerIndex }: Pick<ClipImageContext, "mediaByLayerIndex">): Uint8Array | undefined {
  const { mask } = layer;
  if (mask === null || extent.width <= 0 || extent.height <= 0) return undefined;
  const media = mediaByLayerIndex.get(layer.index)?.mask ?? (mask.values === null ? undefined : { extent: mask.extent, data: mask.values });
  return media === undefined ? undefined : clipMaskAlpha(extent, media, { transforms, maskTransform: layer.maskTransform, defaultValue: mask.defaultValue });
}

/** 마스크를 알파에 곱한 새 그림. */
function maskedPixels(pixels: Uint8Array, mask: Uint8Array): Uint8Array {
  const masked = pixels.slice();
  for (let index = 0; index < mask.length; index += 1) masked[index * 4 + 3] = Math.round((masked[index * 4 + 3]! * mask[index]!) / 255);
  return masked;
}

/** 레이어 마스크를 레이어의 그림과 같은 크기로 그린 PNG. `pixel`은 그림의 화소 하나가 페이지에서 차지하는 크기다. 마스크나 그림이 없으면 undefined다. */
export async function clipLayerMaskSrc(
  layer: ClipLayer,
  picture: Pick<ClipLayerPicture, "extent" | "transforms">,
  context: Pick<ClipImageContext, "mediaByLayerIndex" | "encodeRgba">,
  pixel?: number,
): Promise<string | undefined> {
  const alpha = layerMaskAlpha(layer, picture, context);
  return alpha === undefined ? undefined : context.encodeRgba(whiteWithAlpha(alpha), picture.extent.width, picture.extent.height, pixel);
}

/** 그림의 칸을 가로 `width`, 세로 `height`개로 나눴을 때, 칸의 가운데가 놓이는 자리의 모양. 캔버스 밖은 가장 가까운 칸을 따른다. */
function coverSampler(
  extent: ClipExtent,
  transforms: readonly ClipTimelineTransform[],
  { grid, plane }: ClipCover,
  { width, height }: Pick<ClipExtent, "width" | "height">,
): (column: number, row: number) => number {
  const cellAt = (column: number, row: number): ClipTimelinePoint => {
    const start = { x: extent.x + ((column + 0.5) * extent.width) / width, y: extent.y + ((row + 0.5) * extent.height) / height };
    const { x, y } = transforms.reduce((point, transform) => applyClipTimelineTransform(transform, point), start);
    return { x: x / grid.step, y: y / grid.step };
  };
  const origin = cellAt(0, 0);
  const across = cellAt(width, 0);
  const down = cellAt(0, height);
  const within = (value: number, count: number): number => Math.min(count - 1, Math.max(0, Math.floor(value)));
  return (column, row) => {
    const x = within(origin.x + ((down.x - origin.x) * row) / height + ((across.x - origin.x) * column) / width, grid.width);
    const y = within(origin.y + ((down.y - origin.y) * row) / height + ((across.y - origin.y) * column) / width, grid.height);
    return plane[y * grid.width + x] ?? 0;
  };
}

/** 가리는 모양을 그림과 같은 칸에 펼칠 PNG. 화소 하나가 모양의 칸 하나쯤 된다. 그림 전체가 보이면 undefined다. */
export async function clipCoverMaskSrc(
  extent: ClipExtent,
  transforms: readonly ClipTimelineTransform[],
  cover: ClipCover,
  encodeRgba: StudioClipRgbaEncoder,
): Promise<string | undefined> {
  const width = Math.max(1, Math.ceil(extent.width / cover.grid.step));
  const height = Math.max(1, Math.ceil(extent.height / cover.grid.step));
  const coverAt = coverSampler(extent, transforms, cover, { width, height });
  const alpha = new Uint8Array(width * height);
  for (let index = 0; index < alpha.length; index += 1) alpha[index] = coverAt(index % width, Math.floor(index / width));
  const first = alpha[0];
  if (alpha.some((value) => value !== first)) return encodeRgba(whiteWithAlpha(alpha), width, height);
  return first === 255 ? undefined : encodeRgba(whiteWithAlpha(alpha.subarray(0, 1)), 1, 1);
}

/**
 * 레이어의 그림과 마스크, 페이지에서의 칸과 얹는 법. 읽은 그림이 없으면 null이다.
 */
export async function clipLayerImage(
  layer: ClipLayer,
  context: ClipImageContext,
  notes: Set<string>,
  { painted, coverOf, blend, groundOf }: ClipImagePlan,
): Promise<ClipLayerImage | null> {
  const source = painted === undefined ? await context.pictures.pictureOf(layer) : { ...painted, transforms: [], note: null };
  if (source === null) return null;
  if (source.note !== null) notes.add(source.note);
  const colors = clipLayerColors(context.layers, layer, painted === undefined ? "stored" : "drawn");
  const own = clipOwnOpacity(layer);
  const edge = clipShownEdge(context.layers, layer);
  const tone = context.toneOf(layer);
  const waterEdge = clipShownWaterEdge(context.layers, layer, context.canvas);
  const line = clipShownLine(context.layers, layer, context.canvas);
  // 효과보다 먼저 거는 마스크는 그림에 건다. 요소에는 마스크를 적지 않는다.
  const first = isClipMaskedBeforeEffects(layer, tone !== null || waterEdge !== null || line !== null) ? layerMaskAlpha(layer, source, context) : undefined;
  const cut = first === undefined || (waterEdge === null && line === null) ? source : { ...source, data: maskedPixels(source.data, first) };
  const picture = waterEdge === null ? source : { ...source, ...(await paintClipPictureWaterEdge(waterEdge, layer, cut, context.canvas, context.pace)) };
  const mask = waterEdge === null ? first : undefined;
  const toned = tone === null ? undefined : clipShownPixels(layer, await paintClipTone(tone, { extent: picture.extent, data: picture.data, mask }, context.pace), colors);
  const shown = toned === undefined ? clipShownPixels(layer, picture.data, colors) : picture.data;
  // 선은 그림 대신 얹는다. 톤을 건 그림과 수채 경계는 선 아래에 남는다. 톤 위의 선은 CSP가 곱하기로 얹으므로 흰 바탕이 보이지 않는다.
  const drawn = line === null ? undefined : clipShownPixels(layer, await paintClipPictureLine(line, layer, cut, tone !== null, context.pace), colors);
  const beneath = toned ?? (waterEdge === null ? undefined : shown);
  const replaced = drawn === undefined || beneath === undefined ? (drawn ?? toned) : layClipPainted({ extent: source.extent, data: drawn }, { extent: picture.extent, data: beneath });
  // CSP가 테두리와 그림을 하나씩 얹는 레이어는, 옅은 그림에 테두리가 비치게 불투명도를 미리 건다. 클리핑의 기준은 둘을 불투명하게 합친 다음 한 번만 얹는다.
  const isFaded = edge !== null && !edge.followsOpacity && !context.layers.some(({ clipBase }) => clipBase === layer.index);
  const joined = edge === null ? null : await joinClipEdge(edge, { picture, shown, mask, replaced, opacity: isFaded ? own : 1 }, context.pace);
  const { extent, data } = joined ?? { extent: picture.extent, data: replaced ?? (mask === undefined ? shown : maskedPixels(shown, mask)) };
  const opacity = joined !== null && isFaded ? 1 : own;
  const transforms = clipLayerTransforms(context.layers, layer, picture.transforms);
  const pixels = blend.isBaked && data === picture.data ? data.slice() : data;
  if (blend.isBaked) {
    const ground = await groundOf();
    const coverAt = ground === null ? undefined : coverSampler(extent, transforms, ground, extent);
    bakeClipAlpha(pixels, opacity, coverAt && ((pixel) => coverAt(pixel % extent.width, Math.floor(pixel / extent.width))));
  }
  const box = clipImageBox(extent, transforms, context.scale, notes);
  const pixel = box.width / extent.width;
  const src = await context.encodeRgba(pixels, extent.width, extent.height, pixel);
  const effectNotes = [...(tone === null ? [] : clipToneNotes(tone)), ...(waterEdge === null ? [] : [CLIP_WATER_EDGE_NOTE]), ...(line === null ? [] : clipLineNotes(layer))];
  const image = { src, box, blend, opacity: blend.isBaked ? 1 : opacity, isEdged: joined !== null, effectNotes };
  const isMaskOff = layer.mask !== null && !layer.mask.enabled;
  const cover = await coverOf();
  if (cover === null) {
    const maskSrc = first === undefined ? await clipLayerMaskSrc(layer, { extent, transforms: picture.transforms }, context, pixel) : undefined;
    return { ...image, maskSrc, ...(isMaskOff ? { maskEnabled: false } : {}) };
  }
  if (isMaskOff) notes.add(NOTE_MASK_OFF);
  return { ...image, maskSrc: await clipCoverMaskSrc(extent, transforms, cover, context.encodeRgba) };
}
