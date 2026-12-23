/**
 * `.clip` 벡터 레이어의 획을 CSP가 찍는 대로 칠해 그림 한 장으로 옮긴다.
 *
 * 종이 질감, 부드러운 끝, 거친 끝 모양 그림, 띄엄띄엄 찍기, 자리마다 달라지는 진하기, 연한 지우개는 Studio의 선으로 나타낼 수 없다. 그런 획은 채움과 다른
 * 획까지 차례로 얹어 보이는 모양 그대로 그림을 만든다. 속이 찬 굳은 펜으로만 그린 획은 고칠 수 있게 선으로 남긴다(`clip-stroke-convert.ts`). 찍는 식은
 * `packages/studio-format-gateway/src/chunked-sqlite-stroke-sheet.ts`에 있다.
 */
import { CLIP_BRUSH_EFFECTOR_FLAG } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush";
import { CLIP_BRUSH_TEXTURE_FLAG } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-texture";
import { isClipSolidBrushTip, type ClipBrushPictures } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips";
import type { ClipBrushEffector, ClipBrushStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-types";
import type { ClipFillStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-fill-style";
import { isClipRibbonStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-ribbon";
import { CLIP_STROKE_COMPOSITE, createClipStrokeSheet, type ClipStrokeArea, type ClipStrokeSheet } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-stroke-sheet";
import { CLIP_VECTOR_POINT_VALUE, type ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import { isClipVectorPathFinite } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-path";
import { isClipEraserStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import { clipHexColor } from "./clip-element-meta";
import { clipFillShape } from "./clip-fill-convert";
import { CLIP_PAGE_TOLERANCE, clipInkBounds, clipInkStroke } from "./clip-ink";
import type { ClipPagePicture } from "./clip-page-picture";
import { MAX_CLIP_PAINTED_PIXELS, type ClipCanvas } from "./clip-painted-layer";
import { paintClipInk, paintClipRings, type ClipPlane, type ClipPlaneGrid } from "./clip-plane";
import { clipRibbonPicture, type ClipRibbonContext } from "./clip-ribbon-convert";
import type { ClipVectorBudget } from "./clip-stroke-convert";
import { clipStrokeLine } from "./clip-stroke-line";

export interface ClipStrokePaintContext extends ClipRibbonContext {
  readonly canvas: ClipCanvas;
  readonly brushStyles: ReadonlyMap<number, ClipBrushStyle> | null;
  readonly fillStyles: ReadonlyMap<number, ClipFillStyle> | null;
  readonly budget: ClipVectorBudget;
  /** 화소마다 거는 레이어 효과가 있어 레이어를 어차피 그림으로 옮기는지. */
  readonly needsPicture?: boolean;
}

/** 이어진 획들과, 그것을 그림으로 칠하는지. */
export interface ClipStrokePart {
  readonly objects: readonly ClipVectorObject[];
  readonly isPainted: boolean;
}

export interface ClipPaintedStrokes {
  /** 칠한 그림. 캔버스 안에 남은 것이 없으면 null이다. 획의 불투명도까지 들어 있다. */
  readonly picture: ClipPagePicture | null;
  /** 원본과 다르게 가져온 것(사용자가 읽을 문장). */
  readonly notes: readonly string[];
}

/** 획을 옮길 때 알리는 말. */
export const CLIP_STROKE_NOTE = {
  painted: "브러시 질감, 지우개 자국 또는 합성 방식이 있는 획은 이미지로 가져왔어요. 획을 하나씩 고칠 수는 없어요.",
  texture: "브러시 질감은 복원되지 않고 일반 선으로 가져왔어요.",
  missingStyle: "브러시 설정을 찾지 못한 획은 굵기만 맞춰 가져왔어요.",
  composite: "브러시의 합성 모드는 Studio 획에 없어 일반 합성으로 가져왔어요.",
  broken: "좌표가 잘못된 획은 가져오지 못했어요.",
  tooMany: "획이 너무 많거나 복잡해 일부를 가져오지 못했어요.",
} as const;

/** 그림으로 칠할 것과 선으로 남길 것이 이보다 여러 번 바뀌면 처음 칠할 획부터 마지막 칠할 획까지를 그림 한 장으로 칠한다. */
const MAX_PARTS = 12;
/** 굳기가 이보다 작으면 가장자리가 부드러운 끝이다. */
const HARD_TIP = 0.99;
/** 찍는 간격이 지름의 이 비율보다 넓으면 찍은 자국이 따로 보인다. */
const DENSE_INTERVAL = 0.3;
/** 진하기가 이보다 크면 다 진한 것으로 본다. */
const FULL_FLOW = 0.99;
/** 끝이 브러시 크기의 몇 배까지 닿는지. 부드러운 끝은 1.5배까지 커지고, 돌린 그림의 모서리는 √2배까지 간다. */
const TIP_REACH = 1.5;

const { pressure, tilt, velocity, random, fade } = CLIP_BRUSH_EFFECTOR_FLAG;
/** 획을 따라 값이 달라지게 하는 입력. */
const VARYING_INPUTS = pressure | tilt | velocity | random | fade;

const isEnabled = (effector: ClipBrushEffector | null): effector is ClipBrushEffector => effector !== null && (effector.flags & CLIP_BRUSH_EFFECTOR_FLAG.enabled) !== 0;
/** 켜져 있고, 획을 따라 달라지는 효과인지. */
const varies = (effector: ClipBrushEffector | null): boolean => isEnabled(effector) && (effector.flags & VARYING_INPUTS) !== 0;

/** 점마다 둔 진하기 배율의 범위. 흐름 효과가 꺼져 있거나 점의 칸을 싣지 않았으면 배율을 쓰지 않는다. */
function pointOpacities({ points: { count, details } }: ClipVectorObject, { effectors }: ClipBrushStyle): { readonly least: number; readonly most: number } {
  if (details === null || count === 0 || !isEnabled(effectors.FlowEffector)) return { least: 1, most: 1 };
  const { stride, opacity } = CLIP_VECTOR_POINT_VALUE;
  let [least, most] = [Infinity, -Infinity];
  for (let index = 0; index < count; index += 1) {
    const value = details.values[index * stride + opacity]!;
    least = Math.min(least, value);
    most = Math.max(most, value);
  }
  return { least, most };
}

const isTextured = ({ TextureFlag, TexturePattern }: ClipBrushStyle["integers"]): boolean => (TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.enabled) !== 0 && TexturePattern !== 0;

/** 찍은 자국이 선과 다르게 보이는 설정인지: 부드럽거나 거친 끝, 띄엄띄엄 찍기, 획을 따라 달라지는 진하기. */
function isRough({ integers, values, effectors }: ClipBrushStyle, brushPictures: ClipBrushPictures | null): boolean {
  if ((integers.StyleFlag & 0x10) !== 0) {
    const tips = brushPictures?.tips.get(integers.PatternStyle);
    if (tips === undefined || !isClipSolidBrushTip(tips)) return true;
  } else if (values.Hardness < HARD_TIP) return true;
  return (integers.AutoIntervalType === 0 && values.IntervalBase > DENSE_INTERVAL) || varies(effectors.FlowEffector) || varies(effectors.OpacityEffector);
}

/** 선 하나로 옮기면 모양이 달라지는 설정인지: 자국이 거친 것과 리본, 종이 질감, 이중 브러시, 분사. */
export function hasClipBrushTexture(style: ClipBrushStyle, brushPictures: ClipBrushPictures | null): boolean {
  const { integers, dualStyle } = style;
  return (integers.StyleFlag & 0x20) !== 0 || integers.SprayFlag !== 0 || dualStyle !== null || isTextured(integers) || isRough(style, brushPictures);
}

/** 획 하나를 선으로 옮기거나 일반 합성으로 얹을 때 원본과 달라지는 것. */
export function clipStrokeNotes(style: ClipBrushStyle | null, { brushStyles, brushPictures }: Pick<ClipStrokePaintContext, "brushStyles" | "brushPictures">, isLine: boolean): readonly string[] {
  if (style === null) return isLine ? [brushStyles === null ? CLIP_STROKE_NOTE.texture : CLIP_STROKE_NOTE.missingStyle] : [];
  const { CompositeMode } = style.integers;
  // 알파 바꾸기는 찍어서 칠할 때만 지원한다. 선으로 돌아가면 일반 합성으로 바뀐다.
  const isPlain = CompositeMode === 0 || (!isLine && CompositeMode === CLIP_STROKE_COMPOSITE.replaceAlpha) || CompositeMode === CLIP_STROKE_COMPOSITE.erase;
  return [...(isLine && hasClipBrushTexture(style, brushPictures) ? [CLIP_STROKE_NOTE.texture] : []), ...(isPlain ? [] : [CLIP_STROKE_NOTE.composite])];
}

/** 찍어서 칠하면 선보다 원본에 가까워지는 획인지. 찍을 수 없는 설정이나, 끝 모양과 질감의 그림을 찾지 못한 설정은 칠해도 나아지지 않는다. */
function gainsFromStamps(object: ClipVectorObject, style: ClipBrushStyle, brushPictures: ClipBrushPictures | null): boolean {
  const { integers, dualStyle } = style;
  if (isClipRibbonStyle(style) || dualStyle !== null || (integers.SprayFlag & 1) !== 0) return false;
  if ((integers.StyleFlag & 0x10) !== 0 && brushPictures?.tips.get(integers.PatternStyle)?.images.some((image) => image !== null) !== true) return false;
  const { least, most } = pointOpacities(object, style);
  return isRough(style, brushPictures) || most - least > 1 - FULL_FLOW || (isTextured(integers) && brushPictures?.textures.has(integers.TexturePattern) === true);
}

/** 이웃한 획끼리 묶는다. */
function partsOf(objects: readonly ClipVectorObject[], painted: readonly boolean[]): readonly ClipStrokePart[] {
  const parts: { objects: ClipVectorObject[]; readonly isPainted: boolean }[] = [];
  objects.forEach((object, index) => {
    const last = parts.at(-1);
    if (last?.isPainted === painted[index]) last.objects.push(object);
    else parts.push({ objects: [object], isPainted: painted[index]! });
  });
  return parts;
}

/**
 * 획들을 그림으로 칠할 것과 선으로 남길 것으로 나눈다. 연한 지우개, 채움을 지우는 지우개, 칠한 획을 지우는 지우개가 있으면 처음부터 그 지우개까지를 함께
 * 칠한다. 칠할 획 사이에 낀 선이 칠할 획보다 적으면 그 선까지 그림 한 장으로 칠한다.
 */
export function splitClipStrokes(
  objects: readonly ClipVectorObject[],
  hasFill: boolean,
  { brushStyles, brushPictures, needsPicture }: Pick<ClipStrokePaintContext, "brushStyles" | "brushPictures" | "needsPicture">,
): readonly ClipStrokePart[] {
  if (objects.length === 0) return [];
  if (needsPicture === true) return [{ objects, isPainted: true }];
  let hasStamps = false;
  let erased = 0;
  const isStamped = objects.map((object, index) => {
    const style = object.brushStyleId === null ? undefined : brushStyles?.get(object.brushStyleId);
    if (style === undefined || !(object.opacity > 0)) return false;
    const isOwn = gainsFromStamps(object, style, brushPictures);
    const flow = isEnabled(style.effectors.FlowEffector) ? style.values.FlowBase * pointOpacities(object, style).least : 1;
    if (style.integers.CompositeMode === CLIP_STROKE_COMPOSITE.replaceAlpha ||
        (isClipEraserStyle(style) && (hasFill || hasStamps || isOwn || object.opacity * flow < FULL_FLOW))) erased = index + 1;
    hasStamps ||= isOwn;
    return isOwn;
  });
  const painted = isStamped.map((isOwn, index) => isOwn || index < erased);
  const parts = partsOf(objects, painted);
  const [from, to] = [painted.indexOf(true), painted.lastIndexOf(true) + 1];
  const between = painted.slice(from, to).filter((isPainted) => !isPainted).length;
  if (from === -1 || (between * 2 >= to - from && parts.length <= MAX_PARTS)) return parts;
  return partsOf(objects, painted.map((_isPainted, index) => index >= from && index < to));
}

/** 획과 채움이 닿는 캔버스의 칸. 저장된 사각형에, 점에서 가장 굵은 끝이 닿는 곳을 더한다. 캔버스 안에 닿는 것이 없으면 null이다. */
function strokeArea(objects: readonly ClipVectorObject[], { canvas, offsetX, offsetY }: Pick<ClipStrokePaintContext, "canvas" | "offsetX" | "offsetY">): ClipStrokeArea | null {
  const area = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  const reach = (left: number, top: number, right: number, bottom: number): void => {
    // 유한하지 않은 자리는 넓히지 않는다.
    if (Number.isFinite(left)) area.left = Math.min(area.left, left);
    if (Number.isFinite(top)) area.top = Math.min(area.top, top);
    if (Number.isFinite(right)) area.right = Math.max(area.right, right);
    if (Number.isFinite(bottom)) area.bottom = Math.max(area.bottom, bottom);
  };
  for (const object of objects) {
    if (!isClipVectorPathFinite(object)) continue;
    const { bounds, points, brushSize } = object;
    reach(bounds.left, bounds.top, bounds.right, bounds.bottom);
    const { stride, width } = CLIP_VECTOR_POINT_VALUE;
    for (let index = 0; index < points.count; index += 1) {
      const size = (brushSize ?? 0) * Math.max(1, points.details?.values[index * stride + width] ?? 1) * TIP_REACH;
      reach(points.x[index]! - size, points.y[index]! - size, points.x[index]! + size, points.y[index]! + size);
    }
  }
  const x = Math.max(0, Math.floor(area.left + offsetX) - 1);
  const y = Math.max(0, Math.floor(area.top + offsetY) - 1);
  const width = Math.min(canvas.width, Math.ceil(area.right + offsetX) + 1) - x;
  const height = Math.min(canvas.height, Math.ceil(area.bottom + offsetY) + 1) - y;
  return width > 0 && height > 0 ? { x, y, width, height } : null;
}

/** `paint`가 칠한 칸을 한 가지 색으로 얹는다. `box`는 칠하는 곳을 감싼 네모(캔버스 화소)다. */
function layPlane(
  sheet: ClipStrokeSheet,
  box: { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number },
  color: number,
  { opacity, isEraser }: { readonly opacity: number; readonly isEraser: boolean },
  paint: (plane: ClipPlane, grid: ClipPlaneGrid, x: number, y: number) => void,
): void {
  const { area } = sheet;
  const [x, y] = [Math.max(area.x, Math.floor(box.left)), Math.max(area.y, Math.floor(box.top))];
  const width = Math.min(area.x + area.width, Math.ceil(box.right)) - x;
  const height = Math.min(area.y + area.height, Math.ceil(box.bottom)) - y;
  if (!(width > 0) || !(height > 0)) return;
  const plane = new Uint8Array(width * height);
  paint(plane, { step: 1, width, height, density: 1 }, x, y);
  const data = new Uint8Array(plane.length * 4);
  for (let index = 0; index < plane.length; index += 1) data.set([color >> 16, (color >> 8) & 255, color & 255, plane[index]!], index * 4);
  sheet.lay({ x, y, pixel: 1, width, height, data }, opacity, isEraser);
}

/** 칠한 곳을 감싼 그림. 칠한 곳이 없으면 null이다. */
function trimSheet({ area: { x, y, width, height }, data }: ClipStrokeSheet): (ClipStrokeArea & { readonly data: Uint8Array }) | null {
  let [left, top, right, bottom] = [width, height, 0, 0];
  for (let row = 0; row < height; row += 1) {
    const start = row * width * 4 + 3;
    let first = 0;
    while (first < width && data[start + first * 4] === 0) first += 1;
    if (first === width) continue;
    let last = width - 1;
    while (data[start + last * 4] === 0) last -= 1;
    left = Math.min(left, first);
    right = Math.max(right, last + 1);
    top = Math.min(top, row);
    bottom = row + 1;
  }
  if (right === 0) return null;
  if (left === 0 && top === 0 && right === width && bottom === height) return { x, y, width, height, data };
  const trimmed = new Uint8Array((right - left) * (bottom - top) * 4);
  for (let row = top; row < bottom; row += 1) trimmed.set(data.subarray((row * width + left) * 4, (row * width + right) * 4), (row - top) * (right - left) * 4);
  return { x: x + left, y: y + top, width: right - left, height: bottom - top, data: trimmed };
}

/** 채움 위에 획을 차례로 얹은 그림. 남은 양이 모자라 칠할 수 없으면 null이다. */
export async function paintClipStrokes(objects: readonly ClipVectorObject[], fills: readonly ClipVectorObject[], context: ClipStrokePaintContext): Promise<ClipPaintedStrokes | null> {
  const { brushStyles, brushPictures, fillStyles, budget, scale, offsetX, offsetY, isAliased, isCoverageOnly, needsPicture, pace } = context;
  const notes = new Set<string>();
  const area = strokeArea([...fills, ...objects], context);
  if (area === null) return { picture: null, notes: objects.some((object) => object.opacity > 0 && !isClipVectorPathFinite(object)) ? [CLIP_STROKE_NOTE.broken] : [] };
  const pixels = area.width * area.height;
  if (pixels > MAX_CLIP_PAINTED_PIXELS || pixels > budget.sheet.pixels) return null;
  // 실패 후 선으로 돌아가더라도 이미 할당한 화소는 문서 예산에서 센다.
  budget.sheet.pixels -= pixels;
  const sheet = createClipStrokeSheet(area, { brushPictures, offsetX, offsetY, isAliased, isCoverageOnly, budget: budget.sheet, pace });
  /** 캔버스의 화소 그대로 옮기는 자리. 색은 다 칠한 뒤에 한 번만 바꾼다. */
  const placement = { scale: 1, offsetX, offsetY };

  for (const fill of fills) {
    await pace();
    const shape = clipFillShape(fill, fill, { ...placement, fillStyles, budget, colorOf: clipHexColor }, notes);
    if (shape === null) continue;
    const [xs, ys] = [shape.points.filter((_value, index) => index % 2 === 0), shape.points.filter((_value, index) => index % 2 === 1)];
    layPlane(sheet, clipInkBounds({ x: xs, y: ys, radius: xs.map(() => 0) }), Number.parseInt(shape.color.slice(1), 16), { opacity: shape.opacity, isEraser: false }, (plane, grid, x, y) =>
      paintClipRings(plane, grid, [shape.points.map((value, index) => value - (index % 2 === 0 ? x : y))], "evenodd", 1));
  }
  for (const object of objects) {
    await pace();
    if (!(object.opacity > 0)) continue;
    if (!isClipVectorPathFinite(object)) {
      notes.add(CLIP_STROKE_NOTE.broken);
      continue;
    }
    const style = (object.brushStyleId === null ? undefined : brushStyles?.get(object.brushStyleId)) ?? null;
    const isEraser = isClipEraserStyle(style);
    if (style !== null) {
      const ribbon = await clipRibbonPicture(object, style, { ...context, ...placement, recolor: () => {} });
      if (ribbon === "empty") continue;
      const stamped = ribbon === null ? await sheet.stamp(object, style) : "stamped";
      if (stamped === "over-budget") return null;
      if (ribbon !== null) sheet.lay(ribbon, object.opacity, isEraser);
      if (stamped === "stamped") {
        if (needsPicture !== true) notes.add(CLIP_STROKE_NOTE.painted);
        for (const note of clipStrokeNotes(style, context, false)) notes.add(note);
        if (ribbon !== null && style.integers.CompositeMode === CLIP_STROKE_COMPOSITE.replaceAlpha) notes.add(CLIP_STROKE_NOTE.composite);
        continue;
      }
    }
    // 찍을 수 없는 획은 폭 있는 선으로 얹는다.
    const line = clipStrokeLine(object, style, brushPictures, CLIP_PAGE_TOLERANCE);
    if (line === null) {
      notes.add(CLIP_STROKE_NOTE.tooMany);
      continue;
    }
    const stroke = clipInkStroke(line, placement);
    if (stroke === null) continue;
    for (const note of clipStrokeNotes(style, context, true)) notes.add(note);
    const { r, g, b } = object.mainColor;
    layPlane(sheet, clipInkBounds(stroke.ink), (r << 16) | (g << 8) | b, { opacity: object.opacity * stroke.density, isEraser }, (plane, grid, x, y) =>
      paintClipInk(plane, grid, { x: stroke.ink.x.map((value) => value - x), y: stroke.ink.y.map((value) => value - y), radius: stroke.ink.radius }, 1));
  }
  const shown = trimSheet(sheet);
  if (shown === null) return { picture: null, notes: [...notes] };
  if (needsPicture !== true) notes.add(CLIP_STROKE_NOTE.painted);
  context.recolor(shown.data);
  return { picture: { ...shown, x: shown.x * scale, y: shown.y * scale, pixel: scale }, notes: [...notes] };
}
