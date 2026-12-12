import { afterEach, describe, expect, it } from "vitest";

import type { BgCustomModelInstance } from "../studio-background-3d-model";
import { createPrimitive } from "../studio-background-3d-primitives";

import {
  canDismissStudioBg3dDraft,
  clearStudioBg3dUnappliedDraft,
  persistStudioBg3dUnappliedDraftFromHost,
  readStudioBg3dUnappliedDraft,
  resetStudioBg3dUnappliedDraftsForTests,
  resolveStudioBg3dPropsWithUnappliedDraft,
} from "./studio-bg3d-draft-session";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";

afterEach(() => {
  resetStudioBg3dUnappliedDraftsForTests();
});

function prepareModelDraft(withPrimitive = true) {
  const scopeKey = "model-draft:insert";
  const model: BgCustomModelInstance = {
    id: "scene-model", modelId: "storage-model", position: [2, 0, 1], rotation: [0, 0.3, 0], scale: [1, 1, 1],
  };
  const attachment = normalizeStudioBg3dGlbAttachment({
    id: "attachment-model", name: "인물.glb", mime: STUDIO_BG3D_GLB_MIME, byteSize: 1024,
    hash: "sha256:" + "a".repeat(64), source: "local-library",
    rights: { status: "owned", commercialUse: true, attributionRequired: false },
  });
  if (!attachment) throw new Error("초안에 연결할 모델 원본이 필요합니다.");
  const host = {
    unappliedDraftEligible: true, sharedStageSessionScopeKey: scopeKey,
    primitives: withPrimitive ? [createPrimitive("box", 0)] : [], customModels: [model],
    lineArtPreview: true, isRestoringScene: false, modelRenderer: { id: "webgl" },
    sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    viewportApiRef: { current: { readView: () => ({ ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.camera, fovDegrees: 36 }) } },
    attachmentByStorageModelIdRef: { current: new Map([[model.modelId, attachment]]) },
  };
  persistStudioBg3dUnappliedDraftFromHost(host);
  const draft = readStudioBg3dUnappliedDraft(scopeKey);
  if (!draft) throw new Error("원본 모델과 구도가 있는 초안을 저장하지 못했습니다.");
  return { host, scopeKey, draft, model, attachment };
}

describe("studio-bg3d-draft-session", () => {
  it("2D 원고로 복귀할 때 미적용 insert 초안과 LT 미리보기 상태를 보존하고 재진입 시 동일 참조로 복원한다", () => {
    const scopeKey = "local-dummy-page-1:insert";
    const desk = createPrimitive("box", 0);
    const modifiedDoc = {
      ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
      output: {
        ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output,
        tone: {
          ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT.output.tone,
          enabled: true,
        },
      },
    };

    persistStudioBg3dUnappliedDraftFromHost({
      unappliedDraftEligible: true,
      sharedStageSessionScopeKey: scopeKey,
      primitives: [desk],
      customModels: [],
      lineArtPreview: true,
      isRestoringScene: false,
      modelRenderer: { id: "dummy-webgl2" },
      sceneBaseDocument: modifiedDoc,
    });

    const firstRead = readStudioBg3dUnappliedDraft(scopeKey);
    const secondRead = readStudioBg3dUnappliedDraft(scopeKey);
    expect(firstRead).not.toBeNull();
    expect(secondRead).toBe(firstRead);
    expect(firstRead?.lineArtPreview).toBe(true);

    const reopened = resolveStudioBg3dPropsWithUnappliedDraft({
      open: true,
      operation: "insert" as const,
      sharedStageSessionScopeKey: scopeKey,
    });
    expect(reopened.unappliedDraftEligible).toBe(true);
    expect(reopened.restoredDraft).toBe(firstRead);
    expect((reopened.effectiveProps as { initialScene?: unknown }).initialScene).toBe(
      firstRead?.document,
    );

    const hydrated = hydrateStudioBg3dDocumentToRuntime({
      document: firstRead!.document,
      storageModelIdByAttachmentId: new Map(),
    });
    expect(hydrated.primitives).toHaveLength(1);
    expect(hydrated.primitives[0]?.kind).toBe("box");
  });

  it("렌더러가 시작되지 못했거나 장면 복원 중일 때 닫으면 기존 미적용 초안을 지우지 않는다", () => {
    const scopeKey = "local-dummy-page-2:insert";
    persistStudioBg3dUnappliedDraftFromHost({
      unappliedDraftEligible: true,
      sharedStageSessionScopeKey: scopeKey,
      primitives: [createPrimitive("cylinder", 0)],
      customModels: [],
      lineArtPreview: false,
      isRestoringScene: false,
      modelRenderer: { id: "dummy-webgl2" },
      sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    });

    // GPU 오류(modelRenderer === null)로 초기 수화 전에 바로 2D 복귀한 경우
    persistStudioBg3dUnappliedDraftFromHost({
      unappliedDraftEligible: true,
      sharedStageSessionScopeKey: scopeKey,
      primitives: [],
      customModels: [],
      lineArtPreview: false,
      isRestoringScene: false,
      modelRenderer: null,
      sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    });
    expect(readStudioBg3dUnappliedDraft(scopeKey)).not.toBeNull();

    // 정상 렌더러 위에서 사용자가 모든 오브젝트를 비운 경우에만 초안을 정리한다
    persistStudioBg3dUnappliedDraftFromHost({
      unappliedDraftEligible: true,
      sharedStageSessionScopeKey: scopeKey,
      primitives: [],
      customModels: [],
      lineArtPreview: false,
      isRestoringScene: false,
      modelRenderer: { id: "dummy-webgl2" },
      sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    });
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBeNull();
  });

  it.each([false, true])("모델 복구에 실패해도 다시 열 초안의 원본·구도를 유지한다 (남은 도형 %s)", (withPrimitive) => {
    const { host, scopeKey, draft, model, attachment } = prepareModelDraft(withPrimitive);
    const partial = hydrateStudioBg3dDocumentToRuntime({
      document: draft.document, storageModelIdByAttachmentId: new Map(),
    });
    expect(partial.counts.droppedCustomModels).toBe(1);
    expect(partial.primitives).toHaveLength(withPrimitive ? 1 : 0);
    persistStudioBg3dUnappliedDraftFromHost({
      ...host, primitives: partial.primitives, customModels: partial.customModels, lineArtPreview: false,
      sceneBaseDocument: draft.document, sceneRecoveryError: "일부 모델의 원본을 읽지 못했어요.",
    });
    const reopened = readStudioBg3dUnappliedDraft(scopeKey);
    expect(reopened).toBe(draft);
    if (!reopened) throw new Error("원본 초안이 사라졌습니다.");
    expect(reopened.lineArtPreview).toBe(true);
    expect(reopened.document.camera.fovDegrees).toBe(36);
    const restored = hydrateStudioBg3dDocumentToRuntime({
      document: reopened.document, storageModelIdByAttachmentId: new Map([[attachment.id, model.modelId]]),
    });
    expect(restored.customModels).toMatchObject([{ id: model.id, position: model.position }]);
  });

  it("복원이 끝나지 않은 채 미리보기나 일부 도형이 남아 있어도 기존 초안을 덮지 않는다", () => {
    const { host, scopeKey, draft } = prepareModelDraft();
    const partial = { ...host, customModels: [], sceneBaseDocument: draft.document };
    for (const state of [
      { modelRenderer: null },
      { isRestoringScene: true },
      { sceneRestoreAbortRef: { current: new AbortController() } },
    ]) {
      persistStudioBg3dUnappliedDraftFromHost({ ...partial, ...state });
      expect(readStudioBg3dUnappliedDraft(scopeKey)).toBe(draft);
    }
  });

  it("변환 중 연결이 끊긴 모델과 중복 도형이 누락된 결과를 버리고 정상 편집만 저장한다", () => {
    const { host, scopeKey, draft } = prepareModelDraft();
    persistStudioBg3dUnappliedDraftFromHost({ ...host, attachmentByStorageModelIdRef: { current: new Map() } });
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBe(draft);
    persistStudioBg3dUnappliedDraftFromHost({ ...host, primitives: [...host.primitives, ...host.primitives] });
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBe(draft);
    persistStudioBg3dUnappliedDraftFromHost({ ...host, sceneRecoveryError: null, lineArtPreview: false });
    expect(readStudioBg3dUnappliedDraft(scopeKey)?.lineArtPreview).toBe(false);
  });

  it("같은 해시에 다른 연결 ID가 생기면 초안을 덮어쓰지 않고 사용자가 버릴 때만 닫는다", () => {
    const { host, scopeKey, draft, attachment, model } = prepareModelDraft();
    const broken = { ...host, customModels: [model, { ...model, modelId: "alias", id: "second" }] };
    broken.attachmentByStorageModelIdRef.current.set("alias", { ...attachment, id: "conflict" });
    expect(persistStudioBg3dUnappliedDraftFromHost(broken)).toBe("blocked");
    expect(canDismissStudioBg3dDraft(broken, () => false)).toBe(false);
    expect(canDismissStudioBg3dDraft(broken, () => { throw new Error("창 차단"); })).toBe(false);
    expect(canDismissStudioBg3dDraft(broken, () => true)).toBe(true);
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBe(draft);
    expect(canDismissStudioBg3dDraft(host, () => false)).toBe(true);
  });

  it("명시적 적용(clear) 이후와 기존 레이어 update 모드에서는 미적용 초안을 주입하지 않는다", () => {
    const scopeKey = "local-dummy-page-3:insert";
    persistStudioBg3dUnappliedDraftFromHost({
      unappliedDraftEligible: true,
      sharedStageSessionScopeKey: scopeKey,
      primitives: [createPrimitive("sphere", 0)],
      customModels: [],
      lineArtPreview: true,
      isRestoringScene: false,
      modelRenderer: { id: "dummy-webgl2" },
      sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    });

    const furnitureInsert = resolveStudioBg3dPropsWithUnappliedDraft({
      open: true, operation: "insert", sharedStageSessionScopeKey: scopeKey, seedModelSourceId: "chair_v8",
    });
    expect(furnitureInsert.restoredDraft).toBeNull();
    expect(furnitureInsert.unappliedDraftEligible).toBe(false);

    const updateMode = resolveStudioBg3dPropsWithUnappliedDraft({
      open: true,
      operation: "update" as const,
      sharedStageSessionScopeKey: scopeKey,
    });
    expect(updateMode.unappliedDraftEligible).toBe(false);
    expect(updateMode.restoredDraft).toBeNull();

    clearStudioBg3dUnappliedDraft(scopeKey);
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBeNull();
  });
});
