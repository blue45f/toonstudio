import { beforeAll, describe, expect, it } from "vitest";

import { loadBundledCharacter, lowestShownHeight } from "../../vrm/studio-vrm-bundled-character.test-fixture";
import { applyPoserVisualState } from "../../vrm/studio-vrm-poser-utils";
import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../document/character-document";
import { migrateCharacterDocumentV2ToV3 } from "../document/character-document-document";
import { applyCharacterPoseRuntimeV3, captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { applyMirroredHostPreset } from "../sculpt-workspace/character-pose-mirror";
import { createEmptyCharacterRecipe } from "../sculpt-workspace/character-sculpt-recipe";
import { vrmPoserHostFixture } from "./__fixtures__/vrm-poser-host.test-fixture";
import { planCharacterPoseAuthoringInput } from "./character-pose-authoring-input";
import { createCharacterPoseIntensitySession } from "./character-pose-intensity";
import { resolveCharacterPosePresetDocument } from "./character-pose-preset-document";

import type { CharacterPoseDocumentV3 } from "../pose-document/character-pose";
import type { CharacterPoseEdit } from "../sculpt-workspace/character-sculpt-ui-contract";
import type { PoseBoneMap } from "../../vrm/studio-vrm-poser-utils";
import type { VRM } from "@pixiv/three-vrm";

const recipe = createEmptyCharacterRecipe();
const DOCUMENT = migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
  documentId: "character:floor", model: { assetId: "hero", assetVersion: "1", contentSha256: null, mode: "compatible" },
  compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
  recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-12-22T00:00:00.000Z",
}));

const raised = (pose: CharacterPoseDocumentV3, by: number): CharacterPoseDocumentV3 => {
  const [x, y, z] = pose.root.position;
  return { ...pose, root: { ...pose.root, position: [x, y + by, z] } };
};

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s 캐릭터의 원고 자세", (_kind, file) => {
  let vrm: VRM;
  let start: CharacterPoseDocumentV3;
  beforeAll(async () => {
    vrm = await loadBundledCharacter(file);
    start = captureCharacterPoseRuntimeV3({ source: vrm, poseId: "start", generationId: 0 });
  });
  const choose = (id: string, mirror = false) => resolveCharacterPosePresetDocument(vrm, id, start, mirror);
  /** 원고를 실제 캐릭터에 입혔을 때 몸에서 가장 낮은 곳의 높이(m). */
  const lowest = (pose: CharacterPoseDocumentV3) => {
    applyCharacterPoseRuntimeV3(vrm, pose);
    return lowestShownHeight(vrm);
  };
  const adjusted = (pose: CharacterPoseDocumentV3, edit: CharacterPoseEdit) => {
    const result = createCharacterPoseIntensitySession(vrm)(pose, []).adjust({ ...DOCUMENT, pose }, edit);
    return ("document" in result ? result.document : result).pose;
  };

  it.each([false, true])("고른 포즈를 바닥에 놓고 뛰는 포즈만 띄운다(좌우 반전 %s)", (mirror) => {
    for (const id of ["default", "xp_kneel", "xp_propose_kneel", "xp_chair_sit", "xp_lying_down"]) {
      expect(lowest(choose(id, mirror)), id).toBeCloseTo(0, 3);
    }
    expect(lowest(choose("jump", mirror))).toBeCloseTo(0.27, 3);
  });

  /** 엉덩이나 허벅지, 왼발, 오른발의 높이(cm). */
  const seatAndFeet = () => {
    const [hips, left, right, ...feet] = (["hips", "leftUpperLeg", "rightUpperLeg", "leftFoot", "rightFoot"] as const)
      .map((part) => lowestShownHeight(vrm, part) * 100);
    return [Math.min(hips!, left!, right!), ...feet];
  };

  it.each([false, true])("바닥에 앉으면 엉덩이와 두 발이 함께 바닥에 닿는다(좌우 반전 %s)", (mirror) => {
    for (const id of ["xp_sit_floor", "xp_sad_sit", "xp_meditate"]) {
      applyCharacterPoseRuntimeV3(vrm, choose(id, mirror));
      for (const height of seatAndFeet()) expect(Math.abs(height), id).toBeLessThan(1);
    }
  });

  it("앉은 자세의 강도를 낮추거나 A·T-포즈로 펴도 바닥에 서 있고, 작가가 띄운 만큼은 남는다", () => {
    const sitting = choose("xp_chair_sit");
    for (const edit of [70, 30, 0, "a-pose", "t-pose", "reset"] as const) {
      expect(lowest(adjusted(sitting, edit)), `${edit}`).toBeCloseTo(0, 3);
      expect(lowest(adjusted(raised(sitting, 0.12), edit)), `띄운 뒤 ${edit}`).toBeCloseTo(0.12, 3);
    }
  });

  it("뛰는 자세의 높이는 강도만큼만 남는다", () => {
    const jumping = choose("jump");
    expect(lowest(adjusted(jumping, 50))).toBeCloseTo(0.135, 3);
    expect(lowest(adjusted(jumping, "a-pose"))).toBeCloseTo(0, 3);
    // 관절을 직접 고친 자세에서는 띄운 높이가 작가의 것이다.
    expect(lowest(adjusted({ ...jumping, source: "manual" }, "a-pose"))).toBeCloseTo(0.27, 3);
  });

  it("골반을 잠갔으면 강도를 바꿔도 높이를 옮기지 않는다", () => {
    const sitting = { ...choose("xp_chair_sit"), fixedControllers: [{ id: "hips", bone: "hips", lockRotation: true, lockPosition: false }] };
    expect(adjusted(sitting, 50).root).toEqual(sitting.root);
  });

  it("전신 사진은 바닥에 놓고, 다리가 나오지 않은 사진은 띄워 둔 만큼을 지킨다", () => {
    const sitting = raised(choose("xp_chair_sit"), 0.12);
    const photo = (bones: Parameters<typeof planCharacterPoseAuthoringInput>[0]["bones"], yOffset?: number) => (
      planCharacterPoseAuthoringInput({ source: vrm, previous: sitting, kind: "photo", bones, yOffset })
    );
    const straightLegs = { leftUpperLeg: [0, 0, 0], leftLowerLeg: [0, 0, 0], rightUpperLeg: [0, 0, 0], rightLowerLeg: [0, 0, 0] } as const;
    expect(lowest(photo(straightLegs))).toBeCloseTo(0, 3);
    expect(photo(straightLegs, 0.4).root.position[1]).toBe(0.4);
    const upperBody = { chest: [0.1, 0, 0], leftUpperArm: [0, 0, -1] } as const;
    expect(lowest(photo(upperBody))).toBeCloseTo(0.12, 3);
    expect(lowest(photo({ ...upperBody, hips: [0.2, 0, 0] }))).toBeCloseTo(0.12, 3);
  });

  it("따로 여는 편집기의 좌우 반전 카드도 바닥에 놓고, 앉으면 엉덩이와 두 발을 함께 대되 잠근 다리는 두다", () => {
    let bones: PoseBoneMap = {};
    let yOffset = Number.NaN;
    const mirrored = (id: string, lockedPoseBones: readonly string[] = [], previous: PoseBoneMap = {}) => {
      const host = vrmPoserHostFixture({
        vrm, lockedPoseBones, setActivePoseId: () => {}, setPoseTranslations: () => {},
        setCustomBones: (next: PoseBoneMap) => { bones = next; }, setCustomYOffset: (next: number) => { yOffset = next; },
      });
      expect(applyMirroredHostPreset(host, id, previous)).toBeNull();
      applyPoserVisualState(vrm, { bones, yOffset });
    };
    mirrored("xp_propose_kneel");
    expect(lowestShownHeight(vrm)).toBeCloseTo(0, 3);
    mirrored("xp_sit_floor");
    for (const height of seatAndFeet()) expect(Math.abs(height)).toBeLessThan(1);
    const leg: PoseBoneMap = { leftUpperLeg: { rotation: [-1.2, 0, 0] }, leftLowerLeg: { rotation: [1.4, 0, 0] }, leftFoot: { rotation: [0, 0, 0] } };
    mirrored("xp_sit_floor", Object.keys(leg), leg);
    expect(bones).toMatchObject(leg);
  });
});
