/**
 * 큰 그림을 화면에 그릴 때 화면용으로 줄여 둔 그림을 골라 그린다.
 *
 * 화면이 아닌 캔버스에는 늘 원본을 그린다. 내보내기, 섬네일, 색 뽑기의 결과는 줄여 둔 그림이 있든 없든 같다.
 */
import { studioPlaneAreaOf } from "../canvas/studio-canvas-planes";
import { isStudioRasterCapturing, isStudioRasterPreviewing } from "./studio-raster-presentation-cache";
import {
  addStudioScreenPicture, isStudioScreenPictureCandidate, isStudioScreenPictureReady, noteStudioPictureNeed, readStudioPngSize, resizeStudioScreenPicture,
  STUDIO_PICTURE_DENSITY, STUDIO_PICTURE_SLACK, studioScreenPictureSheets, type StudioPictureArea, type StudioPictureSheet, type StudioScreenPictureUser,
} from "./studio-screen-picture-pool";

import type { Canvas } from "konva/lib/Canvas";
import type { Context } from "konva/lib/Context";
import type { Node } from "konva/lib/Node";
import type { Shape } from "konva/lib/Shape";
import type { Image as KonvaImage } from "konva/lib/shapes/Image";

export interface StudioScreenPicture {
  /** 그림을 맡기고, 보여도 되는지가 바뀔 때마다 `onChange`를 부른다. 돌려준 함수로 놓는다. */
  readonly subscribe: (onChange: () => void) => () => void;
  readonly isReady: () => boolean;
  /** 그림이 놓인 크기(문서 px)를 알린다. */
  readonly place: (width: number, height: number) => void;
  readonly draw: (context: Context, shape: Shape) => void;
}

/** 그림 노드에 매다는 화면용 그림. 노드가 `image`를 그릴 때만 쓴다. */
export interface StudioScreenPictureOnNode {
  readonly image: CanvasImageSource;
  readonly draw: StudioScreenPicture["draw"];
}
const ON_NODE = "studioScreenPicture";

/**
 * 그림 노드의 `sceneFunc`. 무엇을 그릴지는 그릴 때 고르고, 노드가 사는 동안 이 함수 하나만 건다.
 *
 * React가 `sceneFunc`를 바꾸면, 긋고 있는 획을 보이려고 잠시 갈아 끼운 것(`studio-image-patch-painter`)이 지워져 획이 보이지 않는다.
 */
function drawImageNode(context: Context, shape: Shape): void {
  const picture = shape.getAttr(ON_NODE) as StudioScreenPictureOnNode | undefined;
  if (picture !== undefined && shape.getAttr("image") === picture.image) picture.draw(context, shape);
  else (shape as KonvaImage)._sceneFunc(context);
}
/** 그림 노드에 펼치는 속성. */
export const studioImageNodeProps = (picture: StudioScreenPictureOnNode | undefined) => ({ sceneFunc: drawImageNode, [ON_NODE]: picture });

/** 화면의 화소 비율로 보는 최대. 비율이 3인 휴대폰도 페이지를 줄여서 보므로 충분하다. */
const MAX_SCREEN_RATIO = 2;
/** 미리보기에서 바탕이 모자라도 참는 배수. 뜬 그림은 놓일 자리보다 촘촘해서 이만큼은 눈에 띄지 않는다. */
const PREVIEW_SLACK = 1.4;

/**
 * 사람이 보는 캔버스인지. 묶음을 합치는 장은 레이어의 캔버스에 매달려 있고, 묶음의 캐시는 만드는 동안 표시가 붙는다. 둘 다 아니면 출력용이다.
 */
function surfaceOf({ canvas }: Context, shape: Shape): "screen" | "cache" | "preview" | "output" {
  if (isStudioRasterCapturing()) return "output";
  if (isStudioRasterPreviewing()) return "preview";
  for (let node: Node | null = shape; node; node = node.getParent()) if (node._isUnderCache) return "cache";
  let sheet: Canvas | undefined = shape.getLayer()?.getCanvas();
  while (sheet && sheet !== canvas) sheet = Reflect.get(sheet, "_isolationCanvas") as Canvas | undefined;
  return sheet ? "screen" : "output";
}

type Matrix = Pick<DOMMatrix, "a" | "b" | "c" | "d" | "e" | "f">;

/** 캔버스에 들어오는 곳을 원본 화소로 잰다. 회전했으면 그것을 두르는 네모다. 보이지 않으면 null이다. */
function visibleArea(canvas: Canvas, { a, b, c, d, e, f }: Matrix, scaleX: number, scaleY: number, original: StudioScreenPictureUser): StudioPictureArea | null {
  const { width, height } = studioPlaneAreaOf(canvas)?.area ?? canvas;
  const determinant = a * d - b * c;
  if (determinant === 0) return null;
  const corners = [[0, 0], [width, 0], [0, height], [width, height]].map(([x = 0, y = 0]) => [
    (d * (x - e) - c * (y - f)) / determinant / scaleX,
    (a * (y - f) - b * (x - e)) / determinant / scaleY,
  ]);
  const [xs, ys] = [corners.map(([x = 0]) => x), corners.map(([, y = 0]) => y)];
  const [left, top] = [Math.max(0, Math.floor(Math.min(...xs))), Math.max(0, Math.floor(Math.min(...ys)))];
  const area = { x: left, y: top, width: Math.min(original.width, Math.ceil(Math.max(...xs))) - left, height: Math.min(original.height, Math.ceil(Math.max(...ys))) - top };
  return area.width > 0 && area.height > 0 ? area : null;
}

/** `sheet`를 원본의 제자리에 그린다. */
function paint(context: Context, { bitmap, area }: StudioPictureSheet, scaleX: number, scaleY: number): void {
  context.drawImage(bitmap, area.x * scaleX, area.y * scaleY, area.width * scaleX, area.height * scaleY);
}

/**
 * 자세한 그림이 보이는 곳의 일부만 덮을 때, 그 안에는 자세한 그림을 그리고 둘레는 바탕으로 채운다.
 *
 * 캔버스를 네모 다섯으로 나눠 하나씩 오려 그린다. 그러면 그림 바깥까지 지우는 합성 모드(`source-in`)도 옆 네모를 건드리지 않는다. 나누는 줄은
 * 화면 화소에 맞춘다. 화소의 가운데를 지나면 두 그림이 그 줄을 반씩 덮어 옅은 금이 간다.
 */
function paintParts(context: Context, base: StudioPictureSheet, detail: StudioPictureSheet, { a, d, e, f }: Matrix, scaleX: number, scaleY: number): void {
  const { width, height } = context.canvas;
  const inside = (from: number, length: number, scale: number, offset: number, limit: number): readonly [start: number, end: number] => {
    const ends = [from * scale + offset, (from + length) * scale + offset];
    const start = Math.min(limit, Math.max(0, Math.ceil(Math.min(...ends))));
    return [start, Math.min(limit, Math.max(start, Math.floor(Math.max(...ends))))];
  };
  const [left, right] = inside(detail.area.x, detail.area.width, a * scaleX, e, width);
  const [top, bottom] = inside(detail.area.y, detail.area.height, d * scaleY, f, height);
  const part = (sheet: StudioPictureSheet, x: number, y: number, endX: number, endY: number) => {
    if (endX <= x || endY <= y) return;
    context.save();
    context.beginPath();
    context.rect((x - e) / a, (y - f) / d, (endX - x) / a, (endY - y) / d);
    context.clip();
    paint(context, sheet, scaleX, scaleY);
    context.restore();
  };
  part(base, 0, 0, width, top);
  part(base, 0, bottom, width, height);
  part(base, 0, top, left, bottom);
  part(base, right, top, width, bottom);
  part(detail, left, top, right, bottom);
}

/** 화면용으로 맡을 만한 PNG가 아니면 null이다. 부르는 것만으로는 아무것도 시작하지 않는다. */
export function createStudioScreenPicture(src: string): StudioScreenPicture | null {
  const size = readStudioPngSize(src);
  if (size === null || !isStudioScreenPictureCandidate(size)) return null;
  let onChange: (() => void) | null = null;
  let drawn: Shape | null = null;
  const user: StudioScreenPictureUser = {
    src, ...size, wanted: 0, need: undefined,
    notify: () => {
      onChange?.();
      drawn?.getLayer()?.batchDraw();
    },
  };

  return {
    subscribe: (listener) => {
      onChange = listener;
      const remove = addStudioScreenPicture(user);
      return () => {
        onChange = null;
        drawn = null;
        remove();
      };
    },
    isReady: () => isStudioScreenPictureReady(user),
    place: (width, height) => {
      const density = Math.min(globalThis.devicePixelRatio || 1, MAX_SCREEN_RATIO) * STUDIO_PICTURE_DENSITY;
      resizeStudioScreenPicture(user, width * height * density * density);
    },
    draw: (context, shape) => {
      const [width, height] = [shape.width(), shape.height()];
      const drawOriginal = () => {
        const original = shape.getAttr("image") as CanvasImageSource | undefined;
        if (original) context.drawImage(original, 0, 0, width, height);
      };
      const { base, detail } = studioScreenPictureSheets(user);
      const surface = surfaceOf(context, shape);
      if (surface === "output" || base === null) { drawOriginal(); return; }
      if (surface === "screen") drawn = shape;
      const matrix = context._context.getTransform();
      const [scaleX, scaleY] = [width / size.width, height / size.height];
      /** 놓인 자리를 꼭 채우는 비율. */
      const least = Math.max(Math.hypot(matrix.a, matrix.b) * scaleX, Math.hypot(matrix.c, matrix.d) * scaleY);
      // 캐시는 만든 뒤에 오래 쓰고, 미리보기는 한 번 떠서 그대로 둔다. 바탕으로 모자라면 원본을 담는다.
      if (surface === "cache" || surface === "preview") {
        noteStudioPictureNeed(user, null);
        if (least <= base.share * (surface === "preview" ? PREVIEW_SLACK : 1)) paint(context, base, scaleX, scaleY);
        else drawOriginal();
        return;
      }
      const share = Math.min(1, least * STUDIO_PICTURE_DENSITY);
      const isEnough = share <= base.share * STUDIO_PICTURE_SLACK;
      // 그림자는 그림 전체를 봐야 하므로, 보이지 않는 곳까지 자세히 만들고 조각은 쓰지 않는다.
      const isWhole = shape.hasShadow();
      const area = isEnough ? null : isWhole ? { x: 0, y: 0, ...size } : visibleArea(context.canvas, matrix, scaleX, scaleY, user);
      noteStudioPictureNeed(user, area && { area, share });
      if (area === null || detail === null) paint(context, base, scaleX, scaleY);
      else if (contains(detail.area, area)) paint(context, detail, scaleX, scaleY);
      else if (!isWhole && matrix.b === 0 && matrix.c === 0) paintParts(context, base, detail, matrix, scaleX, scaleY);
      else paint(context, base, scaleX, scaleY);
    },
  };
}

function contains(outer: StudioPictureArea, inner: StudioPictureArea): boolean {
  return outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;
}
