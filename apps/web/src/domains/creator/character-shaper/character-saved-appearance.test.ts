import { describe, expect, it, vi } from "vitest";

import { CharacterAuthoringAuthority } from "../character-platform/application/character-authoring-authority";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../character-platform/document/character-document-v2";
import { migrateCharacterDocumentV2ToV3, serializeCharacterDocumentV3 } from "../character-platform/document/character-document-v3";
import { createCharacterPlacementSession } from "../character-platform/document/character-placement-session";
import { createCharacterLinkedLayer } from "../character-platform/linked-layer/character-linked-layer";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-shaper-capability";
import { applySavedAppearance } from "./character-saved-appearance";
import { createEmptyCharacterRecipe } from "./character-shaper-recipe";

import type { CharacterDocumentV3 } from "../character-platform/document/character-document-v3";

const part = (entryId: string) => ({ entryId, entryVersion: "1", providerId: "studio", catalogRevision: "catalog" });

function character() {
  const recipe = createEmptyCharacterRecipe();
  return migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:hero", revision: 17, now: "2026-10-01T00:00:00.000Z",
    model: { assetId: "hero", assetVersion: "1", contentSha256: null, mode: "canonical",
      topologyFamily: "toon-standard", topologyRevision: "topology:body",
      rigRevision: "rig:body", morphRevision: "morph:body", rendererRevision: "renderer:toon" },
    compatibility: { grade: "canonical", supported: [], partial: [], unsupported: [], sourceRevision: "manifest:hero" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors,
  }));
}

function shot(base: CharacterDocumentV3): CharacterDocumentV3 {
  return {
    ...base,
    recipe: { ...base.recipe, slots: { pose: part("pose:seated"), expression: part("expression:smile") },
      handPose: { right: part("hand-pose:fist") } },
    pose: { ...base.pose, root: { position: [0.25, 0.1, -0.12], rotation: [0, 0, 0, 1] },
      bones: { rightIndexProximal: [Math.sin(0.25), 0, 0, Math.cos(0.25)] },
      fixedControllers: [{ id: "pin:hand", bone: "rightHand", lockPosition: true, lockRotation: true }] },
    expression: { activeEntryId: "smile", weights: { happy: 0.75 } },
    linkedLayers: [createCharacterLinkedLayer({
      linkedLayerId: "layer:1", characterDocumentId: base.documentId, sourceRevision: 12, shotId: "camera:cut",
      renderRecipeId: base.output.recipeId, artifactRevision: "b".repeat(64),
    })],
    camera: { activeShotId: "camera:cut", shots: { "camera:cut": { id: "camera:cut", name: "대화",
      projection: "perspective", position: [0.1, 1.48, 2], target: [0, 1.4, 0], focalLengthMm: 66 } } },
    output: { ...base.output, transparent: true, width: 1080, height: 1440 },
    sourceReceipts: [{ kind: "original", sourceRevision: 11 }],
  };
}

function look(base: CharacterDocumentV3): CharacterDocumentV3 {
  return {
    ...base, revision: 98, createdAt: "2025-01-01T00:00:00.000Z",
    sourceReceipts: [{ kind: "other", sourceRevision: 88 }],
    recipe: { ...base.recipe, slots: { hair: part("hair:bob"), top: part("top:blazer"), eyes: part("eyes:cat"),
      pose: part("pose:standing"), expression: part("expression:angry") },
      handPose: { left: part("hand-pose:peace") }, accessories: [part("accessory:glasses")] },
    look: { ...base.look, colors: { ...base.look.colors, hairBase: "#a04533" } },
    deformation: { layers: [{ kind: "control-cage", name: "얼굴", layerId: "deform:face-controls", enabled: true,
      symmetric: true, falloff: 0.5, controlPoints: { headWidth: [1.02, 0, 0] } }] },
  };
}

function setup(current = shot(character()), variant = look(character())) {
  const authority = new CharacterAuthoringAuthority(current);
  const owner = { authority, hydrated: true, persistenceStatus: "ready" as const,
    snapshot: authority.getSnapshot(), dispatch: vi.fn(authority.dispatch.bind(authority)) };
  const source = { modelId: "hero", characterDocumentV3: serializeCharacterDocumentV3(variant) };
  const h = { vrm: {}, addVrmProp: vi.fn(), removeVrmProp: vi.fn(), setVrmPropItems: vi.fn(),
    setSelectedVrmPropUid: vi.fn(), activeModelId: "hero", status: "ready", savedFullStatesRef: { current: { 교복: source } } };
  const binding = { profile: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, propsReady: true }, busyReason: null, compareActive: false, evaluate: () => ({ status: "available" as const, missing: [], reason: null }) };
  const apply = () => applySavedAppearance(h, owner, binding, "교복", source, "저장한 외형 적용");
  return { authority, owner, source, h, binding, apply };
}

describe("저장한 캐릭터 변형에서 외형만 적용", () => {
  it("새 외형과 현재 컷의 손·고정점·표정·카메라·출처를 한 번에 결합하고 실행 취소와 다시 실행으로 복원한다", () => {
    const saved = look(character());
    const { authority, owner, apply } = setup(shot(character()), saved);
    const before = owner.snapshot.document;
    expect(apply()).toBe("applied");
    expect(owner.dispatch).toHaveBeenCalledOnce();
    const after = authority.getSnapshot().document;
    expect(authority.getSnapshot().historyLength).toBe(1);
    expect(after.revision).toBe(before.revision + 1);
    for (const field of ["documentId", "model", "compatibility", "topology", "camera", "output", "pose", "expression",
      "linkedLayers", "createdAt", "runtimeRequirements", "sourceReceipts"] as const) expect(after[field]).toEqual(before[field]);
    expect(after.recipe.handPose).toEqual(before.recipe.handPose);
    expect(after.recipe.slots).toEqual({ ...saved.recipe.slots, ...before.recipe.slots });
    expect(after.recipe.accessories).toEqual(saved.recipe.accessories);
    expect(after.look).toEqual(saved.look);
    expect(after.deformation).toEqual(saved.deformation);
    expect(authority.undo()).toBe(true);
    expect(authority.getSnapshot().document.recipe).toEqual(before.recipe);
    expect(authority.getSnapshot().document.deformation).toEqual(before.deformation);
    expect(authority.redo()).toBe(true);
    expect(authority.getSnapshot().document.recipe).toEqual(after.recipe);
    expect(authority.getSnapshot().document.pose).toEqual(before.pose);
  });

  it("연결 원본 저장은 저장한 변형의 revision을 가져오지 않고 원본의 연기와 촬영 상태를 유지한다", async () => {
    const canonical = character();
    const save = vi.fn(async (document: CharacterDocumentV3, _options?: { expectedStoredRevision?: number | null }) => ({
      status: "saved" as const, documentId: document.documentId, revision: document.revision, byteLength: 1,
    }));
    const placement = createCharacterPlacementSession(canonical, shot(canonical), { save }, true);
    const { apply, authority } = setup(placement.document);
    expect(apply()).toBe("applied");
    await placement.save(authority.getSnapshot().document);
    expect(save).toHaveBeenCalledWith(expect.objectContaining({
      revision: canonical.revision + 1, pose: canonical.pose, camera: canonical.camera, sourceReceipts: canonical.sourceReceipts,
      recipe: expect.objectContaining({ handPose: canonical.recipe.handPose, accessories: [part("accessory:glasses")] }),
    }), { expectedStoredRevision: canonical.revision });
  });

  it("이미 같은 외형이면 기록을 추가하지 않는다", () => {
    const { apply, authority } = setup(shot(character()), character());
    expect(apply()).toBe("unchanged");
    expect(authority.getSnapshot().historyLength).toBe(0);
  });

  it("지원되지 않거나 부착 정보가 잘못된 액세서리는 원고를 바꾸기 전에 거절한다", () => {
    const { binding, apply, owner, source } = setup();
    binding.profile.propsReady = false;
    expect(apply()).toBe("incompatible");
    binding.profile.propsReady = true;
    const saved = look(character());
    source.characterDocumentV3 = serializeCharacterDocumentV3({
      ...saved,
      recipe: { ...saved.recipe, accessories: [{
        ...part("accessory:glasses"), overrides: { "accessory.instances": "{잘못된 설정}" },
      }] },
    });
    expect(apply()).toBe("incompatible");
    expect(owner.dispatch).not.toHaveBeenCalled();
  });

  it("다른 원본, 토폴로지, 알 수 없는 파츠와 잘못된 저장본은 적용하지 않는다", () => {
    const saved = look(character());
    const { apply, owner, source } = setup();
    for (const candidate of [
      { ...saved, documentId: "character:someone-else" },
      { ...saved, model: { ...saved.model, assetId: "other" } },
      { ...saved, model: { ...saved.model, contentSha256: "f".repeat(64) } },
      { ...saved, topology: { ...saved.topology, rigRevision: "rig:another" } },
      { ...saved, topology: { ...saved.topology, stableSurfaceIds: ["surface:another"] } },
      { ...saved, deformation: { layers: [{ kind: "control-cage", name: "오류", layerId: "deform:face-controls",
        enabled: true, symmetric: true, falloff: 0.5, controlPoints: { headWidth: [555, 0, 0] } }] } },
      { ...saved, recipe: { ...saved.recipe, slots: { hair: part("hair:missing") } } },
      { ...saved, recipe: { ...saved.recipe, slots: { hair: part("eyes:cat") } } },
      { ...saved, recipe: { ...saved.recipe, slots: { hair: { entryId: "hair:bob" } } } },
    ]) {
      source.characterDocumentV3 = JSON.stringify(candidate);
      expect(apply()).toBe("incompatible");
    }
    source.characterDocumentV3 = "{";
    expect(apply()).toBe("incompatible");
    expect(owner.dispatch).not.toHaveBeenCalled();
  });

  it("요청한 뒤 저장본 또는 현재 문서가 바뀌거나, 비교·미리보기·캡처 중이면 변경하지 않는다", () => {
    const { apply, authority, owner, h, source, binding } = setup();
    h.savedFullStatesRef.current = { 교복: { ...source } };
    expect(apply()).toBe("busy");
    h.savedFullStatesRef.current = { 교복: source };
    binding.compareActive = true;
    expect(apply()).toBe("busy");
    binding.compareActive = false;
    Object.assign(h, { captureOperationRef: { current: "insert" } });
    expect(apply()).toBe("busy");
    Object.assign(h, { captureOperationRef: { current: null } });
    const current = owner.snapshot.document;
    const command = { commandId: "another", expectedDocumentId: current.documentId, expectedRevision: current.revision,
      label: "다른 작업", source: "user" as const, operations: [{ kind: "set-color" as const, target: "iris", color: "#ff5588" }] };
    authority.beginPreview(command);
    expect(apply()).toBe("busy");
    authority.cancelPreview();
    authority.dispatch(command);
    expect(apply()).toBe("busy");
    expect(owner.dispatch).not.toHaveBeenCalled();
  });
});
