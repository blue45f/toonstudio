/**
 * 목록용 썸네일의 지우개.
 *
 * 지우개가 지나간 그림을 한 장으로 묶고, 지운 자리를 SVG `mask`로 가린다. 캔버스처럼 지우개는 자기 컷 안만, 합성 폴더 안에서는 그 폴더의
 * 그림만 지운다. 지운 자리에 나중에 그린 그림은 남고, 컷을 지우면 컷의 종이가 보인다.
 */
import { collectStudioPanelPaperBackdrops } from "../canvas/studio-panel-paper-backdrops";
import { studioCompositePathOf } from "../layer/studio-clip-base";
import { visibleElBounds } from "../workspace/element-geometry";

import { flatPointsBounds } from "./studio-thumbnail-stroke";

import type { LayerGroup } from "../layer/layers";
import type { DrawEl, El } from "../studio-element-model";
import type { ThumbElement, ThumbNode } from "../studio-page-thumbs";

/** 지우개가 지나간 그림을 묶은 한 장. `erasures`를 검게 그린 자리가 지워진다. */
export interface ThumbSheet {
  readonly kind: "sheet";
  readonly key: string;
  readonly children: ThumbTree;
  readonly erasures: readonly ThumbNode[];
}
export type ThumbTree = readonly (ThumbNode | ThumbSheet)[];

/** 가리개에서 그대로 남길 곳. 화면에 보이는 색이 아니라 가리개의 값이다. 테마의 흰색은 순백이 아니어서 그림이 옅어진다. */
export const THUMB_MASK_KEEP = "#ffffff";

/** 가리개에 검게 그릴 획. 굵기와 컷이 같은 것은 경로 하나로 합친다. 옅은 지우개는 겹칠수록 더 지워지므로 따로 둔다. */
export function thumbMaskStrokes({ erasures }: Pick<ThumbSheet, "erasures">): readonly ThumbNode[] {
  const joined = new Map<string, Extract<ThumbNode, { readonly kind: "polyline" }>[]>();
  const strokes: (ThumbNode | string)[] = [];
  for (const node of erasures) {
    const like = node.kind === "polyline" && node.opacity >= 1 ? `${node.strokeWidth} ${node.clip?.frameId ?? ""}` : null;
    if (like === null || node.kind !== "polyline") { strokes.push(node); continue; }
    const others = joined.get(like);
    if (others) others.push(node);
    else {
      joined.set(like, [node]);
      strokes.push(like);
    }
  }
  return strokes.map((stroke): ThumbNode => {
    if (typeof stroke !== "string") return stroke;
    const [first, ...rest] = joined.get(stroke)!;
    if (rest.length === 0) return first!;
    const d = [first!, ...rest].map(({ points }) => `M${points.replaceAll(" ", "L")}`).join("");
    return { ...first!, kind: "path", d, fill: null, dashed: false };
  });
}

/** 겹쳐 지우는 깊이의 한도. 넘으면 지우지 않고 둔다. 가리개는 겹칠 때마다 그림을 한 장씩 더 쓴다. */
const MAX_DEPTH = 12;

interface Area { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }
const EVERYWHERE: Area = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
const touches = (a: Area, b: Area): boolean => a.left <= b.right && b.left <= a.right && a.top <= b.bottom && b.top <= a.bottom;
const unite = (areas: readonly Area[]): Area => ({
  left: Math.min(...areas.map(({ left }) => left)), top: Math.min(...areas.map(({ top }) => top)),
  right: Math.max(...areas.map(({ right }) => right)), bottom: Math.max(...areas.map(({ bottom }) => bottom)),
});

/** 노드에서 가장 두꺼운 선. 점 하나를 찍은 획은 지름이다. */
const widthOf = (nodes: readonly ThumbNode[]): number =>
  Math.max(0, ...nodes.map((node) => (node.kind === "image" ? 0 : node.kind === "ellipse" ? Math.max(node.strokeWidth, node.rx * 2) : node.strokeWidth)));

/** 그림이 놓인 네모. 어디까지 그려지는지 셈하기 어려우면 넉넉히 잡는다. 넉넉하면 가리개가 늘 뿐 결과는 같다. */
function areaOf(el: ThumbElement, nodes: readonly ThumbNode[]): Area {
  const strokeWidth = widthOf(nodes);
  const around = ({ x, y, w, h }: { x: number; y: number; w: number; h: number }, reach: number): Area =>
    ({ left: x - reach, top: y - reach, right: x + w + reach, bottom: y + h + reach });
  if (el.type === "draw") {
    const { symmetry } = el as unknown as DrawEl;
    if (symmetry && symmetry.type !== "none") return EVERYWHERE;
    return around(flatPointsBounds(el.points ?? []), strokeWidth * (el.kind === "line" || el.kind === "arrow" ? 3 : 0.5));
  }
  if (el.width === undefined || el.type === "focusLines" || el.type === "speedLines" || (el as unknown as { vertical?: boolean }).vertical) return EVERYWHERE;
  const bounds = visibleElBounds(el as unknown as El);
  // 글은 첫 줄의 높이만 안다. 접힌 줄까지 품는다.
  const box = { ...bounds, h: Math.max(bounds.h, ...nodes.map((node) => (node.kind === "text" ? (node.lines.length + 1) * node.lineStep : 0))) };
  if (el.rotation) return around({ x: box.x, y: box.y, w: 0, h: 0 }, Math.hypot(box.w, box.h) * 1.3);
  return around(box, strokeWidth + (el.type === "bubble" ? Math.max(box.w, box.h) * 0.3 : 0));
}

interface Erasure { readonly strokes: readonly ThumbNode[]; readonly area: Area }
interface Sheet { readonly placed: readonly Placed[]; readonly erasures: readonly Erasure[]; readonly erased: Area; readonly depth: number }
/** 그려 둔 노드 하나나 지운 장 하나. `order`는 그 안의 첫 노드가 그려진 차례다. */
interface Placed { readonly area: Area; readonly order: number; readonly node?: ThumbNode; readonly sheet?: Sheet }

const depthOf = ({ sheet }: Placed): number => sheet?.depth ?? 0;
const reaches = ({ erasures, erased }: Sheet, area: Area): boolean => touches(erased, area) && erasures.some((erasure) => touches(erasure.area, area));

export function createThumbEraser(elements: readonly ThumbElement[], groups: readonly LayerGroup[]) {
  const folders = new Map(groups.map((group) => [group.id, (studioCompositePathOf(group) ?? []).map(({ id }) => id)]));
  const papers = new Map<string, ThumbNode>();
  let placed: Placed[] = [];
  let order = 0;
  /** 지금 든 합성 폴더와, 폴더에 처음 그린 노드의 차례. */
  let open: { readonly id: string; readonly start: number }[] = [];
  const enter = ({ groupId = "" }: ThumbElement): void => {
    const path = folders.get(groupId) ?? [];
    let kept = 0;
    while (kept < open.length && open[kept]!.id === path[kept]) kept += 1;
    open = [...open.slice(0, kept), ...path.slice(kept).map((id) => ({ id, start: order }))];
  };

  return {
    draw(el: ThumbElement, nodes: readonly ThumbNode[]): void {
      enter(el);
      const area = areaOf(el, nodes);
      if (el.type === "frame" && nodes[0]) papers.set(el.id, nodes[0]);
      for (const node of nodes) placed.push({ node, area, order: order++ });
    },
    /** `strokes`는 지우개를 검은 펜으로 그린 것이다. */
    erase(el: ThumbElement, strokes: readonly ThumbNode[]): void {
      enter(el);
      if (strokes.length === 0) return;
      const start = open.at(-1)?.start ?? 0;
      const area = areaOf(el, strokes);
      const touched = placed.flatMap((one, index) => (one.order >= start && touches(area, one.area) ? [index] : []));
      const [first] = touched, last = touched.at(-1);
      if (first === undefined || last === undefined) return;
      const inside = placed.slice(first, last + 1);
      // 앞서 지운 자리가 이번에 묶을 다른 그림에 닿지 않으면, 한 장에서 함께 지워도 결과가 같다.
      const joins = inside.every(({ sheet }, index) => !sheet || inside.every((other, at) => at === index || !reaches(sheet, other.area)));
      const children = joins ? inside.flatMap((one) => one.sheet?.placed ?? [one]) : inside;
      const erasures = [...(joins ? inside.flatMap(({ sheet }) => sheet?.erasures ?? []) : []), { strokes, area }];
      const depth = 1 + Math.max(0, ...children.map(depthOf));
      if (depth > MAX_DEPTH) return;
      const sheet: Placed = {
        area: unite(inside.map((one) => one.area)), order: inside[0]!.order, sheet: { placed: children, erasures, erased: unite(erasures.map((one) => one.area)), depth },
      };
      placed = [...placed.slice(0, first), sheet, ...placed.slice(last + 1)];
    },
    tree(): ThumbTree {
      let sheets = 0;
      const build = (items: readonly Placed[]): ThumbTree => items.flatMap(({ node, sheet }): ThumbTree => (sheet
        ? [{ kind: "sheet", key: `erased-${sheets++}`, children: build(sheet.placed), erasures: sheet.erasures.flatMap(({ strokes }) => strokes) }]
        : node ? [node] : []));
      const drawn = build(placed);
      if (sheets === 0) return drawn;
      const paper = collectStudioPanelPaperBackdrops(elements as unknown as readonly El[], groups).flatMap(({ id }): ThumbNode[] => {
        const node = papers.get(id);
        return node && node.kind !== "image" && node.kind !== "text" ? [{ ...node, key: `${id}-paper`, stroke: null, strokeWidth: 0 } as ThumbNode] : [];
      });
      return [...paper, ...drawn];
    },
  };
}
