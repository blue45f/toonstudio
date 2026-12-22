/**
 * `.clip` 레이어의 저장된 그림을 Studio 이미지 요소의 칸과 마스크로 바꾼다.
 *
 * 그림은 보통 캔버스에 놓인 그대로 저장되어 있다. 키프레임이 켜진 레이어만 변환 전 그림이라(`ClipLayer.transform`), 레이어의 변환과 바깥 폴더들의
 * 변환을 차례로 걸어 이미지 요소의 자리·회전·기울기·뒤집기로 푼다. 식은
 * `packages/studio-format-gateway/src/chunked-sqlite-keyframe.ts`에 있다.
 *
 * Studio의 마스크 그림은 이미지와 같은 칸에 펼쳐지고 알파만 쓰인다. 그래서 그림의 화소마다 마스크 값을 하나씩 뽑아 흰색에 알파로 싣는다.
 */
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import {
  applyClipTimelineTransform,
  invertClipTimelineTransform,
  type ClipTimelinePoint,
  type ClipTimelineTransform,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import { clipEnclosingFolders } from "./clip-folder-groups";
import { SKEW_MAX_DEG, serializeSkewValue } from "./skew";

/** 변환기가 받는 레이어 하나의 픽셀·마스크 원본(가져오기 싱크가 모은 값). */
export interface StudioClipLayerMedia {
  /** RGBA8(직선 알파, 가로 우선). `extent` 사각형만큼이다. */
  readonly pixels?: { readonly extent: ClipExtent; readonly data: Uint8Array };
  /** 마스크 값(픽셀당 1바이트). `extent` 사각형만큼이다. */
  readonly mask?: { readonly extent: ClipExtent; readonly data: Uint8Array };
}

/** RGBA 버퍼를 데이터 URL PNG로 인코딩한다(주입 지점). */
export type StudioClipRgbaEncoder = (rgba: Uint8Array, width: number, height: number) => Promise<string>;

export interface ClipImageContext {
  readonly layers: readonly ClipLayer[];
  /** 원본 1px이 페이지에서 차지하는 길이. */
  readonly scale: number;
  readonly mediaByLayerIndex: ReadonlyMap<number, StudioClipLayerMedia>;
  readonly encodeRgba: StudioClipRgbaEncoder;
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
  readonly box: ClipImageBox;
}

/** 칸의 가장 작은 변(px). 현재 프레임에서 크기가 0인 레이어도 요소로 남긴다. */
const MIN_BOX_SIDE = 0.001;

/** 0.001 단위로 맞춘다. 정수로 맞추면 레이어마다 반 픽셀까지 어긋난다. */
const toMilli = (value: number): number => Math.round(value * 1000) / 1000 + 0;

/** 레이어의 내용에 걸리는 변환들. 안쪽 것부터 차례로 건다. */
export function clipLayerTransforms(layers: readonly ClipLayer[], layer: ClipLayer): readonly ClipTimelineTransform[] {
  return [layer, ...clipEnclosingFolders(layers, layer)].flatMap(({ transform }) => transform ?? []);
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
 * 그림의 화소마다 뽑은 마스크 값. 마스크가 덮지 않는 곳은 기본값이다. 그림과 마스크의 변환이 다르면 화소의 가운데가 놓이는 자리의 값을 뽑는다. 바깥
 * 폴더의 변환은 둘에 똑같이 걸리므로 보지 않는다.
 */
export function clipMaskAlpha(
  extent: ClipExtent,
  mask: { readonly extent: ClipExtent; readonly data: Uint8Array },
  { transform, maskTransform, defaultValue }: Pick<ClipLayer, "transform" | "maskTransform"> & { readonly defaultValue: number },
): Uint8Array {
  const { width, height } = extent;
  const alpha = new Uint8Array(width * height).fill(defaultValue);
  const inMask = (x: number, y: number): ClipTimelinePoint => {
    const point = { x: extent.x + x + 0.5, y: extent.y + y + 0.5 };
    const drawn = transform === null ? point : applyClipTimelineTransform(transform, point);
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

/** 레이어 마스크를 레이어의 그림과 같은 크기로 그린 PNG. 마스크나 그림이 없으면 undefined다. */
export async function clipLayerMaskSrc(layer: ClipLayer, { mediaByLayerIndex, encodeRgba }: ClipImageContext): Promise<string | undefined> {
  const { extent, mask } = layer;
  if (mask === null || extent === null || extent.width <= 0 || extent.height <= 0) return undefined;
  const media = mediaByLayerIndex.get(layer.index)?.mask ?? (mask.values === null ? undefined : { extent: mask.extent, data: mask.values });
  if (media === undefined) return undefined;
  const alpha = clipMaskAlpha(extent, media, { transform: layer.transform, maskTransform: layer.maskTransform, defaultValue: mask.defaultValue });
  return encodeRgba(whiteWithAlpha(alpha), extent.width, extent.height);
}

/** 레이어의 그림과 마스크, 페이지에서의 칸. 읽은 그림이 없으면 null이다. */
export async function clipLayerImage(layer: ClipLayer, context: ClipImageContext, notes: Set<string>): Promise<ClipLayerImage | null> {
  if (layer.extent === null) return null;
  const media = context.mediaByLayerIndex.get(layer.index)?.pixels ?? (layer.pixels === null ? undefined : { extent: layer.extent, data: layer.pixels });
  if (media === undefined) return null;
  const src = await context.encodeRgba(media.data, media.extent.width, media.extent.height);
  const maskSrc = await clipLayerMaskSrc(layer, context);
  return { src, maskSrc, box: clipImageBox(layer.extent, clipLayerTransforms(context.layers, layer), context.scale, notes) };
}
