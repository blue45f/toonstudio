import { describe, expect, it } from "vitest";
import { AVATAR_FORGE_PRESETS, createAvatarForgeState } from "./studio-vrm-avatar-forge";
import { carryAvatarForgeVrmAuthoring, readAvatarForgeVrmAuthoring, withAvatarForgeVrmAuthoring } from "./studio-vrm-avatar-forge-authoring";
import type { StudioVrmExportPrimitive, StudioVrmExportSceneSnapshot } from "./studio-vrm-export-plan";
import { FACE_SHAPE_PRESETS } from "./studio-vrm-face-shapes";
import { removeStudioVrmCustomExpression, setStudioVrmCustomExpressionParam } from "./studio-vrm-generate-expressions";
import { generateStudioVrmCharacter } from "./studio-vrm-generate-mcp";
import {
  buildStudioVrmGenerateAuthoringSnapshot as snapshot,
  createStudioVrmGenerateRecipe, exportStudioVrmFromGenerateRecipe,
} from "./studio-vrm-generate-recipe";
import { resolveStudioVrmProportionMetrics, STUDIO_VRM_PROPORTION_PRESETS } from "./studio-vrm-proportion-core";
import { STUDIO_WEBTOON_STYLES, WEBTOON_EYES } from "./studio-vrm-webtoon-face";
import {
  createWebtoonCharacterDraft, editedWebtoonExpressions, studioWebtoonCharacter, type StudioWebtoonOptions,
} from "./studio-vrm-webtoon-preset";

const make = (id: string, options: StudioWebtoonOptions = {}) =>
  createStudioVrmGenerateRecipe(studioWebtoonCharacter(createWebtoonCharacterDraft(id), options), "srgb", "scalp");

function triangles(scene: StudioVrmExportSceneSnapshot) {
  return scene.meshes?.flatMap((mesh) => mesh.primitives)
    .reduce((sum, primitive) => sum + (primitive.indices?.length ?? 0) / 3, 0) ?? 0;
}

/** Attribute seams may split an edge. Check the geometry after float32 export and position welding. */
function closed(primitive: StudioVrmExportPrimitive) {
  const { positions, indices } = primitive;
  if (!indices) throw new Error("Expected indexed geometry");
  const keys = new Map<string, number>();
  const points = Array.from({ length: positions.length / 3 }, (_, i) => {
    const key = [0, 1, 2].map((k) => Math.fround(positions[3 * i + k])).join(",");
    if (!keys.has(key)) keys.set(key, keys.size);
    return keys.get(key)!;
  });
  const edges = new Map<number, number>();
  const count = points.length;
  for (let i = 0; i < indices.length; i += 3) {
    for (let j = 0; j < 3; j++) {
      const a = points[indices[i + j]];
      const b = points[indices[i + (j + 1) % 3]];
      if (a === b) return false;
      const key = Math.min(a, b) * count + Math.max(a, b);
      const sign = a < b ? 1 : -1;
      const last = edges.get(key);
      if (last !== undefined && last !== -sign) return false;
      edges.set(key, last === undefined ? sign : 0);
    }
  }
  return Array.from(edges.values()).every((value) => value === 0);
}

describe("웹툰 캐릭터 생성", () => {
  it.each(AVATAR_FORGE_PRESETS.map((entry) => entry.id))("%s exports fewer faces with closed surfaces and a full rig", (id) => {
    const old = snapshot(createStudioVrmGenerateRecipe({ presetId: id }, "srgb", "scalp"));
    const scene = snapshot(make(id));
    expect(triangles(scene)).toBeLessThan(triangles(old));
    expect(scene.humanoidBones).toEqual(old.humanoidBones);
    expect(scene.meshes?.map(({ name }) => name)).toEqual(old.meshes?.map(({ name }) => name));
    expect(Object.keys(scene.expressions?.preset ?? {})).toHaveLength(17);
    expect(Object.keys(scene.expressions?.custom ?? {})).toEqual(["strained", "aching", "deadpan", "fuming"]);
    for (const [index, node] of scene.nodes.entries()) {
      if (node.skin !== undefined) expect(scene.roots).toContain(index);
    }
    for (const mesh of scene.meshes ?? []) {
      for (const primitive of mesh.primitives) {
        expect(closed(primitive), mesh.name).toBe(true);
        for (const target of primitive.targets ?? []) {
          expect(target.positions).toHaveLength(primitive.positions.length);
        }
      }
    }
  });

  it("retains edited reactions, removals and manual face choices across a hair change", () => {
    const before = createWebtoonCharacterDraft("gold-pony");
    const original = readAvatarForgeVrmAuthoring(before)?.expressions;
    expect(editedWebtoonExpressions(original)).toBe(0);
    const edited = setStudioVrmCustomExpressionParam(original, "aching", "browRaise", 0.8);
    const expressions = removeStudioVrmCustomExpression(edited, "deadpan");
    const changed = withAvatarForgeVrmAuthoring(before, { expressions });
    const next = carryAvatarForgeVrmAuthoring(createAvatarForgeState("ink-twin"), changed);
    const manual = { scale: "webtoon-7", face: "oval", eyes: "almond", iris: "#5f9e89" } as const;
    const character = studioWebtoonCharacter(next, manual);
    expect(character.webtoonStyle).toBe("kr-webtoon-action");
    expect(character.webtoonEyes).toBe(manual.eyes);
    expect(character.webtoonIris).toBe(manual.iris);
    expect(character.state.proportions.presetId).toBe("webtoon-7");
    expect(character.state.face).toEqual(FACE_SHAPE_PRESETS.find((item) => item.id === "oval")?.face);
    expect(readAvatarForgeVrmAuthoring(character.state)?.expressions).toEqual(expressions);
    expect(editedWebtoonExpressions(expressions)).toBe(1);
    expect(readAvatarForgeVrmAuthoring(createWebtoonCharacterDraft("mint-bob"))?.expressions).toEqual(original);
  });

  it("respects manual hair shape and honours an explicit skirt in the action pack", () => {
    const state = createWebtoonCharacterDraft("gold-pony");
    const modified = withAvatarForgeVrmAuthoring({ ...state, hair: { ...state.hair, tailHeight: 0.14 } }, {
      outfit: { bottoms: { style: "skirt", length: 0.9 } },
    });
    const input = studioWebtoonCharacter(modified, { style: "kr-webtoon-action" });
    expect(input.state.hair.tailHeight).toBeCloseTo(0.14);
    const scene = snapshot(createStudioVrmGenerateRecipe(input, "srgb", "scalp"));
    expect(scene.nodes.some((node) => node.name?.startsWith("SkirtJoint_"))).toBe(true);
  });

  it("allows the complete range of proportions and heads independently of style", () => {
    const original = createWebtoonCharacterDraft("mint-bob");
    for (const style of STUDIO_WEBTOON_STYLES) {
      for (const { id: scale, targetHeadUnits } of STUDIO_VRM_PROPORTION_PRESETS) {
        for (const { id: face, face: expected } of FACE_SHAPE_PRESETS) {
          const { state } = studioWebtoonCharacter(original, { style, scale, face });
          expect(resolveStudioVrmProportionMetrics(state.proportions).headUnits).toBeCloseTo(targetHeadUnits, 2);
          expect(state.face).toEqual(expected);
        }
      }
    }
    expect(studioWebtoonCharacter(original, { style: "sd-chibi" }).state.proportions.presetId).toBe("sd-chibi-3");
  });

  it("changes eye geometry independently while preserving face topology and the chosen iris", () => {
    const shapes = new Set<string>();
    const topology = new Set<number>();
    for (const eyes of WEBTOON_EYES) {
      const recipe = make("mint-bob", { eyes, iris: "#5f9e89" });
      expect(recipe.webtoonEyes).toBe(eyes);
      expect(recipe.webtoonIris).toBe("#5f9e89");
      const face = snapshot(recipe).meshes?.find((mesh) => mesh.name === "Face");
      if (!face) throw new Error("Missing face");
      const points = face.primitives.flatMap((primitive) => Array.from(primitive.positions));
      topology.add(points.length);
      shapes.add(JSON.stringify(points));
    }
    expect(topology.size).toBe(1);
    expect(shapes.size).toBe(WEBTOON_EYES.length);
  });

  it("keeps thumbnails at image zero and changes the iris texture independently of hair", () => {
    const a = make("mint-bob");
    const b = make("mint-bob", { iris: "#c18a43" });
    const initial = snapshot(a);
    const image = initial.images?.[0];
    if (image?.mimeType !== "image/png") throw new Error("Expected a PNG portrait texture");
    const next = snapshot({ ...b, thumbnail: { mimeType: image.mimeType, bytes: image.bytes.slice() } });
    expect(initial.meta.thumbnailImage).toBeUndefined();
    expect(next.meta.thumbnailImage).toBe(0);
    expect(next.images?.[0].name).toBe("Thumbnail");
    const find = (scene: StudioVrmExportSceneSnapshot, name: string) => scene.images?.find((entry) => entry.name === name)?.bytes;
    expect(find(next, "Iris")).not.toEqual(find(initial, "Iris"));
    expect(find(next, "Silk")).toEqual(find(initial, "Silk"));
    for (const texture of next.textures ?? []) expect(texture.source).toBeGreaterThan(0);
    for (const material of next.materials ?? []) expect(material.mtoon).toBeDefined();
    expect(Buffer.compare(exportStudioVrmFromGenerateRecipe(a), exportStudioVrmFromGenerateRecipe(a))).toBe(0);
  });

  it("never opts an old recipe or classic character into the new renderer", () => {
    const state = createAvatarForgeState("soft-bob");
    const old = createStudioVrmGenerateRecipe({ state, webtoonStyle: "sd-chibi" });
    expect(old.webtoonStyle).toBeUndefined();
    expect(make("mint-bob", { style: "classic", eyes: "narrow" }).webtoonEyes).toBeUndefined();
    const classic = snapshot(make("soft-bob", { style: "classic" }));
    expect(classic.textures).toBeUndefined();
    expect(snapshot({ ...make("mint-bob"), version: 1 }).textures).toBeUndefined();
  });

  it("sends the chosen finish through the same generation host that creates the library file", async () => {
    const input = studioWebtoonCharacter(createWebtoonCharacterDraft("mint-bob"), { style: "kr-webtoon-action" });
    const result = await generateStudioVrmCharacter(input);
    expect(result.status).toBe("ok");
    if (result.status !== "ok") throw new Error(result.message);
    expect(result.recipe.webtoonStyle).toBe(input.webtoonStyle);
    expect(Buffer.compare(result.bytes, exportStudioVrmFromGenerateRecipe(result.recipe))).toBe(0);
  });
});
