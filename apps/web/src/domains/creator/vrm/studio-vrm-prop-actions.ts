import { serializeFullVrmState, type FullVrmState } from "./studio-vrm-poser-utils";
import { hairClipSide } from "./studio-vrm-prop-anchors";
import { insertStudioVrmProp, updateStudioVrmProp } from "./studio-vrm-prop-placement";
import { isStudioVrmPropSelectable } from "./studio-vrm-prop-quality-policy";
import { createPropInstance, serializeVrmProps, type PropInstance } from "./studio-vrm-props";
import { commitStudioVrmFullStateHistoryTransaction } from "./studio-vrm-state-history";

import type { StudioVrmPoserHost } from "./StudioVrmPoserHost";

/** 정밀 편집에서 직접 바꾼 핀만 즉시 기록한다. 슬라이더는 기존 지연 기록을 유지한다. */
export function createStudioVrmPropActions(host: StudioVrmPoserHost) {
  function apply(change: (items: PropInstance[]) => PropInstance[], placement: boolean) {
    if (placement && host.vrm && !host.pendingPersistentIkCommandRef?.current
      && !host.persistentIkReconciling && host.persistentIkCaptureIsReady()) {
      const before: FullVrmState = host.captureFullState();
      const after = serializeFullVrmState({ ...before, props: serializeVrmProps(change(host.vrmPropItems)) });
      const history = commitStudioVrmFullStateHistoryTransaction(host.fullStateHistoryRef.current, before, after, host.activeModelId);
      host.fullStateHistoryRef.current = history;
      host.setCanUndo(history.index > 0);
      host.setCanRedo(history.index < history.entries.length - 1);
    }
    host.setVrmPropItems(change);
  }

  function addVrmProp(propId: string) {
    if (!isStudioVrmPropSelectable(propId)) return;
    const item = createPropInstance(propId);
    if (!item) return;
    apply(items => insertStudioVrmProp(items, item), hairClipSide(item) !== null);
    host.setSelectedVrmPropUid(item.uid);
  }

  function updateVrmProp(uid: string, patch: Partial<PropInstance>) {
    const items: readonly PropInstance[] = host.vrmPropItems;
    const item = items.find(candidate => candidate.uid === uid);
    if (!item) return;
    const moved = hairClipSide(item) !== hairClipSide({ ...item, ...patch });
    apply(current => updateStudioVrmProp(current, uid, patch), moved);
    if (moved) host.setSelectedVrmPropUid(uid);
  }

  function removeVrmProp(uid: string) {
    host.setVrmPropItems((prev: PropInstance[]) => prev.filter(item => item.uid !== uid));
    host.setSelectedVrmPropUid((current: string | null) => current === uid ? null : current);
  }

  return { addVrmProp, updateVrmProp, removeVrmProp };
}
