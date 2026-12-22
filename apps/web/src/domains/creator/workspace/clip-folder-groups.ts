/**
 * `.clip` 폴더를 Studio 레이어 그룹으로 옮긴다.
 *
 * Studio의 그룹은 겹쳐 들지 않고, 요소 순서에서 끊기지 않은 한 구간만 차지한다. `.clip` 폴더는 겹쳐 들고, 안쪽 폴더의 앞뒤에 바깥 폴더의 레이어가 올 수
 * 있다. PSD 가져오기처럼 가장 안쪽 폴더를 그룹으로 삼아 이름에 경로를 적고, 구간이 끊기면 같은 이름의 그룹을 하나 더 만든다.
 */
import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";

/** 레이어가 든 폴더들. 바로 위 폴더부터 바깥으로 간다. */
export function clipEnclosingFolders(layers: readonly ClipLayer[], layer: ClipLayer): readonly ClipLayer[] {
  const folders: ClipLayer[] = [];
  for (let index = layer.parentIndex; index !== null; index = folders.at(-1)!.parentIndex) {
    const folder = layers[index];
    if (folder === undefined) break;
    folders.push(folder);
  }
  return folders;
}

/** 폴더 하나의 그룹. 숨김과 잠금은 바깥 폴더의 것까지 더한다(그룹끼리는 겹쳐 들지 않는다). */
export function clipFolderGroup(layers: readonly ClipLayer[], folder: ClipLayer, id: string): LayerGroup {
  const path = [folder, ...clipEnclosingFolders(layers, folder)];
  return {
    id,
    name: path.map(({ name }) => (name.trim().length > 0 ? name : "폴더")).reverse().join(" / "),
    collapsed: path.some(({ folderCollapsed }) => folderCollapsed),
    hidden: !folder.effectiveVisible,
    locked: path.some(({ editLocked }) => editLocked),
  };
}

/** 요소 순서에서 끊긴 구간마다 다른 그룹을 준다. 요소가 하나도 없는 그룹은 뺀다. `folders`는 요소에 적힌 ID로 찾는 폴더의 그룹이다. */
export function splitClipGroupRuns(elements: readonly El[], folders: ReadonlyMap<string, LayerGroup>, createId: () => string): { readonly elements: readonly El[]; readonly groups: readonly LayerGroup[] } {
  const groups: LayerGroup[] = [];
  const seen = new Set<string>();
  let folderId: string | undefined;
  let groupId: string | undefined;
  const placed = elements.map((element) => {
    if (element.groupId !== folderId) {
      folderId = element.groupId;
      groupId = folderId !== undefined && seen.has(folderId) ? createId() : folderId;
      const folder = folderId === undefined ? undefined : folders.get(folderId);
      if (folderId !== undefined) seen.add(folderId);
      if (folder !== undefined && groupId !== undefined) groups.push({ ...folder, id: groupId });
    }
    return groupId === folderId ? element : { ...element, groupId };
  });
  return { elements: placed, groups };
}
