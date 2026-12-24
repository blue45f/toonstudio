import { studioClipTree, type StudioClipNode, type StudioClipTree } from "@toonstudio/contracts/studio-clip-run";
import { isStudioCompositePath, type StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

import type { El } from "../studio-element-model";
import type { LayerGroup } from "./layers";

/** 클리핑을 적는 칸. */
interface StudioClipFields {
  readonly type?: string;
  readonly clipBelow?: boolean;
  readonly clipToBelow?: boolean;
  readonly adjustmentLayer?: { readonly scope: string };
}

/** 요소가 아래 레이어의 모양으로 잘리는지. 그리는 쪽과 화면의 켜짐 표시가 같은 답을 쓴다. */
export function isStudioElementClipped(element: StudioClipFields): boolean {
  if (element.type === "adjustment") return element.clipToBelow === true;
  if (element.type === "image" && element.clipBelow === undefined) return element.adjustmentLayer?.scope === "clip-previous";
  return element.clipBelow === true;
}

/** 컷은 다른 레이어를 담는 틀이라 새로 클리핑하지 않는다. 이미 걸린 컷은 캔버스와 내보내기가 그대로 자르므로 풀 수는 있어야 한다. */
export function canToggleStudioElementClip(element: StudioClipFields): boolean {
  return element.type !== "frame" || isStudioElementClipped(element);
}

/**
 * 아래 레이어에 클리핑하거나 푸는 변경. 어느 화면에서 바꾸든 이것을 쓴다.
 * 조정 레이어는 캔버스가 `clipToBelow`를 읽고 레이어 목록·PSD 내보내기는 둘 다 읽으므로 함께 적는다.
 */
export function studioClipPatch(element: Pick<StudioClipFields, "type">, clipped: boolean): { clipBelow: boolean; clipToBelow?: boolean } {
  return element.type === "adjustment" ? { clipToBelow: clipped, clipBelow: clipped } : { clipBelow: clipped };
}

/** 그룹을 담은 합성 폴더. 저장본을 읽을 때는 그룹의 칸을 검사하지 않으므로, 여기서 틀린 목록을 없는 것으로 본다. */
export function studioCompositePathOf({ compositePath }: LayerGroup): readonly StudioCompositeFolder[] | undefined {
  return isStudioCompositePath(compositePath) ? compositePath : undefined;
}

/** 합성 폴더에 든 요소가 있는지. 폴더를 한 장으로 합치지 못하는 렌더러는 이런 페이지를 맡지 않는다. */
export function hasStudioCompositeFolder(elements: readonly El[], groups: readonly LayerGroup[]): boolean {
  const composite = new Set(groups.flatMap((group) => (studioCompositePathOf(group) ? [group.id] : [])));
  return composite.size > 0 && elements.some(({ groupId }) => groupId !== undefined && composite.has(groupId));
}

/** 요소들을 합성 폴더에 나눠 담고 무엇이 무엇을 자르는지 센다. 규칙은 `studioClipTree`에 있다. */
export function studioElementClipTree(elements: readonly El[], groups: readonly LayerGroup[]): StudioClipTree {
  const paths = new Map(groups.map((group) => [group.id, studioCompositePathOf(group)]));
  return studioClipTree(elements.map((element) => ({
    clipped: isStudioElementClipped(element),
    groupId: element.groupId ?? null,
    folders: element.groupId === undefined ? undefined : paths.get(element.groupId),
  })));
}

/** 노드에 든 요소. 요소 노드면 자기 하나, 합성 폴더면 그 안의 모든 요소다. */
export function studioClipNodeElements(node: StudioClipNode, elements: readonly El[]): readonly El[] {
  return node.kind === "item" ? elements.slice(node.index, node.index + 1) : elements.slice(node.first, node.last + 1);
}

/**
 * 클리핑했지만 자를 기준이 없거나 보이지 않는 요소의 위치. 클리핑한 합성 폴더는 그 안의 맨 아래 요소로 알린다.
 *
 * 묶음의 둘째 요소부터는 바로 아래가 아니라 묶음의 기준이 보여야 한다. 합성 폴더 밖에서 다른 그룹의 요소가 기준이 된 것도 알린다.
 */
export function studioClipOrphanIndexes(
  elements: readonly El[], groups: readonly LayerGroup[], isHidden: (element: El) => boolean,
): ReadonlySet<number> {
  const orphans = new Set<number>();
  const isMissing = (base: StudioClipNode | null) => base === null || studioClipNodeElements(base, elements).every(isHidden);
  for (const { index, base, parent } of studioElementClipTree(elements, groups).items) {
    const element = elements[index];
    if (element?.clipBelow === true) {
      const crossesGroup = parent === null && base?.kind === "item" && (elements[base.index]?.groupId ?? null) !== (element.groupId ?? null);
      if (crossesGroup || isMissing(base)) orphans.add(index);
    }
    for (let folder = parent; folder !== null && folder.first === index; folder = folder.parent) {
      if (folder.folder.clipBelow === true && isMissing(folder.base)) orphans.add(index);
    }
  }
  return orphans;
}
