/**
 * `.clip` 텍스트 레이어의 말풍선과 글자를 Studio 요소의 칸으로 바꾼다.
 *
 * CSP는 말풍선의 안쪽과 테두리를 모두 그린 다음 글자를 얹는다. 글자 묶음은 번호로 말풍선 하나를 가리킨다. 글자가 든 말풍선은 그것과 닿은 말풍선까지 둘레
 * 하나로 이어지면 Studio 말풍선으로 옮겨, 글을 고치거나 통째로 움직일 수 있게 한다(`clip-balloon-shape.ts`). Studio 말풍선은 글을 하나만 담으므로 이어진
 * 말풍선의 나머지 글은 그 위에 얹는다. 말풍선으로 옮기지 못한 것은 도형·선·글자로 나눈다.
 *
 * 원본 글꼴은 대개 없으므로 글의 폭이 달라진다. 그래서 글자는 CSP가 그려 둔 자리의 가운데(또는 맞춘 쪽)에 맞추고, 줄이 저절로 바뀌지 않게 상자를
 * 넉넉히 잡는다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import { usesClipTextSkew } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-text-glyphs";
import type { ClipTextGroup } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-text-types";
import { CLIP_VECTOR_BALLOON_FLAG, type ClipVectorObject } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-vector-types";
import {
  BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT,
  BUBBLE_FONT_FAMILY_DEFAULT,
  bubbleHorizontalPadding,
  bubbleLetterSpacing,
  bubbleVerticalPadding,
} from "../lettering/studio-bubble-text-fit";
import { BUBBLE_TEXT_MEASURER, verticalTextLayout } from "../lettering/studio-bubble-text-runtime";
import type { BubbleEl, TextEl } from "../studio-element-model";
import type { ClipRingVisibility } from "./clip-art-cover";
import { clipBalloonArt , type ClipBalloonContext } from "./clip-balloon-convert";
import { CLIP_TRANSPARENT, clipBalloonShapes, clipRingBounds, type ClipBalloonShape } from "./clip-balloon-shape";
import { CLIP_EDGE_NOTE } from "./clip-edge-convert";
import type { StudioClipLayerMedia } from "./clip-layer-picture";
import { CLIP_LETTERING_NOTE, clipLettering, type ClipLettering } from "./clip-text-format";
import { clipLinePieces, type ClipArtPiece } from "./clip-vector-convert";
import { SKEW_MAX_DEG, serializeSkewValue } from "./skew";

export interface ClipTextContext extends ClipBalloonContext {
  /** 캔버스 해상도(dpi). */
  readonly resolution: number;
  /** 레이어의 글자를 CSP가 그려 둔 그림. */
  readonly picture: StudioClipLayerMedia["pixels"];
  /** 레이어 효과의 테두리(페이지 px). 말풍선에 들지 않은 글자에 두른다. */
  readonly edge: ClipLettering["edge"];
}

/** 글자 묶음 하나에서 나온 글자. */
export interface ClipTextLabel {
  readonly fields: Omit<TextEl, "id">;
  /** 원본의 글자가 페이지에서 차지하는 둘레. 자리를 모르면 비어 있다. */
  readonly ring: readonly number[];
}

export interface ClipTextBubble {
  readonly fields: Omit<BubbleEl, "id">;
  /** 꼬리까지 이은 둘레(페이지 px). */
  readonly ring: readonly number[];
  /** 합친 말풍선과 꼬리가 목록에서 몇 번째인지. */
  readonly members: readonly number[];
  /** 같은 것을 도형과 선, 글자로 나눈 것. */
  readonly art: readonly ClipArtPiece[];
  readonly label: ClipTextLabel;
}

/** 텍스트 레이어에서 나온 것. 말풍선의 도형과 선, Studio 말풍선, 글자의 차례로 얹는다. */
export interface ClipTextArt {
  readonly art: readonly ClipArtPiece[];
  readonly bubbles: readonly ClipTextBubble[];
  readonly labels: readonly ClipTextLabel[];
}

/** 요소가 몇 개 나오는지. */
export const countClipTextArt = ({ art, bubbles, labels }: ClipTextArt): number => art.length + bubbles.length + labels.length;

const NOTE = {
  flip: "글자의 뒤집기는 가져오지 않았어요.",
  skew: `글자 기울기가 Studio 범위(±${SKEW_MAX_DEG}°)를 넘어 ${SKEW_MAX_DEG}°로 맞췄어요.`,
  truncated: "글자가 한도를 넘어 잘렸어요.",
  lists: "말풍선 목록이 한도를 넘어 일부가 빠졌을 수 있어요.",
  leveled: "말풍선 테두리의 굵기가 달라지는 곳을 고른 굵기로 맞췄어요.",
} as const;

/** 글꼴이 달라 줄이 넓어져도 줄이 바뀌지 않게 상자에 두는 여유. */
const ROOM_RATIO = 1.04;
const ROOM = 1;
/** 말풍선의 글자를 줄일 수 있는 한도(글자 크기의 배수). */
const MIN_SHRINK = 0.6;
/** 말풍선이 표현하지 못하는 자간(px). 이보다 크면 글자를 따로 둔다. */
const LOOSE_SPACING = 1;
/** 글자 그림에서 칠해진 것으로 보는 알파. */
const INKED = 128;
/** 글자의 가운데가 묶음의 가운데에서 이보다 벗어나면(글자 크기의 배수) 그림이 글과 다르다고 본다. */
const MAX_INK_SHIFT = 0.5;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** 원점에 둔 것을 기울이고 돌린다. */
interface Turn {
  readonly rotation: number;
  readonly skewX: number;
  readonly skewY: number;
  readonly apply: (x: number, y: number) => Point;
  /** 기울이지 않았을 때 `apply`를 되돌린다. */
  readonly undo: (x: number, y: number) => Point;
}

const radians = (degrees: number): number => (degrees * Math.PI) / 180;
const rounded = (value: number, steps = 100): number => Math.round(value * steps) / steps + 0;

function turnOf(rotation: number, skewX: number, skewY: number): Turn {
  const [cos, sin] = [Math.cos(radians(rotation)), Math.sin(radians(rotation))];
  const [alongX, alongY] = [Math.tan(radians(skewX)), Math.tan(radians(skewY))];
  return {
    rotation,
    skewX,
    skewY,
    apply: (x, y) => {
      const [u, v] = [x + alongX * y, alongY * x + y];
      return { x: cos * u - sin * v, y: sin * u + cos * v };
    },
    undo: (x, y) => ({ x: cos * x + sin * y, y: cos * y - sin * x }),
  };
}

/** 묶음을 CSP가 돌리고 기울인 정도. */
function groupTurn({ layout }: ClipTextGroup, notes: Set<string>): Turn {
  if (layout === null) return turnOf(0, 0, 0);
  // 가로와 세로를 모두 뒤집은 것은 반 바퀴 돌린 것과 같다.
  const isTurnedOver = layout.flipHorizontal && layout.flipVertical;
  if (!isTurnedOver && (layout.flipHorizontal || layout.flipVertical)) notes.add(NOTE.flip);
  const skew = usesClipTextSkew(layout) ? [layout.skewXDegrees, layout.skewYDegrees] : [0, 0];
  if (skew.some((degrees) => Math.abs(degrees) > SKEW_MAX_DEG)) notes.add(NOTE.skew);
  const [skewX = 0, skewY = 0] = skew.map((degrees) => serializeSkewValue(degrees) ?? 0);
  return turnOf(rounded(layout.rotationDegrees + (isTurnedOver ? 180 : 0)), skewX, skewY);
}

/** 묶음이 놓인 자리. */
interface TextBlock {
  /** 가운데(페이지 px). 자리를 모르면 null이고, 글자를 페이지의 왼쪽 위에 둔다. */
  readonly center: Point | null;
  /** 돌리기 전의 폭과 높이(페이지 px). */
  readonly width: number;
  readonly height: number;
  readonly turn: Turn;
}

/** 글자 그림의 `rect` 안에서 칠해진 줄(세로쓰기는 칸)들의 가운데가 `rect`의 가운데에서 벗어난 거리(캔버스 px). 모르면 null이다. */
function inkShift(picture: ClipTextContext["picture"], rect: Point & { readonly width: number; readonly height: number }, vertical: boolean): number | null {
  if (picture === undefined) return null;
  const { extent, data } = picture;
  const left = Math.max(0, rect.x - extent.x);
  const top = Math.max(0, rect.y - extent.y);
  const right = Math.min(extent.width, rect.x - extent.x + rect.width);
  const bottom = Math.min(extent.height, rect.y - extent.y + rect.height);
  let [first, last] = [Infinity, -Infinity];
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      if (data[(y * extent.width + x) * 4 + 3]! < INKED) continue;
      const at = vertical ? x : y;
      first = Math.min(first, at);
      last = Math.max(last, at + 1);
    }
  }
  if (last < first) return null;
  const [origin, length] = vertical ? [rect.x - extent.x, rect.width] : [rect.y - extent.y, rect.height];
  return (first + last) / 2 - origin - length / 2;
}

/** 묶음의 자리. 가운데는 앞뒤의 빈 줄을 뺀 글의 것이다. */
function textBlock(group: ClipTextGroup, lettering: ClipLettering, balloon: ClipVectorObject | undefined, context: ClipTextContext, notes: Set<string>): TextBlock {
  const { scale, offsetX, offsetY } = context;
  const { bounds, imageOrigin } = group;
  const turn = groupTurn(group, notes);
  const pitch = lettering.fontSize * lettering.lineHeight;
  const { width, height } = group.size ?? { width: (bounds?.right ?? 0) - (bounds?.left ?? 0), height: (bounds?.bottom ?? 0) - (bounds?.top ?? 0) };
  let center: Point;
  if (imageOrigin !== null) {
    // CSP는 묶음을 가운데를 축으로 돌린다. 그림은 돌린 것을 감싸는 네모라, 네모의 가운데가 묶음의 가운데다.
    const corner = turn.apply(width, 0);
    const side = turn.apply(0, height);
    center = { x: imageOrigin.x + (Math.abs(corner.x) + Math.abs(side.x)) / 2, y: imageOrigin.y + (Math.abs(corner.y) + Math.abs(side.y)) / 2 };
  } else if (bounds !== null) {
    // 그려 둔 그림이 없으면 틀에서 구한다. 틀은 말풍선의 가운데에서 잰 자리다.
    const { left, top, right, bottom } = balloon?.bounds ?? { left: 0, top: 0, right: 0, bottom: 0 };
    center = { x: Math.floor((left + right) / 2) + (bounds.left + bounds.right) / 2 + offsetX, y: Math.floor((top + bottom) / 2) + (bounds.top + bounds.bottom) / 2 + offsetY };
  } else {
    return { center: null, width: width * scale, height: height * scale, turn };
  }
  const isStraight = turn.rotation === 0 && turn.skewX === 0 && turn.skewY === 0;
  const ink = isStraight && imageOrigin !== null ? inkShift(context.picture, { ...imageOrigin, width, height }, lettering.vertical) : null;
  // 줄은 가로쓰기면 아래로, 세로쓰기면 왼쪽으로 쌓인다.
  const across = ink !== null && Math.abs(ink * scale) <= lettering.fontSize * MAX_INK_SHIFT ? ink * scale : lettering.lineShift * pitch * (lettering.vertical ? -1 : 1);
  const shift = lettering.vertical ? turn.apply(across, 0) : turn.apply(0, across);
  return { center: { x: center.x * scale + shift.x, y: center.y * scale + shift.y }, width: width * scale, height: height * scale, turn };
}

/** 글이 Studio에서 차지하는 크기(페이지 px). */
interface LetteringSize {
  /** 가장 긴 줄의 길이. */
  readonly line: number;
  /** 줄이 바뀌지 않는 상자의 길이. 원본보다 짧지 않다. */
  readonly room: number;
  /** 줄이 쌓이는 방향의 길이. */
  readonly depth: number;
}

function letteringSize({ text, font, fontSize, fontStyle, lineHeight, vertical }: ClipLettering, letterSpacing: number, block: TextBlock): LetteringSize {
  const fontFamily = font ?? BUBBLE_FONT_FAMILY_DEFAULT;
  if (vertical) {
    const { width, height } = verticalTextLayout({ text, fontSize, lineHeight, letterSpacing, fontFamily, fontStyle });
    return { line: height, room: Math.max(block.height, height) * ROOM_RATIO + ROOM, depth: width };
  }
  const lines = text.split("\n");
  const longest = Math.max(...lines.map((line) => BUBBLE_TEXT_MEASURER.measureWidth(line, fontSize, fontFamily, fontStyle) + letterSpacing * line.length));
  return { line: longest, room: Math.max(block.width, longest) * ROOM_RATIO + ROOM, depth: lines.length * fontSize * lineHeight };
}

/** 상자의 끝에서 원본 글의 가운데까지의 거리(줄 방향). 맞춘 쪽 끝이 원본과 같은 자리에 온다. */
function alongLine(align: ClipLettering["align"], boxLength: number, blockLength: number): number {
  if (align === "center") return boxLength / 2;
  return align === "left" ? blockLength / 2 : boxLength - blockLength / 2;
}

/** 묶음의 네 모서리(페이지 px). */
const blockRing = ({ center, width, height, turn }: TextBlock): readonly number[] =>
  center === null ? [] : [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([x = 0, y = 0]) => {
    const corner = turn.apply((x * width) / 2, (y * height) / 2);
    return [center.x + corner.x, center.y + corner.y];
  });

/** `edge`는 글자에 두를 테두리다. */
function textLabel(lettering: ClipLettering, block: TextBlock, edge: ClipLettering["edge"]): ClipTextLabel {
  const { text, font, fontSize, fontStyle, color, align, lineHeight, letterSpacing, vertical, ranges, rubies } = lettering;
  const { turn, center } = block;
  const { line, room, depth } = letteringSize(lettering, letterSpacing, block);
  // 세로쓰기의 상자는 글에 꼭 맞고, 가로쓰기의 상자는 `width`만큼 넓다.
  const anchor = vertical
    ? turn.apply(depth / 2, alongLine(align, line, block.height))
    : turn.apply(alongLine(align, room, block.width), depth / 2);
  return {
    fields: {
      type: "text",
      text,
      x: center === null ? 0 : rounded(center.x - anchor.x),
      y: center === null ? 0 : rounded(center.y - anchor.y),
      // 세로쓰기에서는 폭이 한 줄의 길이다.
      width: rounded(room),
      fontSize,
      fontStyle,
      fill: color,
      rotation: turn.rotation,
      align,
      lineHeight,
      ...(font === null ? {} : { font }),
      ...(letterSpacing === 0 ? {} : { letterSpacing }),
      ...(vertical ? { vertical } : {}),
      ...(turn.skewX === 0 ? {} : { skewX: turn.skewX }),
      ...(turn.skewY === 0 ? {} : { skewY: turn.skewY }),
      // 테두리는 글자의 둘레를 따라 양쪽으로 그어진다. 글자를 그 위에 얹어 바깥쪽만 남긴다.
      ...(edge === null ? {} : { stroke: edge.color, strokeWidth: edge.width * 2, paintOrder: "stroke" as const }),
      ...(ranges.length === 0 ? {} : { rangeFormats: ranges }),
      ...(rubies.length === 0 ? {} : { rubySpans: rubies }),
    },
    ring: blockRing(block),
  };
}

/** 말풍선 하나와 그 안의 글자. 상자는 글의 가운데를 중심으로 말풍선 안에 가장 크게 잡고, 글이 들어가지 않으면 글에 맞춘다. */
function bubbleFields(shape: ClipBalloonShape, body: readonly number[], lettering: ClipLettering, block: TextBlock, center: Point): Omit<BubbleEl, "id"> {
  const { text, font, fontSize, fontStyle, color, align, lineHeight, vertical, rubies } = lettering;
  const { turn } = block;
  const side = bubbleHorizontalPadding(fontSize);
  const { top, bottom } = bubbleVerticalPadding(fontSize);
  const { line, room, depth } = letteringSize(lettering, bubbleLetterSpacing(), block);
  const local = (ring: readonly number[]): number[] =>
    ring.flatMap((x, at) => {
      if (at % 2 === 1) return [];
      const point = turn.undo(x - center.x, ring[at + 1]! - center.y);
      return [point.x, point.y];
    });
  // 글의 가운데를 원점으로 본 말풍선(꼬리는 뺀다).
  const inner = clipRingBounds(local(body));
  const [textWidth, textHeight] = vertical ? [depth, room] : [room, depth + ROOM];
  const along = vertical ? "center" : align;
  const reach = {
    center: 2 * Math.min(-inner.left, inner.right),
    left: inner.right + block.width / 2 + side,
    right: block.width / 2 + side - inner.left,
  }[along];
  const width = Math.max(textWidth + 2 * side, reach);
  // 글 덩어리는 여백을 뺀 상자의 가운데에 온다. 아래 여백이 더 넓어 상자의 가운데보다 위다. 세로쓰기는 맞춘 쪽 끝이 원본과 같은 자리에 오게 옮긴다.
  const lift = (bottom - top) / 2 + (vertical ? line / 2 - alongLine(align, line, block.height) : 0);
  const height = Math.max(textHeight + top + bottom, 2 * Math.min(lift - inner.top, inner.bottom - lift));
  const anchor = { x: along === "center" ? width / 2 : side + alongLine(along, width - 2 * side, block.width), y: height / 2 - lift };
  const corner = turn.apply(anchor.x, anchor.y);
  return {
    type: "bubble",
    variant: "speech",
    text,
    x: rounded(center.x - corner.x),
    y: rounded(center.y - corner.y),
    width: rounded(width),
    height: rounded(height),
    rotation: turn.rotation,
    fill: shape.fill,
    stroke: shape.stroke,
    strokeWidth: shape.strokeWidth,
    shadowColor: CLIP_TRANSPARENT,
    shadowBlur: 0,
    shadowOpacity: 0,
    tail: "none",
    customShapePoints: local(shape.points).map((value, at) => rounded(value + (at % 2 === 0 ? anchor.x : anchor.y))),
    textFill: color,
    fontSize,
    fontStyle,
    align,
    lineHeight,
    // 둘레가 정해져 있으므로 글이 늘면 상자를 키우지 않고 글자를 줄인다.
    autoShrinkText: true,
    autoShrinkMinFontSize: Math.min(BUBBLE_AUTO_SHRINK_MIN_FONT_DEFAULT, rounded(fontSize * MIN_SHRINK, 10)),
    ...(font === null ? {} : { font }),
    ...(vertical ? { vertical } : {}),
    ...(rubies.length === 0 ? {} : { rubySpans: rubies }),
  };
}

/** Studio 말풍선 안에 넣어도 모습이 같은 글자인지. */
const fitsBubble = ({ edge, letterSpacing }: ClipLettering, { turn }: TextBlock): boolean =>
  edge === null && Math.abs(letterSpacing) <= LOOSE_SPACING && turn.skewX === 0 && turn.skewY === 0;

/** 텍스트 레이어의 말풍선과 글자. 원본과 다르게 가져온 것이 있으면 `notes`에 이유를 더한다. */
export function clipTextArt({ text, vector }: Pick<ClipLayer, "text" | "vector">, context: ClipTextContext, notes: Set<string>): ClipTextArt {
  const list = vector?.lists.find(({ role }) => role === "balloon");
  if (vector?.listsTruncated === true || list?.truncated === true) notes.add(NOTE.lists);
  const objects = list?.objects ?? [];
  const balloonArt = clipBalloonArt(objects, context, notes);
  const shapes = clipBalloonShapes(objects, balloonArt);
  // 글자 묶음의 말풍선 번호는 꼬리를 빼고 1부터 센다.
  const numbered = objects.flatMap(({ balloonFlags }, index) => (((balloonFlags ?? 0) & CLIP_VECTOR_BALLOON_FLAG.tail) === 0 ? [index] : []));

  const labels = (text?.groups ?? []).flatMap((group) => {
    const lettering = clipLettering(group, context, notes);
    if (lettering === null) return [];
    if (group.textTruncated) notes.add(NOTE.truncated);
    const balloon = group.balloonIndex === null ? undefined : numbered[group.balloonIndex - 1];
    const block = textBlock(group, lettering, balloon === undefined ? undefined : objects[balloon], context, notes);
    // 말풍선에 든 글자는 말풍선이 받치므로 레이어의 테두리가 보이지 않는다.
    const outer = balloon === undefined ? context.edge : null;
    if (outer !== null) notes.add(lettering.edge === null ? CLIP_EDGE_NOTE.lettering : CLIP_EDGE_NOTE.covered);
    return [{ balloon, lettering, block, label: textLabel(lettering, block, lettering.edge ?? outer) }];
  });
  const partsOf = (indexes: readonly number[]): readonly ClipArtPiece[] => [
    ...indexes.flatMap((index) => balloonArt.fills[index] ?? []).map((shape): ClipArtPiece => ({ kind: "shape", shape })),
    ...clipLinePieces(indexes.flatMap((index) => balloonArt.outlines[index]!)),
  ];

  const bubbles = shapes.flatMap((shape): ClipTextBubble[] => {
    for (const { balloon, lettering, block, label } of labels) {
      if (balloon === undefined || !shape.members.includes(balloon) || block.center === null || !fitsBubble(lettering, block)) continue;
      if (shape.isLeveled) notes.add(NOTE.leveled);
      // 말풍선은 구간 서식을 그리지 않는다.
      if (lettering.ranges.length > 0) notes.add(CLIP_LETTERING_NOTE.mixed);
      const body = balloonArt.fills[balloon]?.points ?? shape.points;
      return [{ fields: bubbleFields(shape, body, lettering, block, block.center), ring: shape.points, members: shape.members, art: partsOf(shape.members), label }];
    }
    return [];
  });
  return {
    art: partsOf(objects.flatMap((_object, index) => (bubbles.some(({ members }) => members.includes(index)) ? [] : [index]))),
    bubbles,
    labels: labels.flatMap(({ label }) => (bubbles.some((bubble) => bubble.label === label) ? [] : [label])),
  };
}

/** 일부만 보이는 말풍선은 가린 곳을 잘라 낼 수 있게 도형·선·글자로 나눈다. 다른 말풍선과 겹치지 않는 것이라 차례는 상관없다. */
export function splitClipBubbles({ art, bubbles, labels }: ClipTextArt, visibilityOf: (ring: readonly number[]) => ClipRingVisibility): ClipTextArt {
  const cut = new Set(bubbles.filter(({ ring }) => visibilityOf(ring) === "some"));
  return {
    art: [...art, ...[...cut].flatMap((bubble) => bubble.art)],
    bubbles: bubbles.filter((bubble) => !cut.has(bubble)),
    labels: [...labels, ...[...cut].map(({ label }) => label)],
  };
}
