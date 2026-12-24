/**
 * `.clip` 폴더를 Studio 레이어 그룹으로 옮긴다.
 *
 * Studio의 그룹은 겹쳐 들지 않고, 요소 순서에서 끊기지 않은 한 구간만 차지한다. `.clip` 폴더는 겹쳐 들고, 안쪽 폴더의 앞뒤에 바깥 폴더의 레이어가 올 수
 * 있다. PSD 가져오기처럼 가장 안쪽 폴더를 그룹으로 삼아 이름에 경로를 적고, 구간이 끊기면 같은 이름의 그룹을 하나 더 만든다.
 *
 * 내용을 한 장으로 합쳐 얹는 폴더는 그룹에 합성 폴더로 적는다. 그 안에 든 그룹은 모두 같은 합성 폴더를 적는다. 요소가 여럿 나온 레이어도 한 장으로 합쳐야 하면
 * 레이어의 그룹을 따로 만들어 같은 방법으로 적는다.
 */
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

import type { ClipLayer } from "../../../../../../packages/studio-format-gateway/src/chunked-sqlite-document-types";
import type { LayerGroup } from "../layer/layers";
import type { El } from "../studio-element-model";

/** 그룹 이름의 최대 길이. 합성 폴더 여덟 겹과 함께 실시간으로 주고받는 그룹 정보의 한도(2KiB)에 든다. */
const MAX_NAME_LENGTH = 200;

export const isClipFolder = ({ kind }: Pick<ClipLayer, "kind">): boolean => kind === "folder" || kind === "frame-folder";

/** 그룹 이름에 쓸 레이어의 이름. 제어 문자가 든 이름은 실시간 공동 편집이 받지 않으므로 빈칸으로 바꾼다. */
const nameOf = (layer: ClipLayer): string => {
  const name = layer.name.replace(/\p{Cc}+/gu, " ");
  return name.trim().length > 0 ? name : isClipFolder(layer) ? "폴더" : "레이어";
};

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

/** 채우기가 살필 참조 레이어인지. 참조로 둔 폴더 안의 레이어도 참조다. */
export function isClipFillReference(layers: readonly ClipLayer[], layer: ClipLayer): boolean {
  return [layer, ...clipEnclosingFolders(layers, layer)].some(({ fillReference }) => fillReference);
}

/**
 * 폴더나 레이어 하나의 그룹. 숨김과 잠금은 바깥 폴더의 것까지 더한다(그룹끼리는 겹쳐 들지 않는다). 레이어의 그룹은 접어 두어 레이어 하나처럼 보이게 한다. 이름이
 * 길면 안쪽 이름이 남게 앞을 자른다.
 */
export function clipFolderGroup(layers: readonly ClipLayer[], source: ClipLayer, id: string): LayerGroup {
  const path = [source, ...clipEnclosingFolders(layers, source)];
  const name = path.map(nameOf).reverse().join(" / ");
  return {
    id,
    name: name.length <= MAX_NAME_LENGTH ? name : `…${name.slice(1 - MAX_NAME_LENGTH)}`,
    collapsed: !isClipFolder(source) || path.some(({ folderCollapsed }) => folderCollapsed),
    hidden: !source.effectiveVisible,
    locked: path.some(({ editLocked }) => editLocked),
  };
}

export interface ClipGroupSource {
  readonly layers: readonly ClipLayer[];
  /** 한 장으로 합쳐 얹을 폴더의 순번. */
  readonly composed: ReadonlySet<number>;
  /** 합성 폴더를 얹는 값. 변환을 마친 뒤에 묻는다. */
  readonly laidOf: (folder: ClipLayer) => Omit<StudioCompositeFolder, "id">;
  readonly createId: () => string;
}

export interface ClipGroups {
  /** 폴더의 그룹 ID. */
  readonly idOf: (folder: ClipLayer) => string;
  /** 레이어 하나에서 나온 요소들을 한 장으로 합쳐 `laid`대로 얹을 그룹을 만들고 그 ID를 준다. */
  readonly createFor: (layer: ClipLayer, laid: Omit<StudioCompositeFolder, "id">) => string;
  /** 요소에 적은 ID로 찾는 그룹. 바깥의 합성 폴더까지 적혀 있다. */
  readonly finish: () => ReadonlyMap<string, LayerGroup>;
}

export function createClipGroups({ layers, composed, laidOf, createId }: ClipGroupSource): ClipGroups {
  const ids = new Map<number, string>();
  const made: { readonly source: ClipLayer; readonly group: LayerGroup; readonly own: readonly StudioCompositeFolder[] }[] = [];
  const add = (source: ClipLayer, own: readonly StudioCompositeFolder[] = []): string => {
    const group = clipFolderGroup(layers, source, createId());
    made.push({ source, group, own });
    return group.id;
  };
  return {
    idOf: (folder) => {
      const id = ids.get(folder.index) ?? add(folder);
      ids.set(folder.index, id);
      return id;
    },
    createFor: (layer, laid) => add(layer, [{ id: createId(), ...laid }]),
    finish: () => {
      const entries = new Map<number, StudioCompositeFolder>();
      const entryOf = (folder: ClipLayer): StudioCompositeFolder => {
        const entry = entries.get(folder.index) ?? { id: createId(), ...laidOf(folder) };
        entries.set(folder.index, entry);
        return entry;
      };
      return new Map(made.map(({ source, group, own }) => {
        const path = [source, ...clipEnclosingFolders(layers, source)].reverse().filter(({ index }) => composed.has(index)).map(entryOf);
        const compositePath = [...path, ...own];
        return [group.id, compositePath.length === 0 ? group : { ...group, compositePath }];
      }));
    },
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
