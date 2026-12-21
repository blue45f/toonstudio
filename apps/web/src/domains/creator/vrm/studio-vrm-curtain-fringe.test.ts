import { readFileSync } from "node:fs";

import { VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, Ray, Texture, Vector3, type Object3D } from "three";
import { MeshBVH } from "three-mesh-bvh";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";

import { HAIR_COMBINATIONS, hairCombinationPlan } from "../character-platform/sculpt-workspace/character-hair-combinations";

import { mergeStudioVrmAuthoredHairGeometry } from "./studio-vrm-authored-hair-geometry";
import { applyAvatarForgeHairStyleRecipe, buildAvatarForgeHairParts, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { fitStudioVrmCurtainFringe } from "./studio-vrm-curtain-fringe";
import { prepareStudioVrmExpressionContours } from "./studio-vrm-expression-contours";
import type { StudioVrmHeadFit } from "./studio-vrm-head-fit";
import { measureStudioVrmHeadFit } from "./studio-vrm-head-measure";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";

afterEach(() => { vi.unstubAllGlobals(); });

function waveParts(fringe?: number) {
  const entry = HAIR_COMBINATIONS.find(cut => cut.id === "wave");
  if (!entry) throw new Error("작업실 커튼 웨이브 커트가 필요합니다.");
  const hair = hairCombinationPlan(entry).preview;
  return buildAvatarForgeHairParts(fringe === undefined ? hair : { ...hair, fringe }, expandAvatarForgeHairPartsForRender);
}

/** 얼굴 표면과 눈매를 헤어와 같은 정규화 머리 본 좌표로 옮긴다. */
function surface(scene: Object3D, head: Object3D, name: string) {
  const mesh = scene.getObjectByName(name);
  if (!(mesh instanceof Mesh)) throw new Error(name + " 메시가 필요합니다.");
  const local = head.matrixWorld.clone().invert().multiply(mesh.matrixWorld);
  const vertices = new BufferAttribute(new Float32Array(mesh.geometry.getAttribute("position").count * 3), 3);
  const point = new Vector3();
  for (let i = 0; i < vertices.count; i++) {
    mesh.getVertexPosition(i, point).applyMatrix4(local);
    vertices.setXYZ(i, point.x, point.y, point.z);
  }
  return new BufferGeometry().setAttribute("position", vertices).setIndex(mesh.geometry.index?.clone() ?? null);
}

it.each(["chibi-mascot", "academy-female-blazer"])("%s 커튼 웨이브는 정면과 양쪽 사선에서 눈동자와 속눈썹을 덮지 않는다", async id => {
  vi.stubGlobal("self", globalThis);
  const bundledUrl = "/vrm/toonstudio-hero-v1/" + id + ".vrm";
  const loader = new GLTFLoader()
    .register(() => ({ name: "눈매 표면 실측", loadTexture: async () => new Texture() }))
    .register(parser => new VRMLoaderPlugin(parser));
  const bytes = Uint8Array.from(readFileSync("apps/web/public" + bundledUrl));
  const { scene, userData } = await loader.parseAsync(bytes.buffer, "");
  const surfaces: BufferGeometry[] = [];
  try {
    const vrm = userData.vrm;
    if (!(vrm instanceof VRM)) throw new Error("VRM을 읽지 못했습니다.");
    VRMUtils.combineSkeletons(scene);
    prepareStudioVrmPortraitSurface(scene, { bundledUrl });
    prepareStudioVrmExpressionContours(vrm);
    scene.updateMatrixWorld(true);
    const head = vrm.humanoid.getNormalizedBoneNode("head");
    if (!head) throw new Error("머리 본이 필요합니다.");
    const { fit } = measureStudioVrmHeadFit(vrm, head);
    const hair = mergeStudioVrmAuthoredHairGeometry(fitAvatarForgeHairParts(waveParts(), fit), {
      minScalpMargin: 0.004, crownCompression: 0.24, crownLatitudeMin: 0.36, earArchRelief: 0.25,
    });
    if (!hair) throw new Error("커튼 웨이브 메시가 필요합니다.");
    surfaces.push(hair);
    const skin = surface(scene, head, "TS_Head");
    surfaces.push(skin);
    const locks = new MeshBVH(hair);
    const face = new MeshBVH(skin);
    for (const name of ["TS_Eye_L", "TS_Eye_R", "TS_Lashes", "TS_Brow_L", "TS_Brow_R"]) {
      const feature = surface(scene, head, name);
      surfaces.push(feature);
      const points = feature.getAttribute("position");
      for (const yaw of [-Math.PI / 5, 0, Math.PI / 5]) {
        const ray = new Ray(new Vector3(), new Vector3(Math.sin(yaw), 0, Math.cos(yaw)));
        let visible = 0, blocked = 0;
        for (let i = 0; i < points.count; i++) {
          ray.origin.fromBufferAttribute(points, i);
          // 눈 구체의 뒷면이나 피부 아래에 묻힌 부분은 화면에서 원래 보이지 않는다.
          if (face.raycastFirst(ray, DoubleSide, 1e-6)) continue;
          visible++;
          if (locks.raycastFirst(ray, DoubleSide)) blocked++;
        }
        expect(visible, name).toBeGreaterThan(50);
        if (name.startsWith("TS_Brow")) expect(blocked / visible, name).toBeLessThan(0.8);
        else expect(blocked, name + " " + yaw).toBe(0);
      }
    }
  } finally {
    for (const geometry of surfaces) geometry.dispose();
    VRMUtils.deepDispose(scene);
  }
});

it("루미·시온의 원래 커튼 모양과 다른 커트, 눈 위치 대체값은 유지한다", () => {
  const wave = waveParts();
  const lumi: StudioVrmHeadFit = {
    source: "mesh", center: [0, 0.08566, -0.00309], eyeCenter: [0, 0.06264, 0.02144],
    radiusX: 0.10246, radiusY: 0.1358, radiusZ: 0.11854, faceFront: 0.10238, frontSign: 1,
  };
  const shion: StudioVrmHeadFit = {
    source: "mesh", center: [0, 0.08539, 0.00199], eyeCenter: [0, 0.06215, -0.02836],
    radiusX: 0.10481, radiusY: 0.13849, radiusZ: 0.12093, faceFront: 0.10454, frontSign: -1,
  };
  expect(fitStudioVrmCurtainFringe(wave, lumi)).toBe(wave);
  expect(fitStudioVrmCurtainFringe(wave, shion)).toBe(wave);
  const near: StudioVrmHeadFit = { ...shion, eyeCenter: [0, 0.06215, -0.08] };
  expect(fitStudioVrmCurtainFringe(wave, { ...near, source: "eyes" })).toBe(wave);
  const bob = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), "bob");
  const parts = buildAvatarForgeHairParts(bob, expandAvatarForgeHairPartsForRender);
  expect(fitStudioVrmCurtainFringe(parts, near)).toBe(parts);
  const adjusted = fitStudioVrmCurtainFringe(wave, near);
  expect(adjusted.map(part => part.id)).toEqual(wave.map(part => part.id));
  expect(adjusted).not.toEqual(wave);
  wave.forEach((part, i) => {
    if (part.role !== "bang") expect(adjusted[i]).toBe(part);
  });
});

it("눈썹 보정 후에도 앞머리 길이 조절과 좌우 대칭을 유지한다", () => {
  const head: StudioVrmHeadFit = {
    source: "mesh", center: [0, 0.11, -0.006], eyeCenter: [0, 0.0813, 0.1056],
    radiusX: 0.179, radiusY: 0.188, radiusZ: 0.19, faceFront: 0.1476, frontSign: 1,
  };
  let previous = Infinity;
  for (const fringe of [0.54, 0.76, 1.1]) {
    const locks = fitAvatarForgeHairParts(waveParts(fringe), head);
    const tip = (side: string) => locks.find(({ part }) => part.id === "bang-curtain-" + side)?.spine?.points.at(-1);
    const left = tip("left"), right = tip("right");
    if (!left || !right) throw new Error("좌우 앞머리 끝이 필요합니다.");
    expect(left.x).toBeCloseTo(-right.x, 6);
    expect(left.y).toBeCloseTo(right.y, 6);
    expect(left.y).toBeLessThan(previous);
    previous = left.y;
  }
});
