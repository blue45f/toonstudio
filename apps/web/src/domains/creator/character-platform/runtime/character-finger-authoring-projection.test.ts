import fs from "node:fs";

import { VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { Quaternion } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createStudioVrmFingerCurlPose, createStudioVrmFingerSpreadPose, createStudioVrmHandPose, mergeStudioVrmFingerCurl,
  readStudioVrmFingerSpreadDegrees,
} from "../../vrm/studio-vrm-hand-poses";
import { applyFingerRotations } from "../../vrm/studio-vrm-poser-utils";
import { captureCharacterPoseRuntimeV3 } from "../pose-document/character-pose-runtime-adapter";
import { createAuthoringPoseVrm } from "./__fixtures__/character-authoring-vrm";
import { planCharacterPoseAuthoringInput } from "./character-pose-authoring-input";
import { projectCharacterFingerAuthoringEdits, projectCharacterHostFingerBones } from "./character-finger-authoring-projection";

import type { VRM } from "@pixiv/three-vrm";

const capture = (source: VRM) => captureCharacterPoseRuntimeV3({ source, poseId: "finger:test", generationId: 0, includeFingers: true });
afterEach(() => vi.unstubAllGlobals());

it.each(["left", "right"] as const)("%s 손에 없는 마디를 지워도 검지의 실제 굽힘이 바뀌지 않는다", side => {
  const source = createAuthoringPoseVrm();
  const name = `${side}IndexProximal` as const;
  const held: [number, number, number] = [0, 0.16, side === "left" ? 0.07 : -0.07];
  const missing = `${side}LittleIntermediate` as const;
  expect(source.humanoid.getNormalizedBoneNode(missing)).toBeFalsy();
  applyFingerRotations(source, { [name]: held, [missing]: [0, 0, -8 * held[2]] });
  const before = capture(source).bones[name];
  applyFingerRotations(source, { [name]: held });
  expect(capture(source).bones[name]).toEqual(before);
});

function checkFingerArticulation(source: VRM) {
  const before = capture(source);
  const contact = planCharacterPoseAuthoringInput({
    source, previous: before, kind: "manual", handPreset: "okSign", bones: {}, fingers: createStudioVrmHandPose("right", "okSign"),
  });
  const authored = projectCharacterFingerAuthoringEdits(source, contact, {});
  const curl = planCharacterPoseAuthoringInput({
    source, previous: contact, kind: "manual", bones: {},
    fingers: mergeStudioVrmFingerCurl(authored, createStudioVrmFingerCurlPose("right", 29, "middle")),
  });
  // 손가락 한 개를 고칠 때 먼저 맞춘 엄지·검지의 접촉과 반대 손 자세는 유지된다.
  for (const [name, rotation] of Object.entries(contact.bones)) {
    if (!name.startsWith("rightMiddle")) expect(curl.bones[name], name).toEqual(rotation);
  }
  const current = projectCharacterFingerAuthoringEdits(source, curl, {});
  expect(current.rightMiddleProximal?.[1]).toBeCloseTo(authored.rightMiddleProximal?.[1] ?? 0, 6);
  expect(Math.abs(current.rightMiddleProximal?.[2] ?? 0)).toBeCloseTo(29 * Math.PI / 180, 6);
  for (const finger of ["thumb", "index"] as const) {
    const bone = finger === "thumb" ? "rightThumbMetacarpal" : "rightIndexProximal";
    const spread = planCharacterPoseAuthoringInput({
      source, previous: curl, kind: "manual", bones: {}, fingerSpreadBase: current,
      fingers: createStudioVrmFingerSpreadPose(current, "right", finger, 7),
    });
    // 엄지가 쉬는 자리는 모델마다 다르다. 모델 축의 각도는 셋이 함께 움직이므로, 벌림만 바뀌었는지는 저작값으로 견준다.
    const adjusted = projectCharacterFingerAuthoringEdits(source, spread, {});
    expect(adjusted[bone]?.[0]).toBeCloseTo(current[bone]?.[0] ?? 0, 6);
    expect(adjusted[bone]?.[2]).toBeCloseTo(current[bone]?.[2] ?? 0, 6);
    expect(readStudioVrmFingerSpreadDegrees(adjusted, "right", finger)).toBe(7);
  }
  expect(capture(source)).toEqual(before);
}

describe("V3 손가락과 호환 저장값의 축 변환", () => {
  it("손가락이 없는 이전 V3는 기존 저작값을 그대로 보존한다", () => {
    const source = createAuthoringPoseVrm();
    const fallback = { leftIndexProximal: [0, 0, -0.2] as const };
    expect(projectCharacterFingerAuthoringEdits(source, { ...capture(source), bones: {} }, fallback)).toBe(fallback);
  });
  it("기본 8개 모델의 손 축과 엄지 내전을 이중 보정 없이 왕복한다", async () => {
    vi.stubGlobal("self", globalThis);
    for (const file of ["sample", "Sendagaya_Shino", "Sendagaya_Shibu", "Sakurada_Fumiriya", "Darkness_Shibu", "Jimmy", "AliciaSolid", "Jennifer"]) {
      const bytes = fs.readFileSync(`apps/web/public/vrm/${file}.vrm`);
      const loader = new GLTFLoader(); loader.register((parser) => new VRMLoaderPlugin(parser));
      const gltf = await loader.parseAsync(Uint8Array.from(bytes).buffer, "");
      const source: VRM = gltf.userData.vrm;
      if (source.meta.metaVersion === "0") VRMUtils.rotateVRM0(source);
      applyFingerRotations(source, { ...createStudioVrmHandPose("left", "fist"), ...createStudioVrmHandPose("right", "fist") });
      const pose = capture(source);
      const projected = projectCharacterFingerAuthoringEdits(source, pose, {});
      expect(capture(source)).toEqual(pose);
      applyFingerRotations(source, projected);
      const restored = capture(source);
      // 이전부터 로드하던 모델 중 VRM 1.0과 0.x에서 벌림·굽힘·접촉을 함께 확인한다.
      if (file === "sample" || file === "AliciaSolid") checkFingerArticulation(source);
      for (const name of Object.keys(projected)) {
        const before = pose.bones[name]; const after = restored.bones[name];
        if (!before || !after) throw new Error(`${file}/${name}: 손가락 회전 누락`);
        expect(new Quaternion(...before).angleTo(new Quaternion(...after)), `${file}/${name}`).toBeLessThan(1e-6);
      }
      // 주먹을 편 뒤 저장한 손을 같은 모델로 불러오면 엄지의 모델별 기준 축도 원래대로 돌아온다.
      const neutral = projectCharacterHostFingerBones(source, {}, { manualHands: ["left", "right"] });
      const clear = projectCharacterFingerAuthoringEdits(source, { ...pose, bones: neutral }, projected);
      applyFingerRotations(source, clear);
      const resetPose = capture(source);
      expect(Object.keys(neutral).length).toBeGreaterThan(0);
      for (const [name, rotation] of Object.entries(neutral)) {
        expect(rotation).toEqual([0, 0, 0, 1]);
        expect(new Quaternion(...resetPose.bones[name]).angleTo(new Quaternion()), `${file}/${name} 초기화`).toBeLessThan(1e-6);
      }
    }
  }, 180_000);
});
