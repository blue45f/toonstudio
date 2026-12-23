/**
 * 획을 레이어마다 한 장으로 합쳐 PSD에 옮긴다.
 *
 * 획마다 PSD 레이어를 하나씩 만들면 큰 획 스무 개 남짓에서 용량 한도에 걸리고, 지우개도 옮기지 못한다. PSD 레이어는 아래 레이어를 지우지
 * 못해서, 지운 획은 빈 레이어가 되고 지운 그림이 다시 보인다. 레이어의 획은 화면에서도 차례로 겹쳐 얹히므로, 이어진 획만 남기고 다른 것을
 * 가린 채 한 번에 뜨면 같은 그림이 된다.
 */
import { studioClipTree, type StudioClipNode } from "@toonstudio/contracts/studio-clip-run";

import { resolveStudioBrushRenderFamily } from "../brush/brush";
import { studioCompositePathOf } from "../layer/studio-clip-base";
import { prepareStudioRasterCapture } from "../render/studio-raster-presentation-cache";
import { STUDIO_KONVA_DOCUMENT_SHADOW_NAME } from "../workspace/single-object-drag-layer";
import { psdExportFolderPath } from "./studio-psd-folder-structure";
import { findPsdElementNode, readPsdDrawPixels } from "./studio-psd-node-capture";

import type { StudioContainerLike, StudioExportStageLike, StudioSceneNodeLike } from "../canvas/studio-stage-handle-types";
import type { LayerGroup } from "../layer/layers";
import type { PsdExportEl } from "./studio-psd-export";
import type { Layer } from "ag-psd";

/** 한 장으로 합칠 요소. `first`부터 `last`까지의 자리다. */
interface StrokeRun {
  readonly first: number;
  readonly last: number;
  /** 합친 그림이 아래 그림과 섞이는 방식. */
  readonly blendMode: "normal" | "multiply";
  /** 지우개 획이 들어 있는지. 지운 모습 그대로 합쳐진다. */
  readonly erased: boolean;
}

export interface StudioPsdMergedRun extends StrokeRun {
  /** PSD 레이어의 이름. 획이 든 레이어의 이름을 따른다. */
  readonly name: string;
}

/** 아래 그림에 곱해지는 획인지. 형광펜은 합성 모드를 정하지 않아도 획마다 곱해진다. */
export const isStudioPsdMultiplyStroke = (element: PsdExportEl): boolean => element.type === "draw"
  && (element.blendMode ?? "source-over") === "source-over" && resolveStudioBrushRenderFamily(element.brush) === "highlighter";

/** 획의 합성 모드를 합친 그림에 한 번만 걸어도 되는지 보고, 그 모드를 돌려준다. 따로 옮겨야 하는 획이면 null이다. */
function strokeBlend(element: PsdExportEl | undefined): StrokeRun["blendMode"] | null {
  // 작가가 이름을 붙인 획은 따로 쓰려는 것이다.
  if (element?.type !== "draw" || element.mode === "eraser" || element.name || element.clipBelow) return null;
  if (isStudioPsdMultiplyStroke(element)) return "multiply";
  return (element.blendMode ?? "source-over") === "source-over" ? "normal" : null;
}

/** 지우개를 쓴 합성 폴더는 맨 아래부터 마지막 지우개까지, 그 위에 이어 그은 획도 함께 합친다. */
function erasedRuns(roots: readonly StudioClipNode[], elements: readonly PsdExportEl[], bases: ReadonlySet<number>): StrokeRun[] {
  const runs: StrokeRun[] = [];
  const visit = (nodes: readonly StudioClipNode[]): void => {
    for (const node of nodes) {
      if (node.kind !== "folder") continue;
      let last = -1;
      for (const child of node.children) {
        if (child.kind !== "item") continue;
        const { index } = child;
        const element = elements[index];
        const isEraser = element?.type === "draw" && element.mode === "eraser";
        const continues = last >= 0 && last === index - 1 && !bases.has(index) && strokeBlend(element) !== null;
        if (isEraser || continues) last = index;
      }
      if (last < 0) {
        visit(node.children);
        continue;
      }
      runs.push({ first: node.first, last, blendMode: "normal", erased: true });
      visit(node.children.filter((child) => child.kind === "folder" && child.first > last));
    }
  };
  visit(roots);
  return runs;
}

/** 한 장으로 합칠 자리를 아래부터 센다. 레이어 밖에 혼자 있는 획은 합칠 것이 없어 세지 않는다. */
export function planStudioPsdMergedRuns(elements: readonly PsdExportEl[], groups: readonly LayerGroup[]): readonly StudioPsdMergedRun[] {
  const folders = new Map(groups.map((group) => [group.id, studioCompositePathOf(group)]));
  const { roots, items } = studioClipTree(elements.map((element) => ({
    clipped: Boolean(element.clipBelow || (element.type === "adjustment" && element.clipToBelow)),
    groupId: element.groupId ?? null,
    folders: element.groupId === undefined ? undefined : folders.get(element.groupId),
  })));
  // 클리핑의 기준이 되는 획은 다른 획과 합치지 않는다. 합치면 자르는 모양이 넓어진다.
  const bases = new Set<number>();
  for (const item of items) {
    for (let node: StudioClipNode | null = item; node; node = node.parent) if (node.base?.kind === "item") bases.add(node.base.index);
  }
  const runs = erasedRuns(roots, elements, bases);
  const taken = new Set(runs.flatMap(({ first, last }) => Array.from({ length: last - first + 1 }, (_, offset) => first + offset)));
  for (let first = 0; first < elements.length; first += 1) {
    const blendMode = taken.has(first) ? null : strokeBlend(elements[first]);
    if (blendMode === null) continue;
    const { groupId } = elements[first] ?? {};
    const joins = (index: number) => !taken.has(index) && !bases.has(index) && elements[index]?.groupId === groupId && strokeBlend(elements[index]) === blendMode;
    let last = first;
    while (!bases.has(first) && joins(last + 1)) last += 1;
    if (last > first || groupId !== undefined) runs.push({ first, last, blendMode, erased: false });
    first = last;
  }
  const used = new Map<string, number>();
  return runs.sort((one, other) => one.first - other.first).map((run) => {
    const base = psdExportFolderPath(elements[run.first] ?? {}, groups).at(-1)?.name ?? "그림";
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return { ...run, name: count === 1 ? base : `${base} ${count}` };
  });
}

/** 요소들이 차례로 놓이는 판인지. 합성 폴더, 문서를 담은 그룹, Konva 레이어가 그렇다. */
const isSheet = (node: StudioSceneNodeLike): boolean =>
  node.getAttr("studioCompositeFolder") === true || node.name() === STUDIO_KONVA_DOCUMENT_SHADOW_NAME || node.getClassName() === "Layer";

const ownerId = (node: StudioSceneNodeLike): string | null => {
  const id: unknown = node.getAttr("studioElementId");
  return typeof id === "string" ? id : null;
};

/** 요소를 품은 판을 안쪽부터. 판마다 거기에 바로 놓인 노드를 함께 적는다. 보정을 거는 그룹은 보정한 그림을 내놓으므로 그 바깥은 보지 않는다. */
function sheetsAround(node: StudioSceneNodeLike | undefined): ReadonlyMap<StudioContainerLike, StudioSceneNodeLike> {
  const sheets = new Map<StudioContainerLike, StudioSceneNodeLike>();
  let child = node;
  for (let parent = node?.getParent() ?? null; parent && child; parent = parent.getParent()) {
    if (isSheet(parent)) sheets.set(parent, child);
    const filters = parent.getAttr("filters");
    if (Array.isArray(filters) && filters.length > 0) break;
    child = parent;
  }
  return sheets;
}

/** 합칠 요소가 놓인 판과, 그 판에서 함께 뜨지 않을 것. 화면에서 따로 떼어 낼 수 없으면 null이다. */
function sheetOf(
  stage: StudioExportStageLike, run: StudioPsdMergedRun, elements: readonly PsdExportEl[],
): { readonly sheet: StudioContainerLike; readonly others: readonly StudioSceneNodeLike[] } | null {
  const ids = new Set(elements.slice(run.first, run.last + 1).map(({ id }) => id));
  const around = [...ids].map((id) => sheetsAround(findPsdElementNode(stage, id)));
  const sheet = [...(around[0]?.keys() ?? [])].find((candidate) => around.every((sheets) => sheets.has(candidate)));
  if (!sheet) return null;
  const mine = new Set(around.map((sheets) => sheets.get(sheet)!));
  // 여러 요소를 함께 그리는 묶음에 든 획은 떼어 낼 수 없다.
  const holdsOthers = [...mine].some((node) => "find" in node
    && (node as StudioExportStageLike).find((inner) => ownerId(inner) !== null).some((inner) => !ids.has(ownerId(inner) ?? "")));
  return holdsOthers ? null : { sheet, others: sheet.getChildren().filter((child) => !mine.has(child) && child.visible()) };
}

/** 합친 그림을 담은 PSD 레이어. 화면에서 따로 떼어 낼 수 없으면 null이다. */
export function captureStudioPsdMergedStrokes(
  stage: StudioExportStageLike, run: StudioPsdMergedRun, elements: readonly PsdExportEl[],
  { scale, retainedBytes, capture }: {
    readonly scale: number;
    /** 이미 뜬 레이어가 차지한 바이트. */
    readonly retainedBytes: number;
    readonly capture: (node: StudioSceneNodeLike) => HTMLCanvasElement;
  },
): Layer | null {
  const found = sheetOf(stage, run, elements);
  if (!found) return null;
  const { sheet, others } = found;
  const composite = sheet.globalCompositeOperation();
  let restoreCaches: (() => void) | undefined;
  let canvas: HTMLCanvasElement;
  try {
    // 폴더의 불투명도와 혼합 모드는 PSD가 레이어에 건다. 불투명도를 거는 칸도 폴더에 놓여 있어 함께 가린다.
    for (const node of others) node.visible(false);
    sheet.globalCompositeOperation("source-over");
    restoreCaches = prepareStudioRasterCapture(stage, scale, sheet);
    canvas = capture(sheet);
  } finally {
    sheet.globalCompositeOperation(composite);
    for (const node of others) node.visible(true);
    // 바깥의 보정도 이때 다시 그리므로, 가린 것을 모두 되돌린 뒤에 한다.
    restoreCaches?.();
  }
  let pixels: ReturnType<typeof readPsdDrawPixels>;
  try {
    pixels = readPsdDrawPixels(canvas, retainedBytes, scale, null);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
  return {
    name: run.name, opacity: 1, blendMode: run.blendMode,
    // 모두 지운 레이어도 자리는 남긴다.
    ...(pixels ?? { left: 0, top: 0, imageData: { width: 1, height: 1, data: new Uint8ClampedArray(4) } }),
  };
}

/** 폴더에 합친 그림 한 장만 남으면, 폴더로 감싸지 않고 폴더의 이름과 설정을 건 레이어 한 장으로 적는다. */
export function unwrapStudioPsdMergedLayers(layers: readonly Layer[], merged: ReadonlySet<Layer>): Layer[] {
  return layers.map((layer) => {
    const { children, ...folder } = layer;
    if (!children) return layer;
    const [only] = children;
    if (children.length !== 1 || !only || !merged.has(only)) return { ...layer, children: unwrapStudioPsdMergedLayers(children, merged) };
    return folder.blendMode === "pass through" ? { ...only, name: folder.name } : { ...only, ...folder };
  });
}
