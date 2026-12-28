import { VRM } from "@pixiv/three-vrm";
import { Quaternion } from "three";

import { validateCharacterDocumentV3 } from "../document/character-document-document";
import {
  captureCharacterPoseRuntimeV3, characterPoseEulerBones, isCharacterPoseBodyBone,
} from "../pose-document/character-pose-runtime-adapter";
import { lowestCharacterPoseHeight, placeCharacterPoseAtHeight } from "../runtime/character-pose-floor";
import { assertCharacterPoseConstraintAdmission } from "../runtime/character-pose-constraint-admission";
import { createCharacterPoseEvaluationVrm } from "../runtime/character-pose-preset-document";
import { isStudioPoseScope } from "../../vrm/humanoid-bones";
import { isPoseMixPercent, mixPoseExpression, mixPosePosition, mixPoseValue } from "../../vrm/studio-vrm-pose-mix";
import { planStudioVrmPoseReuse } from "../../vrm/studio-vrm-pose-reuse";
import { EMPTY_STUDIO_VRM_POSE_TRANSLATIONS, normalizeStudioVrmPoseTranslations } from "../../vrm/studio-vrm-pose-translations";
import { applyPoserVisualState } from "../../vrm/studio-vrm-poser-utils";
import { vrmBonesFaceBack } from "../../vrm/vrm-forward-axis-normalizer";

import type { CharacterAuthoringAuthorityHookResult } from "../ui/use-character-authoring-authority";
import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";
import type { StudioPoseScope } from "../../vrm/humanoid-bones";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { CustomPose } from "../../vrm/StudioVrmPoserTypes";
import type { PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";

export type SavedPoseResult = { readonly ok: true; readonly skipped: number; readonly unchanged?: true }
  | { readonly ok: false; readonly reason: "busy" | "unavailable" | "constraints" | "translations" | "expression" };

export type ApplyCharacterSavedPose = (pose: CustomPose, scope: StudioPoseScope, label: string, percent?: number) => SavedPoseResult;

type Owner = Pick<CharacterAuthoringAuthorityHookResult, "authority" | "snapshot" | "hydrated" | "dispatch">;

export function canUseCharacterSavedPose(h: StudioVrmPoserHost): boolean {
  return h.status === "ready" && !h.vrmCreativeReadOnly && h.vrmCreativePersistenceStatus !== "hydrating"
    && h.vrmCreativePersistenceStatus !== "read-error" && !h.broadcastPreviewActive && !h.webcamActive
    && !h.isCapturing && !h.isThumbnailCapturing && !h.isSharingPose && !h.persistentIkReconciling
    && !h.jointIkTransactionRef?.current && !h.pendingPersistentIkCommandRef?.current
    && typeof h.texturePaintSnapshotRef?.current?.activePointerId !== "number";
}

export function isCurrentSavedPose(h: StudioVrmPoserHost, pose: CustomPose): boolean {
  const library: readonly CustomPose[] = h.savedPosesRef?.current ?? h.savedPoses ?? [];
  return library.filter(entry => entry.id === pose.id).length === 1 && library.includes(pose);
}

/** 기본 작업실의 실행 취소와 원고는 같은 문서를 읽는다. 실제 모델은 문서 승인 후 런타임이 갱신한다. */
export function applyCharacterSavedPose(
  h: StudioVrmPoserHost, owner: Owner, supportedExpressions: readonly string[],
  saved: CustomPose, scope: StudioPoseScope, label: string, percent = 100,
): SavedPoseResult {
  const { document, previewDocument } = owner.authority.getSnapshot();
  const source: unknown = h.vrm;
  if (!owner.hydrated || !canUseCharacterSavedPose(h) || previewDocument || !isStudioPoseScope(scope)
    || !isCurrentSavedPose(h, saved) || !(source instanceof VRM)
    || owner.snapshot.document !== document || document.model.assetId !== h.activeModelId
    || (h.vrmRef && h.vrmRef.current !== source) || (h.activeModelIdRef && h.activeModelIdRef.current !== h.activeModelId)) {
    return { ok: false, reason: "busy" };
  }
  if (!isPoseMixPercent(percent)) return { ok: false, reason: "unavailable" };
  if (!percent) return { ok: true, skipped: 0, unchanged: true };
  try {
    const previous = document.pose;
    const currentBones: PoseBoneMap = Object.fromEntries(Object.entries(characterPoseEulerBones(previous))
      .filter(([name]) => isCharacterPoseBodyBone(name)).map(([name, rotation]) => [name, { rotation }]));
    const currentTranslations = normalizeStudioVrmPoseTranslations(h.poseTranslations) ?? EMPTY_STUDIO_VRM_POSE_TRANSLATIONS;
    const plan = planStudioVrmPoseReuse(saved, scope, {
      currentBones, currentFingerEdits: h.fingerEdits ?? {}, currentYOffset: previous.root.position[1], currentTranslations,
      lockedBones: [...(h.lockedPoseBones ?? []), ...previous.fixedControllers.filter(item => item.lockRotation).map(item => item.bone)],
      isBoneAvailable: bone => Boolean(source.humanoid.getNormalizedBoneNode(bone)),
      modelFacesBack: vrmBonesFaceBack(source),
    });
    const applied = [...plan.appliedBodyBones, ...plan.appliedFingerBones];
    if (!applied.length) return { ok: false, reason: "unavailable" };
    // 문서에는 몸 전체의 이동만 기록된다. 골반·척추의 국소 이동을 누락한 채 적용하지 않는다.
    if (scope === "full" && (["hips", "spine"] as const).some(part =>
      plan.poseTranslations[part].some((value, axis) => value !== currentTranslations[part][axis]))) {
      return { ok: false, reason: "translations" };
    }
    const useExpression = scope === "full" && h.preserveExpression === false;
    // 모델에 없는 표정은 그릴 때 빠진다. 표정 카드와 같이, 보여 줄 표정이 하나도 없을 때만 거절한다.
    const shown = Object.entries(saved.expressionWeights).filter(([, value]) => value !== 0);
    if (useExpression && (shown.some(([, value]) => !Number.isFinite(value) || value < 0 || value > 1)
      || (shown.length > 0 && !shown.some(([name]) => supportedExpressions.includes(name))))) {
      return { ok: false, reason: "expression" };
    }
    const isolated = createCharacterPoseEvaluationVrm(source, previous);
    applyPoserVisualState(isolated, plan);
    const generationId = previous.generationId + 1;
    const captured = captureCharacterPoseRuntimeV3({
      source: isolated, generationId, poseId: `manual:${generationId}`, includeFingers: true,
    });
    // 손목이나 한쪽 손가락을 선택했을 때 반대 손·잠긴 관절·화면의 임시 동작이 섞이지 않게 한다.
    const skipped = plan.skippedLocked.length + plan.skippedMissing.length + plan.skippedInvalid.length;
    const bones = { ...previous.bones };
    const handPose = { ...document.recipe.handPose };
    const presetHands = new Set(previous.presetHands);
    const savedBones = { ...previous.bones };
    let changed = false;
    for (const name of applied) {
      const rotation = captured.bones[name];
      if (!rotation) return { ok: false, reason: "unavailable" };
      savedBones[name] = rotation;
      const before = previous.bones[name];
      const from = before ? new Quaternion(...before) : new Quaternion();
      const to = new Quaternion(...rotation);
      if (before && from.angleTo(to) <= 1e-6) continue;
      changed = true;
      bones[name] = percent === 100 ? rotation : from.slerp(to, percent / 100).toArray();
      if (plan.appliedFingerBones.includes(name)) {
        const side = name.startsWith("left") ? "left" : "right";
        delete handPose[side];
        presetHands.delete(side);
      }
    }
    const at = (position: CharacterPoseDocumentV3["root"]["position"]) => ({ ...previous.root, position });
    let root = scope === "full" ? at(mixPosePosition(previous.root.position, captured.root.position, percent)) : previous.root;
    changed ||= previous.root.position.some((value, index) => value !== root.position[index]);
    if (changed && plan.movesRoot && percent < 100) {
      // 두 자세의 높이가 아니라 몸과 바닥 사이를 섞는다. 앉거나 눕는 중간에 다리가 바닥에 묻히지 않는다.
      const from = lowestCharacterPoseHeight(source, previous);
      const to = lowestCharacterPoseHeight(source, { ...previous, bones: savedBones, root: at(captured.root.position) });
      ({ root } = placeCharacterPoseAtHeight(source, { ...previous, bones, root }, mixPoseValue(from, to, percent / 100)));
    }
    const weights = document.expression.weights;
    const mixed = useExpression ? mixPoseExpression(weights, saved.expressionWeights, percent) : weights;
    const changeExpression = useExpression && [...Object.keys(weights), ...Object.keys(mixed)]
      .some(key => (weights[key] ?? 0) !== (mixed[key] ?? 0));
    if (!changed && !changeExpression) return { ok: true, skipped, unchanged: true };
    const slots = { ...document.recipe.slots };
    const body = changed && (scope === "full" || scope === "upper" || scope === "lower");
    if (body) delete slots.pose;
    if (changeExpression) delete slots.expression;
    const pose = changed ? {
      ...previous, bones, generationId, solveReceipt: null,
      ...(previous.presetHands ? { presetHands: [...presetHands] } : {}),
      ...(body ? { source: captured.source, poseId: captured.poseId } : {}),
      root,
    } : previous;
    assertCharacterPoseConstraintAdmission(source, previous, pose);
    const target = validateCharacterDocumentV3({
      ...document, pose, recipe: { ...document.recipe, slots, handPose },
      expression: changeExpression ? { ...document.expression, activeEntryId: null, weights: mixed } : document.expression,
    });
    const receipt = owner.dispatch({
      commandId: `character.saved-pose/${document.revision}/${generationId}`, label, source: "user",
      expectedDocumentId: document.documentId, expectedRevision: document.revision,
      operations: [{ kind: "restore-document", document: target }],
    });
    if (receipt.status === "noop") return { ok: true, skipped, unchanged: true };
    return receipt.status === "applied" ? { ok: true, skipped } : { ok: false, reason: "busy" };
  } catch {
    return { ok: false, reason: "constraints" };
  }
}
