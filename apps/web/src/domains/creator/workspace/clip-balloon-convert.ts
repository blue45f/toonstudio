/**
 * `.clip` 말풍선 목록을 Studio에 그릴 도형과 선으로 바꾼다.
 *
 * CSP는 목록의 안쪽을 모두 칠한 다음 테두리를 모두 그린다. 꼬리와 이어졌거나 합쳐진 말풍선은 서로의 안쪽에 든 테두리를 그리지 않는다. 그래서 테두리는
 * 보이는 부분만 선으로 옮긴다(`clipBalloonOutlinePieces`).
 */
import { clipBrushGrain } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-texture";
import { clipBrushTipRatio, type ClipBrushPictures } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-tips";
import type { ClipBrushStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-brush-types";
import type { ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import { clipBalloonOutline, clipBalloonOutlinePieces, clipMainBalloons } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-paint";
import { clipVectorStrokeLine, isClipEraserStyle } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-stroke";
import { clipFillShape, type ClipFillContext, type ClipFillShape } from "./clip-fill-convert";
import { CLIP_PAGE_TOLERANCE, clipInkStroke, simplifyClipInk, type ClipInkStroke } from "./clip-ink";

export interface ClipBalloonContext extends ClipFillContext {
  readonly brushStyles: ReadonlyMap<number, ClipBrushStyle> | null;
  /** 브러시 설정이 쓰는 끝 모양 묶음과 종이 질감. 읽지 않았으면 null이다. */
  readonly brushPictures: ClipBrushPictures | null;
}

/** 말풍선 테두리의 보이는 부분 하나. */
export interface ClipBalloonLine extends ClipInkStroke {
  readonly color: string;
}

export interface ClipBalloonArt {
  /** 객체마다 안쪽을 칠하는 도형. 칠하지 않으면 null이다. */
  readonly fills: readonly (ClipFillShape | null)[];
  /** 객체마다 보이는 테두리. */
  readonly outlines: readonly (readonly ClipBalloonLine[])[];
}

const NOTE_TOO_MANY = "말풍선이 너무 많거나 복잡해 테두리를 가져오지 못했어요.";

/** 테두리 하나에서 나누는 꼭짓점의 최대. */
const MAX_OUTLINE_VERTICES = 262_144;

function balloonOutlines(objects: readonly ClipVectorObject[], mains: readonly ClipVectorObject[], context: ClipBalloonContext, notes: Set<string>): readonly (readonly ClipBalloonLine[])[] {
  const { brushStyles, brushPictures, budget, scale } = context;
  const tolerance = CLIP_PAGE_TOLERANCE / scale;
  const pieces = clipBalloonOutlinePieces(objects, { tolerance });
  if (pieces === null) {
    notes.add(NOTE_TOO_MANY);
    return objects.map(() => []);
  }
  return objects.map((object, index) => {
    const outline = clipBalloonOutline(mains[index]!);
    if (outline === null) return [];
    const style = brushStyles?.get(outline.brushStyleId);
    // 설정을 찾지 못하면 CSP도 테두리를 그리지 않는다.
    if ((brushStyles !== null && style === undefined) || isClipEraserStyle(style)) return [];
    const color = context.colorOf(outline.color);
    return pieces[index]!.flatMap((piece) => {
      const line = clipVectorStrokeLine(object, piece, style ?? null, outline.size, {
        tolerance,
        maxVertices: MAX_OUTLINE_VERTICES,
        tipRatio: clipBrushTipRatio(style, brushPictures?.tips),
        grain: clipBrushGrain(style, brushPictures?.textures),
      });
      const stroke = line === null ? null : clipInkStroke(line, context);
      if (stroke === null) return [];
      const ink = simplifyClipInk(stroke.ink);
      if (ink.x.length > budget.vertices) {
        notes.add(NOTE_TOO_MANY);
        return [];
      }
      budget.vertices -= ink.x.length;
      return [{ ink, density: stroke.density, color }];
    });
  });
}

/** 말풍선 목록의 안쪽과 테두리. 옮기지 못한 것이 있으면 `notes`에 이유를 더한다. */
export function clipBalloonArt(objects: readonly ClipVectorObject[], context: ClipBalloonContext, notes: Set<string>): ClipBalloonArt {
  const mains = clipMainBalloons(objects);
  return {
    fills: objects.map((object, index) => clipFillShape(object, mains[index]!, context, notes)),
    outlines: balloonOutlines(objects, mains, context, notes),
  };
}
