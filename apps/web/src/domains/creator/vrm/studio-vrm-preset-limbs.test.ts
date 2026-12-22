/**
 * 프리셋을 앱과 같은 길로 실제 캐릭터에 입혀, 팔다리가 놓인 방향을 화면 위치로 확인한다.
 * 라이브러리 캐릭터 대부분인 VRM 0.x는 관절이 -Z를 앞으로 여기므로 두 판을 모두 본다.
 */
import { readFileSync } from "node:fs";
import { VRMLoaderPlugin, VRMUtils, type VRM, type VRMHumanBoneName } from "@pixiv/three-vrm";
import { MathUtils, Quaternion, Texture, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { ADVANCED_WEBTOON_POSES } from "../scene-3d/studio-3d-advanced-poses-library";
import { EXTRA_POSE_PRESETS, NATURAL_IDLE_POSES } from "../studio-pose-presets";
import { applyPoserVisualState, POSE_PRESETS, type PoseBoneMap } from "./studio-vrm-poser-utils";
import { retargetStudioVrmPresetPose } from "./studio-vrm-preset-retarget";
import { convertWebtoonPresetToVrmPoseBones } from "./studio-vrm-webtoon-preset-adapter";
import { VRM_ACTION_SILHOUETTE_PRESETS } from "./vrm-action-silhouette-presets";
import { vrmBonesFaceBack } from "./vrm-forward-axis-normalizer";

const SIDES = ["left", "right"] as const;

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
    const backward = posesFor(vrm).flatMap(([id, bones]) => {
      applyPoserVisualState(vrm, { bones });
      const front = new Vector3(0, 0, vrmBonesFaceBack(vrm) ? -1 : 1).applyQuaternion(node("hips").getWorldQuaternion(new Quaternion()));
      return SIDES.flatMap((side) => {
        const knee = at(`${side}LowerLeg`);
        const thigh = knee.clone().sub(at(`${side}UpperLeg`)).normalize();
        const shin = at(`${side}Foot`).sub(knee).normalize();
        const fold = MathUtils.radToDeg(thigh.angleTo(shin));
        // 거의 곧은 다리는 접힌 쪽을 말할 수 없다. 허벅지에서 종아리를 뺀 방향으로 무릎이 튀어나온다.
        return fold > 5 && thigh.sub(shin).dot(front) <= 0 ? [`${id} ${side} ${fold.toFixed(0)}°`] : [];
      });
    });
    expect(backward).toEqual([]);
  });
});
