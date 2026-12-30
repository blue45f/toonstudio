/**
 * 셈해서 만든 본체와 꼬리를 캔버스에 넣을 말풍선 하나로 묶는다. 넣기 전 미리보기도 이 말풍선을 그대로 그리므로,
 * 보이는 모양과 들어가는 모양이 다를 수 없다.
 */
import { ringSignedArea, unionStudioPolygons, type StudioPathRing } from "../vector/studio-polygon-union";
import { computeBalloonInteriorTextBox } from "./studio-balloon-pen-and-tails";
import { bubbleHorizontalPadding, bubbleVerticalPadding, resolveBubbleFontSize } from "./studio-bubble-text-fit";

import type { BubbleEl } from "../studio-element-model";

/** 자리와 이름 없이 모양과 글만 정해진 말풍선. */
export type StudioShapedBalloon = Pick<BubbleEl,
  "variant" | "text" | "width" | "height" | "fill" | "textFill" | "stroke" | "strokeWidth" | "fontSize" | "autoShrinkText"
  | "font" | "strokeStyle" | "tail" | "tailDirection" | "tailXRatio" | "tailHeight" | "tailBase"> & { readonly customShapePoints: number[] };

/** 꼬리의 생김새. `puffs`는 구름 방울을 겹쳐 이은 것이다. 떨어진 방울은 한 윤곽에 담을 수 없다. */
export type BalloonTailKind = "curved" | "bolt" | "puffs";

/** 점마다 편집 손잡이가 붙는다. */
const MAX_POINTS = 240;
/** 합치다 생긴 이만한 조각은 눈에 띄지 않는다. */
const SPECK_AREA = 4;

const round = (value: number): number => Math.round(value * 100) / 100 + 0;
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));
const areaOf = (ring: StudioPathRing): number => Math.abs(ringSignedArea(ring));

function boundsOf(ring: StudioPathRing) {
  const [xs, ys] = [ring.map(([x]) => x), ring.map(([, y]) => y)];
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { left, right, top, bottom, width: right - left, height: bottom - top };
}

/**
 * 대사가 놓일 자리에 맞춘 말풍선 상자와, 그 상자를 기준으로 적은 윤곽. 치우친 모양에서도 대사가 안쪽에 놓인다.
 * `body`는 대사를 담는 본체다. 방사선처럼 글이 들어갈 수 없는 것을 뺀 모양을 준다.
 */
export function frameBalloonOutline(outline: StudioPathRing, body: StudioPathRing, fontSize = resolveBubbleFontSize()) {
  const room = computeBalloonInteriorTextBox(body.map(([x, y]) => ({ x, y })), 4);
  const side = bubbleHorizontalPadding(fontSize);
  const { top, bottom } = bubbleVerticalPadding(fontSize);
  const [x, y] = [round(room.x - side), round(room.y - top)];
  return {
    x, y, width: round(room.width + side * 2), height: round(room.height + top + bottom),
    customShapePoints: outline.flatMap(([px, py]) => [round(px - x), round(py - y)]),
  };
}

/** 본체와 꼬리를 한 윤곽으로 잇는다. 이어지지 않는 조각이 남으면 null이고, 안쪽에 갇힌 틈은 메운다. */
async function joinBalloonRings(rings: readonly StudioPathRing[]): Promise<StudioPathRing | null> {
  if (rings.length === 1) return rings[0]!;
  const pieces = (await unionStudioPolygons(rings.map((ring): [StudioPathRing] => [ring])))
    .flatMap(([outline]) => (outline && areaOf(outline) > SPECK_AREA ? [outline] : []));
  return pieces.length === 1 ? pieces[0]! : null;
}

/** 모양이 가장 덜 바뀌는 점부터 덜어 낸다. */
function thinned(ring: StudioPathRing, most: number): StudioPathRing {
  const points = [...ring];
  const bendAt = (index: number): number => {
    const [[ax, ay], [bx, by], [cx, cy]] = [points[(index + points.length - 1) % points.length]!, points[index]!, points[(index + 1) % points.length]!];
    return Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay));
  };
  while (points.length > most) {
    let flattest = 0;
    for (let index = 1; index < points.length; index += 1) if (bendAt(index) < bendAt(flattest)) flattest = index;
    points.splice(flattest, 1);
  }
  return points;
}

/** `x`를 지나는 세로선이 윤곽과 만나는 가장 아래. */
function lowestAt(ring: StudioPathRing, x: number): number {
  return Math.max(...ring.flatMap(([ax, ay], index) => {
    const [bx, by] = ring[(index + 1) % ring.length]!;
    return ax <= x !== bx <= x ? [ay + ((x - ax) / (bx - ax)) * (by - ay)] : [];
  }));
}

type Point = [number, number];
const curve = (from: Point, bend: Point, to: Point): Point[] => [1, 2, 3, 4, 5].map((step) => {
  const [t, s] = [step / 6, 1 - step / 6];
  return [s * s * from[0] + 2 * s * t * bend[0] + t * t * to[0], s * s * from[1] + 2 * s * t * bend[1] + t * t * to[1]];
});
const circle = (x: number, y: number, radius: number): StudioPathRing =>
  Array.from({ length: 16 }, (_, index): Point => [x + radius * Math.cos((index / 8) * Math.PI), y + radius * Math.sin((index / 8) * Math.PI)]);

/**
 * 꼬리와 겹칠 가시와 방사선을 통째로 치운 윤곽. 그대로 두면 꼬리 옆에 토막이 남는다. `root`는 꼬리가 나는 가로 자리, `base`는 그 폭이다.
 * 가시 사이의 골은 남긴다. 골까지 빼면 남은 점을 잇는 곧은 선이 본체를 가로질러 대사 자리를 자른다.
 */
function withoutSpikes(ring: StudioPathRing, root: number, base: number): StudioPathRing {
  const { left, top, width, height } = boundsOf(ring);
  const wrap = (index: number) => (index + ring.length) % ring.length;
  const reach = ring.map(([x, y]) => Math.hypot((x - left) / width - 0.5, (y - top) / height - 0.5));
  const valleys = reach.flatMap((own, index) => (own <= reach[wrap(index - 1)]! && own <= reach[wrap(index + 1)]! ? [index] : []));
  const mouth = Math.max(top + height / 2, lowestAt(valleys.map((index) => ring[index]!), root));
  return valleys.flatMap((valley, order) => {
    const next = valleys[(order + 1) % valleys.length]!;
    const spike = Array.from({ length: wrap(next - valley) }, (_, step) => wrap(valley + step));
    const tip = spike.reduce((highest, index) => (reach[index]! > reach[highest]! ? index : highest));
    const [[x, y], [ax, ay], [bx, by]] = [ring[tip]!, ring[wrap(tip - 1)]!, ring[wrap(tip + 1)]!];
    const crossesTail = y > mouth && Math.abs(x - root) < base * 0.9;
    const growsBesideTail = Math.hypot((ax + bx) / 2 - root, (ay + by) / 2 - mouth) < base * 0.7;
    // 끝점만 빼면 남은 밑동이 넓은 쐐기로 벌어진다.
    return (crossesTail || growsBesideTail ? [valley] : spike).map((index) => ring[index]!);
  });
}

interface DrawnTail { readonly rings: StudioPathRing[]; readonly root: number; readonly base: number; readonly length: number }

/** 본체의 왼쪽 아래에서 화자에게 내려가는 꼬리. 밑동을 본체 가운데까지 넣어 가시 사이의 골에서도 떨어지지 않는다. */
function drawTail(kind: BalloonTailKind, whole: StudioPathRing, isSpiky: boolean): DrawnTail & { readonly outline: StudioPathRing } {
  const { left, top, bottom, width, height } = boundsOf(whole);
  const root = left + width * 0.36;
  const base = clamp(Math.min(width, height) * (kind === "bolt" ? 0.2 : 0.17), 14, 34);
  const middle = (top + bottom) / 2;
  const outline = isSpiky ? withoutSpikes(whole, root, base) : whole;
  const edge = lowestAt(outline, root);
  const length = clamp(height * 0.26, 26, 46);
  if (kind === "puffs") {
    const first = clamp(height * 0.085, 9, 14);
    const rings: StudioPathRing[] = [];
    let [x, y, before] = [root, edge - first * 0.35, first];
    for (const radius of [first, first * 0.7, first * 0.46]) {
      // 방울이 조금씩 겹쳐야 한 줄로 이어진다.
      const step = rings.length === 0 ? first * 0.7 : (before + radius) * 0.84;
      [x, y, before] = [x - step * 0.42, y + step * 0.91, radius];
      rings.push(circle(x, y, radius));
    }
    return { outline, rings, root, base: first * 1.6, length: y + before - edge };
  }
  const [start, end] = [root - base / 2, root + base / 2];
  // 가장 긴 가시보다도 아래에서 끝나야 꼬리로 보인다.
  const tip: Point = [root - width * 0.07, Math.max(edge + length, bottom + length * 0.6)];
  const reach = tip[1] - edge;
  // 번개가 꺾이는 자리도 밑동보다 크게 넓어지지 않아야 꼬리 서랍이 꼬리를 뿌리까지 찾는다.
  const sides: Point[] = kind === "bolt"
    ? [[start - base * 0.12, edge + reach * 0.52], [root - base * 0.1, edge + reach * 0.46], tip, [end + base * 0.12, edge + reach * 0.38], [root + base * 0.16, edge + reach * 0.42]]
    : [
        ...curve([start, edge], [start + base * 0.3, edge + reach * 0.5], tip), tip,
        ...curve(tip, [end - base * 0.12, edge + reach * 0.55], [end, edge]),
      ];
  return { outline, rings: [[[start, middle], [start, edge], ...sides, [end, edge], [end, middle]]], root, base, length: reach };
}

type BalloonStyle = Pick<StudioShapedBalloon, "variant" | "text" | "stroke" | "strokeWidth" | "fontSize">;

/**
 * 본체를 말풍선 하나로 묶는다. `body`는 대사를 담는 본체, `outline`은 방사선까지 이은 윤곽이다.
 * 꼬리는 `tailXRatio`에 자리를 적어 둔다. 그래야 꼬리 서랍이 이 꼬리를 찾아 바꾸고, 기본 모양으로 되돌려도 같은 자리에 꼬리가 있다.
 */
export async function shapeBalloon(
  { body, outline = body, tail, style }: {
    readonly body: StudioPathRing; readonly outline?: StudioPathRing; readonly tail: BalloonTailKind | null; readonly style: BalloonStyle;
  },
): Promise<StudioShapedBalloon | null> {
  const drawn = tail && drawTail(tail, outline, tail === "bolt" || outline !== body);
  const joined = await joinBalloonRings(drawn ? [drawn.outline, ...drawn.rings] : [outline]);
  if (!joined) return null;
  // 가시를 치우고 꼬리를 낸 자리에는 글이 들어갈 수 없다.
  const room = drawn && outline === body ? drawn.outline : body;
  const { x, width, height, customShapePoints } = frameBalloonOutline(thinned(joined, MAX_POINTS), room, resolveBubbleFontSize(style.fontSize));
  return {
    fill: "#ffffff", textFill: "#111111", ...style, width, height, customShapePoints,
    // 둘레가 정해져 있으므로 대사가 길면 상자를 키우지 않고 글자를 줄인다.
    autoShrinkText: true,
    ...(drawn
      ? { tail: "left", tailDirection: "bottom", tailXRatio: round(clamp((drawn.root - x) / width, 0, 1)), tailHeight: round(drawn.length), tailBase: round(drawn.base) }
      : { tail: "none" }),
  };
}
