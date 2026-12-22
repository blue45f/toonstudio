import { readFileSync } from "node:fs";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { Quaternion } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, describe, expect, it, vi } from "vitest";

import { POSER_FINGER_BONES } from "../studio-pose-presets";
import { createStudioVrmHandPose } from "./studio-vrm-hand-poses";
import { bakeStudioVrmRuntimePose } from "./studio-vrm-pose-bake";
import { applyFingerRotations, invalidateVrmFingerCurlPolarityCache } from "./studio-vrm-poser-utils";
import { applyStudioVrmRenderedFingers, readStudioVrmAuthoredFingers } from "./studio-vrm-rendered-fingers";

afterEach(() => vi.unstubAllGlobals());

async function loadModel(file: string): Promise<VRM> {
  vi.stubGlobal("self", globalThis);
  const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
  const gltf = await loader.parseAsync(Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}.vrm`)).buffer, "");
  const vrm: VRM = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  return vrm;
}

const shown = (vrm: VRM) => new Map(POSER_FINGER_BONES.flatMap((name) => {
  const node = vrm.humanoid.getNormalizedBoneNode(name);
  return node ? [[name, node.quaternion.clone()] as const] : [];
}));

/** 모습이 달라진 손가락. 부동소수점 오차(0.01° 미만)는 넘긴다. */
function moved(before: ReadonlyMap<string, Quaternion>, after: ReadonlyMap<string, Quaternion>): string[] {
  return [...before].filter(([name, rotation]) => rotation.angleTo(after.get(name)!) > 0.0002).map(([name]) => name);
}

describe("모델에서 읽은 손가락과 저작값", () => {
  // VRM 1.0과 0.x는 손가락 축이 다르다.
  it.each(["sample", "AliciaSolid"])("%s: 보이는 손을 저작값으로 읽어 다시 적용해도 엄지가 뒤집히지 않는다", async (file) => {
    const vrm = await loadModel(file);
    applyFingerRotations(vrm, { ...createStudioVrmHandPose("left", "pinch"), ...createStudioVrmHandPose("right", "holding") });
    const posed = shown(vrm);
    expect(posed.size).toBe(30);

    // 손가락 방향을 처음 재는 모델에서도 읽는 동안 자세가 바뀌지 않아야 한다.
    invalidateVrmFingerCurlPolarityCache(vrm);
    const authored = readStudioVrmAuthoredFingers(vrm);
    expect(moved(posed, shown(vrm))).toEqual([]);

    applyFingerRotations(vrm, createStudioVrmHandPose("left", "open"));
    expect(moved(posed, shown(vrm))).not.toEqual([]);
    applyFingerRotations(vrm, authored);
    expect(moved(posed, shown(vrm))).toEqual([]);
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
