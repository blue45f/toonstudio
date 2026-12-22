/**
 * 프리셋을 앱과 같은 길로 실제 캐릭터에 입혀, 팔다리가 놓인 방향을 화면 위치로 확인한다.
 * 라이브러리 캐릭터 대부분인 VRM 0.x는 관절이 -Z를 앞으로 여기므로 두 판을 모두 본다.
 */
import { readFileSync } from "node:fs";
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Quaternion, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { applyPoserVisualState, POSE_PRESETS, type PosePreset } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetTorso } from "./studio-vrm-preset-torso";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

const PRESETS: readonly PosePreset[] = [...POSE_PRESETS, ...NATURAL_IDLE_POSES, ...EXTRA_POSE_PRESETS];
const SIDES = ["left", "right"] as const;

async function loadCharacter(file: string): Promise<VRM> {
  const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
  loader.register(() => ({ name: "no-textures", loadTexture: async () => new Texture() }));
  const gltf = await loader.parseAsync(Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}`)).buffer, "");
  const vrm: VRM = gltf.userData.vrm;
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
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
  const wear = (preset: PosePreset) => {
    applyPoserVisualState(vrm, { bones: retargetStudioVrmPresetTorso(vrm, preset.bones), yOffset: preset.yOffset });
  };

  it("무릎은 골반이 보는 쪽으로만 접힌다", () => {
    const backward = PRESETS.flatMap((preset) => {
      wear(preset);
      const front = new Vector3(0, 0, vrmBonesFaceBack(vrm) ? -1 : 1).applyQuaternion(node("hips").getWorldQuaternion(new Quaternion()));
      return SIDES.flatMap((side) => {
        const knee = at(`${side}LowerLeg`);
        const thigh = knee.clone().sub(at(`${side}UpperLeg`)).normalize();
        const shin = at(`${side}Foot`).sub(knee).normalize();
        const fold = MathUtils.radToDeg(thigh.angleTo(shin));
        // 거의 곧은 다리는 접힌 쪽을 말할 수 없다. 허벅지에서 종아리를 뺀 방향으로 무릎이 튀어나온다.
        return fold > 5 && thigh.sub(shin).dot(front) <= 0 ? [`${preset.id} ${side} ${fold.toFixed(0)}°`] : [];
      });
    });
    expect(backward).toEqual([]);
  });
});
