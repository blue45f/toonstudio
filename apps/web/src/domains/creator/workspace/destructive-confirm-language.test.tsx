// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { studioTextPrefixes } from "../status-i18n/studio-text-dictionary";
import { hangulTexts, setTestLanguage } from "../vrm/studio-vrm-language.test-fixture";
import * as recovery from "../publishing/publish-recovery";

import * as catalog from "./destructive-command-catalog";
import * as editor from "./destructive-editor-requests";
import {
  formatStudioDestructivePreview,
  getStudioDestructiveActionRecord,
  recordStudioDestructiveOutcome,
  resetStudioDestructiveActionLedger,
  type StudioDestructiveActionRequest,
} from "./destructive-action-preview";
import { StudioDestructiveConfirmDialog } from "./StudioDestructiveConfirmDialog";

import { i18nDict } from "@/shared/lib/i18n";

const HANGUL = /[가-힣]/u;
const disclosure = {
  avatarPermissionBasis: "other", publisherKind: "corporation", confirmedAttributionText: "Model · CC_BY", containsModifiedModel: true,
  excessivelyViolent: "absent", excessivelySexual: "present", politicalOrReligious: "unknown", antisocialOrHate: "absent", shareAlike: "not-satisfied",
} satisfies catalog.StudioVrmPoseShareUseContextDisclosure;
const share = { poseTitle: "Run", licenseLabel: "ToonStudio 표준 사용권", attributionText: "Model" };

/** 요청을 만드는 함수마다 보기를 하나 이상 둔다. 함수를 더하고 보기를 빠뜨리면 아래 시험이 알린다. */
const samples: Record<string, () => StudioDestructiveActionRequest[]> = {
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
  studioSharePoseConsentRequest: () => [catalog.studioSharePoseConsentRequest(share), catalog.studioSharePoseConsentRequest({ ...share, licenseLabel: "CC BY 4.0", attributionText: "" })],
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
const allRequests = () => Object.values(samples).flatMap((make) => make());

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 404 })));
  setTestLanguage("en");
});
afterEach(() => {
  cleanup();
  resetStudioDestructiveActionLedger();
  vi.unstubAllGlobals();
  setTestLanguage("ko");
});

describe("확인 창의 언어", () => {
  it("요청을 만드는 함수를 빠짐없이 본다", () => {
    const makers = [catalog, editor, recovery].flatMap((module) => Object.keys(module)).filter((name) => /^studio\w+Request$/u.test(name));
    expect(Object.keys(samples).sort()).toEqual(makers.sort());
  });

  it("영어 화면에서는 묻는 말 · 단추 · 결과 알림에 한국어나 빈 자리표시자가 남지 않는다", () => {
    for (const request of allRequests()) {
      const { container, unmount } = render(<StudioDestructiveConfirmDialog request={request} queuedCount={1} onConfirm={vi.fn()} onCancel={vi.fn()} />);
      const dialog = screen.getByRole("alertdialog");
      expect(hangulTexts(dialog), request.id).toEqual([]);
      expect(container.ownerDocument.body.textContent, request.id).not.toMatch(/\{\w+\}/u);
      unmount();
      expect(formatStudioDestructivePreview(request), request.id).not.toMatch(HANGUL);
      for (const outcome of ["committed", "refused", "failed"] as const) {
        recordStudioDestructiveOutcome({ request, outcome });
        expect(getStudioDestructiveActionRecord()?.summary, request.id).not.toMatch(HANGUL);
      }
    }
  });

  it("사용자가 붙인 이름은 어느 언어에서도 그대로 보인다", () => {
    expect(catalog.studioDeleteWorkRequest("달빛 {name}").title).toBe("Delete the work “달빛 {name}”");
    expect(catalog.studioSharePoseConsentRequest(share).intro).toContain("the terms of the ToonStudio standard license");
  });

  it("문구 묶음마다 두 언어의 키와 자리표시자가 짝이 맞는다", () => {
    const prefixes = studioTextPrefixes().filter((prefix) => /^studio\.(destructive|publishRecovery)\./u.test(prefix));
    expect(prefixes).toHaveLength(4);
    const holders = (text: string | undefined) => [...new Set(text?.match(/\{\w+\}/gu))].sort();
    for (const prefix of prefixes) {
      const keys = (lang: "ko" | "en") => Object.keys(i18nDict[lang] ?? {}).filter((key) => key.startsWith(prefix)).sort();
      expect(keys("en")).toEqual(keys("ko"));
      for (const key of keys("ko")) expect(holders(i18nDict.en?.[key]), key).toEqual(holders(i18nDict.ko?.[key]));
    }
  });
});
