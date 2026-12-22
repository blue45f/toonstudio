/**
 * `.clip` 벡터 레이어의 목록을 Studio 선 요소로 바꾼다.
 *
 * CSP가 그리는 차례를 따른다: 채움 목록, 획 목록, 말풍선 목록(안쪽을 모두 칠한 다음 테두리). 획은 `clip-stroke-convert.ts`가, 채움과 말풍선은
 * `clip-fill-convert.ts`와 `clip-balloon-convert.ts`가 페이지 좌표로 옮기고, 이 모듈은 색과 불투명도와 레이어 메타를 붙여 요소로 만든다.
 */
import type { ClipVectorList } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import type { DrawEl, El } from "../studio-element-model";
import { clipBalloonArt, type ClipBalloonArt, type ClipBalloonContext } from "./clip-balloon-convert";
import { clipHexColor, withClipOpacity, type ClipElementMeta } from "./clip-element-meta";
import { clipFillDrawFields, clipFillShape, type ClipFillShape } from "./clip-fill-convert";
import { clipInkDrawFields, type ClipInk } from "./clip-ink";
import { convertClipStrokes, type ClipStrokeContext } from "./clip-stroke-convert";

export interface ClipElementFactory {
  readonly createId: () => string;
  /** 레이어의 이름·숨김·불투명도 따위. 모든 요소에 붙는다. */
  readonly meta: ClipElementMeta;
}

export interface ClipVectorContext extends ClipStrokeContext, ClipBalloonContext {}

export interface ClipVectorElements {
  readonly elements: readonly El[];
  /** 원본과 다르게 가져온 것(사용자가 읽을 문장). */
  readonly notes: readonly string[];
}

const NOTE_ERASED_FILL = "지우개가 채움을 지운 자리는 가져오지 못했어요.";

export function clipInkElement(ink: ClipInk, color: string, opacity: number, { createId, meta }: ClipElementFactory): DrawEl {
  return { id: createId(), ...clipInkDrawFields(ink), stroke: color, ...withClipOpacity(meta, opacity) };
}

export function clipFillElement(shape: ClipFillShape, { createId, meta }: ClipElementFactory): DrawEl {
  return { id: createId(), ...clipFillDrawFields(shape), ...withClipOpacity(meta, shape.opacity) };
}

/** 말풍선 목록을 도형과 선으로 그린다. `chosen`이 거짓인 객체는 뺀다. */
export function clipBalloonElements({ fills, outlines }: ClipBalloonArt, factory: ClipElementFactory, chosen: (index: number) => boolean = () => true): DrawEl[] {
  return [
    ...fills.flatMap((shape, index) => (shape !== null && chosen(index) ? [clipFillElement(shape, factory)] : [])),
    ...outlines.flatMap((lines, index) => (chosen(index) ? lines.map(({ ink, color, density }) => clipInkElement(ink, color, density, factory)) : [])),
  ];
}

export async function convertClipVectorLists(lists: readonly ClipVectorList[], context: ClipVectorContext, factory: ClipElementFactory): Promise<ClipVectorElements> {
  const elements: El[] = [];
  const notes = new Set<string>();
  const objectsOf = (role: ClipVectorList["role"]) => lists.filter((list) => list.role === role).map((list) => list.objects);

  for (const object of objectsOf("fill").flat()) {
    await context.pace();
    const shape = clipFillShape(object, object, context, notes);
    if (shape !== null) elements.push(clipFillElement(shape, factory));
  }
  const filled = elements.length > 0;
  for (const objects of objectsOf("stroke")) {
    const converted = await convertClipStrokes(objects, context);
    for (const note of converted.notes) notes.add(note);
    if (filled && converted.hasEraser) notes.add(NOTE_ERASED_FILL);
    for (const { object, ink, density } of converted.strokes) elements.push(clipInkElement(ink, clipHexColor(object.mainColor), object.opacity * density, factory));
  }
  for (const objects of objectsOf("balloon")) {
    await context.pace();
    elements.push(...clipBalloonElements(clipBalloonArt(objects, context, notes), factory));
  }
  return { elements, notes: [...notes] };
}
