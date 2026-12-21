import * as THREE from "three";
import { describe, expect, it } from "vitest";

import { HAIR_COMBINATIONS, hairCombinationPlan } from "../character-platform/sculpt-workspace/character-hair-combinations";
import profiles from "./__fixtures__/studio-vrm-head-profiles.json";
import { applyAvatarForgeHairStyleRecipe, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { addAvatarForgeHairParts, disposeAvatarForgeObject } from "./studio-vrm-avatar-forge-hair-object";
import { resolveStudioVrmHeadFit, type StudioVrmHeadFitInput } from "./studio-vrm-head-fit";

const heads = profiles.models as unknown as readonly (StudioVrmHeadFitInput & { id: string })[];
const alicia = heads.find(head => head.id === "alicia")!;

describe("뒤통수 피부가 없는 두상의 짧은 머리", () => {
  it("실측한 뒤통수와 목덜미가 모두 얕을 때만 뒤를 덮는다", () => {
    expect(heads.filter(head => resolveStudioVrmHeadFit(head).openNape).map(head => head.id)).toEqual(["alicia"]);
    expect(resolveStudioVrmHeadFit({ ...alicia, profile: null }).openNape).toBeUndefined();
  });

  it.each(["split", "crop", "quiff"] as const)("%s 후면에서 입 안이 비치지 않고 이마와 귀 윗선은 그대로다", style => {
    const fit = resolveStudioVrmHeadFit(alicia);
    const hair = style === "split"
      ? hairCombinationPlan(HAIR_COMBINATIONS.find(item => item.id === "crop")!).preview
      : applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), style).hair;
    const group = new THREE.Group();
    const material = new THREE.MeshBasicMaterial({ side: THREE.FrontSide });
    try {
      const mesh = addAvatarForgeHairParts(group, hair, fit)?.mesh;
      const closed = addAvatarForgeHairParts(group, hair, { ...fit, openNape: false })?.mesh;
      if (!mesh || !closed) throw new Error("숏컷 메시가 없습니다.");
      const { center: [cx, cy, cz], radiusX, radiusY, radiusZ, frontSign } = fit;
      const probe = new THREE.Mesh(mesh.geometry, material);
      // 광선이 얼굴에 닿기 전, 머리 중심보다 뒤에서 머리카락의 바깥면과 만나야 한다.
      const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, 0, frontSign), 0, 1.9 * radiusZ);
      for (const x of [-0.33, -0.18, 0, 0.18, 0.33]) {
        for (const h of [0.42, 0.52, 0.6, 0.64]) {
          ray.ray.origin.set(cx + x * radiusX, cy - h * radiusY, cz - frontSign * 2 * radiusZ);
          expect(ray.intersectObject(probe, false).length).toBeGreaterThan(0);
        }
      }

      const before = closed.geometry.getAttribute("position");
      const after = mesh.geometry.getAttribute("position");
      expect(after.count).toBe(before.count);
      expect(mesh.geometry.index?.count).toBe(closed.geometry.index?.count);
      let changed = 0;
      for (let i = 0; i < after.count; i += 1) {
        if (before.getY(i) === after.getY(i)) continue;
        changed += 1;
        expect((before.getZ(i) - cz) * frontSign).toBeLessThan(0);
        expect((after.getY(i) - cy) / radiusY).toBeGreaterThan(-0.8);
      }
      expect(changed).toBeGreaterThan(0);
    } finally {
      material.dispose();
      disposeAvatarForgeObject(group);
    }
  });
});
