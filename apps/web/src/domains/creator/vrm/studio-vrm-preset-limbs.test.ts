/**
 * 프리셋을 앱과 같은 길로 실제 캐릭터에 입혀, 팔다리가 놓인 방향을 화면 위치로 확인한다.
 * 라이브러리 캐릭터 대부분인 VRM 0.x는 관절이 -Z를 앞으로 여기므로 두 판을 모두 본다.
 */
import { readFileSync } from "node:fs";
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { Group, MathUtils, Matrix4, Quaternion, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { ADVANCED_WEBTOON_POSES } from "../scene-3d/studio-3d-advanced-poses-library";
import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "./studio-vrm-asset-runtime";
import { LIMB_BONE_ORDER, solveStudioVrmFacingFront } from "./studio-vrm-limb-aim";
import { applyPoserVisualState, POSE_PRESETS, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { convertWebtoonPresetToVrmPoseBones } from "./studio-vrm-webtoon-preset-adapter";
import { VRM_ACTION_SILHOUETTE_PRESETS } from "./vrm-action-silhouette-presets";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

const SIDES = ["left", "right"] as const;
const LIMB_END = { UpperArm: "LowerArm", LowerArm: "Hand", UpperLeg: "LowerLeg", LowerLeg: "Foot" } as const;

/** 고급 편집·메인 화면의 프리셋, 액션 실루엣, 웹툰 포즈를 모두 앱이 입히는 값으로 옮긴다. */
const posesFor = (vrm: VRM): readonly (readonly [id: string, bones: PoseBoneMap])[] => [
  ...[...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS, ...VRM_ACTION_SILHOUETTE_PRESETS]
    .map(({ id, bones }) => [id, retargetStudioVrmPresetPose(vrm, bones)] as const),
  ...ADVANCED_WEBTOON_POSES.map((preset) => [`웹툰 ${preset.id}`, convertWebtoonPresetToVrmPoseBones(preset, vrm)] as const),
];

async function loadCharacter(file: string): Promise<VRM> {
  const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
  loader.register(() => ({ name: "no-textures", loadTexture: async () => new Texture() }));
  const gltf = await loader.parseAsync(Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}`)).buffer, "");
  const vrm: VRM = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY] = vrm.scene.rotation.y;
  return vrm;
}

beforeAll(() => { vi.stubGlobal("self", globalThis); });
afterAll(() => { vi.unstubAllGlobals(); });

describe.each([["VRM 1.0", "sample.vrm"], ["VRM 0.x", "AliciaSolid.vrm"]])("%s 캐릭터에 입힌 프리셋", (_version, file) => {
  let vrm: VRM;
  beforeAll(async () => { vrm = await loadCharacter(file); });
  afterAll(() => { VRMUtils.deepDispose(vrm.scene); });

  const node = (bone: VRMHumanBoneName) => vrm.humanoid.getNormalizedBoneNode(bone)!;
  const at = (bone: VRMHumanBoneName) => node(bone).getWorldPosition(new Vector3());

  it("무릎은 골반이 보는 쪽으로만 접힌다", () => {
    const isForwardKneeBend = (thigh: Vector3, shin: Vector3, left: Vector3) =>
      new Vector3().crossVectors(thigh, shin).dot(left) > 0;

    // 수평 위로 들린 다리에서도 과신전(역방향 굽힘)은 거절하고 정방향 굽힘만 허용하는지 검증한다.
    const worldLeft = new Vector3(1, 0, 0);
    expect(isForwardKneeBend(new Vector3(0, -1, 0), new Vector3(0, -0.7, -0.7).normalize(), worldLeft)).toBe(true);
    expect(isForwardKneeBend(new Vector3(0, -1, 0), new Vector3(0, -0.7, 0.7).normalize(), worldLeft)).toBe(false);
    expect(isForwardKneeBend(new Vector3(0, 0.32, 0.94).normalize(), new Vector3(0, 0.06, 0.99).normalize(), worldLeft)).toBe(true);
    expect(isForwardKneeBend(new Vector3(0, 0.32, 0.94).normalize(), new Vector3(0, 0.55, 0.83).normalize(), worldLeft)).toBe(false);

    const backward = posesFor(vrm).flatMap(([id, bones]) => {
      applyPoserVisualState(vrm, { bones });
      const hipQ = node("hips").getWorldQuaternion(new Quaternion());
      const front = new Vector3(0, 0, vrmBonesFaceBack(vrm) ? -1 : 1).applyQuaternion(hipQ);
      const up = new Vector3(0, 1, 0).applyQuaternion(hipQ);
      const left = new Vector3().crossVectors(up, front).normalize();
      return SIDES.flatMap((side) => {
        const knee = at(`${side}LowerLeg`);
        const thigh = knee.clone().sub(at(`${side}UpperLeg`)).normalize();
        const shin = at(`${side}Foot`).sub(knee).normalize();
        const fold = MathUtils.radToDeg(thigh.angleTo(shin));
        // 거의 곧은 다리는 접힌 쪽을 말할 수 없다. thigh × shin이 골반의 왼쪽(+left)을 향해야 정방향 굽힘이다.
        // thigh - shin의 front 투영은 허벅지가 수평 위로 들린 정면 발차기에서 정방향 굽힘은 실패하고 과신전은 통과시킨다.
        return fold > 5 && !isForwardKneeBend(thigh, shin, left) ? [`${id} ${side} ${fold.toFixed(0)}°`] : [];
      });
    });
    expect(backward).toEqual([]);
  });

  it("팔다리는 적어 둔 방향 그대로 놓이고, 바깥쪽은 왼쪽·오른쪽 모두 몸 바깥이다", () => {
    const astray = posesFor(vrm).flatMap(([id, bones]) => {
      applyPoserVisualState(vrm, { bones });
      return LIMB_BONE_ORDER.flatMap((bone) => {
        const direction = bones[bone]?.direction;
        if (!direction || !("sideX" in direction)) return [];
        const [side, part] = bone.startsWith("left") ? ["left", bone.slice(4)] as const : ["right", bone.slice(5)] as const;
        // 앞(+Z)을 보고 선 캐릭터의 왼쪽은 화면의 +X다.
        const written = new Vector3(side === "left" ? direction.sideX : -direction.sideX, direction.y, direction.z ?? 0);
        const shown = at(`${side}${LIMB_END[part as keyof typeof LIMB_END]}`).sub(at(bone));
        const off = MathUtils.radToDeg(shown.angleTo(written));
        return off > 0.1 ? [`${id} ${bone} ${off.toFixed(0)}°`] : [];
      });
    });
    expect(astray).toEqual([]);
  });

  it("몸을 돌리거나 기울여 두어도 관절은 앞을 볼 때와 같고, 몸이 놓인 각도는 그대로다", () => {
    const joints = () => Object.keys(vrm.humanoid.normalizedHumanBones)
      .map((bone) => [bone, node(bone as VRMHumanBoneName).quaternion.clone()] as const);
    const front = vrm.scene.quaternion.clone();
    const different = posesFor(vrm).flatMap(([id, bones]) => {
      applyPoserVisualState(vrm, { bones });
      const facingFront = joints();
      vrm.scene.quaternion.copy(front).premultiply(new Quaternion().setFromAxisAngle(new Vector3(0.2, 1, -0.3).normalize(), 2.2));
      const turned = vrm.scene.quaternion.toArray();
      applyPoserVisualState(vrm, { bones });
      expect(vrm.scene.quaternion.toArray()).toEqual(turned);
      const moved = joints().filter(([, rotation], index) => rotation.angleTo(facingFront[index]![1]) > 0.001).map(([bone]) => bone);
      vrm.scene.quaternion.copy(front);
      return moved.length > 0 ? [`${id} ${moved.join(" ")}`] : [];
    });
    expect(different).toEqual([]);
  });
});

it("행렬을 직접 놓아 둔 캐릭터는 푸는 동안만 앞을 보고, 도중에 실패해도 제자리로 돌아온다", () => {
  const scene = new Group();
  scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY] = 0;
  scene.matrixAutoUpdate = false;
  const placed = new Matrix4().makeRotationY(2).setPosition(1, 2, 3);
  scene.matrix.copy(placed);

  const ahead = solveStudioVrmFacingFront(scene, () => new Vector3(0, 0, 1).transformDirection(scene.matrixWorld));
  expect(ahead.toArray()).toEqual([0, 0, 1]);
  expect(() => solveStudioVrmFacingFront(scene, () => { throw new Error("풀이 실패"); })).toThrow("풀이 실패");
  expect(scene.matrix.toArray()).toEqual(placed.toArray());
  expect(scene.matrixWorld.toArray()).toEqual(placed.toArray());
  expect(scene.matrixAutoUpdate).toBe(false);
});
