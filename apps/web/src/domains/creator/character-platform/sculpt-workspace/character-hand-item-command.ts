import { useLayoutEffect, useRef } from "react";

import { paintedVrmPropOriginalId } from "../../vrm/studio-vrm-prop-assets";
import { equipHandProp, heldOn } from "../../vrm/studio-vrm-prop-hands";
import { isStudioVrmPropSelectable } from "../../vrm/studio-vrm-prop-quality-policy";
import { createPropInstance, type PropInstance } from "../../vrm/studio-vrm-props";
import { handHasTwoHandedItem, prepareHandPropEdit, type HandPropView } from "./character-saved-hand-props";
import { canUseCharacterSavedPose } from "./character-saved-pose";

import type { CharacterOutputHost, CharacterShaperBinding } from "./character-sculpt-ui-contract";
import type { CharacterAuthoringAuthorityHookResult } from "../ui/use-character-authoring-authority";

type ChangeHandItem = NonNullable<CharacterOutputHost["changeHandItem"]>;

/** 손 포즈는 그대로 두고 컷에 든 소품만 기본 편집의 한 명령으로 바꾼다. */
export function useCharacterHandItemCommand(
  h: CharacterOutputHost,
  owner: CharacterAuthoringAuthorityHookResult,
  binding: CharacterShaperBinding,
  live: HandPropView,
  requests: NonNullable<CharacterOutputHost["variantRequests"]>,
  enabled: boolean,
): ChangeHandItem | undefined {
  const sequence = useRef(0);
  const active = useRef<ChangeHandItem | undefined>(undefined);
  const { authority } = owner;
  const session = authority.documentSession;
  const change: ChangeHandItem = (side, item) => {
    const { document, previewDocument } = authority.getSnapshot();
    if (active.current !== change || session !== authority.documentSession || live.current.session !== session
      || live.current.items !== h.vrmPropItems || document !== owner.snapshot.document || previewDocument
      || document.model.assetId !== h.activeModelId || (h.activeModelIdRef && h.activeModelIdRef.current !== h.activeModelId)
      || (h.vrmRef && h.vrmRef.current !== h.vrm) || !canUseCharacterSavedPose(h) || h.captureOperationRef?.current
      || h.texturePaintModeSelected || h.texturePaintStrokeActive || h.isRestoringRef?.current
      || h.directJointRotationTransactionRef?.current || requests.pending
      || binding.busyReason || binding.previewEntryId || binding.compareActive
      || (binding.handSide !== "both" && binding.handSide !== side)) return "busy";
    if ((side !== "left" && side !== "right") || (item !== null && item !== "pencil" && item !== "smartphone")) return "unsupported";
    const hand = side === "left" ? "leftHand" : "rightHand";
    const items = h.vrmPropItems;
    const held = heldOn(items, hand);
    if (held.length > 1 || new Set(items.map(prop => prop.uid)).size !== items.length) return "blocked";
    const previous = held[0];
    if (previous && paintedVrmPropOriginalId(previous.propId) === item) return "unchanged";
    if (handHasTwoHandedItem(items, hand)) return "blocked";
    if (!previous && !item) return "unchanged";

    let target: PropInstance[];
    if (item) {
      if (!isStudioVrmPropSelectable(item) || !h.effectivePropRigMetrics.boneWorldPositions[hand]) return "unsupported";
      let created: PropInstance | null;
      try {
        created = createPropInstance(item);
      } catch {
        // 안전한 인스턴스 키를 만들 수 없는 환경에서는 기존 소품을 그대로 둔다.
        return "unsupported";
      }
      if (!created?.rig?.autoFingerPose) return "unsupported";
      target = equipHandProp(items, { ...created, bone: hand }, previous && { hand, uid: previous.uid });
      if (heldOn(target, hand)[0]?.uid !== created.uid) return "blocked";
    } else {
      target = items.filter(prop => prop !== previous);
    }
    const edit = prepareHandPropEdit(h, target, live, session, hand);
    if (!edit) return edit === false ? "unsupported" : "unchanged";
    const label = item === "pencil" ? "연필 쥐기" : item === "smartphone" ? "스마트폰 쥐기" : "소품 놓기";
    const result = authority.dispatch({
      commandId: `character.hand-item/${++sequence.current}`, source: "user", label: (side === "left" ? "왼손 " : "오른손 ") + label,
      expectedDocumentId: document.documentId, expectedRevision: document.revision,
      operations: [{ kind: "restore-document", document }],
    }, edit);
    // 문서가 같아도 세션 변경은 적용되고 기본 편집 이력에 한 건 남는다.
    return result.status === "noop" || result.status === "applied" ? "applied" : "busy";
  };
  const measured = h.effectivePropRigMetrics?.boneWorldPositions;
  const available = enabled && owner.hydrated && binding.profile.propsReady && h.status === "ready" && h.vrm
    && !h.vrmCreativeReadOnly && Array.isArray(h.vrmPropItems) && (measured?.leftHand || measured?.rightHand)
    && typeof h.setVrmPropItems === "function" && typeof h.setSelectedVrmPropUid === "function" ? change : undefined;
  // 고급 화면 전환·원고 닫기 전에 열린 버튼의 지연 입력을 차단한다.
  useLayoutEffect(() => {
    active.current = available;
    return () => { active.current = undefined; };
  });
  return available;
}
