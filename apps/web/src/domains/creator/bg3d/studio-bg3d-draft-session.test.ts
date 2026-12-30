import { afterEach, describe, expect, it } from "vitest";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { createPrimitive } from "../studio-background-3d-primitives";
import { createStudioShared3dSceneSession, type StudioShared3dSceneSession } from "../workspace/shared-3d-scene-bridge";
import { studioShared3dCharacterStageTransformHash } from "../workspace/shared-3d-scene-runtime";
import { createStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";

import {
  canDismissStudioBg3dDraft,
  clearStudioBg3dUnappliedDraft,
  persistStudioBg3dUnappliedDraftFromHost,
  readStudioBg3dUnappliedDraft,
  resetStudioBg3dUnappliedDraftsForTests,
  resolveStudioBg3dPropsWithUnappliedDraft,
  saveStudioBg3dUnappliedDraft,
  studioBg3dUnappliedDraftScopeKey,
} from "./studio-bg3d-draft-session";
import {
  DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dGlbAttachment, STUDIO_BG3D_GLB_MIME,
} from "./studio-bg3d-scene-document";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { createStudioBg3dSharedStageEditorState } from "./studio-bg3d-shared-stage-editor-session";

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

function castDraft(count = 1) {
  const session = createStudioShared3dSceneSession(Array.from({ length: count }, (_, index) => ({
    elementId: `actor-${index}`, label: `인물 ${index}`, scene: createStudioVrmSceneDocument(),
    stageTransform: { position: [index, 0, 0] as const, rotationY: 0 },
  })));
  const props = {
    open: true, operation: "insert" as const, sharedStageSessionScopeKey: "cast", cutDocumentKey: "page",
    sharedSceneSession: session,
  };
  const moved = session.characters.map((actor, index) => {
    const stageTransform = { position: [index ? 0.65 : -0.65, 0, -1] as const, rotationY: (index ? -1 : 1) * Math.PI / 2 };
    return { ...actor, stageTransform, placementHash: studioShared3dCharacterStageTransformHash(stageTransform) };
  });
  return {
    session, props, moved, scopeKey: studioBg3dUnappliedDraftScopeKey(props),
    host: { ...props, unappliedDraftEligible: true, modelRenderer: {}, primitives: [], customModels: [],
      sceneBaseDocument: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, sharedCharacters: moved },
  };
}

describe("원고 인물과 장면을 함께 복구하는 미적용 초안", () => {
  it.each(["인물만 편집", "마지막 가구 삭제"])("%s 후 기본 구도와 빈 바닥을 유지하고 적용한 초안은 되살리지 않는다", action => {
    const { session, props, host } = castDraft();
    const incoming = { ...session, enteringElementId: "actor-0" };
    const page = { ...props, sharedSceneSession: incoming, unappliedDraftOwnerKey: "owner-page",
      floorPropDraftId: "stage-prop-school-desk" };
    const key = studioBg3dUnappliedDraftScopeKey(page);
    const active = { ...host, ...page, sharedCharacters: incoming.characters, openedUnappliedDraft: null };
    if (action === "마지막 가구 삭제") {
      const { host: modelHost, model } = prepareModelDraft(false);
      expect(persistStudioBg3dUnappliedDraftFromHost({ ...active, customModels: [model],
        attachmentByStorageModelIdRef: modelHost.attachmentByStorageModelIdRef })).toBe("saved");
      expect(readStudioBg3dUnappliedDraft(key)?.document.nodes).toHaveLength(1);
    }
    const opened = readStudioBg3dUnappliedDraft(key);
    const sceneBaseDocument = action === "인물만 편집" ? host.sceneBaseDocument : { ...host.sceneBaseDocument,
      background: { ...host.sceneBaseDocument.background, mode: "color" as const, color: "#234567" } };
    const empty = { ...active, sceneBaseDocument, openedUnappliedDraft: opened };
    expect(persistStudioBg3dUnappliedDraftFromHost(empty)).toBe("saved");
    const next = { ...page, sharedStageSessionScopeKey: "another-window" };
    const restored = resolveStudioBg3dPropsWithUnappliedDraft(next).restoredDraft;
    expect(restored?.cast?.changes).toEqual([]);
    expect(restored?.document.nodes).toEqual([]);
    expect(restored?.document.background.color).toBe(sceneBaseDocument.background.color);
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...empty, openedUnappliedDraft: restored, sharedCharacters: [] })).toBe("blocked");
    expect(readStudioBg3dUnappliedDraft(key)).toBe(restored);
    expect(resolveStudioBg3dPropsWithUnappliedDraft({ ...next, unappliedDraftOwnerKey: "other-page" }).restoredDraft).toBeNull();
    clearStudioBg3dUnappliedDraft(key, restored);
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...empty, openedUnappliedDraft: restored })).toBe("blocked");
    expect(resolveStudioBg3dPropsWithUnappliedDraft(next).restoredDraft).toBeNull();
  });

  it("가구만 옮기고 닫은 장면을 같은 인물의 새 창에서 한 번 복원하고 다음 편집도 같은 초안에 남긴다", () => {
    const { session, props, host, moved } = castDraft();
    const { host: modelHost, model, attachment } = prepareModelDraft(false);
    const incoming = { ...session, enteringElementId: "actor-0" };
    const page = { ...props, sharedSceneSession: incoming, unappliedDraftOwnerKey: "owner-page",
      floorPropDraftId: "stage-prop-school-desk" };
    const active = { ...host, ...page, openedUnappliedDraft: null, sharedCharacters: session.characters,
      customModels: [model], attachmentByStorageModelIdRef: modelHost.attachmentByStorageModelIdRef };
    const key = studioBg3dUnappliedDraftScopeKey(page);
    expect(persistStudioBg3dUnappliedDraftFromHost(active)).toBe("saved");
    const first = readStudioBg3dUnappliedDraft(key);
    expect(first?.cast?.changes).toEqual([]);
    const next = { ...page, sharedStageSessionScopeKey: "another-window" };
    const opened = resolveStudioBg3dPropsWithUnappliedDraft(next);
    expect(opened.restoredDraft).toBe(first);
    if (!first) throw new Error("가구 초안 누락");
    const hydrated = hydrateStudioBg3dDocumentToRuntime({
      document: first.document, storageModelIdByAttachmentId: new Map([[attachment.id, model.modelId]]),
    });
    expect(hydrated.customModels).toMatchObject([{ id: model.id, position: [2, 0, 1] }]);
    expect(hydrated.customModels[0]?.rotation[1]).toBeCloseTo(0.3);
    const resumed = { ...active, ...next, openedUnappliedDraft: first, draftSourceSession: incoming,
      sharedSceneSession: opened.effectiveProps.sharedSceneSession, sharedCharacters: moved };
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...resumed, isRestoringScene: true })).toBe("skipped");
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...resumed, sceneRecoveryError: "missing" })).toBe("skipped");
    expect(readStudioBg3dUnappliedDraft(key)).toBe(first);
    expect(persistStudioBg3dUnappliedDraftFromHost(resumed)).toBe("saved");
    const current = resolveStudioBg3dPropsWithUnappliedDraft(next);
    expect(current.restoredDraft?.cast?.changes).toHaveLength(1);
    expect(current.effectiveProps.sharedSceneSession.characters[0]?.stageTransform).toEqual(moved[0]?.stageTransform);
    expect(studioBg3dUnappliedDraftScopeKey({ ...resumed,
      sharedSceneSession: current.effectiveProps.sharedSceneSession })).toBe(key);
    // 첫 창의 늦은 닫기·적용은 다음 창의 최신 초안을 지우거나 바꿀 수 없다.
    expect(persistStudioBg3dUnappliedDraftFromHost(resumed)).toBe("blocked");
    clearStudioBg3dUnappliedDraft(key, first);
    expect(readStudioBg3dUnappliedDraft(key)).toBe(current.restoredDraft);
    clearStudioBg3dUnappliedDraft(key, current.restoredDraft);
    expect(resolveStudioBg3dPropsWithUnappliedDraft(next, first).unappliedDraftEligible).toBe(false);
    expect(resolveStudioBg3dPropsWithUnappliedDraft(next)).toMatchObject({ restoredDraft: null, unappliedDraftEligible: true });
  });

  it("인물·소품·계정·작품·문서가 다르거나 원본 또는 권한을 검증할 수 없으면 가구 초안을 공유하지 않는다", () => {
    const { session, host, props } = castDraft();
    const actor = session.characters[0];
    if (!actor) throw new Error("주연 누락");
    const incoming = { ...session, enteringElementId: actor.elementId };
    const page = { ...props, sharedSceneSession: incoming, unappliedDraftOwnerKey: "user-document-page",
      cutWorkId: "work", floorPropDraftId: "stage-prop-neon-bench" };
    const key = studioBg3dUnappliedDraftScopeKey(page);
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...host, ...page })).toBe("saved");
    const draft = readStudioBg3dUnappliedDraft(key);
    expect(draft?.cast).toBeDefined();
    const replacements: StudioShared3dSceneSession[] = [
      { ...incoming, enteringElementId: "other", characters: [{ ...actor, elementId: "other" }] },
      { ...incoming, characters: [{ ...actor, sourceHash: "sha256:other" }] },
      { ...incoming, characters: [{ ...actor, runtimeKey: "changed" }] },
      { ...incoming, characters: [{ ...actor, modelRuntimeKey: "other-model" }] },
      { ...incoming, characters: [{ ...actor, locked: true }] },
      { ...incoming, characters: [{ ...actor, stageTransform: { position: [1, 0, 0], rotationY: 0 } }] },
      { ...incoming, omittedCharacterCount: 1 }, { ...incoming, characters: [] },
    ];
    for (const other of [
      { ...page, unappliedDraftOwnerKey: "other-owner" }, { ...page, cutWorkId: "other-work" },
      { ...page, cutDocumentKey: "other-page" }, { ...page, floorPropDraftId: "stage-prop-school-desk" },
      { ...page, entryFloorProp: { id: "stage-prop-school-desk" } }, { ...page, marketplaceModelId: "other" },
      { ...page, floorPropDraftId: undefined }, { ...page, floorPropDraftId: "unknown" }, { ...page, floorPropDraftId: null },
      ...replacements.map(sharedSceneSession => ({ ...page, sharedSceneSession })),
    ]) {
      const result = resolveStudioBg3dPropsWithUnappliedDraft(other);
      expect(result.restoredDraft).toBeNull();
      expect(result.effectiveProps).not.toHaveProperty("initialScene");
      clearStudioBg3dUnappliedDraft(studioBg3dUnappliedDraftScopeKey(other), result.restoredDraft);
      expect(readStudioBg3dUnappliedDraft(key)).toBe(draft);
    }
    const unauthenticated = { ...page, floorPropDraftId: null };
    expect(resolveStudioBg3dPropsWithUnappliedDraft(unauthenticated).unappliedDraftEligible).toBe(false);
    const unverified = saveStudioBg3dUnappliedDraft(key, { document: DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT });
    expect(resolveStudioBg3dPropsWithUnappliedDraft(page)).toMatchObject({ restoredDraft: null, unappliedDraftEligible: false });
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...host, ...page })).toBe("blocked");
    expect(readStudioBg3dUnappliedDraft(key)).toBe(unverified);
  });

  it("인물만 있는 장면에서 카메라 이동 없이 저장한 구도도 같은 원고에서 다시 연다", () => {
    const { host, session, props } = castDraft(2);
    const shots = ["두 사람", "첫 인물", "두 번째 인물"].map((name, i) => ({
      id: "frame-" + i, name, camera: { ...host.sceneBaseDocument.camera, fovDegrees: i ? 30 : 40 },
    }));
    expect(persistStudioBg3dUnappliedDraftFromHost({
      ...host, sharedCharacters: session.characters, sceneBaseDocument: { ...host.sceneBaseDocument, shots },
    })).toBe("saved");
    const { restoredDraft } = resolveStudioBg3dPropsWithUnappliedDraft(props);
    expect(restoredDraft?.document.shots?.map(shot => shot.name)).toEqual(shots.map(shot => shot.name));
    expect(restoredDraft?.cast?.changes).toHaveLength(0);
    expect(resolveStudioBg3dPropsWithUnappliedDraft({ ...props, cutDocumentKey: "other" }).restoredDraft).toBeNull();
  });

  it("주연 위치와 장면 모델·카메라를 함께 복원하고 다시 닫아도 원고 기준이 바뀌지 않는다", () => {
    const { session, props, host, moved } = castDraft();
    const { host: scene, model, attachment } = prepareModelDraft(false);
    const current = { ...scene, ...host, customModels: [model], lineArtPreview: false };
    expect(persistStudioBg3dUnappliedDraftFromHost(current)).toBe("saved");
    const { restoredDraft, effectiveProps } = resolveStudioBg3dPropsWithUnappliedDraft(props);
    if (!restoredDraft) throw new Error("출연진 초안 누락");
    expect(restoredDraft.document.camera.fovDegrees).toBe(36);
    const hydrated = hydrateStudioBg3dDocumentToRuntime({
      document: restoredDraft.document, storageModelIdByAttachmentId: new Map([[attachment.id, model.modelId]]),
    });
    expect(hydrated.customModels).toMatchObject([{ id: model.id, position: model.position }]);
    const restored = effectiveProps.sharedSceneSession;
    const state = createStudioBg3dSharedStageEditorState({
      open: true, operation: "insert", scopeKey: props.sharedStageSessionScopeKey,
      initialScene: restoredDraft.document, sceneSession: restored,
    });
    expect(state.placements.get("actor-0")).toEqual(moved[0]?.stageTransform);
    expect(restored.characters[0]?.placementHash).toBe(moved[0]?.placementHash);
    expect(restored.characters[0]?.scene).toBe(session.characters[0]?.scene);
    expect(session.characters[0]?.stageTransform.position).toEqual([0, 0, 0]);
    expect(persistStudioBg3dUnappliedDraftFromHost({
      ...current, sharedSceneSession: restored, draftSourceSession: session, openedUnappliedDraft: restoredDraft,
    })).toBe("saved");
    expect(resolveStudioBg3dPropsWithUnappliedDraft(props).effectiveProps.sharedSceneSession.characters[0]?.stageTransform)
      .toEqual(moved[0]?.stageTransform);
  });

  it("머리와 소품만 바꾼 장면 초안은 다시 읽은 궤도 좌표 대신 저장했던 카메라를 유지한다", () => {
    const { host, scopeKey, draft } = prepareModelDraft();
    const camera = draft.document.camera;
    const [x, y, z] = camera.position;
    const persist = (observed: typeof camera) => {
      const result = persistStudioBg3dUnappliedDraftFromHost({
        ...host, sceneBaseDocument: { ...host.sceneBaseDocument, camera },
        viewportApiRef: { current: { readView: () => observed } },
      });
      expect(result).toBe("saved");
      return readStudioBg3dUnappliedDraft(scopeKey)?.document.camera;
    };
    for (const drift of [1.2878587085651816e-14, -1e-11, 1e-10]) {
      expect(persist({ ...camera, position: [x, y, z + drift] })).toEqual(camera);
    }
    const moved = { ...camera, position: [x, y, z + 1e-7] as const };
    expect(persist(moved)).toEqual(moved);
    const lens = { ...camera, fovDegrees: camera.fovDegrees + 1e-10 };
    expect(persist(lens)).toEqual(lens);
  });

  it("첫 전신 구도는 빈 원고 초안을 만들지 않지만 같은 렌즈를 직접 고르거나 미세하게 조절하면 보존한다", () => {
    const { host, session, scopeKey } = castDraft();
    const camera = { ...host.sceneBaseDocument.camera, fovDegrees: 40 };
    const scene = {
      ...host, sharedCharacters: session.characters, sceneBaseDocument: { ...host.sceneBaseDocument, camera },
      readOpeningCamera: () => camera,
    };
    expect(persistStudioBg3dUnappliedDraftFromHost(scene)).toBe("saved");
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBeNull();
    const edited = { ...camera, fovDegrees: camera.fovDegrees + 1e-12 };
    persistStudioBg3dUnappliedDraftFromHost({ ...scene, viewportApiRef: { current: { readView: () => edited } } });
    expect(readStudioBg3dUnappliedDraft(scopeKey)?.document.camera.fovDegrees).toEqual(edited.fovDegrees);
    persistStudioBg3dUnappliedDraftFromHost({ ...scene, readOpeningCamera: () => undefined });
    expect(readStudioBg3dUnappliedDraft(scopeKey)?.document.camera.fovDegrees).toBe(40);
  });

  it("기본 카메라의 실제 렌즈·시점 변경은 저장하고 첫 구도의 미세한 계산 오차는 버린다", () => {
    const { host, session, scopeKey } = castDraft();
    const camera = host.sceneBaseDocument.camera;
    const scene = { ...host, sharedCharacters: session.characters, readOpeningCamera: () => camera };
    const [x, y, z] = camera.position;
    const persist = (view: typeof camera) =>
      persistStudioBg3dUnappliedDraftFromHost({ ...scene, viewportApiRef: { current: { readView: () => view } } });

    expect(persist({ ...camera, position: [x, y, z + 1e-10] })).toBe("saved");
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBeNull();

    const moved = { ...camera, position: [x + 1e-7, y, z] as const };
    expect(persist(moved)).toBe("saved");
    expect(readStudioBg3dUnappliedDraft(scopeKey)?.document.camera.position).toEqual(moved.position);

    const lens = { ...camera, fovDegrees: camera.fovDegrees + 1e-8 };
    expect(persist(lens)).toBe("saved");
    expect(readStudioBg3dUnappliedDraft(scopeKey)?.document.camera.fovDegrees).toBe(lens.fovDegrees);
  });

  it("빈 장면에서 주연만 옮겨도 남기며, 원래 위치이고 카메라도 그대로이면 초안을 만들지 않는다", () => {
    const { host, session, props, scopeKey } = castDraft();
    const untouched = { ...host, sharedCharacters: session.characters };
    persistStudioBg3dUnappliedDraftFromHost(untouched);
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBeNull();
    expect(persistStudioBg3dUnappliedDraftFromHost(host)).toBe("saved");
    expect(resolveStudioBg3dPropsWithUnappliedDraft(props).restoredDraft?.cast?.changes).toHaveLength(1);
    persistStudioBg3dUnappliedDraftFromHost(untouched);
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBeNull();
    persistStudioBg3dUnappliedDraftFromHost({ ...untouched,
      viewportApiRef: { current: { readView: () => ({ ...host.sceneBaseDocument.camera, fovDegrees: 35 }) } },
    });
    expect(readStudioBg3dUnappliedDraft(scopeKey)?.document.camera.fovDegrees).toBe(35);
  });

  it("원고·잠금·원본 세대·초기 배치가 다르면 인물과 모델을 부분 복구하거나 기존 초안을 지우지 않는다", () => {
    const { session, props, host, scopeKey } = castDraft(2);
    const [a, b] = session.characters;
    if (!a || !b) throw new Error("원고 인물 누락");
    const { host: modelHost } = prepareModelDraft();
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...modelHost, ...props, sharedCharacters: host.sharedCharacters })).toBe("saved");
    const original = readStudioBg3dUnappliedDraft(scopeKey);
    expect(original?.cast?.changes).toHaveLength(2);
    const transform = { position: [2, 0, 0] as const, rotationY: 0 };
    const changed: StudioShared3dSceneSession[] = [
      { ...session, characters: [a] }, { ...session, characters: [a, a] },
      { ...session, characters: [a, { ...b, locked: true }] },
      { ...session, characters: [a, { ...b, elementId: "other" }] },
      { ...session, characters: [a, { ...b, runtimeKey: "new-generation" }] },
      { ...session, characters: [a, { ...b, modelRuntimeKey: "new-model" }] },
      { ...session, characters: [a, { ...b, sourceHash: "sha256:changed" }] },
      { ...session, characters: [a, { ...b, stageTransform: transform }] },
      { ...session, characters: [a, { ...b, stageTransform: transform, placementHash: studioShared3dCharacterStageTransformHash(transform) }] },
    ];
    for (const sharedSceneSession of changed) {
      const rejected = resolveStudioBg3dPropsWithUnappliedDraft({ ...props, sharedSceneSession });
      expect(rejected.restoredDraft).toBeNull();
      expect(rejected.effectiveProps).not.toHaveProperty("initialScene");
      expect(rejected.effectiveProps.sharedSceneSession).toBe(sharedSceneSession);
      expect(persistStudioBg3dUnappliedDraftFromHost({
        ...host, sharedSceneSession, sharedCharacters: sharedSceneSession.characters,
      })).toBe("blocked");
      clearStudioBg3dUnappliedDraft(scopeKey, rejected.restoredDraft);
      expect(readStudioBg3dUnappliedDraft(scopeKey)).toBe(original);
    }
    expect(resolveStudioBg3dPropsWithUnappliedDraft({ ...props, cutDocumentKey: "other" }).restoredDraft).toBeNull();
    expect(resolveStudioBg3dPropsWithUnappliedDraft(props).restoredDraft).toBe(original);
  });

  it("잘못된 새 좌표와 다른 편집기의 늦은 닫기·삽입이 최신 초안을 건드리지 않는다", () => {
    const { host, moved, scopeKey } = castDraft(2);
    persistStudioBg3dUnappliedDraftFromHost(host);
    const earlier = readStudioBg3dUnappliedDraft(scopeKey);
    persistStudioBg3dUnappliedDraftFromHost({ ...host, lineArtPreview: true });
    const latest = readStudioBg3dUnappliedDraft(scopeKey);
    expect(latest).not.toBe(earlier);
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...host, openedUnappliedDraft: earlier })).toBe("blocked");
    const invalid = moved.map((actor, i) => i ? { ...actor, stageTransform: { ...actor.stageTransform, rotationY: 7 } } : actor);
    expect(persistStudioBg3dUnappliedDraftFromHost({ ...host, sharedCharacters: invalid })).toBe("blocked");
    clearStudioBg3dUnappliedDraft(scopeKey, earlier);
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBe(latest);
    clearStudioBg3dUnappliedDraft(scopeKey, latest);
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBeNull();
  });
});

describe("studio-bg3d-draft-session", () => {
  it("인물 없이 같은 페이지를 편집해도 다른 계정·작품·문서의 초안을 읽거나 덮거나 지우지 않는다", () => {
    const { host, draft, scopeKey } = prepareModelDraft();
    const first = { ...host, unappliedDraftOwnerKey: "artist", cutDocumentKey: "chapter", cutWorkId: "work" };
    expect(resolveStudioBg3dPropsWithUnappliedDraft(first).restoredDraft).toBeNull();
    expect(persistStudioBg3dUnappliedDraftFromHost(first)).toBe("saved");
    const original = resolveStudioBg3dPropsWithUnappliedDraft(first).restoredDraft;
    expect(original?.lineArtPreview).toBe(true);
    for (const other of [
      { ...first, unappliedDraftOwnerKey: "editor" },
      { ...first, cutDocumentKey: "other-chapter" },
      { ...first, cutWorkId: "other-work" },
      { ...first, sharedStageSessionScopeKey: "other-page" },
    ]) {
      expect(resolveStudioBg3dPropsWithUnappliedDraft(other).restoredDraft).toBeNull();
      expect(persistStudioBg3dUnappliedDraftFromHost({ ...other, lineArtPreview: false })).toBe("saved");
      const current = resolveStudioBg3dPropsWithUnappliedDraft(other).restoredDraft;
      expect(current?.lineArtPreview).toBe(false);
      expect(resolveStudioBg3dPropsWithUnappliedDraft(other, original).restoredDraft).toBeNull();
      expect(persistStudioBg3dUnappliedDraftFromHost({ ...other, openedUnappliedDraft: original })).toBe("blocked");
      const key = studioBg3dUnappliedDraftScopeKey(other);
      clearStudioBg3dUnappliedDraft(key, original);
      expect(readStudioBg3dUnappliedDraft(key)).toBe(current);
      clearStudioBg3dUnappliedDraft(key, current);
      expect(resolveStudioBg3dPropsWithUnappliedDraft(other).restoredDraft).toBeNull();
      expect(resolveStudioBg3dPropsWithUnappliedDraft(first).restoredDraft).toBe(original);
    }
    expect(readStudioBg3dUnappliedDraft(scopeKey)).toBe(draft);
  });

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
