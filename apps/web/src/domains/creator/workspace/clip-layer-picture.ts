/**
 * `.clip` 레이어를 그릴 그림을 마련한다: 저장된 화소와, 그 화소에 걸리는 레이어 자신의 변환.
 *
 * 이미지 소재 레이어는 놓기 전의 원본과 놓는 법을 저장한다(`packages/studio-format-gateway/src/chunked-sqlite-material.ts`). 배율과 회전만 있는 소재는
 * 원본을 그대로 이미지 요소로 옮기고 변환을 요소의 칸으로 푼다. 그래서 키워도 원본의 화소가 살아 있다. 이미지 요소로 나타낼 수 없는 것은 CSP가 그리는
 * 식대로 캔버스에 그려 한 장으로 만든다: 되풀이한 무늬, 원근, 화소가 네모나게 보이게 키운 그림, 그리고 놓은 그림의 화소마다 거는 표현색 미리보기와 레이어
 * 효과다.
 */
import type { ClipExtent, ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { invertClipTimelineTransform, type ClipTimelinePoint, type ClipTimelineTransform } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-keyframe";
import {
  clipMaterialBounds,
  clipMaterialCorners,
  clipMaterialLayout,
  isClipMaterialPixelated,
  isClipMaterialUpright,
  paintClipMaterial,
  type ClipMaterialLayout,
} from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-material-paint";
import type { ClipPicture } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-picture";
import { clipEnclosingFolders } from "./clip-folder-groups";

/** 변환기가 받는 레이어 하나의 픽셀·마스크 원본(가져오기 싱크가 모은 값). */
export interface StudioClipLayerMedia {
  /** RGBA8(직선 알파, 가로 우선). `extent` 사각형만큼이다. */
  readonly pixels?: { readonly extent: ClipExtent; readonly data: Uint8Array };
  /** 마스크 값(픽셀당 1바이트). `extent` 사각형만큼이다. */
  readonly mask?: { readonly extent: ClipExtent; readonly data: Uint8Array };
}

export interface ClipLayerPicture {
  /** 변환을 걸기 전에 그림이 있는 캔버스의 칸. */
  readonly extent: ClipExtent;
  /** RGBA8(직선 알파). */
  readonly data: Uint8Array;
  /** 그림에 차례로 거는 레이어 자신의 변환. 바깥 폴더의 변환은 넣지 않는다. */
  readonly transforms: readonly ClipTimelineTransform[];
  /** 원본과 다르게 옮긴 것이 있으면 사용자에게 알릴 말. */
  readonly note: string | null;
  /** 한 번만 놓아 그린 이미지 소재의 둘레. 다른 그림에는 없다. */
  readonly frame?: ClipPictureFrame;
}

export interface ClipPictureFrame {
  /** 변을 따라 도는 차례의 네 귀퉁이(그림의 왼쪽 위에서 잰 화소). */
  readonly corners: readonly ClipTimelinePoint[];
  /** 원본을 키운 배율. 가로와 세로 가운데 큰 쪽이다. */
  readonly enlargement: number;
}

export interface ClipPictures {
  /** 레이어의 그림. 읽은 그림이 없으면 null이다. 부를 때마다 새로 그린다. */
  readonly pictureOf: (layer: ClipLayer) => Promise<ClipLayerPicture | null>;
  readonly hasPicture: (layer: ClipLayer) => boolean;
}

export interface ClipPictureSource {
  readonly layers: readonly ClipLayer[];
  readonly canvas: { readonly width: number; readonly height: number };
  readonly mediaByLayerIndex: ReadonlyMap<number, StudioClipLayerMedia>;
  /** 놓은 그림의 화소마다 거는 것이 있어 캔버스에 그려야 하는 레이어인지. */
  readonly needsCanvas: (layer: ClipLayer) => boolean;
  readonly pace: () => Promise<void>;
}

/** 그려 둘 그림과 원본의 최대 화소 수(B4 600dpi가 들어간다). */
const MAX_PAINTED_PIXELS = 1 << 26;

const NOTE_WARPED = "이미지 소재의 메시·퍼펫 변형은 옮기지 못해, 변형하기 전 모습으로 놓았어요.";
const NOTE_TOO_LARGE = "이미지 소재를 캔버스 크기로 그리기에 너무 커서, 되풀이나 원근 없이 원본을 한 번만 놓았어요.";
const NOTE_PAINTED = "이미지 소재의 되풀이·원근·표현색·레이어 효과는 요소로 나타낼 수 없어, 캔버스에 보이는 만큼 그린 이미지로 가져왔어요.";
const NOTE_RENDERED = "이미지 소재의 원본이나 놓는 법을 읽지 못해, 저장된 그림으로 가져왔어요.";

/** 두 구간이 겹치는 곳. */
const overlap = (a: ClipExtent, b: ClipExtent, axis: "x" | "y", side: "width" | "height"): readonly [start: number, size: number] => {
  const start = Math.max(a[axis], b[axis]);
  return [start, Math.min(a[axis] + a[side], b[axis] + b[side]) - start];
};

/** 저장된 블록만큼 잘려 온 원본을 원래 크기로 편다. */
function wholeOriginal({ extent, data }: { readonly extent: ClipExtent; readonly data: Uint8Array }, origin: ClipTimelinePoint, width: number, height: number): ClipPicture {
  const [left, top] = [extent.x - origin.x, extent.y - origin.y];
  if (left === 0 && top === 0 && extent.width === width && extent.height === height) return { width, height, data };
  const whole = new Uint8Array(width * height * 4);
  for (let row = 0; row < extent.height; row += 1) {
    whole.set(data.subarray(row * extent.width * 4, (row + 1) * extent.width * 4), ((top + row) * width + left) * 4);
  }
  return { width, height, data: whole };
}

export function createClipPictures({ layers, canvas, mediaByLayerIndex, needsCanvas, pace }: ClipPictureSource): ClipPictures {
  const storedOf = (layer: ClipLayer) =>
    mediaByLayerIndex.get(layer.index)?.pixels ?? (layer.pixels === null || layer.extent === null ? undefined : { extent: layer.extent, data: layer.pixels });

  /** `outer`의 변환들을 거쳐 캔버스에 오는 범위(레이어 화소 좌표). 되돌릴 수 없으면 null이다. */
  const visibleArea = ({ placement }: ClipLayer, outer: readonly ClipTimelineTransform[]): ClipExtent | null => {
    const corners = [0, canvas.width].flatMap((x) => [0, canvas.height].map((y) => outer.reduceRight((point, transform) => invertClipTimelineTransform(transform, point), { x, y })));
    const [xs, ys] = [corners.map(({ x }) => x - placement.layerOffsetX), corners.map(({ y }) => y - placement.layerOffsetY)];
    const [x, y] = [Math.floor(Math.min(...xs)), Math.floor(Math.min(...ys))];
    const [width, height] = [Math.ceil(Math.max(...xs)) - x, Math.ceil(Math.max(...ys)) - y];
    return [x, y, width, height].every(Number.isFinite) ? { x, y, width, height } : null;
  };

  /** 그릴 범위. 되풀이하는 방향으로는 보이는 만큼 모두, 아닌 방향으로는 그림이 놓인 만큼이다. */
  const paintedArea = (layer: ClipLayer, layout: ClipMaterialLayout, visible: ClipExtent, width: number, height: number): ClipExtent => {
    const tile = layer.material?.tile ?? null;
    if (tile !== null && !isClipMaterialUpright(layout)) return visible;
    const bounds = clipMaterialBounds(layout, width, height);
    const [x, across] = tile?.across === true ? [visible.x, visible.width] : overlap(bounds, visible, "x", "width");
    const [y, down] = tile?.down === true ? [visible.y, visible.height] : overlap(bounds, visible, "y", "height");
    return { x, y, width: across, height: down };
  };

  const pictureOf = async (layer: ClipLayer): Promise<ClipLayerPicture | null> => {
    const stored = storedOf(layer);
    if (stored === undefined) return null;
    const { material, placement } = layer;
    const own = layer.transform === null ? [] : [layer.transform];
    const layout = clipMaterialLayout(layer);
    if (material === null || material.original === null || layout === null) return { ...stored, transforms: own, note: layer.kind === "image-material" ? NOTE_RENDERED : null };

    const { original, tile, qualityCode, reducesPerspective } = material;
    const isWarped = material.shape !== "place" && layout.corners === null;
    const placed: ClipLayerPicture = { ...stored, transforms: original.placement === null ? own : [original.placement, ...own], note: isWarped ? NOTE_WARPED : null };
    if (tile === null && layer.previewColor === null && layout.corners === null && !isClipMaterialPixelated(layout, qualityCode) && !needsCanvas(layer)) return placed;

    // 자기 키프레임은 놓는 법에 이미 들어 있다. 애니메이션 폴더의 변환만 놓은 그림에 더 걸린다.
    const after = original.placement === null ? [] : own;
    const outer = [...after, ...clipEnclosingFolders(layers, layer).flatMap(({ transform }) => transform ?? [])];
    const visible = visibleArea(layer, outer);
    const width = Math.max(material.width, stored.extent.x + stored.extent.width - original.origin.x);
    const height = Math.max(material.height, stored.extent.y + stored.extent.height - original.origin.y);
    if (visible === null) return placed;
    const area = paintedArea(layer, layout, visible, width, height);
    if (area.width <= 0 || area.height <= 0) return placed;
    if (width * height > MAX_PAINTED_PIXELS || area.width * area.height > MAX_PAINTED_PIXELS) return { ...placed, note: NOTE_TOO_LARGE };
    const picture = wholeOriginal(stored, original.origin, width, height);
    const [leftTop, rightTop, leftBottom, rightBottom] = clipMaterialCorners(layout, material.width, material.height);
    const frame = {
      corners: [leftTop, rightTop, rightBottom, leftBottom].map(({ x, y }) => ({ x: x - area.x, y: y - area.y })),
      enlargement: Math.max(Math.abs(layout.transform.scaleX), Math.abs(layout.transform.scaleY)),
    };
    return {
      extent: { ...area, x: area.x + placement.layerOffsetX, y: area.y + placement.layerOffsetY },
      data: await paintClipMaterial({ picture, layout, tile, qualityCode, reducesPerspective, area }, pace),
      transforms: after,
      note: isWarped ? NOTE_WARPED : NOTE_PAINTED,
      ...(tile === null && !isWarped ? { frame } : {}),
    };
  };

  return { pictureOf, hasPicture: (layer) => storedOf(layer) !== undefined };
}
