import { describe, expect, it } from "vitest";

import { applyAvatarForgeHairStyleRecipe, buildAvatarForgeHairParts, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { buildGeneratedHairParts } from "./studio-vrm-avatar-forge-hair-layers";
import { expandAvatarForgeHairPartsForRender } from "./studio-vrm-avatar-forge-hair-object";
import { createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe, listStudioVrmGenerateHairSwayChains } from "./studio-vrm-generate-recipe";
import { readStudioVrmExportGlb } from "./studio-vrm-export-glb-container";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";

const locks = ["temple-wisp-left", "temple-wisp-right", "cheek-wisp-left", "cheek-wisp-right"];

describe("묶은 머리의 옆가닥을 생성 VRM에 포함", () => {
  it.each(["ponytail", "twintail", "braid", "twin-braid"] as const)("%s의 관자놀이와 볼 옆 잔머리를 편집한 크기와 색으로 굽는다", style => {
    const state = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), style);
    state.hair = { ...state.hair, bangStyle: "full", sideTint: "#54352e", length: 1.12 };
    const base = buildGeneratedHairParts(state);
    state.hair = { ...state.hair, sideLength: 120, sideStrandWidth: 80 };
    const preview = buildAvatarForgeHairParts(state, expandAvatarForgeHairPartsForRender);
    const generated = buildGeneratedHairParts(state);
    const side = generated.filter(part => part.role === "side");
    expect(side.map(part => part.id)).toEqual(locks);
    expect(preview.filter(part => part.role === "side")).toEqual(side);
    expect(generated.filter(part => part.role !== "side")).toEqual(base.filter(part => part.role !== "side"));
    const mesh = buildStudioVrmHumanoidMesh(state, 2, "srgb", true);
    for (const part of side) {
      const initial = base.find(other => other.id === part.id);
      if (!initial) throw new Error("기본 옆머리 누락");
      expect(part.baseColor).toBe("#54352e");
      expect(part.scale[0]).toBeCloseTo(initial.scale[0] * 0.8);
      expect(part.scale[1]).toBeCloseTo(initial.scale[1] * 1.2);
      expect(mesh.hairRig?.bindings.has(part.id), part.id).toBe(true);
    }
    const chains = listStudioVrmGenerateHairSwayChains(state, true).filter(row => locks.includes(row.id));
    expect(chains.length).toBeGreaterThan(0);
    expect(chains.every(row => row.group === "side")).toBe(true);
    const bytes = exportStudioVrmFromGenerateRecipe(createStudioVrmGenerateRecipe({ state, allowDefaultPreset: false }, "srgb", "scalp"));
    const { nodes } = readStudioVrmExportGlb(bytes).json;
    for (const { id } of chains) expect(nodes, id).toContainEqual(expect.objectContaining({ name: "HairJoint_" + id + "_0" }));
  });

  it("옆머리를 없애거나 다른 커트를 지정하면 잔머리가 겹치지 않는다", () => {
    const state = applyAvatarForgeHairStyleRecipe(createAvatarForgeState(), "twintail");
    for (const sidePart of ["side-none", "side-wave", "side-tucked", "side-short-burn"] as const) {
      const cut = { ...state, hair: { ...state.hair, sidePart } };
      const parts = buildGeneratedHairParts(cut);
      expect(parts).toEqual(buildAvatarForgeHairParts(cut));
      expect(parts.some(part => part.role === "side")).toBe(sidePart !== "side-none");
    }
    state.hair.bangStyle = "none";
    expect(buildGeneratedHairParts(state).some(part => part.role === "side")).toBe(false);
  });
});
