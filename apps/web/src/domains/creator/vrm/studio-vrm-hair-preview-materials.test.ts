import * as THREE from "three";
import { describe, expect, it, vi } from "vitest";

import { createAuthoringPoseVrm } from "../character-platform/runtime/__fixtures__/character-authoring-vrm";

import {
  applyStudioVrmMtoonControlsToVrm,
  createStudioVrmHairMToonMaterials,
  createStudioVrmHairPreviewMaterials,
  DEFAULT_STUDIO_VRM_MTOON_PROFILE,
  type StudioVrmHairMaterialBundle,
} from "./studio-vrm-custom-part-material";
import {
  createStudioVrmHairAngelRingMatcapTexture,
  createStudioVrmHairStrandAlbedoTexture,
  createStudioVrmHairStrandNormalTexture,
} from "./studio-vrm-hair-strand-textures";
import { DEFAULT_STUDIO_VRM_MTOON_CONTROLS, resetStudioVrmMtoonControls } from "./studio-vrm-mtoon-controls";
import { applyVrmMaterialFx, DEFAULT_VRM_MATERIAL_FX } from "./studio-vrm-poser-utils";


const hair = { baseColor: "#452437", shadowColor: "#1a1321", tipColor: "#cc5566", shine: 0.02 };
const dyed = { baseColor: "#364153", shadowColor: "#263142", tipColor: "#7788a3", shine: 0.87 };

function pixels(texture: THREE.Texture) {
  if (!(texture instanceof THREE.DataTexture)) throw new Error("헤어의 픽셀 데이터가 없습니다.");
  return texture.image.data as Uint8Array;
}

function expectMatchingPaint(bundle: StudioVrmHairMaterialBundle, value: typeof hair) {
  const fresh = createStudioVrmHairMToonMaterials(value);
  try {
    expect(bundle.main.matcapFactor.equals(fresh.main.matcapFactor)).toBe(true);
    expect(bundle.main.parametricRimColorFactor.equals(fresh.main.parametricRimColorFactor)).toBe(true);
    expect(bundle.main.parametricRimLiftFactor).toBe(fresh.main.parametricRimLiftFactor);
    for (const key of ["main", "outline"] as const) {
      expect(bundle[key].shadeColorFactor.equals(fresh[key].shadeColorFactor)).toBe(true);
      expect(bundle[key].outlineColorFactor.equals(fresh[key].outlineColorFactor)).toBe(true);
    }
    for (const [i, map] of bundle.ownedTextures.entries()) {
      const target = fresh.ownedTextures[i];
      expect(map === target).toBe(false);
      expect(map.colorSpace).toBe(target.colorSpace);
      const actual = pixels(map), expected = pixels(target);
      expect(actual === expected).toBe(false);
      expect(actual.length).toBe(expected.length);
      expect(actual.every((byte, index) => byte === expected[index])).toBe(true);
    }
  } finally {
    fresh.main.dispose();
    fresh.outline.dispose();
    for (const map of fresh.ownedTextures) map.dispose();
  }
}

describe("헤어 미리보기 재질 수명", () => {
  it("윤기의 단계가 달라진 맵만 교체하고 이전 복제본과 다른 인물의 맵을 덮지 않는다", () => {
    const preview = createStudioVrmHairPreviewMaterials(createAuthoringPoseVrm(), DEFAULT_STUDIO_VRM_MTOON_PROFILE);
    const other = createStudioVrmHairPreviewMaterials(createAuthoringPoseVrm(), DEFAULT_STUDIO_VRM_MTOON_PROFILE);
    const start = preview.update(hair);
    const isolated = other.update(hair);
    const clone = start.main.clone();
    const [ring, albedo, normal] = start.ownedTextures;
    const before = pixels(albedo).slice();
    const release = start.ownedTextures.map(texture => vi.spyOn(texture, "dispose"));
    const otherDispose = vi.spyOn(isolated.main, "dispose");
    const materialDispose = vi.spyOn(start.main, "dispose");
    expect(clone.map).toBe(albedo);
    // 윤기 2%와 3%의 엔젤링은 둘 다 26단계다.
    const step = preview.update({ ...hair, shine: 0.03 });
    expect(step.main).toBe(start.main);
    expect(step.main.map === albedo).toBe(false);
    expect(step.main.matcapTexture).toBe(ring);
    expect(step.main.normalMap).toBe(normal);
    expect(release.map(spy => spy.mock.calls.length)).toEqual([0, 1, 0]);
    const later = preview.update(dyed);
    expectMatchingPaint(later, dyed);
    expect(clone.map).toBe(albedo);
    expect(clone.matcapTexture).toBe(ring);
    expect(pixels(albedo).every((byte, i) => byte === before[i])).toBe(true);
    expect(release.map(spy => spy.mock.calls.length)).toEqual([1, 1, 0]);
    expectMatchingPaint(preview.update(hair), hair);
    preview.dispose();
    preview.dispose();
    expect(materialDispose).toHaveBeenCalledOnce();
    for (const dispose of release) expect(dispose).toHaveBeenCalledOnce();
    expectMatchingPaint(isolated, hair);
    expect(otherDispose).not.toHaveBeenCalled();
    const reopened = preview.update(hair);
    expect(reopened.main === start.main).toBe(false);
    expectMatchingPaint(reopened, hair);
    preview.dispose();
    other.dispose();
    clone.dispose();
  });

  it("복제한 인물의 재질 효과를 끌 때 머리 색·외곽선·림라이트가 온전히 복원된다", () => {
    const preview = createStudioVrmHairPreviewMaterials(createAuthoringPoseVrm(), DEFAULT_STUDIO_VRM_MTOON_PROFILE);
    const source = preview.update(hair).main;
    const guest = createAuthoringPoseVrm();
    const copy = source.clone();
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), copy);
    guest.scene.add(mesh);
    applyVrmMaterialFx(guest, {
      ...DEFAULT_VRM_MATERIAL_FX, shadeColor: "#e28573", rimColor: "#ecab84", outlineColor: "#622517",
    });
    expect(copy.shadeColorFactor.getHexString()).toBe("e28573");
    expect(copy.shadeColorFactor.equals(source.shadeColorFactor)).toBe(false);
    applyVrmMaterialFx(guest, DEFAULT_VRM_MATERIAL_FX);
    expect(copy.shadeColorFactor.equals(source.shadeColorFactor)).toBe(true);
    expect(copy.parametricRimColorFactor.equals(source.parametricRimColorFactor)).toBe(true);
    expect(copy.outlineColorFactor.equals(source.outlineColorFactor)).toBe(true);
    mesh.geometry.dispose();
    copy.dispose();
    preview.dispose();
  });

  it("효과와 선화 설정을 끌 때 최근 염색한 색과 광택으로 돌아간다", () => {
    const vrm = createAuthoringPoseVrm();
    const preview = createStudioVrmHairPreviewMaterials(vrm, DEFAULT_STUDIO_VRM_MTOON_PROFILE);
    const { main, outline } = preview.update(hair);
    const geometry = new THREE.BufferGeometry();
    vrm.scene.add(new THREE.Mesh(geometry, main), new THREE.Mesh(geometry, outline));
    applyVrmMaterialFx(vrm, { ...DEFAULT_VRM_MATERIAL_FX, shadeColor: "#765432", rimColor: "#5f96cd", rimIntensity: 0.5 });
    const step = preview.update(dyed);
    expect(step.main.shadeColorFactor.getHexString()).toBe("765432");
    expect(step.main.parametricRimColorFactor.getHexString()).toBe("5f96cd");
    applyVrmMaterialFx(vrm, DEFAULT_VRM_MATERIAL_FX);
    expectMatchingPaint(step, dyed);
    const settings = DEFAULT_STUDIO_VRM_MTOON_CONTROLS;
    applyStudioVrmMtoonControlsToVrm(vrm, { ...settings,
      outline: { ...settings.outline, enabled: true, color: "#ffaa44" },
      shading: { ...settings.shading, enabled: true, shadeColor: "#88ccee" },
    });
    preview.update(hair);
    expect(outline.outlineColorFactor.getHexString()).toBe("ffaa44");
    expect(main.shadeColorFactor.getHexString()).toBe("88ccee");
    expect(resetStudioVrmMtoonControls(main)).toBe(true);
    expect(resetStudioVrmMtoonControls(outline)).toBe(true);
    const fresh = createStudioVrmHairMToonMaterials(hair);
    expect(main.shadeColorFactor.getHex()).toBe(fresh.main.shadeColorFactor.getHex());
    expect(outline.outlineColorFactor.getHex()).toBe(fresh.outline.outlineColorFactor.getHex());
    expect(main.parametricRimLiftFactor).toBe(fresh.main.parametricRimLiftFactor);
    for (const item of [geometry, fresh.main, fresh.outline, ...fresh.ownedTextures]) item.dispose();
    preview.dispose();
  });

  it("픽셀 캐시가 교체돼도 최초 색 공간과 무늬를 재현하고 호출자 쓰기를 격리한다", () => {
    for (const create of [createStudioVrmHairStrandAlbedoTexture, createStudioVrmHairAngelRingMatcapTexture, createStudioVrmHairStrandNormalTexture]) {
      const first = create(0.22);
      const data = pixels(first);
      const pristine = data.slice();
      data.fill(0);
      const next = create(0.22);
      expect(pixels(next).every((byte, i) => byte === pristine[i])).toBe(true);
      for (let i = 0; i < 10; i++) create(0.45 + i * 0.01).dispose();
      const restored = create(0.22);
      expect(restored.colorSpace).toBe(first.colorSpace);
      expect(pixels(restored).every((byte, i) => byte === pristine[i])).toBe(true);
      for (const texture of [first, next, restored]) texture.dispose();
    }
  });
});
