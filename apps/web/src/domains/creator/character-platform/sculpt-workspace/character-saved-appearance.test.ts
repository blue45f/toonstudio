import { Mesh, MeshBasicMaterial } from "three";
import { describe, expect, it, vi } from "vitest";

import { vrmPoserHostFixture } from "../runtime/__fixtures__/vrm-poser-host.test-fixture";
import { CharacterAuthoringAuthority } from "../application/character-authoring-authority";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, serializeCharacterDocumentV3 } from "../document/character-document-document";
import { createCharacterPlacementSession, type CharacterAppearanceScope } from "../document/character-placement-session";
import { addCharacterGroomGroup } from "../groom/character-groom-edit";
import { createCharacterLinkedLayer } from "../linked-layer/character-linked-layer";
import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "./character-sculpt-capability";
import { applyCharacterLibraryPart, applySavedAppearance } from "./character-saved-appearance";
import { createEmptyCharacterRecipe } from "./character-sculpt-recipe";

import type { CharacterDocumentV3 } from "../document/character-document-document";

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

function styledShot(): CharacterDocumentV3 {
  const base = shot(character());
  return {
    ...base,
    recipe: { ...base.recipe, slots: { ...base.recipe.slots, top: part("top:tshirt"), hair: part("hair:long") },
      accessories: [part("accessory:glasses")] },
    look: { ...base.look, colors: { ...base.look.colors, top: "#cc8855", skin: "#ffeedd", hairBase: "#303030" },
      materialOverrides: [{ materialId: "material:skin", outlineWidth: 0.25 }] },
  };
}

function styledVariant(): CharacterDocumentV3 {
  const saved = look(character());
  return {
    ...saved,
    recipe: { ...saved.recipe, accessories: [], slots: { ...saved.recipe.slots,
      hair: { ...part("hair:bob"), overrides: { "hair.length": 0.77, "hair.frontTint": "#432156" } },
      bottom: part("bottom:jeans"), shoes: part("shoes:loafers") } },
    look: { ...saved.look, colors: { ...saved.look.colors, hairTip: "#b06554", skin: "#f5ca98",
      top: "#006680", bottom: "#405080", shoes: "#303345" },
      garments: { slots: { outer: { itemId: "blazer", regions: { collar: { color: "#ff5588" } } } }, costume: {} } },
  };
}

function setup(current = shot(character()), variant = look(character())) {
  const authority = new CharacterAuthoringAuthority(current);
  const owner = { authority, hydrated: true, persistenceStatus: "ready" as const,
    snapshot: authority.getSnapshot(), dispatch: vi.fn(authority.dispatch.bind(authority)) };
  const source = { modelId: "hero", characterDocumentV3: serializeCharacterDocumentV3(variant) };
  const h = { vrm: {}, addVrmProp: vi.fn(), removeVrmProp: vi.fn(), setVrmPropItems: vi.fn(),
    setSelectedVrmPropUid: vi.fn(), updateWardrobeEquip: vi.fn(), updateCostume: vi.fn(), setCustomColors: vi.fn(),
    setWardrobeState: vi.fn(), equipWardrobeItem: vi.fn(), handleAvatarForgeChange: vi.fn(), activeModelId: "hero", status: "ready", savedFullStatesRef: { current: { 교복: source } } };
  const binding = { profile: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE, propsReady: true }, busyReason: null, compareActive: false, evaluate: () => ({ status: "available" as const, missing: [], reason: null }) };
  const apply = (scope: CharacterAppearanceScope = "appearance", groomSupported = true) =>
    applySavedAppearance(vrmPoserHostFixture(h), owner, binding, "교복", source, "저장한 외형 적용", scope, groomSupported);
  return { authority, owner, source, h, binding, apply };
}

describe("다른 캐릭터 원고에서 부위 가져오기", () => {
  const donor = { documentId: "character:donor", modelId: "hero", name: "선배" };

  it.each(["hair", "outfit"] as const)("%s만 한 번에 옮기고 원본과 현재 컷의 연기·시선·체형·출처를 보존한다", scope => {
    const current = styledShot();
    const source = { ...styledVariant(), documentId: donor.documentId };
    const sourceBefore = serializeCharacterDocumentV3(source);
    const { h, owner, binding, authority } = setup(current);
    const before = owner.snapshot.document;
    const apply = () => applyCharacterLibraryPart(vrmPoserHostFixture(h), owner, binding, donor, source, "부위 적용", scope, true);
    expect(apply()).toBe("applied");
    const updated = authority.getSnapshot().document;
    expect(updated.revision).toBe(before.revision + 1);
    expect(authority.getSnapshot().historyLength).toBe(1);
    for (const key of ["documentId", "model", "topology", "pose", "expression", "deformation", "camera", "output",
      "sourceReceipts", "linkedLayers", "surfacePaint", "surfaceInk", "geometryStrokes"] as const) {
      expect(updated[key]).toEqual(before[key]);
    }
    expect(updated.recipe.handPose).toEqual(before.recipe.handPose);
    expect(updated.recipe.accessories).toEqual(before.recipe.accessories);
    expect(updated.recipe.slots.eyes).toEqual(before.recipe.slots.eyes);
    expect(updated.look.colors.iris).toBe(before.look.colors.iris);
    expect(updated.look.colors.skin).toBe(before.look.colors.skin);
    expect(updated.recipe.slots.hair).toEqual((scope === "hair" ? source : before).recipe.slots.hair);
    expect(updated.look.colors.hairBase).toEqual((scope === "hair" ? source : before).look.colors.hairBase);
    expect(updated.recipe.slots.top).toEqual((scope === "outfit" ? source : before).recipe.slots.top);
    expect(updated.look.garments).toEqual((scope === "outfit" ? source : before).look.garments);
    expect(serializeCharacterDocumentV3(source)).toBe(sourceBefore);
    expect(apply()).toBe("busy");
    expect(owner.dispatch).toHaveBeenCalledOnce();
    expect(authority.undo()).toBe(true);
    expect(authority.getSnapshot().document.recipe).toEqual(before.recipe);
    expect(authority.getSnapshot().document.look).toEqual(before.look);
    expect(authority.redo()).toBe(true);
    expect(authority.getSnapshot().document.recipe).toEqual(updated.recipe);
    expect(authority.getSnapshot().document.look).toEqual(updated.look);
  });

  it("선택한 원고·원본 모델·뼈대가 맞지 않거나 가닥을 지원하지 않으면 이력을 만들지 않는다", () => {
    const { h, owner, binding, authority } = setup(styledShot());
    const other = { ...styledVariant(), documentId: donor.documentId };
    for (const source of [
      styledVariant(), { ...other, documentId: "character:unexpected" },
      { ...other, model: { ...other.model, assetId: "different" } },
      { ...other, model: { ...other.model, assetVersion: "2" } },
      { ...other, topology: { ...other.topology, rigRevision: "rig:other" } },
      { ...other, groom: addCharacterGroomGroup(other.groom, "옆머리") },
    ]) {
      expect(applyCharacterLibraryPart(vrmPoserHostFixture(h), owner, binding, donor, source,
        "부위 적용", "hair", false)).toBe("incompatible");
    }
    expect(owner.dispatch).not.toHaveBeenCalled();
    expect(authority.getSnapshot().historyLength).toBe(0);
  });
});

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

  it.each(["hair", "outfit"] as const)("%s만 바꾸고 현재 얼굴·소품·컷을 지키며 한 번에 실행 취소하고 다시 실행한다", scope => {
    const saved = styledVariant();
    const { authority, owner, apply } = setup(styledShot(), saved);
    const before = owner.snapshot.document;
    expect(apply(scope)).toBe("applied");
    expect(owner.dispatch).toHaveBeenCalledOnce();
    expect(authority.getSnapshot().historyLength).toBe(1);
    const after = authority.getSnapshot().document;
    for (const key of ["documentId", "model", "topology", "pose", "expression", "deformation", "camera", "output",
      "sourceReceipts", "linkedLayers", "surfacePaint", "surfaceInk", "geometryStrokes"] as const) expect(after[key]).toEqual(before[key]);
    const hair = scope === "hair" ? saved : before;
    const outfit = scope === "outfit" ? saved : before;
    expect(after.recipe.accessories).toEqual(before.recipe.accessories);
    expect(after.recipe.handPose).toEqual(before.recipe.handPose);
    expect(after.recipe.slots.pose).toEqual(before.recipe.slots.pose);
    expect(after.recipe.slots.expression).toEqual(before.recipe.slots.expression);
    expect(after.recipe.slots.eyes).toBeUndefined();
    expect(after.recipe.slots.hair).toEqual(hair.recipe.slots.hair);
    for (const key of ["top", "bottom", "shoes"] as const) {
      expect(after.recipe.slots[key]).toEqual(outfit.recipe.slots[key]);
      expect(after.look.colors[key]).toEqual(outfit.look.colors[key]);
    }
    expect(after.look.garments).toEqual(outfit.look.garments);
    expect(after.look.colors.hairBase).toEqual(hair.look.colors.hairBase);
    expect(after.look.colors.hairTip).toEqual(hair.look.colors.hairTip);
    expect(after.look.colors.skin).toEqual(before.look.colors.skin);
    expect(after.look.materialOverrides).toEqual(before.look.materialOverrides);
    expect(authority.undo()).toBe(true);
    expect(authority.getSnapshot().document.look).toEqual(before.look);
    expect(authority.getSnapshot().document.recipe).toEqual(before.recipe);
    expect(authority.redo()).toBe(true);
    expect(authority.getSnapshot().document.look).toEqual(after.look);
    expect(authority.getSnapshot().document.recipe).toEqual(after.recipe);
    expect(setup(after, saved).apply(scope)).toBe("unchanged");
  });

  it("헤어 가이드에 속한 색만 가져오고 현재 잠금 또는 지원하지 않는 가이드는 거절한다", () => {
    const saved = styledVariant();
    const groom = addCharacterGroomGroup(saved.groom, "앞머리");
    const variant = { ...saved, groom, look: { ...saved.look, materialOverrides: [
      { materialId: "material:skin", outlineWidth: 1 }, { materialId: "material:hair", baseColor: "#664422" },
    ] } };
    const { authority, apply, owner } = setup(styledShot(), variant);
    expect(apply("hair", false)).toBe("incompatible");
    expect(owner.dispatch).not.toHaveBeenCalled();
    expect(apply("hair")).toBe("applied");
    expect(authority.getSnapshot().document.groom).toEqual(groom);
    expect(authority.getSnapshot().document.look.materialOverrides).toEqual([
      { materialId: "material:skin", outlineWidth: 0.25 }, { materialId: "material:hair", baseColor: "#664422" },
    ]);
    expect(authority.undo()).toBe(true);
    expect(authority.getSnapshot().document.groom.groups).toEqual([]);
    const locked = setup({ ...styledShot(), groom: { ...groom, groups: groom.groups.map(group => ({ ...group, locked: true })) } }, saved);
    expect(locked.apply("hair")).toBe("incompatible");
    expect(locked.owner.dispatch).not.toHaveBeenCalled();
  });

  it("의상 부위 색을 바꿔도 원본 모델에 딸린 장식의 색과 이름은 그대로 둔다", () => {
    const current = styledShot();
    const stored = styledVariant();
    const ribbon = { color: "#776633", label: "고정 리본" };
    const fixture = setup({
      ...current, look: { ...current.look, garments: { slots: {}, costume: { "ribbon#m0": ribbon } } },
    }, { ...stored, look: { ...stored.look, garments: { slots: {}, costume: {
      "ribbon#m0": { color: "#112233" }, "jacket#m0": { color: "#993344" },
    } } } });
    const mesh = new Mesh(undefined, new MeshBasicMaterial());
    Object.assign(fixture.h, { costumeMeshes: [{ key: "ribbon", slot: "accessory", mesh }, { key: "jacket", slot: "outer", mesh }] });
    expect(fixture.apply("outfit")).toBe("applied");
    expect(fixture.authority.getSnapshot().document.look.garments?.costume).toEqual({
      "ribbon#m0": ribbon, "jacket#m0": { color: "#993344" },
    });
  });

  it("저장한 변형의 옷만 불러올 때 안쪽 셔츠와 품도 같은 실행 취소 단위로 복원한다", () => {
    const saved = styledVariant();
    const top = { itemId: "shirt", innerColor: "#7799cc", regions: {},
      tailoring: { fit: 1.08, fitMode: "manual", fabricId: "satin" } } as const;
    const garments = { slots: { ...saved.look.garments?.slots, top }, costume: {} };
    const { authority, apply } = setup(styledShot(), { ...saved, look: { ...saved.look, garments } });
    expect(apply("outfit")).toBe("applied");
    expect(authority.getSnapshot().document.look.garments?.slots.top).toEqual(top);
    expect(authority.undo()).toBe(true);
    expect(authority.getSnapshot().document.look.garments).toBeUndefined();
    expect(authority.redo()).toBe(true);
    expect(authority.getSnapshot().document.look.garments?.slots.top).toEqual(top);
  });

  it("의상과 맞지 않는 부위 색·복원 정보 없는 겹쳐 입기·잘못된 무늬는 거절해도 저장한 헤어는 독립적으로 쓸 수 있다", () => {
    const saved = styledVariant();
    const { source, owner, apply, h } = setup(styledShot(), saved);
    Object.assign(h, { wardrobeState: { outer: { itemId: "blazer" }, top: { itemId: "shirt" } } });
    expect(apply("outfit")).toBe("incompatible");
    Object.assign(h, { wardrobeState: {} });
    for (const outer of [
      { itemId: "hoodie", regions: { collar: { color: "#ff0000" } } },
      { itemId: "blazer", regions: { collar: { pattern: { kind: "missing" } } } },
      { itemId: "blazer", regions: { heel: { color: "#0000ff" } } },
    ]) {
      source.characterDocumentV3 = JSON.stringify({ ...saved, look: { ...saved.look, garments: { slots: { outer }, costume: {} } } });
      expect(apply("outfit")).toBe("incompatible");
    }
    expect(owner.dispatch).not.toHaveBeenCalled();
    expect(apply("hair")).toBe("applied");
  });

  it.each(["hair", "outfit"] as const)("빈 %s 설정이나 원본이 다른 요청은 현재 캐릭터를 초기화하지 않는다", scope => {
    const { source, apply, owner, binding } = setup(styledShot(), character());
    expect(apply(scope)).toBe("incompatible");
    source.characterDocumentV3 = serializeCharacterDocumentV3({ ...styledVariant(), documentId: "character:elsewhere" });
    expect(apply(scope)).toBe("incompatible");
    source.characterDocumentV3 = serializeCharacterDocumentV3(styledVariant());
    binding.compareActive = true;
    expect(apply(scope)).toBe("busy");
    expect(owner.dispatch).not.toHaveBeenCalled();
  });

  it("헤어와 의상에 실제로 재생할 수 없는 색이나 장착 정보가 들어 있으면 어느 부위도 바꾸지 않는다", () => {
    const saved = styledVariant();
    const fixture = setup(styledShot(), { ...saved,
      look: { ...saved.look, colors: { ...saved.look.colors, hairBase: "#123456aa", top: "#abcdef55" } },
    });
    expect(fixture.apply("hair")).toBe("incompatible");
    expect(fixture.apply("outfit")).toBe("incompatible");
    fixture.source.characterDocumentV3 = serializeCharacterDocumentV3(saved);
    Object.assign(fixture.source, { wardrobe: { slots: { outer: { itemId: "blazer" }, top: { itemId: "shirt" } } } });
    expect(fixture.apply("outfit")).toBe("incompatible");
    expect(fixture.owner.dispatch).not.toHaveBeenCalled();
    expect(fixture.authority.getSnapshot().historyLength).toBe(0);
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
    }), { expectedStoredRevision: canonical.revision, expectedStoredDocument: canonical });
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
