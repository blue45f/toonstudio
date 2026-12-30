import { describe, expect, it } from "vitest";

import type { StudioShared3dHeldArtwork } from "../contracts/studio-shared-3d-stage-collection-normalize";
import type { PageState } from "../project/page-state";
import { createStudioShared3dSceneSessionForStage } from "../runtime-leaves/studio-shared-3d-stage-session";
import type { StudioBackground3DInsertResult } from "../scene-3d/studio-3d-insert-contract";
import type { El, ImageEl } from "../studio-element-model";
import { createStudioVrmSceneDocument, normalizeStudioVrmSceneDocument } from "../vrm/studio-vrm-scene-document";
import { createStudioShared3dSceneSessionFromElements } from "../workspace/shared-3d-scene-bridge";
import {
  parseStudioShared3dStageCollectionDocument, planStudioShared3dStageCharacterPlacementUpdate,
  planStudioShared3dStageCollectionUpsert, refreshStudioShared3dStageCollectionEntry,
  remapStudioShared3dStageCollectionElementIds, resolveStudioShared3dStageCollectionForBundle,
  serializeStudioShared3dStageCollectionDocument, studioShared3dStageEntryAsDocument,
} from "../workspace/shared-3d-stage-collection";
import { createStudioShared3dStageDocument, hashStudioShared3dStageBackground } from "../workspace/shared-3d-stage-document";
import { studioBg3dHeldArtworkCaptureCurrent } from "./studio-bg3d-held-artwork-capture";
import { planStudioBg3dRealtimeMergedApply, resolveStudioBg3dCapturedCharacterPlacements } from "./studio-bg3d-lt-apply";
import { planStudioBg3dCutCopy } from "./studio-bg3d-panel-copy";
import { DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT, normalizeStudioBg3dSceneDocument, STUDIO_BG3D_GLB_MIME } from "./studio-bg3d-scene-document";
import { hydrateStudioBg3dDocumentToRuntime } from "./studio-bg3d-scene-runtime";
import { acquireStudioBg3dSharedCharacterCaptureAuthorityLease } from "./studio-bg3d-shared-character-capture-authority";
import { createStudioBg3dLinkedCharacterCapture } from "./studio-bg3d-shared-stage-projection";
import { studioBg3dCaptureCharacterAuthorityDraft } from "./useStudioBg3dCutVrmSession";

const held: StudioShared3dHeldArtwork = { propNodeId: "phone", hash: `sha256:${"a".repeat(64)}`, side: "left" };
const png = "data:image/png;base64,Y29sb3I=";
const original = createStudioVrmSceneDocument();
const actor = (id: string): ImageEl => ({
  id, type: "image", x: 10, y: 20, width: 120, height: 240, rotation: 0, src: png, vrmScene: original,
});

function backdrop(node: Record<string, unknown> = {}, file: Record<string, unknown> = {}) {
  const phone = {
    kind: "model", name: "원화 소품", attachmentId: "artwork-file", visible: true, locked: false,
    castsShadow: true, receivesShadow: true, parentId: null,
    transform: { position: [1, 0, 1], rotation: [0, 0, 0], scale: [0.14, 0.14, 0.14] },
  };
  return normalizeStudioBg3dSceneDocument({
    ...DEFAULT_STUDIO_BG3D_SCENE_DOCUMENT,
    nodes: [{ ...phone, id: "phone", ...node }, { ...phone, id: "second-phone" }],
    attachments: [{
      id: "artwork-file", name: "원화 휴대폰.glb", byteSize: 4_096, mime: STUDIO_BG3D_GLB_MIME, hash: held.hash,
      source: "local-library", metricPolicy: "authored-metres", rights: { status: "owned", commercialUse: false, attributionRequired: false },
      generic3dWorkflow: { version: 1, classification: "prop", sourceFormat: "glb" }, ...file,
    }],
  });
}

const baseElements = [actor("lead"), actor("friend")];
const sources = createStudioShared3dSceneSessionFromElements(baseElements).characters;
function capture(
  prop: StudioShared3dHeldArtwork | null | undefined, scene = backdrop(),
  other?: StudioShared3dHeldArtwork,
): StudioBackground3DInsertResult {
  const cast = sources.map(source => ({ ...source, heldArtwork: source.elementId === "lead" ? prop : other }));
  const linkedCharacterCapture = createStudioBg3dLinkedCharacterCapture(["lead", "friend"], cast);
  if (!linkedCharacterCapture) throw new Error("두 배역의 촬영 정보가 필요합니다.");
  return {
    kind: "separated", width: 960, height: 540,
    layers: [{ role: "color", pngDataUrl: png, width: 960, height: 540 }],
    compositePngDataUrl: png, perspectiveGuides: [], sharedStageMutation: { kind: "connect" },
    linkedCharacterCapture, bg3dScene: scene,
  };
}

const firstInput = {
  elements: baseElements, groups: [], shared3dStage: undefined, targetElementId: undefined, canvasWidth: 720, canvasHeight: 1080,
  newElementId: "first", allocatedBundleId: "first-scene", allocatedGroupId: "first-group", dccSource: null,
};

function savedScene() {
  const first = planStudioBg3dRealtimeMergedApply({ ...firstInput, result: capture(held) });
  if (!first.ok || !first.nextShared3dStage) throw new Error("첫 장면을 저장할 수 없습니다.");
  const value = first.nextShared3dStage;
  const entry = value.stages[0];
  const lead = entry?.characters.find(character => character.elementId === "lead");
  if (!entry || !lead) throw new Error("주연이 없습니다.");
  const page: PageState = {
    id: "page", bg: "#fff", bgGrad: null, canvasW: 720, canvasH: 1080,
    elements: [...first.nextElements], groups: [...first.nextGroups], shared3dStage: value,
  };
  return { first, entry, lead, page, value, elements: first.nextElements, bundleId: first.bundleId };
}

function reopen(value: unknown, elements: readonly El[], bundleId: string) {
  const serialized = serializeStudioShared3dStageCollectionDocument(value);
  if (!serialized) throw new Error("장면을 직렬화할 수 없습니다.");
  const saved = parseStudioShared3dStageCollectionDocument(JSON.parse(serialized));
  if (!saved) throw new Error("장면을 다시 불러올 수 없습니다.");
  return createStudioShared3dSceneSessionForStage(saved, elements, bundleId);
}

describe("연결 배역이 현재 장면에서만 손에 든 원화 소품", () => {
  it("촬영을 시작한 손과 파일이 그대로인 동안만 같은 소품을 원고에 반영한다", () => {
    const scene = backdrop();
    const file = scene.attachments[0];
    if (!file) throw new Error("원화 파일이 없습니다.");
    const reverse = new Map([[file.id, "local-phone"]]);
    const runtime = hydrateStudioBg3dDocumentToRuntime({ document: scene, storageModelIdByAttachmentId: reverse });
    if (!runtime.ok) throw new Error("장면을 열 수 없습니다.");
    const cast = (grip: StudioShared3dHeldArtwork | null) => sources.map(source => ({
      ...source, placementAuthority: "stage-override" as const,
      ...(source.elementId === "lead" ? { heldArtwork: grip } : {}),
    }));
    const actors = cast(held);
    const receipt = (members: typeof actors) => {
      const statuses: Record<string, "ready"> = {};
      for (const member of members) statuses[member.runtimeKey] = "ready";
      const draft = studioBg3dCaptureCharacterAuthorityDraft(true, members, {
        phase: "ready", capturableElementIds: members.map(member => member.elementId), previewOnlyElementIds: [],
      }, statuses);
      const result = acquireStudioBg3dSharedCharacterCaptureAuthorityLease({ revision: 1, ...draft });
      if (!result.ok) throw new Error("촬영을 시작할 수 없습니다.");
      return result.lease;
    };
    const lease = receipt(actors);
    const live = { revision: 1, document: scene, customModels: [...runtime.customModels], primitives: runtime.primitives };
    const host = {
      sharedCharacters: actors, physicsRuntimeSourceRef: { current: live }, failedCloneIds: new Set<string>(),
      attachmentByStorageModelIdRef: { current: new Map([["local-phone", file]]) },
      storageModelIdByAttachmentIdRef: { current: reverse },
    };
    let verified: string | undefined = held.hash;
    const current = () => studioBg3dHeldArtworkCaptureCurrent(host, lease, actors, runtime.customModels, scene, () => verified);
    expect(current()).toBe(true);
    verified = undefined;
    expect(current()).toBe(false);
    verified = held.hash;
    host.sharedCharacters = cast({ ...held, side: "right" });
    expect(current()).toBe(false);
    host.sharedCharacters = actors;
    host.failedCloneIds.add(held.propNodeId);
    expect(current()).toBe(false);
    host.failedCloneIds.clear();
    live.customModels = runtime.customModels.filter(model => model.id !== held.propNodeId);
    expect(current()).toBe(false);
    live.customModels = [...runtime.customModels];
    expect(current()).toBe(true);
    reverse.set(file.id, "different-file");
    expect(current()).toBe(false);
    const released = cast(null);
    host.sharedCharacters = released;
    expect(current()).toBe(false);
    const afterRelease = receipt(released);
    expect(afterRelease.snapshot.expectedCharacters.find(c => c.elementId === "lead")?.heldArtwork).toBeNull();
    expect(studioBg3dHeldArtworkCaptureCurrent(host, afterRelease, released, [], scene, () => undefined)).toBe(true);
  });

  it("배경 첨부와 배역을 따로 보존하고 같은 원화로 만든 다른 인스턴스는 각자 쥔다", () => {
    const second: StudioShared3dHeldArtwork = { ...held, propNodeId: "second-phone", side: "right" };
    const result = capture(held, backdrop(), second);
    const plan = planStudioBg3dRealtimeMergedApply({ ...firstInput, result });
    if (!plan.ok || !plan.nextShared3dStage) throw new Error("배역 두 명의 소품을 저장할 수 없습니다.");
    const session = reopen(plan.nextShared3dStage, plan.nextElements, plan.bundleId);
    expect(session.characters.map(character => character.heldArtwork)).toEqual([held, second]);
    expect(session.characters.map(character => character.scene)).toEqual([original, original]);
    const background = plan.nextElements.find(el => el.id === plan.anchorElementId);
    expect(background?.type === "image" && background.bg3dScene?.attachments).toEqual(result.bg3dScene.attachments);
    expect(JSON.stringify(plan.nextShared3dStage)).not.toContain("artwork-file");
    expect(JSON.stringify(plan.nextShared3dStage)).not.toContain("commercialUse");
    expect(baseElements.every(el => el.hidden !== true)).toBe(true);
  });

  it("배역 이동, 같은 모델의 포즈 갱신, 페이지 레이어 ID 교체에도 장면 노드 ID를 보존한다", () => {
    const { value, elements, bundleId } = savedScene();
    const source = reopen(value, elements, bundleId).characters.find(c => c.elementId === "lead");
    if (!source) throw new Error("주연의 배치가 없습니다.");
    const transform = { position: [3, 0.4, -1] as const, rotationY: 1.2 };
    const moved = planStudioShared3dStageCharacterPlacementUpdate({
      value, elements, bundleId, request: {
        elementId: "lead", expectedRuntimeKey: source.runtimeKey, expectedPlacementHash: source.placementHash, transform,
      },
    });
    if (!moved.ok) throw new Error(moved.message);
    const pose = normalizeStudioVrmSceneDocument({ ...original, pose: { ...original.pose, bodyRotationY: 1.4 } });
    const posed = elements.map(el => el.id === "lead" && el.type === "image" ? { ...el, vrmScene: pose } : el);
    const refreshed = refreshStudioShared3dStageCollectionEntry({ value: moved.nextState, elements: posed, bundleId });
    expect(refreshed?.nextState).toBeTruthy();
    const ids = new Map([["lead", "lead-copy"], ["friend", "friend-copy"], ["phone", "unrelated-layer"]]);
    const remapped = remapStudioShared3dStageCollectionElementIds(refreshed?.nextState, ids);
    const copies = posed.map(el => ({ ...el, id: ids.get(el.id) ?? el.id }));
    const updated = reopen(remapped, copies, bundleId).characters.find(c => c.elementId === "lead-copy");
    expect(updated?.heldArtwork).toEqual(held);
    expect(updated?.stageTransform).toEqual(transform);
    expect(updated?.scene).toEqual(pose);
    expect(updated?.modelRuntimeKey).toBe(source.modelRuntimeKey.replace("lead:", "lead-copy:"));
    expect(source.scene).toEqual(original);
  });

  it("배치만 쓰면 이전 연결을 유지하고 전체 촬영에서는 생략한 손과 명시적으로 놓은 손을 구분한다", () => {
    const { value, elements, bundleId, first, lead } = savedScene();
    const document = studioShared3dStageEntryAsDocument(value, bundleId);
    const captures = capture(undefined).linkedCharacterCapture?.stagePlacements;
    if (!document || !captures) throw new Error("촬영 원본이 필요합니다.");
    const kept = planStudioShared3dStageCollectionUpsert({ value, stage: document, elements, placementCaptures: captures });
    expect(reopen(kept?.nextState, elements, bundleId).characters[0]?.heldArtwork).toEqual(held);
    const update = (prop: null | undefined) => planStudioBg3dRealtimeMergedApply({
      ...firstInput, result: { ...capture(prop), sharedStageMutation: { kind: "refresh" } },
      targetElementId: first.anchorElementId, elements, groups: first.nextGroups, shared3dStage: value,
      allocatedBundleId: "unused-bundle", newElementId: "unused-layer",
    });
    expect(update(undefined).ok).toBe(false);
    const released = update(null);
    if (!released.ok) throw new Error("원화 소품을 놓을 수 없습니다.");
    expect(released.bundleId).toBe(bundleId);
    const next = reopen(released.nextShared3dStage, released.nextElements, released.bundleId);
    expect(next.characters[0]?.heldArtwork).toBeUndefined();
    expect(next.characters[0]?.stageTransform).toEqual(lead.placement);
    expect(next.characters[0]?.scene).toEqual(original);
    expect(lead.heldArtwork).toEqual(held);
    expect(released.nextShared3dStage?.visibilityReceipts).toEqual(value.visibilityReceipts);
  });

  it("기존 배역 전체가 빠진 재촬영으로 손에 든 소품을 잃지 않고 명시한 배경 전용 저장은 허용한다", () => {
    const { value, elements, first } = savedScene();
    const { linkedCharacterCapture: _captured, ...background } = capture(undefined);
    const update = (kind: "refresh" | "connect" | "background-only") => planStudioBg3dRealtimeMergedApply({
      ...firstInput, result: { ...background, sharedStageMutation: { kind } },
      targetElementId: first.anchorElementId, elements, groups: first.nextGroups, shared3dStage: value,
      allocatedBundleId: "unused-bundle", newElementId: "unused-layer",
    });
    for (const kind of ["refresh", "connect"] as const) {
      expect(update(kind)).toMatchObject({ ok: false, message: expect.stringContaining("손에 든 원화 소품") });
    }
    const next = update("background-only");
    if (!next.ok) throw new Error("배경 전용으로 저장할 수 없습니다.");
    expect(next.nextShared3dStage?.stages[0]?.characters).toHaveLength(0);
    expect(value.stages[0]?.characters[0]?.heldArtwork).toEqual(held);
  });

  it("다음 컷 복제는 장면 키를 분리하고 원본의 손·첨부·배치를 건드리지 않는다", async () => {
    const { first, page, value } = savedScene();
    const before = structuredClone(page);
    const request = (prop: StudioShared3dHeldArtwork | undefined) => ({
      ...capture(prop), sharedStageMutation: { kind: "refresh" as const },
      cutCopy: { source: { page, bundleId: first.bundleId }, frameId: null },
    });
    expect(await planStudioBg3dCutCopy(page, first.anchorElementId, request(undefined))).toBeNull();
    const switched: StudioShared3dHeldArtwork = { ...held, side: "right" };
    const copy = await planStudioBg3dCutCopy(page, first.anchorElementId, request(switched));
    if (!copy) throw new Error("다음 컷으로 복제할 수 없습니다.");
    const next = planStudioBg3dRealtimeMergedApply({
      ...firstInput, result: copy.render, elements: copy.elements, groups: copy.groups, shared3dStage: value,
      newElementId: "second", allocatedBundleId: "second-scene", allocatedGroupId: "second-group",
      insertion: copy.insertion, canvasHeight: copy.canvasH,
    });
    if (!next.ok || !next.nextShared3dStage) throw new Error("두 번째 장면이 없습니다.");
    expect(page).toEqual(before);
    expect(new Set(next.nextShared3dStage.stages.map(stage => stage.id)).size).toBe(2);
    expect(next.nextShared3dStage.visibilityReceipts).toEqual(value.visibilityReceipts);
    expect(reopen(next.nextShared3dStage, next.nextElements, first.bundleId).characters[0]?.heldArtwork).toEqual(held);
    expect(reopen(next.nextShared3dStage, next.nextElements, next.bundleId).characters[0]?.heldArtwork).toEqual(switched);
  });

  it("동일 소품의 중복 점유, 다른 첨부, 잠금, 숨김, 불균일 크기, 원화가 아닌 분류를 거절한다", () => {
    for (const renderResult of [
      capture(held, backdrop(), { ...held, side: "right" }),
      capture({ ...held, hash: `sha256:${"b".repeat(64)}` }),
      capture({ ...held, propNodeId: "missing" }),
      capture(held, backdrop({ locked: true })),
      capture(held, backdrop({ visible: false })),
      capture(held, backdrop({ parentId: "second-phone" })),
      capture(held, backdrop({ transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 2, 1] } })),
      capture(held, backdrop({}, { generic3dWorkflow: { version: 1, classification: "character", sourceFormat: "glb" } })),
    ]) expect(resolveStudioBg3dCapturedCharacterPlacements({ renderResult }).ok).toBe(false);
  });

  it("모델이나 배경이 바뀌면 같은 이름의 배역에 이전 소품을 연결하지 않는다", () => {
    const { value, elements, bundleId } = savedScene();
    const changed = normalizeStudioVrmSceneDocument({ ...original, model: { ...original.model, name: "새 모델" } });
    for (const altered of [
      elements.map(el => el.id === "lead" && el.type === "image" ? { ...el, vrmScene: changed } : el),
      elements.map(el => el.type === "image" && el.bg3dScene ? { ...el, bg3dScene: backdrop({ id: "other" }) } : el),
    ]) {
      const session = reopen(value, altered, bundleId);
      expect(session.characters.some(c => c.heldArtwork)).toBe(false);
      expect(session.omittedCharacterCount).toBe(1);
    }
  });

  it("배경 해시가 맞아도 소품의 파일 해시가 다르면 갱신·재개방을 막는다", () => {
    const { value, elements, entry, bundleId } = savedScene();
    const changedScene = backdrop({}, { hash: `sha256:${"d".repeat(64)}` });
    const changed = elements.map(el => el.type === "image" && el.bg3dScene ? { ...el, bg3dScene: changedScene } : el);
    const inconsistent = { ...value, stages: [{
      ...entry, background: { ...entry.background, sourceHash: hashStudioShared3dStageBackground(changedScene) },
    }] };
    expect(resolveStudioShared3dStageCollectionForBundle(inconsistent, changed, bundleId).phase).toBe("invalid");
    expect(reopen(inconsistent, changed, bundleId).omittedCharacterCount).toBe(1);
    const document = createStudioShared3dStageDocument({
      elements: changed, backgroundBundleId: bundleId, characterElementIds: ["lead", "friend"], hiddenByStageElementIds: [],
    });
    if (!document) throw new Error("변경된 장면 문서가 필요합니다.");
    expect(planStudioShared3dStageCollectionUpsert({ value, stage: document, elements: changed })).toBeNull();
  });

  it("저장 자료에 놓기 명령·임의 메타데이터·잘못된 키·중복 점유를 남기지 않는다", () => {
    const { value, entry, lead } = savedScene();
    for (const change of [null, { ...held, side: "both" }, { ...held, hash: held.hash.toUpperCase() },
      { ...held, propNodeId: "../file" }, { ...held, propNodeId: "x".repeat(81) }, { ...held, url: "local" }]) {
      expect(parseStudioShared3dStageCollectionDocument({
        ...value, stages: [{ ...entry, characters: [{ ...lead, heldArtwork: change }, ...entry.characters.slice(1)] }],
      })).toBeNull();
    }
    expect(parseStudioShared3dStageCollectionDocument({
      ...value, stages: [{ ...entry, characters: entry.characters.map(c => ({ ...c, heldArtwork: held })) }],
    })).toBeNull();
  });
});
