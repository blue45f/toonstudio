/**
 * `.clip` 벡터 레이어의 획 목록을 Studio에 놓을 선과 그림으로 바꾼다.
 *
 * 획마다 CSP가 찍는 폭과 진하기를 구해(`clipVectorStrokeLine`) 페이지 좌표의 선으로 옮긴다. 끝 모양 그림을 이어 붙이는 리본 브러시의 획은 칠한 그림으로
 * 옮긴다(`clip-ribbon-convert.ts`). 지우개 획은 남기지 않고 앞선 획에서 그 자리를 지운다(`clip-stroke-eraser.ts`). 잘려 나뉜 획은 선이 여러 개가 된다.
 * 옮기지 못한 것은 레이어마다 한 번씩 이유를 남긴다.
 */
import { CLIP_BRUSH_TEXTURE_FLAG, clipBrushGrain } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-texture";
import { clipBrushTipRatio } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-types";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import { clipVectorPolyline, isClipVectorPathFinite } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-path";
import { clipVectorStrokeLine, isClipEraserStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import { CLIP_PAGE_TOLERANCE, clipInkBounds, clipInkStroke, isClipInkPieceVisible, simplifyClipInk, type ClipInk, type ClipInkBounds } from "./clip-ink";
import type { ClipEraseBudget } from "./clip-ink-erase";
import type { ClipPagePicture } from "./clip-page-picture";
import { clipRibbonPicture, type ClipRibbonContext } from "./clip-ribbon-convert";
import { clipLineEraser, clipPictureEraser, type ClipMadeEraser, type ClipStrokeEraser } from "./clip-stroke-eraser";

/** 문서 하나에서 벡터를 옮길 때 쓸 수 있는 남은 양. */
export interface ClipVectorBudget {
  /** 요소에 실을 꼭짓점 수. */
  vertices: number;
  /** 그림으로 칠할 화소 수. */
  pixels: number;
  readonly erase: ClipEraseBudget;
}

export function createClipVectorBudget(): ClipVectorBudget {
  return { vertices: 1_000_000, pixels: 1 << 26, erase: { checks: 50_000_000 } };
}

export interface ClipStrokeContext extends ClipRibbonContext {
  /** 문서에서 읽은 브러시 설정. 읽지 않았으면 null이고, 굵기만 맞춘다. */
  readonly brushStyles: ReadonlyMap<number, ClipBrushStyle> | null;
  readonly budget: ClipVectorBudget;
  /** 오래 걸리는 변환이 화면을 멈추지 않게 이따금 쉬고, 취소됐으면 던진다. */
  readonly pace: () => Promise<void>;
}

/** 객체 하나에서 나온 선 하나나, 객체 하나를 칠한 그림. 객체와 레이어의 불투명도는 들어 있지 않다. */
export type ClipConvertedStroke =
  | { readonly object: ClipVectorObject; readonly ink: ClipInk; /** 선의 진하기(0~1). */ readonly density: number }
  | { readonly object: ClipVectorObject; readonly picture: ClipPagePicture };

export interface ClipConvertedStrokes {
  readonly strokes: readonly ClipConvertedStroke[];
  /** 지우개 획이 있었는지. 획 말고 다른 것(채움)에는 지우개를 적용하지 않는다. */
  readonly hasEraser: boolean;
  /** 원본과 다르게 가져온 것(사용자가 읽을 문장). */
  readonly notes: readonly string[];
}

const NOTE = {
  texture: "브러시 질감은 복원되지 않고 일반 선으로 가져왔어요.",
  ribbon: "그림을 이어 붙이는 리본 브러시의 획은 보이는 모양 그대로 이미지로 가져왔어요. Studio에서 굵기나 색을 바꿀 수는 없어요.",
  missingStyle: "브러시 설정을 찾지 못한 획은 굵기만 맞춰 가져왔어요.",
  composite: "브러시의 합성 모드는 Studio 획에 없어 일반 합성으로 가져왔어요.",
  erased: "지우개로 지운 자리는 앞선 획을 잘라서 가져왔어요.",
  faintEraser: "연한 지우개 획은 적용하지 못해 원본보다 진하게 보일 수 있어요.",
  eraseLimit: "지우개 획이 너무 많아 일부는 적용하지 못했어요.",
  broken: "좌표가 잘못된 획은 가져오지 못했어요.",
  tooMany: "획이 너무 많거나 복잡해 일부를 가져오지 못했어요.",
} as const;

/** 일반 합성으로 옮겨도 되는 브러시 합성 번호: 0은 일반, 31은 알파 바꾸기(불투명한 획에서는 일반과 같다). */
const PLAIN_COMPOSITES: ReadonlySet<number> = new Set([0, 31]);
/** 획 하나에서 나누는 꼭짓점의 최대. */
const MAX_STROKE_VERTICES = 262_144;
/** 요소에 실을 수 있는 좌표의 크기(페이지 px). 문서 검사와 같은 한도다. */
const MAX_COORDINATE = 10_000_000;

/** Studio의 펜으로는 무늬를 다시 그릴 수 없는 설정인지(끝 모양 그림, 리본, 종이 질감, 부드러운 끝, 이중 브러시, 분사). */
function hasBrushTexture({ integers, values, dualStyle }: ClipBrushStyle): boolean {
  const isTextured = (integers.TextureFlag & CLIP_BRUSH_TEXTURE_FLAG.enabled) !== 0 && integers.TexturePattern !== 0;
  return (integers.StyleFlag & 0x30) !== 0 || isTextured || integers.SprayFlag !== 0 || dualStyle !== null || values.Hardness < 0.99;
}

/** 지금까지 그린 획 하나. 지우개가 지나가면 남은 것으로 바뀐다. */
type DrawnStroke = { readonly object: ClipVectorObject } & (
  | { readonly bounds: ClipInkBounds; readonly density: number; pieces: readonly ClipInk[] }
  | { readonly bounds: Omit<ClipInkBounds, "widest">; picture: ClipPagePicture | null }
);

const isWithinReach = ({ left, top, right, bottom }: Omit<ClipInkBounds, "widest">): boolean => Math.max(-left, -top, right, bottom) <= MAX_COORDINATE;

export async function convertClipStrokes(objects: readonly ClipVectorObject[], context: ClipStrokeContext): Promise<ClipConvertedStrokes> {
  const { scale, brushStyles, brushPictures, budget, pace } = context;
  const notes = new Set<string>();
  const drawn: DrawnStroke[] = [];
  let hasEraser = false;
  let eraseLimited = false;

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

  for (const object of objects) {
    await pace();
    if (!(object.opacity > 0)) continue;
    if (!isClipVectorPathFinite(object)) {
      notes.add(NOTE.broken);
      continue;
    }
    const style = (object.brushStyleId === null ? undefined : brushStyles?.get(object.brushStyleId)) ?? null;
    const isEraser = isClipEraserStyle(style);
    const picture = await clipRibbonPicture(object, style, context);
    if (picture === "empty") continue;
    if (picture !== null) {
      if (isEraser) {
        await eraseWith(clipPictureEraser(picture, object.opacity, budget.erase));
        continue;
      }
      const { x, y, width, height, pixel } = picture;
      const bounds = { left: x, top: y, right: x + width * pixel, bottom: y + height * pixel };
      if (!isWithinReach(bounds)) {
        notes.add(NOTE.broken);
        continue;
      }
      notes.add(NOTE.ribbon);
      if (style !== null && !PLAIN_COMPOSITES.has(style.integers.CompositeMode)) notes.add(NOTE.composite);
      drawn.push({ object, bounds, picture });
      continue;
    }
    const tolerance = CLIP_PAGE_TOLERANCE / scale;
    const path = clipVectorPolyline(object, tolerance, MAX_STROKE_VERTICES);
    const line =
      path === null
        ? null
        : clipVectorStrokeLine(object, path, style, object.brushSize ?? 0, {
            tolerance,
            maxVertices: MAX_STROKE_VERTICES,
            tipRatio: clipBrushTipRatio(style, brushPictures?.tips),
            grain: clipBrushGrain(style, brushPictures?.textures, object.opacity),
          });
    if (line === null) {
      notes.add(NOTE.tooMany);
      continue;
    }
    if (isEraser) {
      await eraseWith(clipLineEraser(line, object.opacity, context, budget.erase));
      continue;
    }
    const stroke = clipInkStroke(line, context);
    if (stroke === null) continue;
    const ink = simplifyClipInk(stroke.ink);
    const bounds = clipInkBounds(ink);
    if (!isWithinReach(bounds)) {
      notes.add(NOTE.broken);
      continue;
    }
    if (budget.vertices < ink.x.length) {
      notes.add(NOTE.tooMany);
      continue;
    }
    budget.vertices -= ink.x.length;
    if (style === null) notes.add(brushStyles === null ? NOTE.texture : NOTE.missingStyle);
    else {
      if (hasBrushTexture(style)) notes.add(NOTE.texture);
      if (!PLAIN_COMPOSITES.has(style.integers.CompositeMode)) notes.add(NOTE.composite);
    }
    drawn.push({ object, density: stroke.density, bounds, pieces: [ink] });
  }

  return {
    strokes: drawn.flatMap((stroke): readonly ClipConvertedStroke[] => {
      const { object } = stroke;
      if ("picture" in stroke) return stroke.picture === null ? [] : [{ object, picture: stroke.picture }];
      return stroke.pieces.map((ink) => ({ object, density: stroke.density, ink }));
    }),
    hasEraser,
    notes: [...notes],
  };
}
