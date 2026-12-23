import { readFileSync } from "node:fs";

import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { Texture } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { vi } from "vitest";

import { STUDIO_VRM_BASE_ROTATION_Y_KEY } from "./studio-vrm-asset-runtime";
import { lowestStudioVrmBodyHeight, sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";

import type { VRMHumanBoneName } from "@pixiv/three-vrm";

/** 앱처럼 정면을 보게 맞춘 번들 캐릭터. 그림은 읽지 않는다. */
export async function loadBundledCharacter(file: string): Promise<VRM> {
  if (typeof self === "undefined") vi.stubGlobal("self", globalThis);
  const loader = new GLTFLoader().register((parser) => new VRMLoaderPlugin(parser));
  loader.register(() => ({ name: "no-textures", loadTexture: async () => new Texture() }));
  const gltf = await loader.parseAsync(Uint8Array.from(readFileSync(`apps/web/public/vrm/${file}`)).buffer, "");
  const vrm: unknown = gltf.userData.vrm;
  if (!(vrm instanceof VRM)) throw new Error("시험용 캐릭터를 읽지 못했습니다.");
  if (vrm.meta.metaVersion === "0") VRMUtils.rotateVRM0(vrm);
  vrm.scene.userData[STUDIO_VRM_BASE_ROTATION_Y_KEY] = vrm.scene.rotation.y;
  return vrm;
}

/** 화면에 그려진 몸(또는 한 부위)에서 가장 낮은 점의 높이(m). 다른 뼈를 따라 도는 보조 뼈는 다음 프레임에 자리를 잡는다. */
export function lowestShownHeight(vrm: VRM, only?: VRMHumanBoneName): number {
  vrm.scene.updateMatrixWorld(true);
  vrm.update(0);
  vrm.scene.updateMatrixWorld(true);
  const lowest = lowestStudioVrmBodyHeight(sampleStudioVrmBodySurface(vrm), only);
  if (lowest === null) throw new Error("바닥에 닿을 몸이 없는 캐릭터입니다.");
  return lowest;
}
