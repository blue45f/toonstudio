import { studioClipTree, type StudioClipNode } from "@toonstudio/contracts/studio-clip-run";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";
import type { Layer } from "ag-psd";
import { studioCompositePathOf } from "../layer/studio-clip-base";
import type { LayerGroup } from "../layer/layers";
import { STUDIO_TO_PSD_BLEND_MODE } from "./studio-psd-blend-modes";
import { StudioPsdExportError } from "./studio-psd-export-error";

/** 원본 폴더의 신원·계층. Studio의 평면 폴더 UI와 별도로 왕복 교환에 보존한다. */
export interface StudioPsdFolder {
  readonly id: string;
  readonly name: string;
}

export interface StudioPsdFolderElement {
  readonly blendMode?: string;
  readonly groupId?: string;
  readonly psdGroupId?: string;
  readonly psdFolderPath?: readonly StudioPsdFolder[];
}

/** 편집 중 폴더를 옮기거나 해제했으면 오래된 원본 계층을 다시 적용하지 않는다. */
export function psdExportFolderPath(element: StudioPsdFolderElement, groups: readonly LayerGroup[] = []): readonly StudioPsdFolder[] {
  const path = element.psdFolderPath;
  const name = groups.find((group) => group.id === element.groupId)?.name;
  if (path?.length && element.groupId === element.psdGroupId) {
    return name && name !== path.map((folder) => folder.name).join(" / ")
      ? path.map((folder, index) => index === path.length - 1 ? { ...folder, name } : folder)
      : path;
  }
  return element.groupId ? [{ id: element.groupId, name: name ?? "레이어 폴더" }] : [];
}

/** PSD에 적을 폴더. 합성 폴더면 내용을 한 장으로 합쳐 얹는 방법이 붙고, 아니면 통과 폴더다. */
interface PsdExportFolder extends StudioPsdFolder {
  readonly composite?: StudioCompositeFolder;
}

/** 합성 폴더의 이름. 이 폴더에서 끝나는 그룹의 이름 가운데 가장 짧은 것, 곧 하위 폴더의 이름이 덧붙지 않은 것이다. */
function compositeFolderNames(groups: readonly LayerGroup[]): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const group of groups) {
    const id = studioCompositePathOf(group)?.at(-1)?.id;
    if (id !== undefined && group.name.length < (names.get(id)?.length ?? Infinity)) names.set(id, group.name);
  }
  return names;
}

/** 요소를 담을 PSD 폴더를 바깥부터 적는다. PSD에서 온 그룹이면 원본 폴더의 안쪽부터 합성 폴더로 바꾼다. */
function exportFolders(
  element: StudioPsdFolderElement, groups: readonly LayerGroup[], names: ReadonlyMap<string, string>,
): readonly PsdExportFolder[] {
  const path = psdExportFolderPath(element, groups);
  const group = groups.find(({ id }) => id === element.groupId);
  const composites = group ? studioCompositePathOf(group) : undefined;
  if (!group || !composites) return path;
  const isOriginal = element.psdFolderPath !== undefined && element.psdFolderPath.length > 0 && element.groupId === element.psdGroupId;
  const folders = composites.map((composite, index) => ({
    id: composite.id,
    name: (isOriginal ? path.at(index - composites.length)?.name : undefined) ?? names.get(composite.id) ?? "레이어 폴더",
    composite,
  }));
  if (isOriginal) return [...path.slice(0, -composites.length), ...folders];
  return folders.at(-1)?.name === group.name ? folders : [...folders, { id: group.id, name: group.name }];
}

/**
 * 클리핑으로 이어진 둘을 갈라놓는 통과 폴더. PSD는 같은 폴더에 놓인 것으로만 자르므로, 이 폴더를 적으면 기준이 사라진다.
 *
 * Studio의 그룹은 서로 품지 않아서, 합성 폴더와 거기에 클리핑한 요소가 한 폴더에 들어 있었어도 그 폴더는 요소의 그룹에만 남는다. 합성 폴더가 얽히지
 * 않은 클리핑은 원본의 폴더를 그대로 둔다.
 */
function separatingFolders(layers: readonly Layer[], elements: readonly StudioPsdFolderElement[], paths: readonly (readonly PsdExportFolder[])[]): ReadonlySet<string> {
  const containerOf = (node: StudioClipNode) => {
    const path = paths[node.kind === "item" ? node.index : node.first] ?? [];
    return node.kind === "item" ? path : path.slice(0, path.findIndex(({ id }) => id === node.folder.id));
  };
  const apart = (one: readonly PsdExportFolder[], other: readonly PsdExportFolder[]) =>
    one.filter(({ id, composite }) => composite === undefined && !other.some((folder) => folder.id === id));
  const separating = new Set<string>();
  const inspect = (node: StudioClipNode) => {
    const { base, parent } = node;
    if (base === null || (parent === null && node.kind === "item" && base.kind === "item")) return;
    const [above, below] = [containerOf(node), containerOf(base)];
    for (const { id } of [...apart(above, below), ...apart(below, above)]) separating.add(id);
  };
  const { items } = studioClipTree(layers.map((layer, index) => ({
    clipped: layer.clipping === true,
    groupId: elements[index]?.groupId ?? null,
    folders: paths[index]?.flatMap(({ composite }) => composite ?? []),
  })));
  for (const item of items) {
    inspect(item);
    for (let folder = item.parent; folder !== null && folder.first === item.index; folder = folder.parent) inspect(folder);
  }
  return separating;
}

/** 모양은 그대로 두고 색만 흰색으로 바꾼다. */
function whiten(layer: Layer): void {
  const { canvas, imageData, text } = layer;
  if (text) layer.text = { ...text, style: { ...text.style, fillColor: { r: 255, g: 255, b: 255 } } };
  if (imageData) {
    const { data } = imageData;
    for (let index = 0; index < data.length; index += 4) data[index] = data[index + 1] = data[index + 2] = 255;
  }
  if (!canvas) return;
  const context = canvas.getContext("2d");
  if (!context) throw new StudioPsdExportError("strokePixelsUnreadable");
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-in";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.restore();
}

/**
 * 뒤집는 것을 PSD에 있는 것으로 바꿔 적는다. 흰색을 Difference로 얹으면 아래에 보이는 색이 뒤집힌다. `isCovered`면 뒤집는 폴더에 들었거나 뒤집는 것에
 * 클리핑한 것이라 모양만 쓰이므로, 흰색을 바꾸지 않게 보통으로 얹는다.
 *
 * 레이어는 내보내려고 방금 만든 것이라 제자리에서 고친다. 합친 획의 레이어는 같은 객체인지로 알아본다(`unwrapStudioPsdMergedLayers`).
 */
function writeInvert(layer: Layer, isCovered: boolean): void {
  whiten(layer);
  if (isCovered || layer.adjustment) layer.blendMode = "normal";
  // 보정은 모양이 없어 흰색으로 칠할 수 없다. 흰색을 바꾸지 못하게 꺼 둔다.
  if (isCovered && layer.adjustment) layer.hidden = true;
  else if (layer.adjustment) layer.adjustment = { type: "invert" };
}

/** 레이어를 적고 있는 폴더. */
interface OpenPsdFolder {
  readonly children: Layer[];
  /** 안에 든 것이 모양만 쓰이는지. */
  readonly isCovered: boolean;
}

/** 입력 레이어 순서를 그대로 유지하며 연속한 공통 조상만 묶는다. 합성 폴더의 합성 모드·불투명도·클리핑은 PSD 폴더에 적는다. */
export function groupPsdExportLayers(
  layers: readonly Layer[],
  elements: readonly StudioPsdFolderElement[],
  groups: readonly LayerGroup[] = [],
): Layer[] {
  const names = compositeFolderNames(groups);
  const paths = layers.map((_, index) => {
    const element = elements[index];
    return element ? exportFolders(element, groups, names) : [];
  });
  const separating = names.size > 0 ? separatingFolders(layers, elements, paths) : new Set<string>();
  const output: Layer[] = [];
  let previous: readonly StudioPsdFolder[] = [];
  let open: OpenPsdFolder[] = [{ children: output, isCovered: false }];
  /** 아래를 뒤집는 것과, 거기에 클리핑한 것. */
  const flipping = new Set<Layer | undefined>();
  layers.forEach((layer, index) => {
    const path = (paths[index] ?? []).filter(({ id }) => !separating.has(id));
    let common = 0;
    while (common < path.length && previous[common]?.id === path[common]?.id && previous[common]?.name === path[common]?.name) common += 1;
    open = open.slice(0, common + 1);
    for (const { name, composite } of path.slice(common)) {
      const parent = open.at(-1)!;
      const isCovered = parent.isCovered || (composite?.clipBelow === true && flipping.has(parent.children.at(-1)));
      const mode = isCovered ? undefined : composite?.blendMode;
      const children: Layer[] = [];
      const folder: Layer = {
        name,
        children,
        blendMode: composite ? STUDIO_TO_PSD_BLEND_MODE[mode ?? "source-over"] ?? "normal" : "pass through",
        opacity: composite?.opacity ?? 1,
        ...(composite?.clipBelow ? { clipping: true } : {}),
      };
      const flips = isCovered || mode === "invert";
      if (flips) flipping.add(folder);
      parent.children.push(folder);
      open.push({ children, isCovered: flips });
    }
    const parent = open.at(-1)!;
    const isCovered = parent.isCovered || (layer.clipping === true && flipping.has(parent.children.at(-1)));
    // 합친 획의 레이어에는 뒤집은 결과가 이미 담겨 있고, 요소의 합성 모드가 걸려 있지 않다.
    const isInvert = elements[index]?.blendMode === "invert" && layer.blendMode === STUDIO_TO_PSD_BLEND_MODE.invert;
    if (isCovered || isInvert) {
      writeInvert(layer, isCovered);
      flipping.add(layer);
    }
    parent.children.push(layer);
    previous = path;
  });
  return output;
}

/** 평면 UI에서도 중첩 경로를 읽고 접을 수 있도록 가장 안쪽 폴더를 경로명으로 표시한다. */
export function studioGroupsFromPsdElements(elements: readonly StudioPsdFolderElement[]): LayerGroup[] {
  const groups = new Map<string, LayerGroup>();
  for (const element of elements) {
    if (!element.groupId || !element.psdFolderPath?.length) continue;
    groups.set(element.groupId, {
      id: element.groupId,
      name: element.psdFolderPath.map((folder) => folder.name).join(" / "),
    });
  }
  return [...groups.values()];
}
