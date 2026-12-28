import { MToonMaterial } from "@pixiv/three-vrm";
import { MToonNodeMaterial } from "@pixiv/three-vrm/nodes";
import { BufferGeometry, Mesh, Scene } from "three";
import { describe, expect, it } from "vitest";

import { applyToonMaterialUniformsToVrm, DEFAULT_TOON_MATERIAL_SETTINGS, resetToonMaterialUniformsOnVrm } from "./character-toon-material-uniforms";

describe.each([
  ["WebGL", () => new MToonMaterial()],
  ["WebGPU", () => new MToonNodeMaterial()],
] as const)("셰이퍼 %s 재질 재동기화", (_, makeMaterial) => {
  function hairMaterial(name: string) {
    // 루미의 원본 가닥과 뒤통수에 쓰이는 월드 좌표 외곽선이다.
    const material = makeMaterial();
    material.name = name;
    material.outlineWidthMode = "worldCoordinates";
    material.outlineWidthFactor = 0.0008;
    material.outlineLightingMixFactor = 1;
    material.outlineColorFactor.setRGB(0.0612459742, 0.0085681, 0.0144438017);
    return material;
  }

  it("내선을 정리해도 원본 선폭과 선색을 지키고 같은 재질을 거듭 동기화해도 더 진해지지 않는다", () => {
    const scene = new Scene(), geometry = new BufferGeometry();
    const hair = hairMaterial("Hair_00_HAIR"), outline = hairMaterial("Hair_00_HAIR (Outline)");
    outline.isOutline = true;
    const back = hairMaterial("HairBack_00_HAIR");
    const original = outline.outlineColorFactor.clone();
    scene.add(new Mesh(geometry, [hair, outline]), new Mesh(geometry, [back, outline]));
    const sync = () => applyToonMaterialUniformsToVrm({ scene });
    expect(sync()).toMatchObject({ updatedMaterials: 3, hairSuppressedMaterials: 3 });
    for (const part of [hair, outline, back]) {
      expect(part.outlineWidthFactor).toBe(0.0008);
      expect(part.outlineLightingMixFactor).toBe(0.35);
      expect(part.outlineColorFactor.equals(original)).toBe(true);
    }
    const version = outline.version, data = outline.userData;
    sync();
    expect(outline.version).toBe(version);
    expect(outline.userData).toBe(data);
    outline.outlineLightingMixFactor = 1;
    sync();
    expect(outline.outlineLightingMixFactor).toBe(0.35);
    expect(outline.version).toBe(version + 1);
    applyToonMaterialUniformsToVrm({ scene }, { disableHairInline: false });
    expect(outline.outlineWidthFactor).toBeCloseTo(0.00092, 8);
    expect(outline.outlineLightingMixFactor).toBe(1);
    sync();
    expect(resetToonMaterialUniformsOnVrm({ scene })).toBe(3);
    expect(outline.outlineColorFactor.equals(original)).toBe(true);
    expect(outline.outlineWidthFactor).toBe(0.0008);
    expect(outline.outlineLightingMixFactor).toBe(1);
    expect(outline.userData.shaperHairInlineSuppressed).toBe(false);
    for (const part of [hair, outline, back]) part.dispose();
    geometry.dispose();
  });

  it("지정한 선색·굵기와 선 끄기, 모델링 전환이 내선 정리보다 우선한다", () => {
    const scene = new Scene(), geometry = new BufferGeometry();
    const hair = hairMaterial("Hair_Front"), original = hair.outlineColorFactor.clone();
    scene.add(new Mesh(geometry, hair));
    applyToonMaterialUniformsToVrm({ scene });
    applyToonMaterialUniformsToVrm({ scene }, { outlineColorHex: "#000000", outlineScale: 1.5 });
    expect(hair.outlineWidthFactor).toBeCloseTo(0.0012, 8);
    expect(hair.outlineColorFactor.getHexString()).toBe("000000");
    expect(hair.outlineLightingMixFactor).toBe(1);
    for (const settings of [{ outlineScale: 0 }, { shaderMode: "modeling" }] as const) {
      applyToonMaterialUniformsToVrm({ scene }, settings);
      expect(hair.outlineWidthFactor).toBe(0);
      expect(hair.outlineLightingMixFactor).toBe(1);
      expect(hair.outlineColorFactor.equals(original)).toBe(true);
      applyToonMaterialUniformsToVrm({ scene });
      expect(hair.outlineWidthFactor).toBe(0.0008);
    }
    hair.dispose();
    geometry.dispose();
  });

  it("붙여 쓴 헤어 재질 이름도 내선을 정리하고 얼굴·의자 이름은 건드리지 않는다", () => {
    const scene = new Scene(), geometry = new BufferGeometry();
    const hairMat = hairMaterial("HairMat"), mainHair = hairMaterial("MainHair"), fringe = hairMaterial("fringe01");
    const bang = hairMaterial("bang01"), chair = hairMaterial("Chair"), ribbon = hairMaterial("HairRibbon");
    const face = hairMaterial("Face_00_SKIN");
    const hairMesh = new Mesh(geometry, [hairMat, mainHair, fringe, bang]);
    hairMesh.name = "Body";
    const other = new Mesh(geometry, [ribbon, face]);
    other.name = "HairMesh";
    const prop = new Mesh(geometry, chair);
    prop.name = "Seat";
    scene.add(hairMesh, other, prop);
    expect(applyToonMaterialUniformsToVrm({ scene })).toMatchObject({ hairSuppressedMaterials: 4 });
    for (const part of [hairMat, mainHair, fringe, bang]) {
      expect(part.outlineLightingMixFactor).toBe(0.35);
      expect(part.userData.shaperHairInlineSuppressed).toBe(true);
    }
    for (const part of [chair, ribbon, face]) {
      expect(part.outlineLightingMixFactor).toBe(1);
      expect(part.userData.shaperHairInlineSuppressed).toBe(false);
      expect(part.outlineWidthFactor).toBeCloseTo(0.00092, 8);
    }
    for (const part of [hairMat, mainHair, fringe, bang, chair, ribbon, face]) part.dispose();
    geometry.dispose();
  });

  it("얼굴·의상과 별도 가닥, 원래 선이 없거나 부드러운 헤어에는 대비를 덮어쓰지 않는다", () => {
    const scene = new Scene(), geometry = new BufferGeometry();
    const skin = hairMaterial("Face_00_SKIN"), jacket = hairMaterial("Jacket"), chair = hairMaterial("Chair");
    const none = hairMaterial("HairBack"), soft = hairMaterial("Hair_Front"), disabled = hairMaterial("HairSide");
    none.outlineWidthFactor = 0;
    disabled.outlineWidthMode = "none";
    soft.outlineLightingMixFactor = 0.2;
    const head = new Mesh(geometry, [skin, jacket, none, soft, disabled]);
    head.name = "HairMesh";
    const guide = hairMaterial("Hair Groom Outline"), ribbon = new Mesh(geometry, guide);
    ribbon.userData.characterAuthoringDerivative = "groom";
    const custom = hairMaterial("Hair_00_HAIR");
    custom.userData.studioVrmCustomPartMaterial = { role: "hair-outline" };
    scene.add(head, ribbon, new Mesh(geometry, [custom, chair]));
    applyToonMaterialUniformsToVrm({ scene });
    expect(none.outlineWidthFactor).toBe(0);
    expect(disabled.outlineWidthMode).toBe("none");
    expect(soft.outlineLightingMixFactor).toBe(0.2);
    for (const part of [skin, jacket, chair]) {
      expect(part.outlineWidthFactor).toBeCloseTo(0.00092, 8);
      expect(part.userData.shaperHairInlineSuppressed).toBe(false);
    }
    const guideColor = guide.outlineColorFactor.clone();
    applyToonMaterialUniformsToVrm({ scene }, { outlineScale: 2.2, outlineColorHex: "#884411" });
    expect(guide.outlineColorFactor.equals(guideColor)).toBe(true);
    expect(guide.outlineWidthFactor).toBe(0.0008);
    for (const part of [skin, jacket, chair, none, disabled, guide, custom]) {
      expect(part.outlineLightingMixFactor).toBe(1);
      part.dispose();
    }
    soft.dispose();
    geometry.dispose();
  });

  it("같은 값의 추가 프레임은 재질 버전을 올리지 않고 외부 편집·셰이더 변경·새 재질을 감지한다", () => {
    const current = makeMaterial();
    current.shadeColorFactor.set("#204060");
    const scene = new Scene();
    scene.add(new Mesh(new BufferGeometry(), current));
    const settings = { ...DEFAULT_TOON_MATERIAL_SETTINGS, shadeColorHex: "#806040" };
    const sync = () => applyToonMaterialUniformsToVrm({ scene }, settings);
    const start = current.version;
    expect(sync()).toMatchObject({ updatedMaterials: 1, changedMaterials: 1 });
    const first = current.version;
    expect(first).toBe(start + 1);
    expect(sync()).toMatchObject({ updatedMaterials: 1, changedMaterials: 0 });
    expect(current.version).toBe(first);

    current.shadeColorFactor.r += 0.000001;
    expect(sync().changedMaterials).toBe(1);
    expect(current.version).toBe(first + 1);
    const shift = current.shadingShiftFactor;
    current.shadingShiftFactor += 0.2;
    expect(sync().changedMaterials).toBe(1);
    expect(current.version).toBe(first + 2);
    expect(current.shadingShiftFactor).toBe(shift);

    const defines = Object.assign(current, { defines: { CUSTOM_OUTLINE: 1 } }).defines;
    expect(sync().changedMaterials).toBe(1);
    expect(current.version).toBe(first + 3);
    defines.CUSTOM_OUTLINE = 2;
    expect(sync().changedMaterials).toBe(1);
    expect(current.version).toBe(first + 4);
    const added = makeMaterial();
    const addedVersion = added.version;
    scene.add(new Mesh(new BufferGeometry(), added));
    expect(sync()).toMatchObject({ updatedMaterials: 2, changedMaterials: 1 });
    expect(added.version).toBe(addedVersion + 1);
    expect(current.version).toBe(first + 4);

    applyToonMaterialUniformsToVrm({ scene }, { ...settings, shaderMode: "modeling" });
    expect(current.version).toBe(first + 5);
    expect(current.shadeColorFactor.getHexString()).toBe("204060");
    expect(resetToonMaterialUniformsOnVrm({ scene })).toBe(2);
    expect(current.shadeColorFactor.getHexString()).toBe("204060");
    const reset = current.version;
    sync();
    expect(current.version).toBe(reset + 1);
    expect(current.shadeColorFactor.getHexString()).toBe("806040");
  });
});
