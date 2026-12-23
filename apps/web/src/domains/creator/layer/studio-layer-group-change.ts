import { setStudioGroupComposite } from "./studio-composite-folders";

import type { LayerGroup } from "./layers";
import type { StudioLayerNavigatorAction } from "./StudioLayerNavigator";

export type StudioLayerGroupChange = Extract<StudioLayerNavigatorAction, { type: "rename-group" | "set-group-flag" | "set-group-composite" }>;

/** 그룹 하나의 이름·상태·합성 방법을 바꾼다. 바뀌는 것이 없으면 받은 배열을 그대로 돌려준다. */
export function changeStudioLayerGroup(groups: LayerGroup[], change: StudioLayerGroupChange, createId: () => string): LayerGroup[] {
  if (change.type === "set-group-composite") {
    return setStudioGroupComposite(groups, change.groupId, change.folderId, change.change, createId);
  }
  const current = groups.find(({ id }) => id === change.groupId);
  if (!current) return groups;
  if (change.type === "set-group-flag") {
    if (current[change.flag] === change.value) return groups;
    return groups.map((group) => (group === current ? { ...group, [change.flag]: change.value } : group));
  }
  const name = change.name.trim().slice(0, 160);
  return !name || name === current.name ? groups : groups.map((group) => (group === current ? { ...group, name } : group));
}
