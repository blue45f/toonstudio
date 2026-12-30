import { MToonMaterial } from "@pixiv/three-vrm";
import { BoxGeometry, BufferGeometry, Mesh } from "three";
import { describe, expect, it } from "vitest";

import { createAuthoringPoseVrm } from "../runtime/__fixtures__/character-authoring-vrm";
import {
  attachStudioVrmGarmentOutlineMesh,
  createStudioVrmGarmentMToonMaterial,
  createStudioVrmHairPreviewMaterials,
  DEFAULT_STUDIO_VRM_MTOON_PROFILE,
  disposeStudioVrmGarmentOwnedMatcap,
  syncStudioVrmGarmentOutlineColor,
} from "../../vrm/studio-vrm-custom-part-material";
import { applyGarmentRegionMaterial } from "../../vrm/studio-vrm-garment-region-material";
import { applyVrmMaterialFx, DEFAULT_VRM_MATERIAL_FX } from "../../vrm/studio-vrm-poser-utils";
import { applyToonMaterialUniformsToVrm, resetToonMaterialUniformsOnVrm } from "./character-toon-material-uniforms";

const profile = DEFAULT_STUDIO_VRM_MTOON_PROFILE;
const tone = { shadeColorHex: "#123456", rimColorHex: "#ffcc88", outlineColorHex: "#263142", outlineScale: 2 };

function paint(material: MToonMaterial) {
  return {
    color: material.color.toArray(), shade: material.shadeColorFactor.toArray(),
    rim: material.parametricRimColorFactor.toArray(), lift: material.parametricRimLiftFactor,
    mix: material.rimLightingMixFactor, outline: material.outlineColorFactor.toArray(),
    width: material.outlineWidthFactor, shift: material.shadingShiftFactor, toony: material.shadingToonyFactor,
  };
}

function shirt(color: string) {
  const main = createStudioVrmGarmentMToonMaterial(null, color, "cotton", null);
  const scene = new Mesh(new BoxGeometry(), main);
  const outline = attachStudioVrmGarmentOutlineMesh(scene, main, profile);
  if (!(outline?.material instanceof MToonMaterial)) throw new Error("셔츠의 역면 윤곽 누락");
  const edge = outline.material;
  return {
    scene,
    repaint(value: string) {
      applyGarmentRegionMaterial({ material: main }, { color: value, fabricId: "cotton" }, null);
      syncStudioVrmGarmentOutlineColor(scene, main);
    },
    colors: () => [paint(main), paint(edge)],
    dispose() {
      disposeStudioVrmGarmentOwnedMatcap(main);
      for (const item of [scene.geometry, outline.geometry, main, edge]) item.dispose();
    },
  };
}

describe("작업 중 다시 칠한 파츠와 원고에서 새로 만든 파츠의 톤", () => {
  it("머리 염색 후 지정한 톤을 지우면 새 머리의 선색·음영·윤기와 선폭으로 돌아온다", () => {
    const initial = { baseColor: "#452437", tipColor: "#cc5566", shadowColor: "#1a1321", shine: 0.1 };
    const dyed = { baseColor: "#9d174d", tipColor: "#fbcfe8", shadowColor: "#6e2434", shine: 0.8 };
    const vrm = createAuthoringPoseVrm(), fresh = createAuthoringPoseVrm();
    const editing = createStudioVrmHairPreviewMaterials(vrm, profile);
    const reopened = createStudioVrmHairPreviewMaterials(fresh, profile);
    const geometry = new BufferGeometry();
    const start = editing.update(initial), expected = reopened.update(dyed);
    vrm.scene.add(new Mesh(geometry, [start.main, start.outline]));
    fresh.scene.add(new Mesh(geometry, [expected.main, expected.outline]));
    try {
      const original = paint(start.main);
      applyToonMaterialUniformsToVrm(vrm, tone);
      applyVrmMaterialFx(vrm, DEFAULT_VRM_MATERIAL_FX);
      expect(start.main.shadeColorFactor.toArray()).toEqual(original.shade);
      const next = editing.update(dyed);
      expect(next.main).toBe(start.main);
      expect(next.outline).toBe(start.outline);
      applyToonMaterialUniformsToVrm(vrm, tone);
      expect(next.main.shadeColorFactor.getHexString()).toBe("123456");
      applyToonMaterialUniformsToVrm(vrm);
      applyToonMaterialUniformsToVrm(fresh);
      for (const key of ["main", "outline"] as const) expect(paint(next[key])).toEqual(paint(expected[key]));
      expect(applyToonMaterialUniformsToVrm(vrm).changedMaterials).toBe(0);
      resetToonMaterialUniformsOnVrm(vrm);
      resetToonMaterialUniformsOnVrm(fresh);
      for (const key of ["main", "outline"] as const) expect(paint(next[key])).toEqual(paint(expected[key]));
    } finally {
      geometry.dispose();
      editing.dispose();
      reopened.dispose();
    }
  });

  it("셔츠와 역면을 다시 칠하면 다음 프레임이나 즉시 초기화 모두 새 옷과 색이 같다", () => {
    const editing = shirt("#eeefff"), fresh = shirt("#6e2434");
    try {
      const original = editing.colors();
      applyToonMaterialUniformsToVrm(editing, tone);
      editing.repaint("#6e2434");
      applyToonMaterialUniformsToVrm(editing);
      applyToonMaterialUniformsToVrm(fresh);
      expect(editing.colors()).toEqual(fresh.colors());
      applyToonMaterialUniformsToVrm(editing, tone);
      editing.repaint("#eeefff");
      resetToonMaterialUniformsOnVrm(editing);
      expect(editing.colors()).toEqual(original);
    } finally {
      editing.dispose();
      fresh.dispose();
    }
  });
});
