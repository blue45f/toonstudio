import { VRM } from "@pixiv/three-vrm";
import { Quaternion } from "three";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { resolveJosa } from "@/shared/lib/resolve-josa";

import { getStudioHumanoidBoneDescriptor, isStudioHumanoidBoneName } from "../../vrm/humanoid-bones";
import { assertCharacterPoseConstraintAdmission } from "../runtime/character-pose-constraint-admission";
import { heldCharacterPoseBones } from "../runtime/character-pose-intensity";
import { studioVrmPropArmLocks } from "../../vrm/studio-vrm-prop-arm-locks";
import { clampStudioVrmJointDegrees } from "../../vrm/studio-vrm-pose-editing";
import {
  createStudioVrmFingerCurlPose, createStudioVrmFingerSpreadPose,
  mergeStudioVrmFingerCurl, studioVrmFingerSpreadControl, type StudioVrmHandRotations,
} from "../../vrm/studio-vrm-hand-poses";
import { captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { validateCharacterDocumentV3 } from "../document/character-document-document";
import { planCharacterPoseAuthoringInput } from "../runtime/character-pose-authoring-input";
import { projectCharacterFingerAuthoringEdits } from "../runtime/character-finger-authoring-projection";
import { HAND_COMPARISON_PREFIX } from "../pose-document/character-hand-comparison";
import { resolveStudioVrmFingerAuthority } from "../../vrm/studio-vrm-auto-grip-authority";
import { createAutoGripFingerOverrides } from "../../vrm/studio-vrm-prop-rig";
import { withoutLockedBones, type VrmTrackingData } from "../../vrm/studio-vrm-webcam-frame";

import type { CharacterDocumentV3 } from "../document/character-document-document";
import type { CharacterAuthoringAuthorityHookResult } from "./use-character-authoring-authority";
import type { StudioVrmPhotoPoseApplyPayload } from "../../vrm/StudioVrmPhotoPoseScanner";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";
import type { StudioVrmFingerName } from "../../vrm/studio-vrm-finger-curl";
import type { FingerRotationMap } from "../../vrm/studio-vrm-poser-utils";

/** 손가락·사진·추적 확정은 호스트를 먼저 변경하지 않고 V3 명령으로 들어온다. */
export function useCharacterAuthoringInputs(
  h: StudioVrmPoserHost, authoring: CharacterAuthoringAuthorityHookResult, enabled: boolean,
  originalCutFingers?: FingerRotationMap,
): import("../sculpt-workspace/character-sculpt-ui-contract").CharacterOutputHost {
  const bt = useBilingual("CharacterAuthoringInputs");
  const latest = useRef({ h, authoring, enabled });
  latest.current = { h, authoring, enabled };
  const sequence = useRef(0);
  const documentId = authoring.snapshot.document.documentId;
  const native: FingerRotationMap | undefined = h.fingerEdits;
  const session = useRef<{
    vrm: unknown; documentId: string; enabled: boolean;
    start?: FingerRotationMap; baseline?: FingerRotationMap; native?: FingerRotationMap;
  } | null>(null);
  const prior = session.current;
  const sameVrm = prior !== null && prior.vrm === h.vrm;
  // 같은 모델의 다른 문서를 열면 호스트에는 아직 직전 문서의 투영값이 남아 있다.
  // 최초 준비 시의 손만 모델에 속하며, 원고에서 불러온 손은 해당 컷에만 속한다.
  const start = sameVrm ? prior.start : originalCutFingers ? undefined : native;
  const changedDocument = sameVrm && prior.documentId !== documentId;
  const baseline = !sameVrm || changedDocument ? start
    : !enabled && !prior.enabled && prior.native !== native ? native : prior.baseline;
  useLayoutEffect(() => {
    if (h.status !== "ready" || !(h.vrm instanceof VRM)) {
      if (!sameVrm) session.current = null;
      return;
    }
    session.current = { vrm: h.vrm, documentId, start, baseline, native, enabled };
    // 문서에 저장된 fixedControllers와 편집 세션에서 누른 관절 잠금은 별개다.
    if (changedDocument && h.lockedPoseBones?.length && typeof h.setLockedPoseBones === "function") {
      h.setLockedPoseBones([]);
    }
  });
  // 웹캠을 켠 동안에도 원고가 고정한 관절은 사람을 따라가지 않는다. 읽는 쪽은 프레임 루프라 렌더 없이 넘긴다.
  const { documentLockedBonesRef, setDocumentArmLocks } = h;
  const { pose: savedPose } = authoring.snapshot.document;
  const { fixedControllers } = savedPose;
  // 위치 고정은 해당 점을 움직이는 상위 관절만 보호한다. 직접 회전 잠금과 구분해 렌더·캡처에 전달한다.
  const armLocks = useMemo(() => studioVrmPropArmLocks([...heldCharacterPoseBones(savedPose)]), [savedPose]);
  useLayoutEffect(() => { setDocumentArmLocks?.(armLocks); }, [armLocks, setDocumentArmLocks]);
  // 화면과 하위 관절 효과에는 이번 렌더의 값이 필요하다. 웹캠과 명령은 같은 값을 기존 ref로 읽는다.
  const renderLocks = useMemo(() => ({
    current: fixedControllers.filter((pin) => pin.lockRotation).map((pin) => pin.bone),
  }), [fixedControllers]);
  useLayoutEffect(() => {
    if (documentLockedBonesRef) documentLockedBonesRef.current = renderLocks.current;
  }, [documentLockedBonesRef, renderLocks]);
  const notice = (message: string) => {
    const setter: unknown = latest.current.h.setJointHandleStatus;
    if (typeof setter === "function") setter(message);
  };
  const context = (tracking = false) => {
    const current = latest.current;
    const host = current.h;
    if (current.authoring.authority !== authoring.authority || host.vrm !== h.vrm) throw new Error("이전 캐릭터의 입력 결과예요. 현재 캐릭터에서 다시 시도해 주세요.");
    const snapshot = current.authoring.authority.getSnapshot();
    if (!current.enabled || !current.authoring.hydrated || host.status !== "ready" || !(host.vrm instanceof VRM)
      || snapshot.previewDocument || host.isCapturing || host.isSharingPose || host.isThumbnailCapturing
      || (!tracking && host.webcamActive) || host.persistentIkReconciling
      || host.jointIkTransactionRef?.current || host.pendingPersistentIkCommandRef?.current
      || typeof host.texturePaintSnapshotRef?.current?.activePointerId === "number"
      || (typeof host.activeModelId === "string" && host.activeModelId !== snapshot.document.model.assetId)) {
      throw new Error("현재 작업과 미리보기를 마친 뒤 준비된 캐릭터에 적용해 주세요.");
    }
    return { host, source: host.vrm, owner: current.authoring, document: snapshot.document };
  };
  const withCustomHands = (document: CharacterDocumentV3, pose: CharacterDocumentV3["pose"], side?: "left" | "right"): CharacterDocumentV3 => {
    const handPose = { ...document.recipe.handPose };
    for (const [name, rotation] of Object.entries(pose.bones)) {
      if (!isStudioHumanoidBoneName(name) || getStudioHumanoidBoneDescriptor(name).region !== "finger") continue;
      if (side && !name.startsWith(side)) continue;
      const before = document.pose.bones[name];
      if (before && new Quaternion(...before).angleTo(new Quaternion(...rotation)) <= 1e-6) continue;
      delete handPose[name.startsWith("left") ? "left" : "right"];
    }
    return { ...document, recipe: { ...document.recipe, handPose }, pose };
  };
  const commit = (owner: CharacterAuthoringAuthorityHookResult, document: CharacterDocumentV3, label: string) => {
    const result = owner.dispatch({
      commandId: `character.input/${++sequence.current}`, label, source: "user",
      expectedDocumentId: document.documentId, expectedRevision: document.revision,
      operations: [{ kind: "restore-document", document: validateCharacterDocumentV3(document) }],
    });
    if (result.status !== "applied" && result.status !== "noop") throw new Error(result.reason ?? "입력을 적용하지 못했어요.");
    notice(resolveJosa`${label}을(를) 적용했어요. 실행 취소로 이전 상태를 복원할 수 있어요.`);
    return true;
  };
  const photo = (payload: StudioVrmPhotoPoseApplyPayload): boolean => {
    try {
      const current = context();
      const pose = planCharacterPoseAuthoringInput({ source: current.source, previous: current.document.pose,
        kind: "photo", bones: payload.bones, fingers: payload.fingerEdits, yOffset: payload.yOffset,
        confidence: payload.confidence.overall, lockedBones: current.host.lockedPoseBones,
        clampRotation: current.host.jointLimitsEnabled ? (bone, axis, radians) =>
          clampStudioVrmJointDegrees(bone, axis, radians * 180 / Math.PI) * Math.PI / 180 : undefined,
      });
      return commit(current.owner, withCustomHands(current.document, pose), "사진 포즈");
    } catch (error) {
      notice(error instanceof Error ? error.message : "사진 포즈를 적용하지 못했어요.");
      return false;
    }
  };
  // 슬라이더도 같은 원본을 읽어야 undo·redo가 실제 뼈대와 표시값을 함께 복원한다.
  const pose = (authoring.snapshot.previewDocument ?? authoring.snapshot.document).pose;
  const source = h.vrm;
  const fallback = originalCutFingers ?? baseline;
  const tracking = Boolean(h.webcamActive);
  const projection = useMemo(() => {
    try {
      return { fingers: enabled && !tracking && authoring.hydrated && source instanceof VRM
        ? projectCharacterFingerAuthoringEdits(source, pose, fallback ?? {}) : null, error: null };
    } catch (error) {
      return { fingers: null, error: error instanceof Error ? error.message : bt("손가락 굽힘을 적용하지 못했어요.", "Could not apply finger curl.") };
    }
  }, [enabled, tracking, authoring.hydrated, source, pose, fallback, bt]);
  const { fingers } = projection;
  const comparingFingers = authoring.snapshot.previewCommandId?.startsWith(HAND_COMPARISON_PREFIX) === true;
  // 비교값은 뷰포트에서만 사용한다. 원고로 저장하는 호스트의 손과 소품의 자동 그립을 보존한다.
  const gripItems = h.projectedVrmPropItems ?? h.vrmPropItems;
  const effectiveFingerEdits = useMemo(() => comparingFingers && fingers
    ? resolveStudioVrmFingerAuthority(fingers, createAutoGripFingerOverrides(gripItems ?? [], undefined, h.effectivePropRigMetrics))
    : h.effectiveFingerEdits, [comparingFingers, fingers, gripItems, h.effectivePropRigMetrics, h.effectiveFingerEdits]);
  const editFingers = (
    kind: "curl" | "spread", side: "left" | "right", degrees: number, finger?: StudioVrmFingerName,
  ): void => {
    if (!Number.isFinite(degrees)) return;
    try {
      const current = context();
      if (current.host.vrmCreativeReadOnly) return;
      // 같은 프레임에 두 번 조절해도 직전 명령의 확정 문서를 기준으로 삼는다.
      const previous = current.document === authoring.snapshot.document && fingers
        ? fingers : projectCharacterFingerAuthoringEdits(current.source, current.document.pose, fallback ?? {});
      const requested: StudioVrmHandRotations = kind === "spread"
        ? (finger ? createStudioVrmFingerSpreadPose(previous, side, finger, degrees) : {})
        : createStudioVrmFingerCurlPose(side, degrees, finger);
      const locked = new Set<string>([...(current.host.lockedPoseBones ?? []),
        ...current.document.pose.fixedControllers.filter(pin => pin.lockRotation).map(pin => pin.bone)]);
      // 잠긴 첫 마디를 보정량의 기준으로 쓰면 같은 값을 반복할수록 끝마디가 더 굽혀진다.
      for (const name of locked) delete requested[name];
      const patch = kind === "spread" ? requested : mergeStudioVrmFingerCurl(previous, requested);
      if (!Object.keys(patch).length) return;
      const pose = planCharacterPoseAuthoringInput({ source: current.source, previous: current.document.pose,
        kind: "manual", bones: {}, fingers: patch, fingerSpreadBase: kind === "spread" ? previous : undefined,
        lockedBones: current.host.lockedPoseBones,
        clampRotation: current.host.jointLimitsEnabled ? (bone, axis, radians) =>
          previous[bone]?.[axis] === radians ? radians
            : clampStudioVrmJointDegrees(bone, axis, radians * 180 / Math.PI) * Math.PI / 180 : undefined,
      });
      const changed = Object.keys(patch).some((name) => {
        if (!isStudioHumanoidBoneName(name)) return false;
        const next = pose.bones[name];
        const before = current.document.pose.bones[name];
        const rotation = before ? new Quaternion(...before) : current.source.humanoid.getNormalizedBoneNode(name)?.quaternion;
        return next && rotation && rotation.angleTo(new Quaternion(...next)) > 1e-6;
      });
      if (!changed) return;
      commit(current.owner, withCustomHands(current.document, pose, side),
        kind === "spread" ? bt("손가락 벌림", "Finger spread") : bt("손가락 굽힘", "Finger curl"));
    } catch (error) {
      notice(error instanceof Error ? error.message : bt("손 모양을 적용하지 못했어요.", "Could not apply the hand pose."));
    }
  };
  const capture = (): boolean => {
    try {
      const current = context(true);
      const frame: VrmTrackingData | null = current.host.trackingDataRef?.current ?? null;
      if (!current.host.webcamActive || !frame) throw new Error("확정할 웹캠 추적 결과가 없어요.");
      const previous = current.document.pose;
      const generationId = previous.generationId + 1;
      const live = frame.faceDetected || frame.bodyDetected ? captureCharacterPoseRuntimeV3({
        source: current.source, generationId, poseId: `webcam:${generationId}`,
      }) : null;
      const locked = new Set([...(current.host.lockedPoseBones ?? []),
        ...previous.fixedControllers.filter((controller) => controller.lockRotation).map((controller) => controller.bone)]);
      const fingers = Object.fromEntries(Object.entries(frame.displayedFingers ?? frame.fingers ?? {}).filter(([name]) =>
        isStudioHumanoidBoneName(name) && getStudioHumanoidBoneDescriptor(name).region === "finger"
        && !locked.has(name) && current.source.humanoid.getNormalizedBoneNode(name)));
      const hasFingers = Object.keys(fingers).length > 0;
      if (!live && !hasFingers) throw new Error("얼굴이나 몸, 손이 보일 때 고정할 수 있어요.");
      const base = { ...previous, bones: live ? { ...previous.bones, ...withoutLockedBones(live.bones, [...locked]) } : previous.bones };
      const posed = hasFingers ? planCharacterPoseAuthoringInput({ source: current.source, previous: base,
        kind: "manual", bones: {}, fingers, lockedBones: current.host.lockedPoseBones }) : base;
      const pose: CharacterDocumentV3["pose"] = { ...posed, root: live?.root ?? previous.root,
        source: "webcam", poseId: `webcam:${generationId}`, generationId, solveReceipt: null };
      assertCharacterPoseConstraintAdmission(current.source, previous, pose);
      const expression = current.document.expression;
      const weights = Object.fromEntries(Object.entries(frame.expressions ?? {}).filter(([, value]) =>
        Number.isFinite(value) && value >= 0 && value <= 1));
      const accepted = commit(current.owner, { ...withCustomHands(current.document, pose),
        expression: frame.faceDetected ? { ...expression, activeEntryId: null, weights: { ...expression.weights, ...weights } } : expression,
      }, frame.faceDetected ? "웹캠 포즈와 표정" : live ? "웹캠 포즈" : "웹캠 손 포즈");
      if (accepted && typeof current.host.setWebcamActive === "function") current.host.setWebcamActive(false);
      return accepted;
    } catch (error) {
      notice(error instanceof Error ? error.message : "웹캠 포즈를 확정하지 못했어요.");
      return false;
    }
  };
  const setFingerEdits: unknown = h.setFingerEdits;
  const setJointHandleStatus: unknown = h.setJointHandleStatus;
  useEffect(() => {
    if (projection.error && typeof setJointHandleStatus === "function") setJointHandleStatus(projection.error);
    if (comparingFingers || !fingers || typeof setFingerEdits !== "function" || JSON.stringify(h.fingerEdits ?? {}) === JSON.stringify(fingers)) return;
    setFingerEdits(fingers);
  }, [comparingFingers, fingers, projection.error, setFingerEdits, setJointHandleStatus, h.fingerEdits]);
  const canUpdateFingerSpread = (side: "left" | "right", finger: StudioVrmFingerName) => {
    const { bone } = studioVrmFingerSpreadControl(side, finger);
    return isStudioHumanoidBoneName(bone) && source instanceof VRM && !!source.humanoid.getNormalizedBoneNode(bone)
      && !h.lockedPoseBones?.includes(bone) && !pose.fixedControllers.some(pin => pin.lockRotation && pin.bone === bone);
  };
  return enabled ? {
    ...h, documentLockedBonesRef: renderLocks, fingerEdits: fingers ?? h.fingerEdits, effectiveFingerEdits, fingerEditOwner: authoring.authority,
    fixedRotationBones: pose.fixedControllers.filter(pin => pin.lockRotation).map(pin => pin.bone),
    updateFingerCurl: (side: "left" | "right", degrees: number, finger?: StudioVrmFingerName) => editFingers("curl", side, degrees, finger),
    updateFingerSpread: (side: "left" | "right", degrees: number, finger: StudioVrmFingerName) => editFingers("spread", side, degrees, finger),
    canUpdateFingerSpread, handlePhotoPoseApply: photo, handleCapturePose: capture,
  } : { ...h, documentLockedBonesRef: renderLocks };
}
