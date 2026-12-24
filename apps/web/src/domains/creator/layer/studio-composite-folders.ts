import { studioLayerBlendModeLabel } from "../studio-blend-preview";
import { studioBlendModeName } from "./studio-blend-mode-names";
import { studioCompositePathOf } from "./studio-clip-base";

import type { LayerGroup, LayerItemLike } from "./layers";
import type { StudioCompositeFolder } from "@toonstudio/contracts/studio-composite-folder";

/** 폴더 한 장을 얹는 방법 가운데 바꿀 것. */
export type StudioCompositeChange = Partial<Omit<StudioCompositeFolder, "id">>;

/** 그룹을 담은 합성 폴더 가운데 가장 안쪽의 것. 없으면 레이어를 하나씩 얹는 통과 폴더다. */
export function studioGroupCompositeFolder(group: LayerGroup): StudioCompositeFolder | null {
  return studioCompositePathOf(group)?.at(-1) ?? null;
}

/** 요소가 모두 같은 합성 폴더에 들었는지(모두 폴더 밖이어도 그렇다). 폴더 안팎의 그림을 한 장으로 구우면 보이는 모습이 달라진다. */
export function isWithinOneCompositeFolder(items: readonly LayerItemLike[], groups: readonly LayerGroup[]): boolean {
  const folders = new Map(groups.map((group) => [group.id, studioGroupCompositeFolder(group)?.id]));
  return new Set(items.map(({ groupId }) => (groupId === undefined ? undefined : folders.get(groupId)))).size <= 1;
}

/** 레이어 목록에 적는 짧은 설명. 한국어 화면에서는 혼합 모드의 영어 이름을 뺀다. */
export function studioCompositeFolderLabel(
  { blendMode = "source-over", opacity = 1, clipBelow }: StudioCompositeFolder,
  bt: (ko: string, en: string) => string = (ko) => ko,
): string {
  return [
    blendMode === "source-over" && (opacity < 1 || clipBelow) ? null : studioBlendModeName(bt, blendMode, studioLayerBlendModeLabel(blendMode).split(" (")[0]),
    opacity < 1 ? `${Math.round(opacity * 100)}%` : null,
    clipBelow ? bt("클리핑", "Clipped") : null,
  ].filter((part) => part !== null).join(" · ");
}

/** 기본값과 같은 칸은 적지 않는다. 같은 폴더를 적은 그룹끼리 내용이 늘 같게 남는다. */
function tidyFolder({ id, blendMode, opacity = 1, clipBelow }: StudioCompositeFolder): StudioCompositeFolder {
  return {
    id,
    ...(blendMode !== undefined && blendMode !== "source-over" ? { blendMode } : {}),
    ...(opacity < 1 ? { opacity: Math.max(0, opacity) } : {}),
    ...(clipBelow ? { clipBelow } : {}),
  };
}

/** 그룹이 적은 폴더 목록을 바꾼다. 빈 목록이면 칸을 지운다. */
export function withStudioCompositePath(
  { compositePath: _previous, ...group }: LayerGroup, path: readonly StudioCompositeFolder[],
): LayerGroup {
  return path.length > 0 ? { ...group, compositePath: path } : group;
}

/**
 * 그룹을 담은 폴더 하나를 한 장으로 합쳐 얹는 방법을 바꾼다. 바꿀 것이 `null`이면 통과 폴더로 되돌린다.
 *
 * 클립 스튜디오의 한 폴더가 여러 그룹으로 나뉘어 적혀 있을 수 있으므로, 같은 폴더를 적은 그룹을 모두 함께 바꾼다.
 * 폴더를 고르지 않으면(`null`) 이 그룹만 담은 폴더를 가장 안쪽에 새로 만든다.
 */
export function setStudioGroupComposite(
  groups: LayerGroup[], groupId: string, folderId: string | null, change: StudioCompositeChange | null, createId: () => string,
): LayerGroup[] {
  if (folderId === null) {
    if (change === null) return groups;
    return groups.map((group) => (group.id === groupId
      ? withStudioCompositePath(group, [...studioCompositePathOf(group) ?? [], tidyFolder({ ...change, id: createId() })])
      : group));
  }
  const folder = groups.flatMap((group) => (group.id === groupId ? studioCompositePathOf(group) ?? [] : [])).find(({ id }) => id === folderId);
  if (!folder) return groups;
  return groups.map((group) => {
    const path = studioCompositePathOf(group);
    if (!path?.some(({ id }) => id === folderId)) return group;
    return withStudioCompositePath(group, path.flatMap((entry) => {
      if (entry.id !== folderId) return entry;
      return change === null ? [] : tidyFolder({ ...folder, ...change });
    }));
  });
}

/** 베낀 그룹의 합성 폴더에 새 id를 준다. 그대로 두면 붙여넣은 그림이 원본과 한 장으로 합쳐진다. */
export function renewStudioCompositeFolders(group: LayerGroup, renewed: Map<string, string>, createId: () => string): LayerGroup {
  return withStudioCompositePath(group, (studioCompositePathOf(group) ?? []).map((folder) => {
    const id = renewed.get(folder.id) ?? createId();
    renewed.set(folder.id, id);
    return { ...folder, id };
  }));
}
