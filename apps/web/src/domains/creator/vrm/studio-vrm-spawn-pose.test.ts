// @vitest-environment jsdom
import { VRM, VRMLoaderPlugin } from "@pixiv/three-vrm";
import { Bone } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { expect, it, vi } from "vitest";

import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../character-platform/document/character-document";
import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3 } from "../character-platform/document/character-document-document";
import { applyCharacterPoseRuntimeV3, captureCharacterPoseRuntimeV3 } from "../character-platform/pose-document/character-pose-runtime-adapter";
import { createEmptyCharacterRecipe } from "../character-platform/sculpt-workspace/character-sculpt-recipe";
import { isStudioHumanoidBoneName } from "./humanoid-bones";
import { NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";
import { createRestingHand, createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { buildStudioVrmSpawnPose, extractStudioVrmFingerRotations } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState } from "./studio-vrm-poser-utils";

async function mintBob() {
  const bytes = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ presetId: "mint-bob" }));
  const loader = new GLTFLoader().register(parser => new VRMLoaderPlugin(parser));
  const model = (await loader.parseAsync(bytes.buffer, "")).userData.vrm;
  if (!(model instanceof VRM)) throw new Error("생성한 민트 보브 VRM을 불러오지 못했습니다.");
  return model;
}

it("생성 캐릭터의 모든 시작 자세에서 지원하는 관절과 손가락을 유지하고 첫 V3 문서를 저장·재생한다", async () => {
  const vrm = await mintBob();
  const recipe = createEmptyCharacterRecipe();
  const base = migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "character:mint", model: { assetId: "mint-bob", assetVersion: "2", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: ["pose"], partial: [], unsupported: [], sourceRevision: "test:spawn" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors,
  }));
  expect(vrm.humanoid.getNormalizedBoneNode("chest")).toBeNull();
  const idles = new Set<string>();
  for (let index = 0; index < NATURAL_IDLE_POSES.length; index++) {
    const spawn = buildStudioVrmSpawnPose(vrm, `mint-bob-${index}`);
    idles.add(spawn.id);
    expect(spawn.bones.leftUpperArm).toBeDefined();
    expect(spawn.fingerEdits.leftIndexProximal).toBeDefined();
    expect(spawn.fingerEdits).toEqual({ ...createRestingHand("left"), ...createRestingHand("right") });
    const names = [...Object.keys(spawn.bones), ...Object.keys(spawn.fingerEdits)];
    expect(names.filter(name => !isStudioHumanoidBoneName(name) || !vrm.humanoid.getNormalizedBoneNode(name))).toEqual([]);

    applyPoserVisualState(vrm, spawn);
    const pose = captureCharacterPoseRuntimeV3({ source: vrm, poseId: spawn.id, generationId: index, includeFingers: true });
    expect(pose.bones.leftUpperArm).toBeDefined();
    expect(pose.bones.leftIndexProximal).toBeDefined();
    expect(pose.bones.chest).toBeUndefined();
    applyCharacterPoseRuntimeV3(vrm, pose);
    const saved = parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3({ ...base, pose })));
    vrm.humanoid.resetNormalizedPose();
    applyCharacterPoseRuntimeV3(vrm, saved.pose);
    const restored = captureCharacterPoseRuntimeV3({ source: vrm, poseId: spawn.id, generationId: index, includeFingers: true });
    expect(restored.bones.leftUpperArm).toEqual(saved.pose.bones.leftUpperArm);
    expect(restored.bones.leftLittleProximal).toEqual(saved.pose.bones.leftLittleProximal);
    expect(restored.bones.rightThumbDistal).toEqual(saved.pose.bones.rightThumbDistal);
    expect(() => applyCharacterPoseRuntimeV3(vrm, { ...saved.pose, bones: { ...saved.pose.bones, chest: [0, 0, 0, 1] } }))
      .toThrow("chest: 현재 모델에 저장된 관절이 없어요");
  }
  expect(idles).toEqual(new Set(NATURAL_IDLE_POSES.map(pose => pose.id)));
});

it("저장 포즈의 수동 회전·벌림, 전신 동작에 지정한 기본 손과 소품 잡기는 생성용 손으로 대체하지 않는다", () => {
  const custom = { leftIndexProximal: { rotation: [0.1, -0.15, -0.34] as const } };
  expect(extractStudioVrmFingerRotations(custom, "selfie")).toEqual({ leftIndexProximal: custom.leftIndexProximal.rotation });
  expect(extractStudioVrmFingerRotations({}, "wave")).toEqual({
    ...createStudioVrmHandPose("left", "relaxed"), ...createStudioVrmHandPose("right", "open"),
  });
  expect(extractStudioVrmFingerRotations({}, "selfie")).toEqual({
    ...createStudioVrmHandPose("left", "peace"), ...createStudioVrmHandPose("right", "phoneGrip"),
  });
});

it("외부 모델의 선택 관절을 개별 판정해 있는 가슴을 유지하고 누락된 손가락만 생략한다", async () => {
  const vrm = await mintBob();
  const chest = new Bone();
  const readBone = vrm.humanoid.getNormalizedBoneNode.bind(vrm.humanoid);
  const visible = vi.spyOn(vrm.humanoid, "getNormalizedBoneNode").mockImplementation(name =>
    name === "chest" ? chest : name === "leftIndexProximal" ? null : readBone(name));
  try {
    const spawn = buildStudioVrmSpawnPose(vrm, "different-rig");
    expect(spawn.bones.chest?.rotation).toBeDefined();
    expect(spawn.fingerEdits.leftIndexProximal).toBeUndefined();
    expect(spawn.fingerEdits.rightIndexProximal).toBeDefined();
  } finally {
    visible.mockRestore();
  }
});
