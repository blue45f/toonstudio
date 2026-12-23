/**
 * `.clip` 벡터 레이어의 목록을 도형과 선으로 풀고, 그것을 Studio 선 요소로 만든다.
 *
 * CSP가 그리는 차례를 따른다: 채움 목록, 획 목록(지우개는 채움도 지운다), 말풍선 목록(안쪽을 모두 칠한 다음 테두리). 획은 `clip-stroke-convert.ts`가, 채움과 말풍선은
 * `clip-fill-convert.ts`와 `clip-balloon-convert.ts`가 페이지 좌표로 옮긴다. 도형과 선은 요소로 만들기 전에 다른 레이어를 자르는 모양으로도
 * 쓰인다(`clip-coverage.ts`).
 */
import type { ClipVectorList } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { DrawEl } from "../studio-element-model";
import { clipBalloonArt, type ClipBalloonContext, type ClipBalloonLine } from "./clip-balloon-convert";
import { withClipOpacity, type ClipElementMeta } from "./clip-element-meta";
import { clipFillDrawFields, clipFillShape, type ClipFillShape } from "./clip-fill-convert";
import { clipInkDrawFields, type ClipInk } from "./clip-ink";
import type { ClipPagePicture } from "./clip-page-picture";
import { convertClipStrokes, type ClipStrokeContext } from "./clip-stroke-convert";

export interface ClipElementFactory {
  readonly createId: () => string;
  /** 레이어의 이름·숨김·불투명도 따위. 모든 요소에 붙는다. */
  readonly meta: ClipElementMeta;
}

export interface ClipVectorContext extends ClipStrokeContext, ClipBalloonContext {}

/** 벡터 레이어에서 나온 그림 하나: 색칠한 도형이거나 폭 있는 선이거나 칠한 그림이다. 불투명도에 레이어의 것은 들어 있지 않다. */
export type ClipArtPiece = ClipDrawPiece | { readonly kind: "picture"; readonly picture: ClipPagePicture; readonly opacity: number };

/** Studio의 펜과 도형으로 그릴 수 있는 것. */
export type ClipDrawPiece =
  | { readonly kind: "shape"; readonly shape: ClipFillShape }
  | { readonly kind: "ink"; readonly ink: ClipInk; readonly color: string; readonly opacity: number };

export interface ClipVectorArt {
  /** 뒤에 놓이는 것부터 온다. */
  readonly pieces: readonly ClipArtPiece[];
  /** 원본과 다르게 가져온 것(사용자가 읽을 문장). */
  readonly notes: readonly string[];
}

const NOTE_ERASED_FILL = "지우개가 채움을 지운 자리는 가져오지 못했어요.";

export function clipDrawElement(piece: ClipDrawPiece, { createId, meta }: ClipElementFactory): DrawEl {
  if (piece.kind === "shape") return { id: createId(), ...clipFillDrawFields(piece.shape), ...withClipOpacity(meta, piece.shape.opacity) };
  return { id: createId(), ...clipInkDrawFields(piece.ink), stroke: piece.color, ...withClipOpacity(meta, piece.opacity) };
}

export function clipLinePieces(lines: readonly ClipBalloonLine[]): readonly ClipDrawPiece[] {
  return lines.map(({ ink, color, density }) => ({ kind: "ink", ink, color, opacity: density }));
}

export async function clipVectorArt(lists: readonly ClipVectorList[], context: ClipVectorContext): Promise<ClipVectorArt> {
  const pieces: ClipArtPiece[] = [];
  const notes = new Set<string>();
  const objectsOf = (role: ClipVectorList["role"]) => lists.filter((list) => list.role === role).map((list) => list.objects);

  const filled = objectsOf("fill").flat();
  const { strokes, paintsFills, missesFills, notes: strokeNotes } = await convertClipStrokes(objectsOf("stroke").flat(), context, filled);
  for (const object of paintsFills ? [] : filled) {
    await context.pace();
    const shape = clipFillShape(object, object, context, notes);
    if (shape !== null) pieces.push({ kind: "shape", shape });
  }
  for (const note of strokeNotes) notes.add(note);
  if (missesFills && pieces.length > 0) notes.add(NOTE_ERASED_FILL);
  for (const stroke of strokes) {
    if ("picture" in stroke) pieces.push({ kind: "picture", ...stroke });
    else pieces.push({ kind: "ink", ink: stroke.ink, color: context.colorOf(stroke.object.mainColor), opacity: stroke.object.opacity * stroke.density });
  }
  for (const objects of objectsOf("balloon")) {
    await context.pace();
    const { fills, outlines } = clipBalloonArt(objects, context, notes);
    for (const shape of fills) if (shape !== null) pieces.push({ kind: "shape", shape });
    pieces.push(...clipLinePieces(outlines.flat()));
  }
  return { pieces, notes: [...notes] };
}
