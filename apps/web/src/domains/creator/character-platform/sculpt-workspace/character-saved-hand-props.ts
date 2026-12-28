import { jsonStructuresEqual } from "../../contracts/studio-vrm-scene-document-normalize";
import { heldOn, holdingHand, oppositeHand } from "../../vrm/studio-vrm-prop-hands";
import { restoredPropSelection } from "../../vrm/studio-vrm-prop-placement";
import { inspectAutoGripReadiness } from "../../vrm/studio-vrm-prop-rig";
import { inspectVrmPropsDocumentForProjection, propDefById, VRM_PROPS_VERSION, type PropHandBone, type PropInstance } from "../../vrm/studio-vrm-props";

import type { CharacterAuthoringSessionEdit } from "../application/character-authoring-authority";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

export type HandPropView = { current: { session: object; items: PropInstance[] } };

// 손을 비운 직후 같은 변형의 장식이 재생돼도 선택을 비워 둬야 취소 때 원래 손으로 돌아간다.
const clearedHandSelections = new WeakSet<readonly PropInstance[]>();

export function keepHandSelectionOnAccessoryRestore(items: readonly PropInstance[], selected: PropInstance | undefined): boolean {
  return selected ? Boolean(holdingHand(selected)) : clearedHandSelections.has(items);
}

/** 보조 손의 영향력이 0이어도 사용자가 켜 둔 양손 장착 설정을 해제하지 않는다. */
export function handHasTwoHandedItem(items: readonly PropInstance[], hand: PropHandBone): boolean {
  return items.some(item => item.rig?.secondary?.enabled && (item.bone === hand || item.rig.secondary.bone === hand));
}

/** 고급 편집에서 따로 바꾼 손은 이후의 취소·다시 실행에서도 건드리지 않는다. */
function replaceHeld(items: PropInstance[], from: readonly PropInstance[], snapshot: readonly PropInstance[], hands: readonly PropHandBone[]) {
  const owned = hands.filter(hand => {
    if (!jsonStructuresEqual(heldOn(items, hand), heldOn(from, hand))) return false;
    // 지금 받치는 손에 물건을 넣거나, 따로 편집한 손을 복원할 물건의 보조 손으로 쓰지 않는다.
    const needsBoth = handHasTwoHandedItem(items, hand) || heldOn(snapshot, hand).some(item => item.rig?.secondary?.enabled);
    if (!needsBoth) return true;
    const other = oppositeHand(hand);
    return jsonStructuresEqual(heldOn(items, other), heldOn(from, other));
  });
  if (!owned.length) return { items, owned };
  const applies = (item: PropInstance) => {
    const hand = holdingHand(item);
    return hand && owned.includes(hand);
  };
  const next = items.filter(item => !applies(item));
  snapshot.forEach((item, index) => {
    if (applies(item)) next.splice(index, 0, item);
  });
  // 소품을 다른 손이나 장식으로 옮긴 뒤 같은 UID를 다시 삽입할 수 없다.
  if (new Set(next.map(item => item.uid)).size !== next.length) return { items, owned: [] };
  return { items: next, owned };
}

/** 손 소품은 컷에 속한다. 전체 변형 복원과 같은 이력에 넣고 원본 캐릭터에는 쓰지 않는다. */
export function prepareSavedHandProps(
  host: StudioVrmPoserHost, raw: unknown, live: HandPropView, session: object,
): CharacterAuthoringSessionEdit | false | undefined {
  const saved = inspectVrmPropsDocumentForProjection(raw);
  if (saved.status !== "ready" || (saved.sourceVersion !== "absent" && saved.sourceVersion !== VRM_PROPS_VERSION)) return false;
  // 손만 교체하면 저장본에서 몸으로 옮긴 소품이 사라진다. 부착 위치가 충돌하면 원고 복원도 시작하지 않는다.
  const heldUids = new Set((host.vrmPropItems ?? []).filter(holdingHand).map(item => item.uid));
  if (saved.document.items.some(item => heldUids.has(item.uid) && !holdingHand(item))) return false;
  return prepareHandPropEdit(host, saved.document.items, live, session);
}

/** 손 포즈 화면에서는 지정한 손 하나만, 전체 변형에서는 저장본과 다른 손만 교체한다. */
export function prepareHandPropEdit(
  host: StudioVrmPoserHost, target: readonly PropInstance[], live: HandPropView, session: object, pickedHand?: PropHandBone,
): CharacterAuthoringSessionEdit | false | undefined {
  if (live.current.session !== session || live.current.items !== host.vrmPropItems) return false;
  const { setVrmPropItems, setSelectedVrmPropUid, effectivePropRigMetrics: metrics } = host;
  const current = host.vrmPropItems ?? [];
  const hands = target.filter(holdingHand);
  let owned = (["leftHand", "rightHand"] as const).filter(hand => !jsonStructuresEqual(heldOn(current, hand), heldOn(hands, hand)));
  if (!owned.length) return;
  if (pickedHand && (owned.length !== 1 || owned[0] !== pickedHand || handHasTwoHandedItem(current, pickedHand))) return false;
  if (typeof setVrmPropItems !== "function" || typeof setSelectedVrmPropUid !== "function") return false;
  const occupied = new Set(current.filter(item => !holdingHand(item)).map(item => item.uid));
  for (const item of hands) {
    const hand = holdingHand(item);
    if (!hand || occupied.has(item.uid)) return false;
    occupied.add(item.uid);
    if (pickedHand && hand !== pickedHand) continue;
    if (!metrics?.boneWorldPositions?.[hand]) return false;
    if (item.rig?.autoFingerPose && inspectAutoGripReadiness(item, hands, propDefById, metrics).kind !== "ready") return false;
  }
  const selected = host.selectedVrmPropUid ?? null;
  const picked = pickedHand && heldOn(hands, pickedHand)[0]?.uid;
  const restore = (from: readonly PropInstance[], to: readonly PropInstance[], undo = false) => {
    if (live.current.session !== session || !owned.length) return;
    const before = live.current.items;
    if (pickedHand && handHasTwoHandedItem(before, pickedHand)) {
      owned = [];
      return;
    }
    const change = replaceHeld(before, from, to, owned);
    owned = change.owned;
    if (!owned.length) return;
    const after = change.items;
    if (!pickedHand && selected && before.some(item => item.uid === selected && holdingHand(item))
      && !restoredPropSelection(before, selected, after)) clearedHandSelections.add(after);
    // 한 렌더에서 연달아 되돌려도 다음 명령이 직전 소품과 선택을 본다.
    live.current.items = after;
    setVrmPropItems((items: PropInstance[]) => items === before ? after : replaceHeld(items, from, to, change.owned).items);
    setSelectedVrmPropUid((uid: string | null) => {
      if (picked && uid === (undo ? picked : selected)) {
        const next = undo ? selected : picked;
        if (!next || after.some(item => item.uid === next)) return next;
      }
      if (uid) return before.some(item => item.uid === uid) ? restoredPropSelection(before, uid, after) : uid;
      // 빈손을 불러오며 사라졌던 선택만 복원한다. 사용자가 따로 해제한 선택은 그대로 둔다.
      if (undo && selected && !restoredPropSelection(current, selected, before)
        && after.some(item => item.uid === selected)) return selected;
      return null;
    });
  };
  return { apply: () => restore(current, target), undo: () => restore(target, current, true) };
}
