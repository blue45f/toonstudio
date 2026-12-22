import { readFileSync } from "node:fs";

import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { Quaternion, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NATURAL_IDLE_POSES, POSER_FINGER_BONES } from "../studio-pose-presets";
import { VrmBoneSmoother } from "./studio-vrm-bone-smoother";
import { STUDIO_VRM_HAND_POSE_TYPES, createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import {
  applyFingerRotations,
  applyPoserVisualState,
  invalidateVrmFingerCurlPolarityCache,
  stripFingerBones,
} from "./studio-vrm-poser-utils";
import { applyStudioVrmRenderedFingers, readStudioVrmAuthoredFingers } from "./studio-vrm-rendered-fingers";
import { createStudioVrmWebcamHandPreview } from "./studio-vrm-webcam-hand-preview";

afterEach(() => vi.unstubAllGlobals());

async function loadModel(file: string): Promise<VRM> {
  vi.stubGlobal("self", globalThis);
  const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}.vrm`)).buffer, "");
  const vrm: VRM = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  return vrm;
}

const shown = (vrm: VRM, bone: "getNormalizedBoneNode" | "getRawBoneNode" = "getNormalizedBoneNode") =>
  new Map(POSER_FINGER_BONES.flatMap((name) => {
    const node = vrm.humanoid[bone](name);
    return node ? [[name, node.quaternion.clone().normalize()] as const] : [];
  }));

/** 모습이 달라진 손가락. 부동소수점 오차(0.01° 미만)는 넘긴다. */
function moved(before: ReadonlyMap<string, Quaternion>, after: ReadonlyMap<string, Quaternion>): string[] {
  return [...before].filter(([name, rotation]) => rotation.angleTo(after.get(name)!) > 0.0002).map(([name]) => name);
}

/** 손 모양마다 엄지 세 마디가 뻗은 방향. 손가락 방향·엄지 쪽·손바닥 쪽을 축으로 삼아 모델끼리 견준다. */
function thumbsOf(vrm: VRM): Map<string, Vector3> {
  const at = (name: string) => vrm.humanoid.getNormalizedBoneNode(name as VRMHumanBoneName)!.getWorldPosition(new Vector3());
  const thumbs = new Map<string, Vector3>();
  for (const side of ["left", "right"] as const) for (const pose of STUDIO_VRM_HAND_POSE_TYPES) {
    applyFingerRotations(vrm, createStudioVrmHandPose(side, pose));
    const along = at(`${side}MiddleProximal`).sub(at(`${side}Hand`)).normalize();
    const across = at(`${side}IndexProximal`).sub(at(`${side}LittleProximal`));
    across.addScaledVector(along, -across.dot(along)).normalize();
    const palm = side === "left" ? along.clone().cross(across) : across.clone().cross(along);
    const distal = vrm.humanoid.getNormalizedBoneNode(`${side}ThumbDistal`)!;
    // 끝마디 다음에는 본이 없다. 쉴 때 앞 마디와 나란히 뻗는다고 보고 손끝을 잡는다.
    const joints = [at(`${side}ThumbMetacarpal`), at(`${side}ThumbProximal`), at(`${side}ThumbDistal`), distal.localToWorld(distal.position.clone())];
    joints.slice(1).forEach((to, index) => {
      const segment = to.clone().sub(joints[index]!).normalize();
      thumbs.set(`${side} ${pose} ${index}`, new Vector3(segment.dot(along), segment.dot(across), segment.dot(palm)));
    });
  }
  return thumbs;
}

describe("모델에서 읽은 손가락과 저작값", () => {
  // VRM 1.0과 0.x는 손가락 축이 다르다.
  it.each(["sample", "AliciaSolid"])("%s: 보이는 손을 저작값으로 읽어 다시 적용해도 엄지가 뒤집히지 않는다", async (file) => {
    const vrm = await loadModel(file);
    applyFingerRotations(vrm, { ...createStudioVrmHandPose("left", "pinch"), ...createStudioVrmHandPose("right", "holding") });
    const posed = shown(vrm);
    const drawn = shown(vrm, "getRawBoneNode");
    expect([posed.size, drawn.size]).toEqual([30, 30]);

    // 손가락 방향을 처음 재는 모델에서도 읽는 동안 자세가 바뀌지 않아야 한다.
    invalidateVrmFingerCurlPolarityCache(vrm);
    const authored = readStudioVrmAuthoredFingers(vrm);
    expect(moved(posed, shown(vrm))).toEqual([]);
    expect(moved(drawn, shown(vrm, "getRawBoneNode"))).toEqual([]);

    applyFingerRotations(vrm, createStudioVrmHandPose("left", "open"));
    expect(moved(posed, shown(vrm))).not.toEqual([]);
    applyFingerRotations(vrm, authored);
    expect(moved(posed, shown(vrm))).toEqual([]);
  }, 60_000);

  it.each(["sample", "AliciaSolid"])("%s: 엄지를 눕히는 각도는 두 손 모두 엄지를 손바닥 쪽으로 보낸다", async (file) => {
    const vrm = await loadModel(file);
    for (const side of ["left", "right"] as const) {
      const joint = (name: "ThumbMetacarpal" | "ThumbDistal") =>
        vrm.humanoid.getNormalizedBoneNode(`${side}${name}`)!.getWorldPosition(new Vector3());
      // 팔을 벌리고 선 자세에서 손바닥은 아래를 본다.
      const towardPalm = (angle: number) => {
        applyFingerRotations(vrm, { [`${side}ThumbMetacarpal`]: [angle, 0, 0] });
        return -joint("ThumbDistal").sub(joint("ThumbMetacarpal")).normalize().y;
      };
      expect(towardPalm(0.35) - towardPalm(0), side).toBeGreaterThan(0.05);
    }
  }, 60_000);

  // 세 모델은 쉬는 엄지가 손바닥 쪽으로 27° 내려가 있다. 아리시아는 끝마디까지 손가락 쪽으로 굽어 있다.
  it.each([
    ["AliciaSolid", 15],
    ["Jennifer", 8],
    ["Avatar_Orion", 8],
  ])("%s: 같은 손 모양이면 엄지가 루미의 엄지와 같은 쪽을 향한다", async (file, tolerance) => {
    const reference = thumbsOf(await loadModel("sample"));
    const thumbs = thumbsOf(await loadModel(file));
    const apart = [...thumbs].map(([name, thumb]) => ({ name, degrees: thumb.angleTo(reference.get(name)!) * 180 / Math.PI }));
    expect(apart).toHaveLength(STUDIO_VRM_HAND_POSE_TYPES.length * 6);
    expect(apart.filter(({ degrees }) => degrees > tolerance)).toEqual([]);
  }, 60_000);

  it("쉬는 엄지가 기준 자리와 비슷하면 그 손의 생김새대로 둔다", async () => {
    const vrm = await loadModel("Seed_san");
    const resting = shown(vrm);
    applyFingerRotations(vrm, Object.fromEntries(POSER_FINGER_BONES.map((name) => [name, [0, 0, 0]])));
    expect(moved(resting, shown(vrm))).toEqual([]);
  }, 60_000);

  it.each(["sample", "AliciaSolid"])("%s: 웹캠 미리보기의 손은 같은 값을 저장했을 때와 같은 모습이다", async (file) => {
    const vrm = await loadModel(file);
    const fingers = { ...createStudioVrmHandPose("left", "fist"), ...createStudioVrmHandPose("right", "pinch") };
    applyFingerRotations(vrm, fingers);
    const saved = shown(vrm);
    applyFingerRotations(vrm, { ...createStudioVrmHandPose("left", "open"), ...createStudioVrmHandPose("right", "open") });
    createStudioVrmWebcamHandPreview(vrm)(fingers, new VrmBoneSmoother(), 1);
    expect(moved(saved, shown(vrm))).toEqual([]);
  }, 60_000);

  it.each(["sample", "AliciaSolid"])("%s: 손 모양만 바꾸면 늘어뜨린 손목은 돌지 않는다", async (file) => {
    const vrm = await loadModel(file);
    const wrists = (hand: "open" | "fist") => {
      applyPoserVisualState(vrm, {
        bones: stripFingerBones(NATURAL_IDLE_POSES[0]!.bones),
        yOffset: 0,
        fingerEdits: { ...createStudioVrmHandPose("left", hand), ...createStudioVrmHandPose("right", hand) },
      });
      return (["leftHand", "rightHand"] as const).map((bone) =>
        vrm.humanoid.getNormalizedBoneNode(bone)!.getWorldQuaternion(new Quaternion()));
    };
    const open = wrists("open");
    expect(wrists("fist").map((wrist, i) => wrist.angleTo(open[i]!) < 0.01)).toEqual([true, true]);
  }, 60_000);

  it("모델에서 읽은 각도는 방향을 다시 곱하지 않고 그대로 돌려놓는다", async () => {
    const vrm = await loadModel("sample");
    applyFingerRotations(vrm, createStudioVrmHandPose("left", "pinch"));
    const posed = shown(vrm);
    const rendered = bakeStudioVrmRuntimePose(vrm, POSER_FINGER_BONES)!.bones;
    applyFingerRotations(vrm, createStudioVrmHandPose("left", "open"));
    applyStudioVrmRenderedFingers(vrm, rendered);
    expect(moved(posed, shown(vrm))).toEqual([]);

    // 읽은 각도를 저작값으로 착각하면 엄지가 벌어진다.
    applyFingerRotations(vrm, Object.fromEntries(Object.entries(rendered).map(([name, bone]) => [name, bone!.rotation!])));
    expect(moved(posed, shown(vrm)).some((name) => name.includes("Thumb"))).toBe(true);
  }, 60_000);
});
