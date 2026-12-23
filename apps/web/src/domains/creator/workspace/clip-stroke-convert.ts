/**
 * `.clip` 벡터 레이어의 획 목록을 Studio에 놓을 선과 그림으로 바꾼다.
 *
 * 획마다 CSP가 찍는 폭과 진하기를 구해 페이지 좌표의 선으로 옮긴다(`clip-stroke-line.ts`). 선으로 나타낼 수 없는 획은 찍는 대로 칠한 그림으로
 * (`clip-stroke-paint.ts`), 끝 모양 그림을 이어 붙이는 리본 브러시의 획은 획마다 칠한 그림으로 옮긴다(`clip-ribbon-convert.ts`). 지우개 획은 남기지 않고
 * 앞선 획에서 그 자리를 지운다(`clip-stroke-eraser.ts`). 잘려 나뉜 획은 선이 여러 개가 된다. 옮기지 못한 것은 레이어마다 한 번씩 이유를 남긴다.
 */
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import { isClipVectorPathFinite } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-path";
import { CLIP_STROKE_COMPOSITE } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-stroke-sheet";
import { isClipEraserStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import { CLIP_PAGE_TOLERANCE, clipInkBounds, clipInkStroke, isClipInkPieceVisible, simplifyClipInk, type ClipInk, type ClipInkBounds } from "./clip-ink";
import type { ClipEraseBudget } from "./clip-ink-erase";
import type { ClipPagePicture } from "./clip-page-picture";
import { clipRibbonPicture } from "./clip-ribbon-convert";
import { clipLineEraser, clipPictureEraser, type ClipMadeEraser, type ClipStrokeEraser } from "./clip-stroke-eraser";
import { clipStrokeLine } from "./clip-stroke-line";
import { CLIP_STROKE_NOTE, clipStrokeNotes, paintClipStrokes, splitClipStrokes, type ClipStrokePaintContext } from "./clip-stroke-paint";

/** 문서 하나에서 벡터를 옮길 때 쓸 수 있는 남은 양. */
export interface ClipVectorBudget {
  /** 요소에 실을 꼭짓점 수. */
  vertices: number;
  /** 리본을 칠할 화소 수. */
  pixels: number;
  /** 획을 찍어 얹을 그림의 화소 수와, 겹쳐 찍는 것까지 센 화소 수. */
  readonly sheet: { pixels: number; stampedPixels: number };
  readonly erase: ClipEraseBudget;
}

export function createClipVectorBudget(): ClipVectorBudget {
  return { vertices: 1_000_000, pixels: 1 << 26, sheet: { pixels: 1 << 29, stampedPixels: 6_000_000_000 }, erase: { checks: 50_000_000 } };
}

export type ClipStrokeContext = ClipStrokePaintContext;

/** 획에서 나온 선 하나나, 획을 칠한 그림. 레이어의 불투명도는 들어 있지 않다. */
export type ClipConvertedStroke =
  | { readonly object: ClipVectorObject; readonly ink: ClipInk; /** 선의 진하기(0~1). 획의 불투명도는 들어 있지 않다. */ readonly density: number }
  | { readonly picture: ClipPagePicture; readonly opacity: number };

export interface ClipConvertedStrokes {
  readonly strokes: readonly ClipConvertedStroke[];
  /** 채움까지 그림에 함께 칠했는지. 참이면 채움을 따로 놓지 않는다. */
  readonly paintsFills: boolean;
  /** 채움을 지우지 못한 지우개 획이 있는지. */
  readonly missesFills: boolean;
  /** 원본과 다르게 가져온 것(사용자가 읽을 문장). */
  readonly notes: readonly string[];
}

const NOTE = {
  ...CLIP_STROKE_NOTE,
  ribbon: "그림을 이어 붙이는 리본 브러시의 획은 보이는 모양 그대로 이미지로 가져왔어요. Studio에서 굵기나 색을 바꿀 수는 없어요.",
  erased: "지우개로 지운 자리는 앞선 획을 잘라서 가져왔어요.",
  faintEraser: "연한 지우개 획은 적용하지 못해 원본보다 진하게 보일 수 있어요.",
  eraseLimit: "지우개 획이 너무 많아 일부는 적용하지 못했어요.",
} as const;

/** 요소에 실을 수 있는 좌표의 크기(페이지 px). 문서 검사와 같은 한도다. */
const MAX_COORDINATE = 10_000_000;

/** 지금까지 그린 획 하나. 지우개가 지나가면 남은 것으로 바뀐다. */
type DrawnStroke =
  | { readonly object: ClipVectorObject; readonly bounds: ClipInkBounds; readonly density: number; pieces: readonly ClipInk[] }
  | { readonly opacity: number; readonly bounds: Omit<ClipInkBounds, "widest">; picture: ClipPagePicture | null };

const isWithinReach = ({ left, top, right, bottom }: Omit<ClipInkBounds, "widest">): boolean => Math.max(-left, -top, right, bottom) <= MAX_COORDINATE;

const pictureBounds = ({ x, y, width, height, pixel }: ClipPagePicture): Omit<ClipInkBounds, "widest"> => ({ left: x, top: y, right: x + width * pixel, bottom: y + height * pixel });

/** 획들을 옮긴다. `fills`는 획 아래에 놓이는 채움이고, 지우개가 채움을 지우면 획과 함께 그림으로 칠한다. */
export async function convertClipStrokes(objects: readonly ClipVectorObject[], context: ClipStrokeContext, fills: readonly ClipVectorObject[] = []): Promise<ClipConvertedStrokes> {
  const { scale, brushStyles, brushPictures, budget, pace } = context;
  const notes = new Set<string>();
  const drawn: DrawnStroke[] = [];
  let hasEraser = false;
  let eraseLimited = false;
  let paintsFills = false;

  const erase = async (eraser: ClipStrokeEraser): Promise<void> => {
    for (const stroke of drawn) {
      const { left, top, right, bottom } = stroke.bounds;
      if (eraser.left >= right || eraser.right <= left || eraser.top >= bottom || eraser.bottom <= top) continue;
      await pace();
      if ("picture" in stroke) {
        stroke.picture = stroke.picture === null ? null : eraser.erasePicture(stroke.picture);
        continue;
      }
      const rest: ClipInk[] = [];
      for (const piece of stroke.pieces) {
        const remains = eraser.eraseInk(piece);
        if (remains === null) {
          eraseLimited = true;
          notes.add(NOTE.eraseLimit);
          return;
        }
        if (remains.length === 1 && remains[0] === piece) {
          rest.push(piece);
          continue;
        }
        notes.add(NOTE.erased);
        for (const part of remains) {
          const simple = simplifyClipInk(part);
          if (isClipInkPieceVisible(simple, stroke.bounds.widest)) rest.push(simple);
        }
      }
      stroke.pieces = rest;
    }
  };

  const eraseWith = async ({ eraser, isFaint }: ClipMadeEraser): Promise<void> => {
    hasEraser = true;
    if (isFaint) notes.add(NOTE.faintEraser);
    if (eraser !== null && !eraseLimited) await erase(eraser);
  };

  /** 획 하나를 선이나 리본 그림으로 놓는다. */
  const draw = async (object: ClipVectorObject): Promise<void> => {
    await pace();
    if (!(object.opacity > 0)) return;
    if (!isClipVectorPathFinite(object)) {
      notes.add(NOTE.broken);
      return;
    }
    const style = (object.brushStyleId === null ? undefined : brushStyles?.get(object.brushStyleId)) ?? null;
    const isEraser = isClipEraserStyle(style);
    const picture = await clipRibbonPicture(object, style, context);
    if (picture === "empty") return;
    if (picture !== null) {
      if (isEraser) {
        await eraseWith(clipPictureEraser(picture, object.opacity, budget.erase));
        return;
      }
      const bounds = pictureBounds(picture);
      if (!isWithinReach(bounds)) {
        notes.add(NOTE.broken);
        return;
      }
      notes.add(NOTE.ribbon);
      for (const note of clipStrokeNotes(style, context, false)) notes.add(note);
      if (style?.integers.CompositeMode === CLIP_STROKE_COMPOSITE.replaceAlpha) notes.add(NOTE.composite);
      drawn.push({ opacity: object.opacity, bounds, picture });
      return;
    }
    const line = clipStrokeLine(object, style, brushPictures, CLIP_PAGE_TOLERANCE / scale);
    if (line === null) {
      notes.add(NOTE.tooMany);
      return;
    }
    if (isEraser) {
      await eraseWith(clipLineEraser(line, object.opacity, context, budget.erase));
      return;
    }
    const stroke = clipInkStroke(line, context);
    if (stroke === null) return;
    const ink = simplifyClipInk(stroke.ink);
    const bounds = clipInkBounds(ink);
    if (!isWithinReach(bounds)) {
      notes.add(NOTE.broken);
      return;
    }
    if (budget.vertices < ink.x.length) {
      notes.add(NOTE.tooMany);
      return;
    }
    budget.vertices -= ink.x.length;
    for (const note of clipStrokeNotes(style, context, true)) notes.add(note);
    drawn.push({ object, density: stroke.density, bounds, pieces: [ink] });
  };

  for (const [index, { objects: part, isPainted }] of splitClipStrokes(objects, fills.length > 0, context).entries()) {
    const beneath = index === 0 ? fills : [];
    const painted = isPainted ? await paintClipStrokes(part, beneath, context) : null;
    if (painted === null) {
      for (const object of part) await draw(object);
      continue;
    }
    if (beneath.length > 0) paintsFills = true;
    for (const note of painted.notes) notes.add(note);
    if (painted.picture !== null) drawn.push({ opacity: 1, bounds: pictureBounds(painted.picture), picture: painted.picture });
  }

  return {
    strokes: drawn.flatMap((stroke): readonly ClipConvertedStroke[] => {
      if ("picture" in stroke) return stroke.picture === null ? [] : [{ picture: stroke.picture, opacity: stroke.opacity }];
      return stroke.pieces.map((ink) => ({ object: stroke.object, density: stroke.density, ink }));
    }),
    paintsFills,
    missesFills: hasEraser && !paintsFills && fills.length > 0,
    notes: [...notes],
  };
}
