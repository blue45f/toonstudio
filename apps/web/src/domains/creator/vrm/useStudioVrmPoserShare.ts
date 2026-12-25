/**
 * Studio VRM poser runtime slice extracted from `StudioVrmPoser.tsx` (behavior unchanged).
 * The caller passes one host object; this hook destructures the original local names.
 */
import { waitForStudioVrmGripSettlement } from "./studio-vrm-grip-settlement";
import {
  confirmStudioDestructiveAction,
} from "../workspace/destructive-action-preview";
import {
  studioSharePoseConsentRequest,
  studioVrmPoseShareUseContextConsentRequest,
  type StudioVrmPoseShareUseContextDisclosure,
} from "../workspace/destructive-command-catalog";

import {
  readStudioVrmAssetLicenseAuthority,
} from "./studio-vrm-asset-runtime";
import {
  createStudioVrmRenderedPoseUseContextReceipt,
  planStudioVrmRenderedPoseMarketplaceShare,
  prepareStudioVrmRenderedPoseMarketplaceAttestation,
  STUDIO_VRM_RENDERED_POSE_PLATFORM_GRANT,
} from "./studio-vrm-license-product-gate";
import {
  settleVrmPhysics,
  countSpringBoneJoints,
} from "./studio-vrm-physics";
import { pinOutOfReachText } from "./studio-vrm-pin-status-text";
import {
  bakeStudioVrmRuntimePose,
} from "./studio-vrm-pose-bake";
import {
  getErrorMessage,
  roundExportSize,
} from "./studio-vrm-poser-helpers";
import {
  stripFingerBones,
  buildVrmPoseDataUrlMetadata,
} from "./studio-vrm-poser-utils";
import {
  captureStudioVrmRgba,
  encodeStudioVrmCapturePngDataUrl,
} from "./studio-vrm-raster-capture";
import {
  WARDROBE_SLOTS,
  wardrobeItemById,
  parseWardrobeDocument,
} from "./studio-vrm-wardrobe";
import {
  STUDIO_VRM_CAPTURE_PNG_TIMEOUT_MS,
  STUDIO_VRM_SHARE_TIMEOUT_MS,
} from "./StudioVrmPoserTypes";

import type { StudioVrmIkConstraint } from "./studio-vrm-scene-document";
import type { StudioVrmPoserAfterPoseLibrary } from "./StudioVrmPoserHost";
import type { VrmLibraryEntry } from "./vrm-library";
import type {
  VRM,
} from "@pixiv/three-vrm";

import {
  creatorAssetLicenseOf,
} from "@/shared/lib/creator-asset-contract";
import {
  publishAsset,
} from "@/platform/creator-client";
import { useT } from "@/shared/lib/i18n";
import { jointStatusText } from "./studio-vrm-joint-status-i18n";
import { studioVrmLicenseMessageNow } from "./studio-vrm-license-i18n";
import { poserNotice } from "./studio-vrm-poser-notice-i18n";
import { wardrobeNameNow } from "./studio-vrm-wardrobe-names-i18n";

export function useStudioVrmPoserShare(h: StudioVrmPoserAfterPoseLibrary) {
  const {
    setError,
    modelName,
    setJointHandleStatus,
    broadcastPreviewActive,
    isCapturing,
    isThumbnailCapturing,
    libraryEntriesRef,
    installedModelId,
    activeModelIdRef,
    modelLoadTargetIdRef,
    avatarForgeFaceController,
    isSharingPose,
    setIsSharingPose,
    setSharedPoseReloadToken,
    idleAnimation,
    webcamActive,
    webcamActiveRef,
    idleAnimationRef,
    dynamicPoseGenerationRef,
    vrmRef,
    proportionRigReceiptRef,
    avatarForgeAuthorityIdentityRef,
    captureVisualAuthorityRef,
    wardrobeXpbdCaptureSyncRef,
    sharePoseAbortRef,
    captureRef,
    persistentIkResolvedSignatureRef,
    persistentIkCurrentSignatureRef,
    pendingPersistentIkCommandRef,
    acquireVrmCaptureOperation,
    releaseVrmCaptureOperation,
    readVrmCaptureCameraIdentity,
    acquireVrmCaptureHelperLease,
    cancelPendingPoseShare,
    persistentIkCaptureIsReady,
    persistentIkReconciling,
    proportionRigCaptureIsReady,
    avatarForgeFaceCaptureIsReady,
    activeLibraryEntry,
    notify,
  } = h;
  const t = useT();
  async function handleSharePoseToServer() {
    if (broadcastPreviewActive) return;
    if (isSharingPose) {
      cancelPendingPoseShare();
      return;
    }
    if (isCapturing || isThumbnailCapturing) {
      notify?.(t("studio.vrmPoser.notice.shareCaptureInProgress", "진행 중인 캡처가 끝난 뒤 포즈를 공유해 주세요."), "error");
      return;
    }

    const currentCapture = captureRef.current;
    const currentVrm = vrmRef.current;

    if (!currentCapture.gl || !currentCapture.scene || !currentCapture.camera || !currentVrm) {
      notify?.(t("studio.vrmPoser.notice.shareSceneNotReady", "공유할 VRM 장면이 아직 준비되지 않았어요."), "error");
      return;
    }
    if (!persistentIkCaptureIsReady()) {
      setJointHandleStatus(persistentIkReconciling
        ? jointStatusText("sharePinsBusy")
        : pinOutOfReachText());
      return;
    }
    if (!proportionRigCaptureIsReady()) {
      setError(poserNotice("shareRigBusy"));
      return;
    }
    if (!avatarForgeFaceCaptureIsReady()) {
      setError(poserNotice("shareFaceBusy"));
      return;
    }
    if (webcamActive || idleAnimation) {
      setJointHandleStatus(jointStatusText("shareBusy"));
      return;
    }

    const shareLibraryEntry = activeLibraryEntry;
    if (
      !shareLibraryEntry
      || !shareLibraryEntry.contentHash
      || !shareLibraryEntry.licenseAuthority
      || activeModelIdRef.current !== shareLibraryEntry.id
      || installedModelId !== shareLibraryEntry.id
      || modelLoadTargetIdRef.current !== shareLibraryEntry.id
    ) {
      setError(poserNotice("shareTermsUnlinked"));
      return;
    }
    const shareLicenseAuthority = readStudioVrmAssetLicenseAuthority(currentVrm);
    if (!shareLicenseAuthority) {
      setError(poserNotice("shareTermsMissing"));
      return;
    }
    const shareLicenseAuthorityIsCurrent = (): boolean => {
      const currentEntry = libraryEntriesRef.current.find(
        (entry: VrmLibraryEntry) => entry.id === shareLibraryEntry.id,
      );
      return Boolean(
        currentEntry
        && activeModelIdRef.current === shareLibraryEntry.id
        && modelLoadTargetIdRef.current === shareLibraryEntry.id
        && vrmRef.current === currentVrm
        && currentEntry.source === shareLibraryEntry.source
        && currentEntry.contentHash === shareLibraryEntry.contentHash
        && currentEntry.licenseAuthority === shareLibraryEntry.licenseAuthority
        && readStudioVrmAssetLicenseAuthority(currentVrm) === shareLicenseAuthority
      );
    };
    if (!shareLicenseAuthorityIsCurrent()) {
      setError(poserNotice("shareChangedWhileChecking"));
      return;
    }
    const shareAttestation = prepareStudioVrmRenderedPoseMarketplaceAttestation(
      shareLicenseAuthority,
    );
    if (!shareAttestation.ok) {
      setError(studioVrmLicenseMessageNow(shareAttestation.message));
      return;
    }
    if (!shareAttestation.permittedActorBases.includes("other")) {
      setError(poserNotice("shareRestricted"));
      return;
    }
    const shareUseContextDisclosure = {
      avatarPermissionBasis: "other",
      publisherKind: "corporation",
      confirmedAttributionText: shareAttestation.attributionText,
      containsModifiedModel: true,
      excessivelyViolent: "absent",
      excessivelySexual: "absent",
      politicalOrReligious: "absent",
      antisocialOrHate: "absent",
      shareAlike: "not-satisfied",
    } satisfies StudioVrmPoseShareUseContextDisclosure;
    if (!(await confirmStudioDestructiveAction(
      studioVrmPoseShareUseContextConsentRequest(shareUseContextDisclosure),
    ))) return;
    if (!shareLicenseAuthorityIsCurrent()) {
      setError(poserNotice("shareChangedWhileConfirmingUse"));
      return;
    }
    const shareUseContextReceipt = createStudioVrmRenderedPoseUseContextReceipt({
      confirmedByUser: true,
      ...shareUseContextDisclosure,
    });
    const sharePlan = planStudioVrmRenderedPoseMarketplaceShare(
      shareLicenseAuthority,
      {
        useContextReceipt: shareUseContextReceipt,
        toonstudioRenderedPoseGrant: STUDIO_VRM_RENDERED_POSE_PLATFORM_GRANT,
      },
    );
    if (!sharePlan.ok) {
      setError([sharePlan.message, ...sharePlan.reasons].map(studioVrmLicenseMessageNow).join("\n"));
      return;
    }
    if (!shareLicenseAuthorityIsCurrent()) {
      setError(poserNotice("shareChangedWhilePlanning"));
      return;
    }

    const title = globalThis.prompt(poserNotice("shareTitlePrompt"));
    if (!title) return;

    if (title.length > 30) {
      notify?.(t("studio.vrmPoser.notice.shareTitleTooLong", "이름은 최대 30자까지 가능해요."), "error");
      return;
    }
    if (!shareLicenseAuthorityIsCurrent()) {
      setError(poserNotice("shareChangedWhileChecking"));
      return;
    }
    if (!(await confirmStudioDestructiveAction(studioSharePoseConsentRequest({
      poseTitle: title,
      licenseLabel: creatorAssetLicenseOf(sharePlan.license).label,
      attributionText: sharePlan.attributionText,
    })))) return;
    if (!shareLicenseAuthorityIsCurrent()) {
      setError(poserNotice("shareChangedWhileAgreeing"));
      return;
    }

    const shareVisualAuthority = captureVisualAuthorityRef.current;
    const shareCameraIdentity = readVrmCaptureCameraIdentity();
    if (!shareVisualAuthority || !shareCameraIdentity) {
      notify?.(t("studio.vrmPoser.notice.shareCameraNotReady", "공유할 3D 화면과 카메라가 아직 준비되지 않았어요."), "error");
      return;
    }
    const name = `[3D_POSE] ${title}`;
    const shareFullState = shareVisualAuthority.fullState;
    const sharePoseSignature = persistentIkCurrentSignatureRef.current;
    const shareHasLockedConstraint = shareFullState.ikConstraints?.some((constraint: StudioVrmIkConstraint) => (
      constraint.enabled && constraint.locked
    )) ?? false;
    const shareDynamicPoseGeneration = dynamicPoseGenerationRef.current;
    const shareProportionRigReceipt = proportionRigReceiptRef.current;
    const shareAvatarForgeIdentity = avatarForgeAuthorityIdentityRef.current;
    const shareFaceControllerSnapshot = avatarForgeFaceController.getSnapshot();
    const shareWardrobeState = parseWardrobeDocument(shareFullState.wardrobe).slots;
    const shareXpbdSkirtSlots = WARDROBE_SLOTS.filter((slot) => {
      const equip = shareWardrobeState[slot];
      return equip && wardrobeItemById(equip.itemId)?.geometrySource === "xpbd-skirt-v1";
    });
    const shareXpbdSkirtSyncEntries = shareXpbdSkirtSlots.flatMap((slot) => {
      const sync = wardrobeXpbdCaptureSyncRef.current.get(slot);
      return sync ? [{ slot, sync }] : [];
    });
    if (shareXpbdSkirtSyncEntries.length !== shareXpbdSkirtSlots.length) {
      setError(poserNotice("shareClothBusy"));
      return;
    }
    const shareVisualAuthorityIsCurrent = (): boolean => (
      captureVisualAuthorityRef.current?.identity === shareVisualAuthority.identity
      && readVrmCaptureCameraIdentity() === shareCameraIdentity
    );
    const shareXpbdSkirtAuthorityIsCurrent = (): boolean => (
      shareXpbdSkirtSyncEntries.every(({ slot, sync }) => (
        wardrobeXpbdCaptureSyncRef.current.get(slot) === sync
      ))
    );
    if (!avatarForgeFaceCaptureIsReady()) {
      setError(poserNotice("shareFaceChanged"));
      return;
    }
    if (webcamActiveRef.current || idleAnimationRef.current) {
      setJointHandleStatus(jointStatusText("shareChanged"));
      return;
    }
    if (!acquireVrmCaptureOperation("share")) {
      notify?.(t("studio.vrmPoser.notice.shareCaptureBusy", "다른 3D 캡처가 진행 중이에요. 완료된 뒤 다시 공유해 주세요."), "error");
      return;
    }

    cancelPendingPoseShare();
    const controller = new AbortController();
    sharePoseAbortRef.current = controller;
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, STUDIO_VRM_SHARE_TIMEOUT_MS);
    setIsSharingPose(true);
    let releaseCaptureHelpers: (() => void) | null = acquireVrmCaptureHelperLease();
    const releaseLocalCapture = () => {
      releaseCaptureHelpers?.();
      releaseCaptureHelpers = null;
    };
    try {
      const { camera, gl, scene } = currentCapture;
      await waitForStudioVrmGripSettlement(currentVrm, controller.signal);
      // Give React/R3F one committed paint so ephemeral bone/IK helpers are absent from the
      // explicitly rendered sharing frame. The direct Three visibility lease hides the shadow
      // synchronously as a second line of defence.
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      if (
        controller.signal.aborted ||
        vrmRef.current !== currentVrm ||
        captureRef.current.gl !== gl ||
        captureRef.current.scene !== scene ||
        captureRef.current.camera !== camera ||
        persistentIkCurrentSignatureRef.current !== sharePoseSignature ||
        pendingPersistentIkCommandRef.current !== null ||
        dynamicPoseGenerationRef.current !== shareDynamicPoseGeneration ||
        proportionRigReceiptRef.current !== shareProportionRigReceipt ||
        avatarForgeAuthorityIdentityRef.current !== shareAvatarForgeIdentity ||
        avatarForgeFaceController.getSnapshot() !== shareFaceControllerSnapshot ||
        !shareLicenseAuthorityIsCurrent() ||
        !shareVisualAuthorityIsCurrent() ||
        !shareXpbdSkirtAuthorityIsCurrent() ||
        webcamActiveRef.current ||
        idleAnimationRef.current ||
        (shareHasLockedConstraint
          && persistentIkResolvedSignatureRef.current !== sharePoseSignature)
      ) {
        throw new Error(poserNotice("shareSceneChanged"));
      }
      if (countSpringBoneJoints(currentVrm) > 0) {
        settleVrmPhysics(currentVrm);
      }
      currentVrm.update(0);
      for (const { slot, sync } of shareXpbdSkirtSyncEntries) {
        const result = sync();
        if (!result.ok) {
          throw new Error(
            poserNotice("clothUnsettled", { slot: wardrobeNameNow(`slot.${slot}`) }),
          );
        }
      }
      const { width, height } = roundExportSize(gl.domElement);
      const bakedPose = bakeStudioVrmRuntimePose(currentVrm);
      if (!bakedPose) throw new Error(poserNotice("sharePoseUnreadable"));
      const poseMetadata = buildVrmPoseDataUrlMetadata({
        ...shareFullState,
        bones: stripFingerBones(bakedPose.bones),
        yOffset: bakedPose.yOffset,
      }, modelName);
      if (
        !shareLicenseAuthorityIsCurrent()
        || !shareVisualAuthorityIsCurrent()
        || !shareXpbdSkirtAuthorityIsCurrent()
      ) {
        throw new Error(poserNotice("shareSceneChanged"));
      }
      const rgba = captureStudioVrmRgba(gl, scene, camera, { width, height });
      const hashPayload = encodeURIComponent(JSON.stringify(poseMetadata));
      // Raw GPU readback is complete. Restore capture-only helpers before Worker compression or
      // network I/O so slow encoding/upload cannot keep the interactive viewport altered.
      releaseLocalCapture();
      const baseDataUrl = await encodeStudioVrmCapturePngDataUrl(
        rgba,
        { width, height },
        { signal: controller.signal, timeoutMs: STUDIO_VRM_CAPTURE_PNG_TIMEOUT_MS, session: h.pngSessionRef?.current ?? undefined },
      );
      const fullDataUrl = `${baseDataUrl}#${hashPayload}`;

      if (
        controller.signal.aborted
        || persistentIkCurrentSignatureRef.current !== sharePoseSignature
        || pendingPersistentIkCommandRef.current !== null
        || dynamicPoseGenerationRef.current !== shareDynamicPoseGeneration
        || webcamActiveRef.current
        || idleAnimationRef.current
        || !shareLicenseAuthorityIsCurrent()
        || !shareVisualAuthorityIsCurrent()
        || !shareXpbdSkirtAuthorityIsCurrent()
      ) return;
      await publishAsset({
        name,
        description: `${modelName || "VRM 캐릭터"}의 재편집 가능한 3D 데생 포즈`,
        tags: ["VRM", "3D 데생 인형", "포즈"],
        dataUrl: fullDataUrl,
        width,
        height,
        kind: "vrm_pose",
        license: sharePlan.license,
        attributionText: sharePlan.attributionText,
        containsAi: false,
        rightsConfirmed: sharePlan.rightsConfirmed,
      }, controller.signal);

      notify?.(t("studio.vrmPoser.notice.shareSuccess", "포즈를 서버에 공유했어요."), "success");
      setSharedPoseReloadToken((token: number) => token + 1);
    } catch (e) {
      if (controller.signal.aborted) {
        if (timedOut) {
          notify?.(t("studio.vrmPoser.notice.shareTimeout", "포즈 공유가 30초 안에 완료되지 않아 중단했어요. 공유 목록을 확인한 뒤 다시 시도해 주세요."), "error");
        }
        return;
      }
      console.error(e);
      notify?.(getErrorMessage(e, t("studio.vrmPoser.notice.shareFailed", "포즈를 공유하지 못했어요. 잠시 후 다시 시도해 주세요.")), "error");
    } finally {
      window.clearTimeout(timeoutId);
      releaseLocalCapture();
      if (sharePoseAbortRef.current === controller) {
        sharePoseAbortRef.current = null;
        setIsSharingPose(false);
        releaseVrmCaptureOperation("share");
      }
    }
  }

  return Object.assign(h, {
    handleSharePoseToServer,
  });
}
