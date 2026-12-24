/** Typed examples used by the destructive confirmation regression suites. */
import * as recovery from "../publishing/publish-recovery";
import * as catalog from "./destructive-command-catalog";
import * as editor from "./destructive-editor-requests";
import type { StudioDestructiveActionRequest } from "./destructive-action-preview";

const disclosure = {
  avatarPermissionBasis: "other", publisherKind: "corporation", confirmedAttributionText: "Model · CC_BY", containsModifiedModel: true,
  excessivelyViolent: "absent", excessivelySexual: "present", politicalOrReligious: "unknown", antisocialOrHate: "absent", shareAlike: "not-satisfied",
} satisfies catalog.StudioVrmPoseShareUseContextDisclosure;
export const destructivePoseShareSample = { poseTitle: "Run", licenseLabel: "ToonStudio 표준 사용권", attributionText: "Model" };

/** 요청을 만드는 함수마다 보기를 하나 이상 둔다. 함수를 더하고 보기를 빠뜨리면 아래 시험이 알린다. */
export const destructiveRequestSamples: Record<string, () => StudioDestructiveActionRequest[]> = {
  studioDeletePageRequest: () => [catalog.studioDeletePageRequest({ pageNumber: 3, elementCount: 12 }), catalog.studioDeletePageRequest({ pageNumber: 3 })],
  studioClearPageRequest: () => [catalog.studioClearPageRequest({ pageNumber: 2, elementCount: 4 })],
  studioDeletePagesBulkRequest: () => [catalog.studioDeletePagesBulkRequest(4, 1), catalog.studioDeletePagesBulkRequest(2)],
  studioDiscardLocalChangesRequest: () => [catalog.studioDiscardLocalChangesRequest()],
  studioDiscardUnpersistedMannequinStateRequest: () => [catalog.studioDiscardUnpersistedMannequinStateRequest()],
  studioRemoveTimelineTrackRequest: () => [catalog.studioRemoveTimelineTrackRequest("Ink")],
  studioRemoveFrameAnimationRequest: () => [catalog.studioRemoveFrameAnimationRequest(8), catalog.studioRemoveFrameAnimationRequest()],
  studioDeleteCharacterBibleEntryRequest: () => [catalog.studioDeleteCharacterBibleEntryRequest("Mina")],
  studioDeleteWriterRoomItemRequest: () => [catalog.studioDeleteWriterRoomItemRequest("Opening")],
  studioDeleteProductionBibleEntryRequest: () => [catalog.studioDeleteProductionBibleEntryRequest("Lamp")],
  studioDeletePromisePayoffEntryRequest: () => [catalog.studioDeletePromisePayoffEntryRequest("Ring")],
  studioDeletePoseMaterialRequest: () => [catalog.studioDeletePoseMaterialRequest("Sit")],
  studioDeleteCustomPoseRequest: () => [catalog.studioDeleteCustomPoseRequest("Run"), catalog.studioDeleteCustomPoseRequest()],
  studioDeleteSharedPoseRequest: () => [catalog.studioDeleteSharedPoseRequest("Run")],
  studioImportPosesRequest: () => [catalog.studioImportPosesRequest(5)],
  studioVrmPoseShareUseContextConsentRequest: () => [
    catalog.studioVrmPoseShareUseContextConsentRequest(disclosure),
    catalog.studioVrmPoseShareUseContextConsentRequest({ ...disclosure, avatarPermissionBasis: "author", publisherKind: "individual", confirmedAttributionText: "", containsModifiedModel: false, shareAlike: "satisfied" }),
    catalog.studioVrmPoseShareUseContextConsentRequest({ ...disclosure, avatarPermissionBasis: "separately-licensed-person", publisherKind: "unknown", shareAlike: "unknown" }),
    catalog.studioVrmPoseShareUseContextConsentRequest({ ...disclosure, avatarPermissionBasis: "unknown" }),
  ],
  studioSharePoseConsentRequest: () => [catalog.studioSharePoseConsentRequest(destructivePoseShareSample), catalog.studioSharePoseConsentRequest({ ...destructivePoseShareSample, licenseLabel: "CC BY 4.0", attributionText: "" })],
  studioExportSplitChoiceRequest: () => [catalog.studioExportSplitChoiceRequest({ scale: 3, maxCanvasDimLabel: "16,384", partCount: 4, fittingScale: 2 })],
  studioExportSplitRequiredRequest: () => [catalog.studioExportSplitRequiredRequest({ scale: 3, partCount: 4 })],
  studioDeleteSeriesRequest: () => [catalog.studioDeleteSeriesRequest("Moon")],
  studioDeleteWorkRequest: () => [catalog.studioDeleteWorkRequest("Moon")],
  studioResetApplicationSettingsRequest: () => [catalog.studioResetApplicationSettingsRequest()],
  studioQuickComicReplaceRequest: () => [editor.studioQuickComicReplaceRequest(3)],
  studioSceneSnapshotReplaceRequest: () => [editor.studioSceneSnapshotReplaceRequest({ pageName: "Page 1", sceneName: "Cafe", currentElementCount: 3, incomingElementCount: 5 })],
  studioStartFromExampleRequest: () => [editor.studioStartFromExampleRequest(3)],
  studioRemoveEmeresUnderlaysRequest: () => [editor.studioRemoveEmeresUnderlaysRequest(3)],
  studioApplyTemplateRequest: () => [editor.studioApplyTemplateRequest({ elementCount: 3, frameCount: 4 })],
  studioApplyPanelLayoutRequest: () => [editor.studioApplyPanelLayoutRequest({ layoutName: "Two rows", elementCount: 0 })],
  studioApplyCollageRequest: () => [editor.studioApplyCollageRequest({ elementCount: 3, frameCount: 4 })],
  studioRestoreCheckpointRequest: () => [editor.studioRestoreCheckpointRequest({ checkpointName: "Draft", currentPageCount: 3 })],
  studioDeleteCheckpointRequest: () => [editor.studioDeleteCheckpointRequest({ checkpointName: "Draft", savedAtLabel: "8/1" }), editor.studioDeleteCheckpointRequest({ checkpointName: "Draft" })],
  studioClearLivingInkRequest: () => [editor.studioClearLivingInkRequest()],
  studioClearAutosaveRequest: () => [editor.studioClearAutosaveRequest({ pageCount: 2, elementCount: 9, savedAtLabel: "8/1" }), editor.studioClearAutosaveRequest({ pageCount: 2, elementCount: 9 })],
  studioPublishRecoveryRequest: () => [recovery.studioPublishRecoveryRequest({ title: "Moon", scheduled: true }), recovery.studioPublishRecoveryRequest({ title: "", scheduled: false })],
};
