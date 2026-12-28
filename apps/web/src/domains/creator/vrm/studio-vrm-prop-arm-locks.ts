import { resolveStudioVrmHeldPropContacts } from "./studio-vrm-held-prop-contacts";
import { isStudioVrmLimbFree } from "./studio-vrm-limb-end";
import { resolveSecondaryPropTarget } from "./studio-vrm-prop-rig";
import { propDefById } from "./studio-vrm-props";

import type { VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { PropHandBone, PropInstance } from "./studio-vrm-props";
import type { StudioVrmIkConstraint } from "./studio-vrm-scene-document";

export type StudioVrmPropArmLocks = PropHandBone | "both" | null;

/** 보조 IK는 위팔·아래팔·손목을 함께 회전한다. 손가락 한 마디의 회전 잠금은 팔을 묶지 않는다. */
export function studioVrmPropArmLocks(
  rotations: readonly string[],
  pins: readonly StudioVrmIkConstraint[] = [],
  documentLocks: StudioVrmPropArmLocks = null,
): StudioVrmPropArmLocks {
  const held = (hand: PropHandBone) => documentLocks === "both" || documentLocks === hand
    || !isStudioVrmLimbFree(hand, rotations)
    || pins.some(pin => pin.effector === hand && pin.enabled && pin.locked);
  const left = held("leftHand"), right = held("rightHand");
  if (left && right) return "both";
  return left ? "leftHand" : right ? "rightHand" : null;
}

/** 화면과 컷의 장착 사본만 바꾼다. 잠금을 풀면 원본의 보조 손·강도·팔꿈치 힌트를 다시 쓴다. */
export function projectStudioVrmPropArmLocks(
  items: PropInstance[], metrics: VrmPropRigMetrics, locks: StudioVrmPropArmLocks,
): PropInstance[] {
  if (!locks) return items;
  // 이미 다른 물건을 손에 들어 비활성인 책의 기본 보조 접촉은 저장할 때도 그대로 둔다.
  const contacts = resolveStudioVrmHeldPropContacts(items, metrics);
  let projected: PropInstance[] | undefined;
  for (const [i, item] of contacts.entries()) {
    const rig = item.rig, secondary = rig?.secondary;
    if (!rig || !secondary?.enabled || (locks !== "both" && locks !== secondary.bone)) continue;
    const definition = propDefById(item.propId);
    const target = definition && resolveSecondaryPropTarget(definition, item);
    if (!target || target.influence <= 0) continue;
    projected ??= [...items];
    projected[i] = { ...item, rig: { ...rig, secondary: { ...secondary, enabled: false } } };
  }
  return projected ?? items;
}
