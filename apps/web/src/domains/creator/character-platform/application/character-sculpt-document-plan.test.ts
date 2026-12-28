import { describe, expect, it } from "vitest";

import { EMPTY_CHARACTER_CAPABILITY_PROFILE } from "../sculpt-workspace/character-sculpt-capability";
import { findCharacterSlotEntry, listCharacterSlotEntries } from "../sculpt-workspace/character-sculpt-catalog";
import { planCharacterSlotApply } from "../sculpt-workspace/character-sculpt-apply-plan";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { createAvatarForgeState, sanitizeAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";
import { createWardrobeEquip } from "../../vrm/studio-vrm-wardrobe";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3, validateCharacterDocumentV3 } from "../document/character-document-document";
import { CharacterAuthoringAuthority } from "./character-authoring-authority";
import { characterBodyLayer } from "./character-document-body";
import { applyCharacterSnapshotSteps, characterDocumentHair, characterDocumentRecipe, characterDocumentSnapshot, planCharacterDocumentSteps } from "./character-sculpt-document-plan";

import type { CharacterCapabilityProfile } from "../sculpt-workspace/character-sculpt-contract";

const profile: CharacterCapabilityProfile = { ...EMPTY_CHARACTER_CAPABILITY_PROFILE,
  status: "ready", modelId: "test-model", humanoid: true, wardrobeMetricsReady: true, propsReady: true,
  irisTintable: true, semanticMorphs: { ...EMPTY_CHARACTER_CAPABILITY_PROFILE.semanticMorphs, eyeSize: "native-morph", noseHeight: "native-morph" },
  expressions: ["happy", "sad", "angry", "aa", "ou", "blink"],
};

function document() {
  const recipe = createEmptyCharacterRecipe();
  return migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:plan", model: { assetId: "test-model", assetVersion: "1", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test:v1" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-09-27T00:00:00.000Z",
  }));
}

describe("문서 기반 Shaper apply-plan", () => {
  it("왼손과 오른손이 다르면 양손을 골라도 어느 한쪽 프리셋을 양손에 표시하지 않는다", () => {
    const left = planCharacterDocumentSteps(document(), profile, "left", [{ kind: "hand-pose", side: "left", poseType: "fist" }]);
    expect(characterDocumentRecipe(left, "both").slots["hand-pose"]).toBeNull();
    const split = planCharacterDocumentSteps(left, profile, "right", [{ kind: "hand-pose", side: "right", poseType: "peace" }]);
    expect(characterDocumentRecipe(split, "left").slots["hand-pose"]).toBe("hand-pose:fist");
    expect(characterDocumentRecipe(split, "right").slots["hand-pose"]).toBe("hand-pose:peace");
    const both = characterDocumentRecipe(split, "both");
    expect(both.slots["hand-pose"]).toBeNull();
    expect(both.handPoses).toEqual({ left: "hand-pose:fist", right: "hand-pose:peace" });
    const matching = planCharacterDocumentSteps(split, profile, "both", [{ kind: "hand-pose", side: "both", poseType: "fist" }]);
    expect(characterDocumentRecipe(matching, "both").slots["hand-pose"]).toBe("hand-pose:fist");
  });

  it("체형 레이어를 끄면 기존 선택을 복원하고 수동 체형에는 실루엣을 표시하지 않는다", () => {
    const original = document();
    const manual = characterBodyLayer({ ...createAvatarForgeState(), bodyPresetId: undefined });
    const read = (enabled: boolean) => characterDocumentSnapshot({
      ...original, deformation: { layers: [{ ...manual, enabled }] },
    }, profile, "both");
    expect(read(true).bodyPresetId).toBeNull();
    expect(read(false).bodyPresetId).toBe(characterDocumentSnapshot(original, profile, "both").bodyPresetId);
  });

  it("색만 바꾸어도 외부 파츠·정밀 레이어·추가 팔레트·손 원본을 유지한다", () => {
    const initial = document();
    const external = { entryId: "vendor:custom", entryVersion: "4", providerId: "vendor", catalogRevision: "catalog:4", overrides: { fit: 1.2 } };
    const original = validateCharacterDocumentV3({ ...initial,
      recipe: { ...initial.recipe, slots: { hair: external }, accessories: [external], handPose: { left: external } },
      deformation: { layers: [{ kind: "semantic-morph", layerId: "deform:semantic-morphs", name: "보관한 얼굴", enabled: false, values: { eyeSize: 0.7 } }] },
      look: { ...initial.look, colors: { ...initial.look.colors, "custom:robe": "#abcdef" } },
    });
    const next = planCharacterDocumentSteps(original, profile, "both", [], { skin: "#112233" });
    expect(next.recipe).toEqual(original.recipe);
    expect(next.deformation).toEqual(original.deformation);
    expect(next.look.colors["custom:robe"]).toBe("#abcdef");
    expect(next.look.colors.skin).toBe("#112233");
    expect(next.pose).toEqual(original.pose);
  });

  it("기존 wardrobe 점유 규칙과 카탈로그 기본색을 원본 계산에도 적용한다", () => {
    const snapshot = characterDocumentSnapshot(document(), profile, "both");
    const dressed = applyCharacterSnapshotSteps(snapshot, [
      { kind: "wardrobe-equip", slot: "bottom", itemId: "pants" },
      { kind: "wardrobe-equip", slot: "top", itemId: "dress" },
    ]);
    expect(dressed.wardrobe.bottom).toBeUndefined();
    expect(dressed.wardrobe.top?.color).toBe(createWardrobeEquip("dress")?.color);
    const trousers = applyCharacterSnapshotSteps(dressed, [{ kind: "wardrobe-equip", slot: "bottom", itemId: "pants" }]);
    expect(trousers.wardrobe.top).toBeUndefined();
    expect(trousers.wardrobe.bottom?.color).toBe(createWardrobeEquip("pants")?.color);
  });

  it("얼굴 정밀 입력은 실행기와 같은 범위로 정규화하고 다른 레이어를 보존한다", () => {
    const initial = document();
    const next = planCharacterDocumentSteps(initial, profile, "both", [
      { kind: "forge-face", face: { headWidth: 20 } },
      { kind: "semantic-morph", morphs: { eyeSize: 9, noseHeight: -9 } },
    ]);
    const snapshot = characterDocumentSnapshot(next, profile, "both");
    expect(snapshot.forgeFace.headWidth).toBe(sanitizeAvatarForgeState({ ...createAvatarForgeState(), face: { headWidth: 20 } }).face.headWidth);
    expect(snapshot.semanticMorphs).toMatchObject({ eyeSize: 1, noseHeight: -1 });
    expect(initial.deformation.layers).toEqual([]);
  });

  it("헤어 정밀 편집이 기존 팔레트를 overrides에 복사하지 않아 색 해제가 가능하다", () => {
    const hair = listCharacterSlotEntries("hair").find((entry) => entry.apply.kind === "forge-hair" && entry.apply.hair.style !== "none");
    if (!hair) throw new Error("헤어 fixture 없음");
    const initial = document();
    const plan = planCharacterSlotApply(hair, profile, { snapshot: characterDocumentSnapshot(initial, profile, "both"), handSide: "both" });
    const withHair = planCharacterDocumentSteps(initial, profile, "both", plan.steps);
    const tinted = planCharacterDocumentSteps(withHair, profile, "both", [], { hairBase: "#abcdef" });
    const edited = planCharacterDocumentSteps(tinted, profile, "both", [{ kind: "forge-hair", hair: { length: 1.2 } }]);
    const cleared = planCharacterDocumentSteps(edited, profile, "both", [], { hairBase: null });
    expect(edited.recipe.slots.hair?.overrides?.["hair.baseColor"]).not.toBe("#abcdef");
    expect(characterDocumentHair(cleared).baseColor).toBe(characterDocumentHair(withHair).baseColor);
    expect(characterDocumentHair(cleared).length).toBe(1.2);
  });

  it("원본과 함께 보이는 커트도 현재 스타일을 저장하고 원본을 감출 때만 교체 카드를 표시한다", () => {
    const bob = planCharacterDocumentSteps(document(), profile, "both", [
      { kind: "forge-hair", hair: { style: "bob", replaceOriginal: false, frontTint: "#554433" } },
    ]);
    expect(bob.recipe.slots.hair?.entryId).toBe("hair:bob");
    expect(characterDocumentRecipe(bob, "both").slots.hair).toBeNull();
    const changed = planCharacterDocumentSteps(bob, profile, "both", [
      { kind: "forge-hair", hair: { style: "long", replaceOriginal: false, backPart: "back-wolf" } },
    ]);
    const reopened = validateCharacterDocumentV3(JSON.parse(JSON.stringify(changed)));
    expect(reopened.recipe.slots.hair?.entryId).toBe("hair:long");
    expect(characterDocumentRecipe(reopened, "both").slots.hair).toBeNull();
    expect(characterDocumentHair(reopened)).toMatchObject({ style: "long", replaceOriginal: false, backPart: "back-wolf" });
    const hidden = planCharacterDocumentSteps(reopened, profile, "both", [{ kind: "forge-hair", hair: { replaceOriginal: true } }]);
    expect(characterDocumentRecipe(hidden, "both").slots.hair).toBe("hair:long");
    expect(characterDocumentHair(hidden)).toEqual({ ...characterDocumentHair(reopened), replaceOriginal: true });
  });

  it("헤어 부위가 저장과 다시 열기를 거치고, 전체 스타일을 바꾸면 새 커트가 적용된다", () => {
    const custom = planCharacterDocumentSteps(document(), profile, "both", [
      { kind: "forge-hair", hair: { style: "bob", replaceOriginal: true, sidePart: "side-hime", frontTint: "#554433" } },
      { kind: "forge-hair", hair: { backPart: "back-twintail" } },
    ]);
    const reopened = validateCharacterDocumentV3(JSON.parse(JSON.stringify(custom)));
    expect(characterDocumentHair(reopened)).toMatchObject({ sidePart: "side-hime", backPart: "back-twintail", frontTint: "#554433" });
    const replaced = planCharacterDocumentSteps(reopened, profile, "both", [{ kind: "forge-hair", hair: { style: "long" } }]);
    expect(characterDocumentHair(replaced).sidePart).toBeUndefined();
    expect(characterDocumentHair(replaced).frontTint).toBeUndefined();
  });

  it("원본 머리에서 시작한 움직임 조절은 프리셋 선택과 다시 열기 후에도 유지되고 초기화는 한 번에 취소된다", () => {
    const initial = document();
    const original = planCharacterDocumentSteps(initial, profile, "both", [
      { kind: "forge-hair", hair: { motionDrag: 0.6 } },
    ]);
    expect(original.recipe.slots.hair?.entryId).toBe("hair:original");
    expect(original.recipe.slots.hair?.overrides?.["hair.motionDrag"]).toBe(0.6);
    const modified = planCharacterDocumentSteps(original, profile, "both", [
      { kind: "forge-hair", hair: { motionGravity: 1.25, motionStiffness: 0 } },
      { kind: "forge-hair", hair: { style: "bob", replaceOriginal: true, frontTint: "#cc9966" } },
    ]);
    const reopened = validateCharacterDocumentV3(JSON.parse(JSON.stringify(modified)));
    const expected = { motionDrag: 0.6, motionGravity: 1.25, motionStiffness: 0, style: "bob", frontTint: "#cc9966" };
    expect(characterDocumentHair(reopened)).toMatchObject(expected);
    const reset = planCharacterDocumentSteps(reopened, profile, "both", [
      { kind: "forge-hair", hair: { motionDrag: 1, motionGravity: 1, motionStiffness: 1 } },
    ]);
    const authority = new CharacterAuthoringAuthority(reopened);
    const receipt = authority.dispatch({
      commandId: "shaper.edit/1", label: "머리카락 움직임 초기화", source: "user",
      expectedDocumentId: reopened.documentId, expectedRevision: reopened.revision,
      operations: [{ kind: "restore-document", document: reset }],
    });
    expect(receipt.status).toBe("applied");
    expect(authority.getSnapshot().historyLength).toBe(1);
    const after = authority.getSnapshot().document;
    expect(Object.keys(after.recipe.slots.hair?.overrides ?? {}).filter((key) => key.startsWith("hair.motion"))).toEqual([]);
    expect(characterDocumentHair(after)).toMatchObject({ style: "bob", frontTint: "#cc9966" });
    expect(authority.undo()).toBe(true);
    expect(characterDocumentHair(authority.getSnapshot().document)).toMatchObject(expected);
    expect(authority.redo()).toBe(true);
    expect(characterDocumentHair(authority.getSnapshot().document)).toEqual(characterDocumentHair(after));
  });

  it("표정 식별자는 기존 호스트와 같으며 방향 포즈를 단위 회전으로 저장하지 않는다", () => {
    const initial = document();
    const entry = findCharacterSlotEntry("expression:xf_joy");
    if (!entry) throw new Error("표정 fixture 없음");
    const plan = planCharacterSlotApply(entry, profile, { snapshot: characterDocumentSnapshot(initial, profile, "both"), handSide: "both" });
    const changed = planCharacterDocumentSteps(initial, profile, "both", plan.steps);
    expect(changed.expression.activeEntryId).toBe("preset:xf_joy");
    const presetExpression = planCharacterDocumentSteps(initial, profile, "both", [], {}, changed.expression);
    expect(presetExpression.recipe.slots.expression?.entryId).toBe("expression:xf_joy");
    expect(() => planCharacterDocumentSteps(initial, profile, "both", [{ kind: "pose-preset", presetId: "xp_punch" }])).toThrow("VRM 뼈대");
  });

  it("수동 Pose V3는 이전 preset 카드 식별자를 현재 포즈로 표시하지 않는다", () => {
    const initial = document();
    const recipe = createEmptyCharacterRecipe();
    const original = { ...initial, recipe: projectCharacterRecipeV1({ ...recipe, slots: { ...recipe.slots, pose: "pose:xp_punch" } }) };
    expect(characterDocumentSnapshot(original, profile, "both").activePoseId).toBeNull();
    expect(characterDocumentRecipe(original, "both").slots.pose).toBeNull();
  });
});
