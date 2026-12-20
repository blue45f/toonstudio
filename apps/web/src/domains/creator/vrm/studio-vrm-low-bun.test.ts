import { describe, expect, it } from "vitest";

import { HAIR_COMBINATIONS, hairCombinationPlan } from "../character-platform/sculpt-workspace/character-hair-combinations";

import { mergeStudioVrmAuthoredHairGeometry, type StudioVrmHairColorLayer } from "./studio-vrm-authored-hair-geometry";
import { buildAvatarForgeHairParts, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender, fitAvatarForgeHairParts } from "./studio-vrm-avatar-forge-hair-object";
import { createLocalStudioVrmGenerateMcpHost, generateStudioVrmCharacter } from "./studio-vrm-generate-mcp";
import { exportStudioVrmFromGenerateRecipe } from "./studio-vrm-generate-recipe";
import { buildStudioVrmHumanoidMesh } from "./studio-vrm-humanoid-mesh";

function lowBunState(volume: number) {
  const preset = HAIR_COMBINATIONS.find(item => item.id === "bun");
  if (!preset) throw new Error("올림머리 누락");
  const state = createAvatarForgeState("elegant-bun");
  state.hair = { ...hairCombinationPlan(preset).preview, volume };
  return state;
}

describe("목덜미에서 모아 묶은 올림머리", () => {
  it.each([0.72, 0.96, 1.21, 1.45])("볼륨 %s일 때 화면과 생성 파일의 매듭 및 두피를 같은 위치에 둔다", volume => {
    const state = lowBunState(volume);
    const mesh = buildStudioVrmHumanoidMesh(state, 2, "srgb", true);
    const { head, nodeScale, worldRest } = mesh.rig;
    const parts = buildAvatarForgeHairParts(state, expandAvatarForgeHairPartsForRender);
    const authored = buildAvatarForgeHairParts(state);
    expect(parts).toHaveLength(14);
    expect(parts.every(part => part.sectionCut === "low-bun")).toBe(true);
    expect(parts.map(p => [p.id, p.shortLock])).toEqual(authored.map(p => [p.id, p.shortLock]));
    const instances = fitAvatarForgeHairParts(parts, {
      ...head, frontSign: 1, source: "mesh", eyeCenter: head.center, faceFront: head.radiusZ,
    });
    const layers: StudioVrmHairColorLayer[] = [];
    const live = mergeStudioVrmAuthoredHairGeometry(instances, undefined, layers);
    const hair = mesh.parts.find(p => p.meshName === "Hair");
    if (!live || !hair) throw new Error("생성된 헤어 누락");
    const position = live.getAttribute("position");
    const generated = hair.primitives[0].positions;
    const scale = nodeScale.head ?? [1, 1, 1];
    const joint = worldRest.head;
    // 기본 염색에서 밑머리와 매듭은 같은 재질의 처음과 마지막 격자다.
    for (const id of ["cap", "bun"]) {
      const layer = instances.findIndex(lock => lock.part.id === id);
      const begin = layers[layer].offset;
      const count = (layers[layer + 1]?.offset ?? position.count) - begin;
      const offset = id === "cap" ? 0 : generated.length / 3 - count;
      expect(count).toBeGreaterThan(800);
      let error = 0;
      for (let i = 0; i < count; i++) {
        const delta = [0, 1, 2].map(axis => {
          const v = joint[axis] + (position.getComponent(begin + i, axis) - joint[axis]) * scale[axis];
          return v - generated[3 * (offset + i) + axis];
        });
        error = Math.max(error, Math.hypot(...delta));
      }
      expect(error, id).toBeLessThan(id === "cap" ? 0.0006 : 0.000001);
    }
    for (const id of ["bun", "short-left", "short-right", "temple-bridge-left", "temple-bridge-right"]) {
      expect(mesh.hairRig?.bindings.get(id)?.kind, id).toBe("rigid");
    }
    expect(mesh.hairRig?.bindings.get("cheek-wisp-left")?.kind).toBe("blend");
    live.dispose();
  });

  it.each([0.72, 0.96, 1.19, 1.45])("볼륨 %s에서 높이를 끝까지 내려도 매듭은 목 위에 머문다", volume => {
    const { hair } = lowBunState(volume);
    const heights = [0, 0.5, 1].map(tailHeight => {
      const knot = buildAvatarForgeHairParts({ ...hair, tailHeight }).find(p => p.id === "bun");
      if (!knot) throw new Error("매듭 누락");
      // 모발 단위 좌표에서 머리 중심은 0.18, 세로 반경은 0.46이다.
      expect(knot.position[1] - knot.scale[1]).toBeGreaterThan(0.18 - 0.46);
      return knot.position[1];
    });
    expect(heights[0]).toBeLessThan(heights[1]);
    expect(heights[1]).toBeLessThan(heights[2]);
  });

  it("다른 앞·옆 커트를 덮어쓰지 않고 매듭이 없는 커트의 형상을 보존한다", () => {
    const { hair } = lowBunState(0.96);
    const alternate = { ...hair, frontPart: "front-see-through", sidePart: "side-wave" } as const;
    const base = buildAvatarForgeHairParts({ ...alternate, backPart: "back-short" });
    const mixed = buildAvatarForgeHairParts(alternate);
    for (const role of ["bang", "side"]) {
      expect(mixed.filter(p => p.role === role)).toEqual(base.filter(p => p.role === role));
    }
    expect(base.some(p => p.sectionCut === "low-bun")).toBe(false);
  });

  it("저장 레시피에서 매듭과 머리카락을 같은 파일로 다시 만든다", async () => {
    const state = lowBunState(0.96);
    const result = await generateStudioVrmCharacter({ state }, { host: createLocalStudioVrmGenerateMcpHost() });
    if (result.status !== "ok") throw new Error(result.message);
    expect(Buffer.from(exportStudioVrmFromGenerateRecipe(structuredClone(result.recipe))).equals(result.bytes)).toBe(true);
  });
});
