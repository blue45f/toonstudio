import { creatorStorageDetail, creatorStorageText } from "../storage-feedback/studio-device-storage-copy";
/**
 * Studio VRM poser runtime slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this hook destructures the original local names.
 */
import { useEffect, useLayoutEffect, useRef } from "react";

import {
  confirmStudioDestructiveAction,
} from "../workspace/destructive-action-preview";
import {
  studioDeleteCustomPoseRequest,
  studioImportPosesRequest,
} from "../workspace/destructive-command-catalog";
import { isStudioPoseScope, type StudioPoseScope } from "./humanoid-bones";

import {
  parseAvatarForgeState,
} from "./studio-vrm-avatar-forge";
import {
  parseCostumeState,
} from "./studio-vrm-costume";
import {
  applyStudioVrmCostumeState,
  collectStudioVrmCostumeMeshes,
} from "./studio-vrm-costume-runtime";
import { normalizeStudioVrmPoseName } from "./studio-vrm-pose-name";
import {
  parseStudioVrmCustomPoseImport,
  serializeStudioVrmCustomPoseLibrary,
  serializeStudioVrmFullStateLibrary,
  STUDIO_VRM_CUSTOM_POSE_MAX_LABEL_LENGTH,
  STUDIO_VRM_FULL_STATE_MAX_BYTES,
  STUDIO_VRM_FULL_STATE_MAX_NAME_LENGTH,
} from "./studio-vrm-creative-sqlite-repository";
import { studioVrmRotationLocks } from "./studio-vrm-finger-controls";
import {
  cloneStudioVrmIkConstraints,
} from "./studio-vrm-ik-constraints";
import {
  buildStudioVrmPersistentIkSignature,
} from "./studio-vrm-persistent-ik-signature";
import {
  parseVrmPhysicsSettings,
  applyVrmSpringBonePhysics,
  settleVrmPhysics,
  countSpringBoneJoints,
} from "./studio-vrm-physics";
import { isPoseMixPercent, mixPoseExpression, mixStudioVrmPosePlan } from "./studio-vrm-pose-mix";
import { captureStudioVrmReusablePose, fitStudioVrmFullStateFacing, planStudioVrmPoseReuse } from "./studio-vrm-pose-reuse";
import { cloneStudioVrmPoseTranslations } from "./studio-vrm-pose-translations";
import { mergeStudioVrmFingerRotationsIntoBones } from "./studio-vrm-poser-helpers";
import {
  applyExpressionWeightsToVrm,
  applyPoseToVrm,
  applyVrmCustomColors,
  applyVrmMaterialFx,
  applyFullState,
  canRestoreFullVrmHistoryState,
  serializeFullVrmState,
  planFullStateRestore,
  createFullStateLoadHandlers,
  DEFAULT_VRM_MATERIAL_FX,
  type FullVrmState,
  type FullVrmStateInput,
} from "./studio-vrm-poser-utils";
import {
  SCENE_PROP_IDS,
} from "./studio-vrm-procedural-scene-props";
import { restoredPropSelection } from "./studio-vrm-prop-placement";
import { poserNotice } from "./studio-vrm-poser-notice-i18n";
import { jointStatusText } from "./studio-vrm-joint-status-i18n";
import {
  parseVrmProps,
} from "./studio-vrm-props";
import {
  parseSceneProps,
} from "./studio-vrm-scene-props";
import {
  shouldLoadSharedPoseLibrary,
} from "./studio-vrm-shared-pose-library";
import {
  mergeWardrobeCostumeVisibility,
  parseWardrobeDocument,
} from "./studio-vrm-wardrobe";
import {
  DEFAULT_VRM_CUSTOM_COLORS,
  type CustomPose,
} from "./StudioVrmPoserTypes";
import {
  applyRotationToVrm,
  createStudioVrmProportionPoseTransaction,
  studioVrmProportionsRequireRuntime,
} from "./StudioVrmViewportUtils";
import { commitStudioVrmPoseCommand } from "./useStudioVrmPoserBroadcast";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

import { useT } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { StudioVrmPoserAfterRuntimeC } from "./StudioVrmPoserHost";
import type {
  VRM,
} from "@pixiv/three-vrm";
import type { MouseEvent as ReactMouseEvent } from "react";

export function useStudioVrmPoserPoseLibrary(h: StudioVrmPoserAfterRuntimeC) {
  const {
    open,
    status,
    setError,
    vrm,
    activePoseId,
    setActivePoseId,
    customBones,
    setCustomBones,
    customYOffset,
    setCustomYOffset,
    poseTranslations,
    setPoseTranslations,
    setIkConstraints,
    rigJointProfile,
    fullBodyIkEnabled,
    footPlantEnabled,
    rigFloorHeight,
    lockedPoseBones,
    setActiveExpressionId,
    expressionWeights,
    setExpressionWeights,
    activePanelTab,
    bodyRotation,
    setBodyRotation,
    jointHandleInteracting,
    broadcastPreviewActive,
    activeModelId,
    bodyScale,
    setBodyScale,
    setAvatarForgeState,
    setProportionRigStatus,
    setProportionRigMessage,
    fingerEdits,
    setFingerEdits,
    setLighting,
    setEnvVariant,
    fullStateName,
    setFullStateName,
    savedFullStates,
    setSavedFullStates,
    setCustomColors,
    setMaterialFx,
    sharedPoseLibraryOpen,
    sharedPoseReloadToken,
    setLightingTone,
    setActiveProps,
    setPropAttachments,
    setSelectedPropId,
    savedPoses,
    setSavedPoses,
    creativeRepository,
    setVrmCreativePersistenceStatus,
    setVrmCreativePersistenceMessage,
    vrmCreativeMountedRef,
    vrmCreativeMutationGenerationRef,
    vrmCreativeMutationTailRef,
    vrmCreativeDirtyAuthoritiesRef,
    savedPosesRef,
    savedFullStatesRef,
    preserveExpression,
    setVrmPropItems,
    setCostumeState,
    setCostumeMeshes,
    setSelectedCostumeKey,
    setWardrobeState,
    setWardrobeMetrics,
    setWardrobeSurfaceReceipts,
    setPropRigMetrics,
    setWardrobeAutoHide,
    setVrmPhysics,
    vrmRef,
    proportionRigRuntimeRef,
    proportionPoseReapplyRef,
    jointIkTransactionRef,
    persistentIkReconcileRevisionRef,
    persistentIkResolvedSignatureRef,
    pendingPersistentIkCommandRef,
    setPersistentIkReconciling,
    cancelPendingSharedPoseCatalog,
    cancelPendingSharedPoseSelection,
    loadSharedPoseCatalog,
    cancelJointIkTransaction,
    captureFullState,
    effectiveFingerEdits,
    vrmCreativeReadOnly,
    notify,
  } = h;
  const t = useT();
  const bt = useBilingual("StudioVrmPoseReuse");
  const pasteRequest = useRef<{ signal?: AbortSignal } | null>(null);
  // 브라우저의 읽기 권한 창이 떠 있는 동안 다른 캐릭터나 새 편집으로 넘어갈 수 있다.
  useLayoutEffect(() => () => { pasteRequest.current = null; }, [
    open, status, vrm, activeModelId, lockedPoseBones, preserveExpression, broadcastPreviewActive,
    h.captureVisualAuthorityIdentity, h.poseMaterialRuntimeDisabled, activePanelTab,
  ]);

  function replaceSavedPoses(next: CustomPose[]): void {
    savedPosesRef.current = next;
    setSavedPoses(next);
  }

  function replaceSavedFullStates(next: Record<string, FullVrmState>): void {
    savedFullStatesRef.current = next;
    setSavedFullStates(next);
  }

  function enqueueVrmCreativePersistence(
    authority: "poses" | "full-states",
    operation: () => Promise<unknown>,
    successMessage: string,
  ): Promise<boolean> {
    const generation = vrmCreativeMutationGenerationRef.current + 1;
    vrmCreativeMutationGenerationRef.current = generation;
    setVrmCreativePersistenceStatus("saving");
    setVrmCreativePersistenceMessage(creatorStorageText("이 기기에 저장하는 중이에요.", "Saving on this device…"));
    const persisted = vrmCreativeMutationTailRef.current
      .catch(() => undefined)
      .then(operation);
    vrmCreativeMutationTailRef.current = persisted.then(() => undefined, () => undefined);
    void persisted.then(() => {
      vrmCreativeDirtyAuthoritiesRef.current.delete(authority);
      if (!vrmCreativeMountedRef.current || vrmCreativeMutationGenerationRef.current !== generation) {
        return;
      }
      if (vrmCreativeDirtyAuthoritiesRef.current.size > 0) {
        setVrmCreativePersistenceStatus("memory");
        setVrmCreativePersistenceMessage(
          creatorStorageText("일부 변경은 현재 탭에만 유지돼요. 새로고침하면 사라질 수 있어요. 저장 공간을 확인한 뒤 다시 저장해 주세요.", "Some changes remain in this tab only and may be lost on refresh. Check device storage and save again."),
        );
        return;
      }
      setVrmCreativePersistenceStatus("sqlite");
      setVrmCreativePersistenceMessage(successMessage);
    }).catch((caughtError: unknown) => {
      vrmCreativeDirtyAuthoritiesRef.current.add(authority);
      if (!vrmCreativeMountedRef.current || vrmCreativeMutationGenerationRef.current !== generation) {
        return;
      }
      setVrmCreativePersistenceStatus("memory");
      setVrmCreativePersistenceMessage(
        creatorStorageDetail(creatorStorageText("저장에 실패해 변경을 현재 탭에만 유지해요. 새로고침하면 사라져요. 저장 공간을 확인한 뒤 다시 저장해 주세요.", "Saving failed. Changes remain in this tab only and will be lost on refresh. Check device storage and save again."), caughtError),
      );
    });
    return persisted.then(() => true, () => false);
  }

  function capturePose(currentVrm: VRM): Omit<CustomPose, "id" | "label"> {
    const bones = mergeStudioVrmFingerRotationsIntoBones(customBones, fingerEdits);
    return {
      yOffset: customYOffset,
      ...captureStudioVrmReusablePose(currentVrm, { bones, poseTranslations }),
      expressionWeights: { ...expressionWeights },
    };
  }

  function handleSavePose(label: string): boolean {
    if (!open || status !== "ready" || !vrm || vrm !== vrmRef.current || broadcastPreviewActive || vrmCreativeReadOnly) return false;
    const canonicalLabel = normalizeStudioVrmPoseName(label);
    if (!canonicalLabel || canonicalLabel.length > STUDIO_VRM_CUSTOM_POSE_MAX_LABEL_LENGTH) {
      notify?.(t("studio.vrmPoser.notice.savePoseNameTooLong", { maxLength: STUDIO_VRM_CUSTOM_POSE_MAX_LABEL_LENGTH }, `포즈 이름은 ${STUDIO_VRM_CUSTOM_POSE_MAX_LABEL_LENGTH}자 이하여야 해요.`), "error");
      return false;
    }
    const newPose: CustomPose = {
      id: `custom-${Date.now()}`,
      label: canonicalLabel,
      ...capturePose(vrm),
    };
    const next = [...savedPosesRef.current, newPose];
    try {
      serializeStudioVrmCustomPoseLibrary(next);
    } catch (caughtError) {
      notify?.(caughtError instanceof Error ? caughtError.message : t("studio.vrmPoser.notice.savePoseLimitExceeded", "포즈 저장 한도를 초과했어요."), "error");
      return false;
    }
    replaceSavedPoses(next);
    enqueueVrmCreativePersistence(
      "poses",
      () => creativeRepository.saveCustomPoses(next),
      creatorStorageText("“{name}” 포즈를 이 기기에 저장했어요.", "Saved pose “{name}” on this device.", { name: canonicalLabel }),
    );
    return true;
  }

  function handleDeletePose(id: string, e: ReactMouseEvent<HTMLButtonElement>) {
    if (broadcastPreviewActive) return;
    e.stopPropagation();
    const poseLabel = savedPoses.find((p: CustomPose) => p.id === id)?.label;
    void (async () => {
      if (
        !(await confirmStudioDestructiveAction(studioDeleteCustomPoseRequest(poseLabel)))
      ) return;
      const next = savedPosesRef.current.filter((p: CustomPose) => p.id !== id);
      replaceSavedPoses(next);
      enqueueVrmCreativePersistence(
        "poses",
        () => creativeRepository.saveCustomPoses(next),
        creatorStorageText("포즈 삭제를 이 기기에 저장했어요.", "Saved the pose deletion on this device."),
      );
      if (activePoseId === id) {
        setActivePoseId("default");
      }
    })().catch(() => {
      notify?.(t("studio.vrmPoser.notice.deletePoseSaveFailed", "포즈 삭제를 이 기기에 저장하지 못했어요. 다시 시도해 주세요."), "error");
    });
  }

  function handleCustomPoseSelect(pose: CustomPose, scope: StudioPoseScope = "full", percent = 100): boolean {
    if (!isPoseMixPercent(percent) || !percent) return false;
    if (!open || status !== "ready" || !vrm || vrmRef.current !== vrm || broadcastPreviewActive
      || h.poseMaterialRuntimeDisabled || pendingPersistentIkCommandRef.current
      || jointIkTransactionRef.current || !isStudioPoseScope(scope)) {
      notify?.(bt("현재 편집이 끝난 뒤 포즈를 적용해 주세요.", "Finish the current edit before applying a pose."), "info");
      return false;
    }
    const before: FullVrmState = captureFullState();
    if (!canRestoreFullVrmHistoryState(before, activeModelId)) return false;
    const target = planStudioVrmPoseReuse(pose, scope, {
      currentBones: before.bones, currentFingerEdits: before.fingerOverrides ?? {},
      currentYOffset: before.yOffset, currentTranslations: before.poseTranslations,
      lockedBones: studioVrmRotationLocks(h), modelFacesBack: vrmBonesFaceBack(vrm),
      isBoneAvailable: (name) => Boolean(vrm.humanoid?.getNormalizedBoneNode(name)),
    });
    if (!target.appliedBodyBones.length && !target.appliedFingerBones.length) {
      notify?.(bt("적용할 관절이 없어요. 선택한 부위와 관절 잠금을 확인해 주세요.",
        "No joints to apply. Check the selected area and joint locks."), "info");
      return false;
    }
    const plan = mixStudioVrmPosePlan(vrm, before, target, percent);
    const weights = scope === "full" && !preserveExpression
      ? mixPoseExpression(before.expressionWeights ?? {}, pose.expressionWeights, percent) : null;
    const after = serializeFullVrmState({
      ...before,
      poseId: scope === "full" && percent === 100 ? pose.id : "manual-pose",
      bones: plan.bones, fingerOverrides: plan.fingerEdits,
      yOffset: plan.yOffset, poseTranslations: plan.poseTranslations,
      ...(weights ? {
        expressionId: Object.values(weights).some(weight => weight > 0) ? "custom" : "neutral",
        expressionWeights: weights,
      } : {}),
    });
    commitStudioVrmPoseCommand(h, before, after, { releasesPins: true });
    if (scope === "full") {
      setCustomYOffset(after.yOffset);
      setPoseTranslations(cloneStudioVrmPoseTranslations(after.poseTranslations));
    }
    if (weights) {
      setExpressionWeights(after.expressionWeights ?? weights);
      setActiveExpressionId(after.expressionId ?? "neutral");
    }
    applyExpressionWeightsToVrm(vrm, after.expressionWeights ?? {});
    return true;
  }

  async function handleCopyPose() {
    if (!vrm) return;
    try {
      const jsonStr = JSON.stringify(capturePose(vrm), null, 2);
      try {
        await navigator.clipboard.writeText(jsonStr);
      } catch {
        sessionStorage.setItem("studio_pose_clipboard", jsonStr);
        notify?.(t("studio.vrmPoser.notice.copyPoseLocalFallback", "현재 자세와 표정을 이 브라우저에 임시로 복사해 뒀어요."), "info");
        return;
      }
      notify?.(t("studio.vrmPoser.notice.copyPoseClipboard", "현재 자세와 표정을 클립보드에 복사했어요.\n다른 캐릭터나 다른 컷의 캐릭터에 붙여넣을 수 있어요."), "success");
    } catch {
      notify?.(t("studio.vrmPoser.notice.copyPoseFailed", "포즈를 복사하지 못했어요. 다시 시도해 주세요."), "error");
    }
  }

  async function handlePastePose(scope: StudioPoseScope = "full", percent = 100, signal?: AbortSignal) {
    if (!open || status !== "ready" || !vrm || vrmRef.current !== vrm || broadcastPreviewActive || h.poseMaterialRuntimeDisabled
      || (pasteRequest.current && !pasteRequest.current.signal?.aborted) || signal?.aborted
      || !isStudioPoseScope(scope) || !isPoseMixPercent(percent) || !percent) return;
    const request = { signal };
    pasteRequest.current = request;
    const generation = h.fullStateHistoryRef.current.generation;
    const current = () => request === pasteRequest.current && !signal?.aborted && vrm === vrmRef.current
      && generation === h.fullStateHistoryRef.current.generation;
    try {
      let jsonStr: string;
      try {
        jsonStr = await navigator.clipboard.readText();
      } catch {
        jsonStr = sessionStorage.getItem("studio_pose_clipboard") || "";
      }
      if (!current()) return;
      if (!jsonStr) {
        notify?.(t("studio.vrmPoser.notice.pastePoseEmpty", "클립보드 또는 로컬 저장소에 저장된 포즈 데이터가 없어요."), "error");
        return;
      }
      const parsed: unknown = jsonStr.length <= STUDIO_VRM_FULL_STATE_MAX_BYTES ? JSON.parse(jsonStr) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed) || !("bones" in parsed)) {
        notify?.(t("studio.vrmPoser.notice.pastePoseInvalid", "올바른 포즈 데이터 형식이 아니에요."), "error");
        return;
      }
      const [pose] = parseStudioVrmCustomPoseImport([{ ...parsed, label: "Clipboard" }], () => "manual-pose");
      if (!pose) {
        notify?.(t("studio.vrmPoser.notice.pastePoseInvalid", "올바른 포즈 데이터 형식이 아니에요."), "error");
        return;
      }
      if (handleCustomPoseSelect(pose, scope, percent) && !pendingPersistentIkCommandRef.current) {
        notify?.(t("studio.vrmPoser.notice.pastePoseSuccess", "복사한 포즈를 붙여넣었어요."), "success");
      }
    } catch {
      if (current()) notify?.(t("studio.vrmPoser.notice.pastePoseFailed", "포즈 붙여넣기에 실패했어요. 데이터 형식을 확인해 주세요."), "error");
    } finally {
      if (pasteRequest.current === request) pasteRequest.current = null;
    }
  }

  // 풀 스테이트 copy/paste + local save/load (새 기능)
  function handleCopyFullState() {
    try {
      const full = captureFullState();
      const json = JSON.stringify(full);
      navigator.clipboard.writeText(json).then(() => notify?.(t("studio.vrmPoser.notice.copyFullStateClipboard", "전체 포저 상태 복사됨"), "success")).catch(() => { sessionStorage.setItem("studio_vrm_full_clip", json); notify?.(t("studio.vrmPoser.notice.copyFullStateLocalFallback", "현재 탭에 전체 상태 저장"), "info"); });
    } catch { notify?.(t("studio.vrmPoser.notice.copyFullStateFailed", "전체 상태를 복사하지 못했어요. 다시 시도해 주세요."), "error"); }
  }
  async function handlePasteFullState() {
    if (broadcastPreviewActive) return;
    try {
      let json = ""; try { json = await navigator.clipboard.readText(); } catch { json = sessionStorage.getItem("studio_vrm_full_clip") || ""; }
      if (!json) { notify?.(t("studio.vrmPoser.notice.pasteFullStateEmpty", "전체 상태 데이터 없음"), "error"); return; }
      const s = JSON.parse(json) as FullVrmStateInput;
      const restored = loadHandlers.handlePasteFullStateFromParsed(s);
      if (restored && s && (s.version === 2 || s.version === 3)) {
        notify?.(t("studio.vrmPoser.notice.pasteFullStateSuccess", "전체 상태 붙여넣기 OK"), "success");
      }
    } catch { notify?.(t("studio.vrmPoser.notice.pasteFullStateFailed", "붙여넣기에 실패했어요. 데이터 형식을 확인해 주세요."), "error"); }
  }
  function handleSaveFullLocal(characterDocumentV3?: unknown) {
    if (broadcastPreviewActive || vrmCreativeReadOnly) return false;
    const name = (fullStateName || `full-${Date.now()}`)
      .normalize("NFKC")
      .trim()
      .replace(/\s+/gu, " ");
    if (!name) return false;
    if (name.length > STUDIO_VRM_FULL_STATE_MAX_NAME_LENGTH) {
      notify?.(t("studio.vrmPoser.notice.saveFullStateNameTooLong", { maxLength: STUDIO_VRM_FULL_STATE_MAX_NAME_LENGTH }, `전체 상태 이름은 ${STUDIO_VRM_FULL_STATE_MAX_NAME_LENGTH}자 이하여야 해요.`), "error");
      return false;
    }
    const state = captureFullState();
    const full = typeof characterDocumentV3 === "string" ? { ...state, characterDocumentV3 } : state;
    const next = { ...savedFullStatesRef.current, [name]: full };
    try {
      serializeStudioVrmFullStateLibrary(next);
    } catch (caughtError) {
      notify?.(caughtError instanceof Error ? caughtError.message : t("studio.vrmPoser.notice.saveFullStateLimitExceeded", "전체 상태 저장 한도를 초과했어요."), "error");
      return false;
    }
    replaceSavedFullStates(next);
    setFullStateName("");
    return enqueueVrmCreativePersistence(
      "full-states",
      () => creativeRepository.saveFullStates(next),
      creatorStorageText("“{name}” 설정을 이 기기에 저장했어요.", "Saved settings “{name}” on this device.", { name }),
    );
  }

  function handleDeleteFullLocal(name: string): void {
    if (broadcastPreviewActive || vrmCreativeReadOnly) return;
    const next = { ...savedFullStatesRef.current };
    if (!Object.prototype.hasOwnProperty.call(next, name)) return;
    delete next[name];
    replaceSavedFullStates(next);
    enqueueVrmCreativePersistence(
      "full-states",
      () => creativeRepository.saveFullStates(next),
      creatorStorageText("“{name}” 설정 삭제를 이 기기에 저장했어요.", "Saved deletion of settings “{name}” on this device.", { name }),
    );
  }
  function commitFullStateRestore(
    saved: FullVrmState,
    vrm: VRM | null,
    options: { trustPersistentIkPose?: boolean; installingModel?: boolean } = {},
  ) {
    const s = fitStudioVrmFullStateFacing(saved, vrm);
    cancelJointIkTransaction({
      forceInvalidate: true,
      restoreBaseline: false,
      status: jointHandleInteracting || jointIkTransactionRef.current
        ? jointStatusText("restoredAfterIk")
        : undefined,
    });
    pendingPersistentIkCommandRef.current = null;
    const plan = planFullStateRestore(s);
    const restoredColors = plan.customColors ?? DEFAULT_VRM_CUSTOM_COLORS;
    const restoredCostume = parseCostumeState(plan.costume);
    const restoredWardrobeDocument = parseWardrobeDocument(plan.wardrobe);
    const restoredWardrobe = restoredWardrobeDocument.slots;
    const restoredWardrobeAutoHide = restoredWardrobeDocument.options.autoHideOriginal;
    const restoredPhysics = parseVrmPhysicsSettings(plan.physics);
    const restoredAvatarForge = parseAvatarForgeState(plan.avatarForge);
    const restoredBodyScale = plan.bodyScale ?? (
      options.installingModel ? { height: 1, width: 1 } : bodyScale
    );
    if (vrm) {
      const hadProportionRuntime = proportionRigRuntimeRef.current !== null;
      const requiresProportionRuntime = studioVrmProportionsRequireRuntime(
        restoredAvatarForge,
      );
      const rollbackTransaction = options.installingModel
        ? null
        : createStudioVrmProportionPoseTransaction(vrm, {
            bones: customBones,
            yOffset: customYOffset,
            poseTranslations,
            fingerEdits: effectiveFingerEdits,
            bodyScale,
            bodyRotation,
            expressionWeights,
          });
      const proportionTransaction = createStudioVrmProportionPoseTransaction(vrm, {
        bones: plan.strippedBones,
        yOffset: plan.yOffset,
        poseTranslations: plan.poseTranslations,
        fingerEdits: plan.fingerOverrides ?? {},
        bodyScale: restoredBodyScale,
        bodyRotation: plan.bodyRotation,
        expressionWeights: plan.expressionWeights,
      });
      const proportionOutcome = h.applyProportionRigState(
        vrm,
        restoredAvatarForge.proportions,
        proportionTransaction,
      );
      if (
        proportionOutcome !== "committed"
        && (hadProportionRuntime || requiresProportionRuntime)
      ) {
        if (proportionOutcome === "recovered" && rollbackTransaction) {
          proportionPoseReapplyRef.current = rollbackTransaction.reapply;
          const reapplied = rollbackTransaction.reapply();
          const measurements = rollbackTransaction.measurements();
          if (
            reapplied === false
            || !measurements.wardrobe
            || !measurements.props
          ) {
            setProportionRigStatus("reload-required");
            setProportionRigMessage(
              poserNotice("poseBasisLost"),
            );
            setError(poserNotice("viewUnrestored"));
            return false;
          }
          setWardrobeMetrics(measurements.wardrobe);
          setPropRigMetrics(measurements.props);
          setWardrobeSurfaceReceipts({});
        }
        setError(
          requiresProportionRuntime && !hadProportionRuntime
            ? poserNotice("savedProportionsUnsupported")
            : poserNotice("savedBodyKept"),
        );
        return false;
      }
    }
    setCustomBones(plan.strippedBones);
    setCustomYOffset(plan.yOffset);
    setPoseTranslations(cloneStudioVrmPoseTranslations(plan.poseTranslations));
    setIkConstraints(cloneStudioVrmIkConstraints(plan.ikConstraints));
    setBodyRotation(plan.bodyRotation);
    setActivePoseId(s.poseId ?? "default");
    setActiveExpressionId(s.expressionId ?? "neutral");
    setExpressionWeights(plan.expressionWeights);
    if (plan.bodyScale || options.installingModel) setBodyScale(restoredBodyScale);
    if (plan.lighting) {
      setLighting(plan.lighting);
    } else if (options.installingModel) {
      setLighting({ intensity: 1.2, colorTemp: 0.5, directionDeg: 45 });
    }
    setLightingTone(plan.lightingTone);
    if (plan.env) {
      setEnvVariant(plan.env);
    } else if (options.installingModel) {
      setEnvVariant("none");
    }
    setFingerEdits(plan.fingerOverrides ?? {});
    // 의상·워드로브는 무조건 반영 — undo/redo에서 장착/숨김 변화도 되돌리고 이전 값이
    // 눌어붙지 않게 한다. 새 VRM 메시를 알아야 하는 자동 숨김은 아래 vrm 분기에서 합성한다.
    setWardrobeState(restoredWardrobe);
    setWardrobeAutoHide(restoredWardrobeAutoHide);
    setVrmPropItems(plan.propsItems);
    if (h.selectedVrmPropUid) {
      h.setSelectedVrmPropUid?.(options.installingModel ? null : restoredPropSelection(h.vrmPropItems, h.selectedVrmPropUid, plan.propsItems));
    }
    const restoredSceneProps = parseSceneProps(plan.sceneProps, SCENE_PROP_IDS);
    setActiveProps(restoredSceneProps.active);
    setPropAttachments(restoredSceneProps.attachments);
    setSelectedPropId(null);
    setVrmPhysics(restoredPhysics);
    // materialFx 는 별도 저장/공유 payload에 담기지만(poseMetadata.materialFx), FullVrmState 경로
    // (undo/redo·저장한 포즈 불러오기·공유 데이터URL 붙여넣기)에서 빠지면 재질 효과가 조용히
    // 사라진다 — plan에 실려 왔으면 항상 state로 복원한다(없으면 기본값으로 되돌려 이전 값이
    // 눌어붙지 않게 한다).
    setMaterialFx(plan.materialFx ?? DEFAULT_VRM_MATERIAL_FX);
    setCustomColors({ ...restoredColors });
    setAvatarForgeState(restoredAvatarForge);

    persistentIkReconcileRevisionRef.current += 1;
    setPersistentIkReconciling(false);
    persistentIkResolvedSignatureRef.current = options.trustPersistentIkPose
      ? buildStudioVrmPersistentIkSignature({
          modelId: activeModelId,
          bones: plan.strippedBones,
          fingerEdits: plan.fingerOverrides ?? {},
          yOffset: plan.yOffset,
          translations: plan.poseTranslations,
          bodyRotation: plan.bodyRotation,
          bodyScale: restoredBodyScale,
          proportions: restoredAvatarForge.proportions,
          constraints: plan.ikConstraints,
          lockedPoseBones,
          jointProfile: rigJointProfile,
          fullBodyIk: fullBodyIkEnabled,
          footPlant: footPlantEnabled,
          floorHeight: rigFloorHeight,
        })
      : "";

    if (vrm) {
      const meshes = collectStudioVrmCostumeMeshes(vrm);
      // costume은 사용자의 수동 편집만 소유하고, 워드로브 자동 숨김은 현재 전체 슬롯에서 매번
      // 파생한다. 이 둘을 state에 섞지 않아 equip/unequip가 수동 숨김을 되살리지 않는다.
      const effectiveCostume = mergeWardrobeCostumeVisibility(
        restoredCostume,
        restoredWardrobe,
        meshes,
        restoredWardrobeAutoHide,
      );
      setCostumeMeshes(meshes);
      setCostumeState(restoredCostume);
      setSelectedCostumeKey(null);
      applyStudioVrmCostumeState(meshes, effectiveCostume);
      applyFullState(vrm, s, {
        applyPose: (b, y, translations) => applyPoseToVrm(vrm, b, y, translations),
        applyExpr: (w) => applyExpressionWeightsToVrm(vrm, w),
        applyProps: (p) => setVrmPropItems(parseVrmProps(p).items),
        applySceneProps: (p) => {
          const next = parseSceneProps(p, SCENE_PROP_IDS);
          setActiveProps(next.active);
          setPropAttachments(next.attachments);
        },
        applyMaterialFx: (fx) => applyVrmMaterialFx(vrm, fx),
        applyCustomColors: (colors) => applyVrmCustomColors(vrm, colors),
      });
      if (countSpringBoneJoints(vrm) > 0) {
        applyVrmSpringBonePhysics(vrm, restoredPhysics, restoredAvatarForge.hair);
        settleVrmPhysics(vrm);
      }
      applyRotationToVrm(vrm, plan.bodyRotation);
      if (!plan.customColors) applyVrmCustomColors(vrm, DEFAULT_VRM_CUSTOM_COLORS);
    } else {
      setCostumeState(restoredCostume);
      setSelectedCostumeKey(null);
    }
    return true;
  }

  // Use the exact same factory the tests use so handlers execute shipped code
  const loadHandlers = createFullStateLoadHandlers({
    savedFullStates,
    commitFullStateRestore,
    vrmRef,
    setActivePoseId,
    setCustomColors,
    noticeFn: (noticeKey: string) => notify?.(t(noticeKey, "이 포즈 소재에는 3D 설정 정보가 포함되어 있지 않아요."), "error"),
  });

  function handleLoadFullLocal(name: string) {
    return loadHandlers.handleLoadFullLocal(name);
  }

  function handleExportPoses() {
    if (savedPoses.length === 0) return;
    try {
      const dataStr = JSON.stringify(savedPoses, null, 2);
      const dataUri = "data:application/json;charset=utf-8," + encodeURIComponent(dataStr);
      
      const exportFileDefaultName = `toonspectrum_custom_poses_${Date.now()}.json`;
      const linkElement = document.createElement("a");
      linkElement.setAttribute("href", dataUri);
      linkElement.setAttribute("download", exportFileDefaultName);
      linkElement.click();
    } catch (_e) {
      notify?.(t("studio.vrmPoser.notice.exportPosesFailed", "포즈를 내보내지 못했어요. 다시 시도해 주세요."), "error");
    }
  }

  function handleImportPoses() {
    if (vrmCreativeReadOnly) return;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json";
    input.onchange = (event) => {
      const target = event.target as HTMLInputElement;
      if (!target.files || target.files.length === 0) return;
      const file = target.files[0];
      const reader = new FileReader();
      reader.onload = (e) => {
        try {
          const contents = e.target?.result as string;
          const importNonce = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`; // NOSONAR S2245 non-security identifier
          const imported = parseStudioVrmCustomPoseImport(
            contents,
            (index) => `custom-${importNonce}-${index.toString(36)}`,
          );
          if (imported.length === 0) {
            notify?.(t("studio.vrmPoser.notice.importPosesEmpty", "가져올 수 있는 유효한 포즈 데이터가 없어요."), "error");
            return;
          }

          // 승인이 비동기라 아래 저장은 바깥 try/catch 밖에서 일어난다. 실패를 삼키면
          // "가져왔다고 했는데 다음 실행에 없는" 조용한 실패가 되므로 여기서 다시 잡는다.
          void (async () => {
            if (
              !(await confirmStudioDestructiveAction(
                studioImportPosesRequest(imported.length)
              ))
            ) return;
            const next = [...savedPosesRef.current, ...imported];
            serializeStudioVrmCustomPoseLibrary(next);
            replaceSavedPoses(next);
            enqueueVrmCreativePersistence(
              "poses",
              () => creativeRepository.saveCustomPoses(next),
              creatorStorageText("포즈 {count}개를 이 기기에 저장했어요.", "Saved {count} poses on this device.", { count: imported.length }),
            );
          })().catch((caughtError: unknown) => {
            notify?.(caughtError instanceof Error
              ? caughtError.message
              : t("studio.vrmPoser.notice.importPosesSaveFailed", "가져온 포즈를 검증하거나 저장하지 못했어요. 파일을 확인한 뒤 다시 시도해 주세요."), "error");
          });
        } catch (caughtError) {
          notify?.(caughtError instanceof Error
            ? caughtError.message
            : t("studio.vrmPoser.notice.importFileReadFailed", "파일을 읽지 못했어요. 포즈 파일(.json)이 맞는지 확인해 주세요."), "error");
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  useEffect(() => {
    if (!shouldLoadSharedPoseLibrary({
      editorOpen: open,
      posePanelActive: activePanelTab === "pose",
      libraryExpanded: sharedPoseLibraryOpen,
    })) return;

    void loadSharedPoseCatalog(0, false);

    return () => {
      cancelPendingSharedPoseCatalog();
      cancelPendingSharedPoseSelection();
    };
  }, [
    activePanelTab,
    open,
    sharedPoseLibraryOpen,
    sharedPoseReloadToken,
    loadSharedPoseCatalog,
    cancelPendingSharedPoseCatalog,
    cancelPendingSharedPoseSelection,
  ]);


  const impl = h.__impl;
  if (impl) impl.commitFullStateRestore = commitFullStateRestore;
  return Object.assign(h, {
    replaceSavedPoses,
    replaceSavedFullStates,
    enqueueVrmCreativePersistence,
    handleSavePose,
    handleDeletePose,
    handleCustomPoseSelect,
    handleCopyPose,
    handlePastePose,
    handleCopyFullState,
    handlePasteFullState,
    handleSaveFullLocal,
    handleDeleteFullLocal,
    commitFullStateRestore,
    loadHandlers,
    handleLoadFullLocal,
    handleExportPoses,
    handleImportPoses,
  });
}
