import { canRestoreFullVrmHistoryState, serializeFullVrmState, type FullVrmState } from "./studio-vrm-poser-utils";
import { hairClipSide } from "./studio-vrm-prop-anchors";
import { equipHandProp, holdingHand, moveHandProp, type VrmHandReplacement } from "./studio-vrm-prop-hands";
import { insertStudioVrmProp, updateStudioVrmProp } from "./studio-vrm-prop-placement";
import { isStudioVrmPropSelectable } from "./studio-vrm-prop-quality-policy";
import { createPropInstance, serializeVrmProps, type PropInstance } from "./studio-vrm-props";
import { isStudioSceneOnlyProp } from "./studio-vrm-scene-objects";
import { commitStudioVrmFullStateHistoryTransaction } from "./studio-vrm-state-history";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

type PropActionHost = Pick<StudioVrmPoserHost,
  "vrmPropItems" | "activeModelId" | "fullStateHistoryRef" | "persistentIkCaptureIsReady"
  | "captureFullState" | "setSelectedVrmPropUid" | "setCanUndo" | "setCanRedo"
> & {
  readonly vrm: object | null;
  readonly pendingPersistentIkCommandRef?: { current: unknown };
  readonly persistentIkReconciling?: boolean;
  setVrmPropItems(change: (current: PropInstance[]) => PropInstance[]): void;
};

/** 정밀 편집의 개별 명령만 즉시 기록한다. 레시피 재생은 자체 이력과 저장된 배치를 따른다. */
export function createStudioVrmPropActions(host: PropActionHost, source: "editor" | "recipe" = "editor") {
  const rendered: PropInstance[] = host.vrmPropItems;
  let pending = rendered;
  const current = (): PropInstance[] => host.vrmPropItems === rendered ? pending : host.vrmPropItems;

  function apply(change: (items: PropInstance[]) => PropInstance[], discrete: boolean) {
    if (source === "recipe") {
      host.setVrmPropItems(change);
      return true;
    }
    const items = current();
    const next = change(items);
    if (next === items) return false;
    if (discrete) {
      if (!host.vrm || host.pendingPersistentIkCommandRef?.current || host.persistentIkReconciling
        || !host.persistentIkCaptureIsReady()) return false;
      const snapshot: FullVrmState = host.captureFullState();
      if (!canRestoreFullVrmHistoryState(snapshot, host.activeModelId)) return false;
      // 같은 렌더에서 연속 입력이 들어오면 바로 앞 명령의 소품까지 포함한다.
      const before = items === rendered ? snapshot : serializeFullVrmState({ ...snapshot, props: serializeVrmProps(items) });
      const after = serializeFullVrmState({ ...before, props: serializeVrmProps(next) });
      const history = commitStudioVrmFullStateHistoryTransaction(host.fullStateHistoryRef.current, before, after, host.activeModelId);
      host.fullStateHistoryRef.current = history;
      host.setCanUndo(history.index > 0);
      host.setCanRedo(history.index < history.entries.length - 1);
    }
    pending = next;
    host.setVrmPropItems(() => next);
    return true;
  }

  function addVrmProp(propId: string, replace?: VrmHandReplacement) {
    if (!isStudioVrmPropSelectable(propId) || isStudioSceneOnlyProp(propId)) return false;
    const item = createPropInstance(propId);
    if (!item || (replace && !holdingHand(item))) return false;
    const placed = apply(items => source === "editor" && holdingHand(item)
      ? equipHandProp(items, item, replace) : insertStudioVrmProp(items, item), true);
    if (placed) host.setSelectedVrmPropUid(item.uid);
    return placed;
  }

  function updateVrmProp(uid: string, patch: Partial<PropInstance>) {
    const item = current().find(candidate => candidate.uid === uid);
    if (!item) return false;
    // 원고에 이미 붙어 있는 가구는 편집할 수 있지만 다른 소품을 가구로 바꿔 장착할 수는 없다.
    if (patch.propId !== undefined && patch.propId !== item.propId && isStudioSceneOnlyProp(patch.propId)) return false;
    const updated = { ...item, ...patch };
    const moved = item.bone !== updated.bone || hairClipSide(item) !== hairClipSide(updated);
    const switched = item.rig?.anchorId !== updated.rig?.anchorId
      || item.rig?.autoScale !== updated.rig?.autoScale
      || item.rig?.autoFingerPose !== updated.rig?.autoFingerPose
      || Boolean(item.rig?.secondary?.enabled) !== Boolean(updated.rig?.secondary?.enabled);
    const held = holdingHand(updated);
    const tookSupport = !item.rig?.secondary?.enabled && updated.rig?.secondary?.enabled;
    const applied = apply(items => source === "editor" && held && (moved || tookSupport)
      ? moveHandProp(items, item, updated) : updateStudioVrmProp(items, uid, patch), moved || switched);
    if (applied && moved) host.setSelectedVrmPropUid(uid);
    return applied;
  }

  function removeVrmProp(uid: string) {
    if (!current().some(item => item.uid === uid)) return false;
    if (!apply(items => items.filter(item => item.uid !== uid), true)) return false;
    host.setSelectedVrmPropUid((selected: string | null) => selected === uid ? null : selected);
    return true;
  }

  function clearVrmProps() {
    if (!current().length || !apply(() => [], true)) return false;
    host.setSelectedVrmPropUid(null);
    return true;
  }

  return { addVrmProp, updateVrmProp, removeVrmProp, clearVrmProps };
}
