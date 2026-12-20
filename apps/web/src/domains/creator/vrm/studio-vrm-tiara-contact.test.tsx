// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { VRMLoaderPlugin, VRMUtils, type VRM } from "@pixiv/three-vrm";
import { cleanup, render } from "@testing-library/react";
import { StrictMode } from "react";
import { DoubleSide, Matrix4, Mesh, MeshBasicMaterial, Raycaster, SkinnedMesh, Texture, Vector3, type BufferGeometry, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { afterEach, expect, it, vi } from "vitest";

import { StudioVrmAvatarForge } from "./StudioVrmAvatarForge";
import { applyAvatarForgeHairStyleRecipe, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { createStudioVrmAvatarForgeFaceController } from "./studio-vrm-avatar-forge-face-controller";
import { addAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { prepareStudioVrmPortraitSurface } from "./studio-vrm-portrait-surface";
import { fitStudioVrmTiara, prepareStudioVrmTiara } from "./studio-vrm-tiara-contact";

vi.mock("@react-three/fiber", () => ({ createPortal: () => null }));
vi.mock("./studio-vrm-avatar-forge-hair-object", async original => {
  const actual = await original<typeof import("./studio-vrm-avatar-forge-hair-object")>();
  return { ...actual, addAvatarForgeHairParts: vi.fn(actual.addAvatarForgeHairParts) };
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const bundledUrl = "/vrm/toonstudio-hero-v1/rofan-empress.vrm";
const data = Uint8Array.from(readFileSync(join(process.cwd(), "apps/web/public", bundledUrl)));
const contentHash = "sha256:" + createHash("sha256").update(data).digest("hex");

function load(loader: GLTFLoader) {
  loader.register(() => ({ name: "fixture-textures", loadTexture: async () => new Texture() }));
  return loader.parseAsync(data.buffer, "");
}

function part(root: Object3D, name: string) {
  const mesh = root.getObjectByName(name);
  if (!(mesh instanceof SkinnedMesh)) throw new Error(name + " 메시가 필요합니다.");
  return mesh;
}

// 띠 단면의 중심 21곳에서 머리 표면을 향해 수직으로 쏜다. 띠 반지름은 3.6mm다.
function clearance(band: SkinnedMesh, hair: BufferGeometry, head = new Matrix4()) {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const surface = new Mesh(hair, material);
  surface.matrixWorld.copy(head);
  const ray = new Raycaster(new Vector3(), new Vector3(0, -1, 0));
  const gaps: number[] = [];
  const position = band.geometry.attributes.position;
  try {
    for (let i = 0; i < 354; i++) {
      if (position.getY(i) > 1.6169) continue;
      const center = new Vector3(position.getX(i), 1.6204, position.getZ(i)).applyMatrix4(band.bindMatrix);
      ray.ray.origin.set(center.x, 2, center.z);
      const hit = ray.intersectObject(surface, false)[0];
      if (hit) gaps.push(center.y - hit.point.y);
    }
  } finally {
    material.dispose();
  }
  return Math.min(...gaps);
}

it("기본 머리에서 좌우로 밀리지 않고 두 부품이 함께 닿으며 원본이 아닌 장면을 건드리지 않는다", async () => {
  const { scene } = await load(new GLTFLoader());
  try {
    const main = part(scene, "TS_HeroGar_rofan-tiara_main");
    const accent = part(scene, "TS_HeroGar_rofan-tiara_accent");
    const hair = part(scene, "TS_HeroHair_rofan-empress").geometry;
    const original = main.geometry.attributes.position.array.slice();
    const gem = accent.geometry.attributes.position;
    const x = gem.getX(0);
    const before = clearance(main, hair);
    expect(before).toBeLessThan(-0.0036);
    prepareStudioVrmTiara(scene, { bundledUrl: "/uploads/rofan-empress.vrm" });
    prepareStudioVrmTiara(scene, { contentHash: "sha256:" + "0".repeat(64) });
    gem.setX(0, x + 0.001);
    prepareStudioVrmTiara(scene, { contentHash });
    expect(main.bindMatrix.equals(new Matrix4())).toBe(true);
    expect(accent.bindMatrix.equals(main.bindMatrix)).toBe(true);
    gem.setX(0, x);
    prepareStudioVrmPortraitSurface(scene, { contentHash });
    prepareStudioVrmPortraitSurface(scene, { contentHash });
    expect(main.bindMatrix.equals(new Matrix4().makeTranslation(0, 0.006, 0.005))).toBe(true);
    expect(accent.bindMatrix.equals(main.bindMatrix)).toBe(true);
    expect(Math.abs(clearance(main, hair))).toBeLessThan(0.0036);
    expect(main.geometry.attributes.position.array).toEqual(original);
  } finally {
    VRMUtils.deepDispose(scene);
  }
});

it("재마운트와 헤어 선택·염색·복귀 과정에서 매번 같은 띠와 장식이 한 덩어리로 움직인다", async () => {
  const gltf = await load(new GLTFLoader().register(parser => new VRMLoaderPlugin(parser)));
  const vrm = gltf.userData.vrm as VRM;
  const { scene } = vrm;
  try {
    VRMUtils.combineSkeletons(scene);
    prepareStudioVrmPortraitSurface(scene, { bundledUrl });
    vrm.update(0);
    scene.updateMatrixWorld(true);
    const main = part(scene, "TS_HeroGar_rofan-tiara_main");
    const accent = part(scene, "TS_HeroGar_rofan-tiara_accent");
    const original = main.bindMatrix.clone();
    const head = vrm.humanoid.getNormalizedBoneNode("head");
    if (!head) throw new Error("머리 본이 필요합니다.");
    const matrix = head.matrixWorld;
    const sibling = scene.clone(true);
    const controller = createStudioVrmAvatarForgeFaceController();
    const bob = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), "bob");
    const quiff = applyAvatarForgeHairStyleRecipe(bob, "quiff");
    const draw = (state: typeof bob, rigRevision = 0) => (
      <StrictMode>
        <StudioVrmAvatarForge vrm={vrm} state={state} rigRevision={rigRevision} faceController={controller} />
      </StrictMode>
    );
    function checkContact() {
      const result = vi.mocked(addAvatarForgeHairParts).mock.results.at(-1);
      const geometry = result?.type === "return" && result.value?.mesh.geometry;
      if (!geometry) throw new Error("생성 모발의 표면이 필요합니다.");
      expect(main.bindMatrix.equals(accent.bindMatrix)).toBe(true);
      expect(main.bindMatrix.determinant()).toBeCloseTo(1, 8);
      expect(Math.abs(clearance(main, geometry, matrix))).toBeLessThan(0.0036);
      return geometry;
    }
    const view = render(draw(bob));
    const adjusted = main.bindMatrix.clone();
    expect(adjusted.equals(original)).toBe(false);
    const bobHair = checkContact();
    view.rerender(draw({ ...bob, hair: { ...bob.hair, baseColor: "#193524" } }));
    expect(main.bindMatrix.equals(adjusted)).toBe(true);
    const copy = part(sibling, main.name);
    const restore = fitStudioVrmTiara(sibling, bobHair);
    expect(copy.bindMatrix.equals(adjusted)).toBe(true);
    restore?.();
    expect(copy.bindMatrix.equals(original)).toBe(true);
    expect(main.bindMatrix.equals(adjusted)).toBe(true);
    view.rerender(draw(quiff));
    checkContact();
    expect(main.bindMatrix.equals(adjusted)).toBe(false);
    const bun = applyAvatarForgeHairStyleRecipe(bob, "bun");
    view.rerender(draw({
      ...bun,
      hair: { ...bun.hair, volume: 1.45, length: 1.7, strandWidth: 1.45, fringe: 1.35, curl: 1, wave: 1, ahoge: 1, tailHeight: 1 },
    }));
    const center = new Vector3(0, 1.6204, -0.008).applyMatrix4(main.bindMatrix);
    expect(center.y).toBeGreaterThan(1.645);
    expect(center.y).toBeLessThan(1.69);
    expect(accent.bindMatrix.equals(main.bindMatrix)).toBe(true);
    view.rerender(draw(bob, 1));
    expect(main.bindMatrix.equals(adjusted)).toBe(true);
    view.rerender(draw(applyAvatarForgeHairStyleRecipe(bob, "none")));
    expect(main.bindMatrix.equals(original)).toBe(true);
    view.rerender(draw(quiff));
    view.unmount();
    expect(main.bindMatrix.equals(original)).toBe(true);
    expect(accent.bindMatrix.equals(original)).toBe(true);
  } finally {
    cleanup();
    VRMUtils.deepDispose(scene);
  }
});
