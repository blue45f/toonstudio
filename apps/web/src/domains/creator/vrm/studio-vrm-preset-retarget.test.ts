import { readFileSync } from "node:fs";
import { join } from "node:path";
import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";
import { vrmPoserHostFixture } from "../character-platform/runtime/__fixtures__/vrm-poser-host.test-fixture";
import { applyMirroredHostPreset } from "../character-platform/sculpt-workspace/character-pose-mirror";
import { ADVANCED_WEBTOON_POSES } from "../scene-3d/studio-3d-advanced-poses-library";
import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { STUDIO_HUMANOID_BONE_NAMES } from "./humanoid-bones";
import { createStudioVrmPoseApplyPlan } from "./studio-vrm-pose-apply";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { buildStudioVrmSpawnPose } from "./studio-vrm-poser-helpers";
import { applyPoserVisualState, POSE_PRESETS, stripFingerBones, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { convertWebtoonPresetToVrmPoseBones } from "./studio-vrm-webtoon-preset-adapter";
import { applyVrmActionSilhouettePreset, VRM_ACTION_SILHOUETTE_PRESETS } from "./vrm-action-silhouette-presets";

beforeAll(() => { vi.stubGlobal("self", globalThis); });
afterAll(() => { vi.unstubAllGlobals(); });

it.each(["sample.vrm", "Sendagaya_Shino.vrm"])("%s의 인사와 낙담이 캐릭터 정면으로 숙여지고 편집 좌표로 복원된다", async (filename) => {
  const loader = new GLTFLoader();
  loader.register(() => ({ name: "pose-fixture-textures", loadTexture: async () => new THREE.Texture() }));
  loader.register((parser) => new VRMLoaderPlugin(parser));
  const bytes = readFileSync(join(process.cwd(), "apps/web/public/vrm", filename));
  const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
  const vrm: VRM = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  const hips = vrm.humanoid.getRawBoneNode("hips");
  const head = vrm.humanoid.getRawBoneNode("head");
  if (!head || !hips) throw new Error("골반과 머리 관절이 필요합니다");
  const baseYaw = vrm.scene.rotation.y;
  for (const turntable of [0, Math.PI / 3]) {
    vrm.scene.rotation.y = baseYaw + turntable;
    const forward = new THREE.Vector3(0, 0, vrm.meta.metaVersion === "0" ? -1 : 1).applyQuaternion(vrm.scene.quaternion);
    const readPitch = () => {
      const trunk = head.getWorldPosition(new THREE.Vector3()).sub(hips.getWorldPosition(new THREE.Vector3()));
      return THREE.MathUtils.radToDeg(Math.atan2(trunk.dot(forward), trunk.y));
    };
    for (const [id, minPitch] of [["bow", 35], ["despair", 7]] as const) {
      const preset = POSE_PRESETS.find((item) => item.id === id);
      if (!preset) throw new Error(`${id} 프리셋이 없습니다`);
      const plan = createStudioVrmPoseApplyPlan({
        currentBones: { upperChest: { rotation: [0, 0.15, 0] } }, currentFingerEdits: {},
        incomingBones: stripFingerBones(preset.bones), lockedBones: ["upperChest"],
        isBoneAvailable: (bone) => Boolean(vrm.humanoid.getNormalizedBoneNode(bone)),
      });
      const controls = retargetStudioVrmPresetPose(vrm, plan.bones, plan.appliedBodyBones);
      expect(controls.upperChest).toEqual({ rotation: [0, 0.15, 0] });
      applyPoserVisualState(vrm, { bones: controls, yOffset: preset.yOffset });
      const pitch = readPitch();
      expect(pitch).toBeGreaterThan(minPitch);
      const baked = bakeStudioVrmRuntimePose(vrm, ["hips", "spine", "chest", "upperChest", "neck", "head"]);
      if (!baked) throw new Error("편집 좌표를 기록하지 못했습니다");
      applyPoserVisualState(vrm, { bones: {} });
      applyPoserVisualState(vrm, baked);
      expect(readPitch()).toBeCloseTo(pitch, 5);
    }
  }
  VRMUtils.deepDispose(vrm.scene);
});

/** 같은 뼈대를 두 규격으로 세워, 입힌 뒤 화면에서 관절마다 돈 각도를 견준다. */
it.each<readonly [name: string, wear: readonly ((vrm: VRM) => void)[]]>([
  ["고급 편집 프리셋", [...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS].map((preset) => (vrm: VRM) => {
    applyPoserVisualState(vrm, { bones: retargetStudioVrmPresetPose(vrm, preset.bones) });
  })],
  ["웹툰 포즈", ADVANCED_WEBTOON_POSES.map((preset) => (vrm: VRM) => {
    applyPoserVisualState(vrm, { bones: convertWebtoonPresetToVrmPoseBones(preset, vrm) });
  })],
  ["액션 실루엣", VRM_ACTION_SILHOUETTE_PRESETS.map((preset) => (vrm: VRM) => { applyVrmActionSilhouettePreset(vrm, preset.id); })],
  ["새 캐릭터의 첫 포즈", NATURAL_IDLE_POSES.map((_preset, index) => (vrm: VRM) => {
    applyPoserVisualState(vrm, { bones: buildStudioVrmSpawnPose(vrm, `mint-bob-${index}`).bones });
  })],
  ["좌우 반전 카드", EXTRA_POSE_PRESETS.map((preset) => (vrm: VRM) => {
    const host = vrmPoserHostFixture({
      vrm, setCustomBones: (bones: PoseBoneMap) => { applyPoserVisualState(vrm, { bones }); },
      setActivePoseId: () => undefined, setCustomYOffset: () => undefined, setPoseTranslations: () => undefined,
    });
    expect(applyMirroredHostPreset(host, preset.id, {})).toBeNull();
  })],
])("%s는 VRM 0.x 캐릭터에도 VRM 1.0과 같은 자세를 입힌다", (_name, poses) => {
  const [now, old] = [createAuthoringPoseVrm("1"), createAuthoringPoseVrm("0")];
  const shown = (vrm: VRM) => {
    vrm.scene.updateMatrixWorld(true);
    return STUDIO_HUMANOID_BONE_NAMES.flatMap((bone) => vrm.humanoid.getNormalizedBoneNode(bone)?.getWorldQuaternion(new THREE.Quaternion()) ?? []);
  };
  const [nowRest, oldRest] = [shown(now), shown(old)].map((rest) => rest.map((turn) => turn.invert()));
  const different = poses.flatMap((wear, index) => {
    wear(now);
    wear(old);
    const after = shown(old);
    const worst = Math.max(...shown(now).map((turn, i) => turn.multiply(nowRest[i]).angleTo(after[i].multiply(oldRest[i]))));
    return worst > 0.001 ? [`${index}번 ${THREE.MathUtils.radToDeg(worst).toFixed(1)}°`] : [];
  });
  expect(poses.length).toBeGreaterThan(0);
  expect(different).toEqual([]);
});

it("회전으로 적은 몸 관절만 옮기고, 방향으로 적은 팔다리와 손가락·잠긴 관절은 그대로 둔다", () => {
  const bones: PoseBoneMap = {
    leftShoulder: { rotation: [0.1, 0.2, 0.3] }, leftHand: { rotation: [0.1, 0.2, 0.3] }, leftToes: { rotation: [0.1, 0.2, 0.3] },
    leftUpperArm: { direction: { sideX: 0.4, y: -0.9 } }, leftIndexProximal: { rotation: [0.1, 0.2, 0.3] },
    head: { rotation: [0.1, 0.2, 0.3] },
  };
  const turned = { rotation: [-0.1, 0.2, -0.3] };
  expect(retargetStudioVrmPresetPose(createAuthoringPoseVrm("0"), bones, ["leftShoulder", "leftHand", "leftToes", "leftUpperArm", "leftIndexProximal"]))
    .toEqual({ ...bones, leftShoulder: turned, leftHand: turned, leftToes: turned });
  expect(retargetStudioVrmPresetPose(createAuthoringPoseVrm("1"), bones)).toBe(bones);
  expect(retargetStudioVrmPresetPose(null, bones)).toBe(bones);
});
