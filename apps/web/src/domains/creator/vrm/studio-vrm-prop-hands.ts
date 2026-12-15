import { paintedVrmPropOriginalId } from "./studio-vrm-prop-assets";
import { PROP_BONE_LABELS, propDefById, type PropAttachBone, type PropHandBone, type PropInstance } from "./studio-vrm-props";

/** 사용자가 직접 교체를 선택한 손과 그 순간에 들고 있던 인스턴스다. */
export interface VrmHandReplacement {
  readonly hand: PropHandBone;
  readonly uid: string;
}

export function isHandBone(bone: PropAttachBone): bone is PropHandBone {
  return bone === "leftHand" || bone === "rightHand";
}

export function oppositeHand(bone: PropAttachBone): PropHandBone {
  return bone === "rightHand" ? "leftHand" : "rightHand";
}

/** 자동 쥐기를 끈 소품도 자리를 차지한다. 손에 따로 붙인 장식은 교체 대상에서 제외한다. */
export function holdingHand(item: PropInstance) {
  return isHandBone(item.bone) && propDefById(item.propId)?.category === "hand" ? item.bone : null;
}

export function heldOn(items: readonly PropInstance[], hand: PropHandBone) {
  return items.filter(item => holdingHand(item) === hand);
}

export function availableHand(items: readonly PropInstance[], preferred: PropHandBone) {
  if (!heldOn(items, preferred).length) return preferred;
  const other = oppositeHand(preferred);
  return heldOn(items, other).length ? null : other;
}

/** 좌우를 바꿔도 각 소품의 색·손가락 강도·오프셋을 유지한다. 보조 손은 주 손의 반대편이다. */
function fitHand(item: PropInstance, hand: PropHandBone, otherOccupied: boolean): PropInstance {
  const rig = item.rig;
  const secondary = rig?.secondary;
  const bone = oppositeHand(hand);
  if (rig && secondary && (secondary.bone !== bone || (otherOccupied && secondary.enabled))) {
    return {
      ...item, bone: hand,
      rig: { ...rig, secondary: { ...secondary, bone, enabled: secondary.enabled && !otherOccupied } },
    };
  }
  return item.bone === hand ? item : { ...item, bone: hand };
}

/** 이미 열린 원고는 건드리지 않는다. 새 장착을 확정할 때만 꺼내 든 손을 보조 접촉에서 뺀다. */
export function equipHandProp(items: PropInstance[], item: PropInstance, replace?: VrmHandReplacement) {
  const preferred = holdingHand(item);
  if (!preferred) return items;
  const hand = replace?.hand ?? availableHand(items, preferred);
  if (!hand) return items;
  const target = heldOn(items, hand);
  if (replace && (target.length !== 1 || target[0].uid !== replace.uid)) return items;
  const other = oppositeHand(hand);
  const next = fitHand(item, hand, heldOn(items, other).length > 0);
  const result = items.map(current => {
    if (current === target[0]) return next;
    return holdingHand(current) === other ? fitHand(current, other, true) : current;
  });
  if (!replace) result.push(next);
  return result;
}

/** 반대 손에 다른 물건이 있으면 둘을 맞바꾼다. 대상이 모호한 경우에는 아무것도 지우지 않는다. */
export function moveHandProp(items: PropInstance[], current: PropInstance, updated: PropInstance) {
  const hand = holdingHand(updated);
  if (!hand) return items;
  const before = holdingHand(current);
  const target = heldOn(items, hand).filter(item => item !== current);
  if (target.length && (!before || before === hand || target.length > 1 || heldOn(items, before).length !== 1)) return items;
  const other = oppositeHand(hand);
  const busy = target.length > 0 || heldOn(items, other).some(item => item !== current);
  return items.map(item => {
    if (item === current) return fitHand(updated, hand, busy);
    if (item === target[0] || holdingHand(item) === other) return fitHand(item, other, true);
    return item;
  });
}

export function boneLabel(bone: PropAttachBone, bt: (ko: string, en: string) => string) {
  const labels = { rightHand: "Right hand", leftHand: "Left hand", head: "Head", neck: "Neck",
    chest: "Chest", spine: "Spine", hips: "Hips" };
  return bt(PROP_BONE_LABELS[bone], labels[bone]);
}

export function handPropLabel(propId: string, bt: (ko: string, en: string) => string) {
  const def = propDefById(propId);
  if (!def) return propId;
  const original = paintedVrmPropOriginalId(propId);
  const name = original.replace(/^blender_/u, "").replace(/_v\d+$/u, "")
    .replace(/([a-z])([A-Z])/gu, "$1 $2").replaceAll("_", " ").toLowerCase();
  const plain = name === "mic" ? "Microphone" : name.charAt(0).toUpperCase() + name.slice(1);
  return bt(def.label, plain);
}
