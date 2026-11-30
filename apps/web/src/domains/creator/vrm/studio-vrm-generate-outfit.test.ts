import { describe, expect, it } from "vitest";

import { createAvatarForgeState, sanitizeAvatarForgeState, type AvatarForgeState } from "./studio-vrm-avatar-forge";
import {
  carryAvatarForgeVrmAuthoring,
  readAvatarForgeVrmAuthoring,
  withAvatarForgeVrmAuthoring,
} from "./studio-vrm-avatar-forge-authoring";
import {
  resolveStudioVrmSkirtParam,
  sanitizeStudioVrmOutfitAuthoring,
  setStudioVrmSkirtParam,
  STUDIO_VRM_SKIRT_BONES,
  STUDIO_VRM_SKIRT_LIMITS,
} from "./studio-vrm-generate-outfit";
import { createStudioVrmGenerateRecipe, STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID } from "./studio-vrm-generate-recipe";
import { buildStudioVrmRig } from "./studio-vrm-humanoid-rig";
import { createStudioVrmProportions } from "./studio-vrm-proportion-core";
import {
  createDefaultStudioVrmSceneDocument,
  parseStudioVrmSceneDocument,
  serializeStudioVrmSceneDocument,
} from "./studio-vrm-scene-document";
import { resolveStudioVrmGenerateSkirtPlan, resolveStudioVrmSkirtPlan } from "./studio-vrm-generate-skirt-rig";

function withProportions(patch: Readonly<Record<string, unknown>>): AvatarForgeState {
  const base = createAvatarForgeState("natural-short");
  return sanitizeAvatarForgeState({ ...base, proportions: { ...base.proportions, ...patch } });
}

function rigOf(state: AvatarForgeState) {
  return buildStudioVrmRig({ proportions: state.proportions, face: state.face });
}

describe("outfit authoring: sanitize", () => {
  it("only keeps a skirt and drops everything else to the default bottoms", () => {
    for (const raw of [undefined, null, 3, "skirt", [], {}, { bottoms: null }, { bottoms: [] }, { bottoms: {} }, { bottoms: { style: "pants" } }, { bottoms: { style: "SKIRT" } }]) {
      expect(sanitizeStudioVrmOutfitAuthoring(raw), JSON.stringify(raw)).toBeUndefined();
    }
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt" } })).toEqual({ bottoms: { style: "skirt" } });
  });

  it("clamps, rounds, ignores non-numbers, and omits values equal to the defaults", () => {
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt", length: 1.7, flare: -2 } })).toEqual({
      bottoms: { style: "skirt", length: 1 },
    });
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt", length: 0.123456, flare: 0.98765 } })).toEqual({
      bottoms: { style: "skirt", length: 0.123, flare: 0.988 },
    });
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt", length: Number.NaN, flare: "0.5" } })).toEqual({
      bottoms: { style: "skirt" },
    });
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt", length: Number.POSITIVE_INFINITY } })).toEqual({
      bottoms: { style: "skirt" },
    });
    // 기본값(길이 0.3·퍼짐 0)과 같은 값은 키를 남기지 않는다. 반올림 뒤에 같아도 마찬가지다.
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt", length: 0.3, flare: 0 } })).toEqual({
      bottoms: { style: "skirt" },
    });
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt", length: 0.30004, flare: 0.0002 } })).toEqual({
      bottoms: { style: "skirt" },
    });
    // 이 빌드가 모르는 키는 버린다.
    expect(sanitizeStudioVrmOutfitAuthoring({ bottoms: { style: "skirt", pleats: 12 }, tops: { style: "coat" } })).toEqual({
      bottoms: { style: "skirt" },
    });
  });

  it("resolves defaults and edits one value at a time", () => {
    expect(STUDIO_VRM_SKIRT_LIMITS.length.fallback).toBe(0.3);
    expect(STUDIO_VRM_SKIRT_LIMITS.flare.fallback).toBe(0);
    expect(resolveStudioVrmSkirtParam({ style: "skirt" }, "length")).toBe(0.3);
    expect(resolveStudioVrmSkirtParam({ style: "skirt", flare: 0.4 }, "flare")).toBe(0.4);
    const longer = setStudioVrmSkirtParam(undefined, "length", 0.8);
    expect(longer).toEqual({ bottoms: { style: "skirt", length: 0.8 } });
    const wider = setStudioVrmSkirtParam(longer, "flare", 0.5);
    expect(wider).toEqual({ bottoms: { style: "skirt", length: 0.8, flare: 0.5 } });
    expect(setStudioVrmSkirtParam(wider, "length", 0.3)).toEqual({ bottoms: { style: "skirt", flare: 0.5 } });
  });
});

describe("outfit authoring: forge state", () => {
  it("round-trips through the forge state and removes the key when the default bottoms come back", () => {
    const base = createAvatarForgeState("natural-short");
    const skirted = withAvatarForgeVrmAuthoring(base, { outfit: { bottoms: { style: "skirt", length: 0.6 } } });
    expect(readAvatarForgeVrmAuthoring(skirted)?.outfit).toEqual({ bottoms: { style: "skirt", length: 0.6 } });
    const plain = withAvatarForgeVrmAuthoring(skirted, { outfit: undefined });
    expect(plain.authoring).toBeUndefined();
    expect(plain).toEqual(base);
  });

  it("keeps the other authoring settings and survives a style change", () => {
    const sway = { global: { stiffness: 1.5 } };
    const state = withAvatarForgeVrmAuthoring(createAvatarForgeState("natural-short"), {
      hairSway: sway,
      outfit: { bottoms: { style: "skirt", flare: 0.7 } },
    });
    const restyled = carryAvatarForgeVrmAuthoring(createAvatarForgeState("hime-noble"), state);
    expect(readAvatarForgeVrmAuthoring(restyled)).toEqual({
      hairSway: sway,
      outfit: { bottoms: { style: "skirt", flare: 0.7 } },
    });
    const withoutSkirt = withAvatarForgeVrmAuthoring(restyled, { outfit: undefined });
    expect(readAvatarForgeVrmAuthoring(withoutSkirt)).toEqual({ hairSway: sway });
  });

  it("still swaps an untouched look for the default style and keeps the skirt", () => {
    const state = withAvatarForgeVrmAuthoring(createAvatarForgeState(), { outfit: { bottoms: { style: "skirt" } } });
    const recipe = createStudioVrmGenerateRecipe({ state });
    expect(recipe.appliedDefaultPresetId).toBe(STUDIO_VRM_GENERATE_DEFAULT_PRESET_ID);
    expect(readAvatarForgeVrmAuthoring(recipe.state)?.outfit).toEqual({ bottoms: { style: "skirt" } });
  });

  it("drops only a broken outfit and keeps the rest of the saved authoring", () => {
    const sway = { global: { drag: 1.2 } };
    const state = sanitizeAvatarForgeState({
      ...createAvatarForgeState("natural-short"),
      authoring: { hairSway: sway, outfit: { bottoms: { style: "ballgown" } } },
    });
    expect(readAvatarForgeVrmAuthoring(state)).toEqual({ hairSway: sway });
  });

  it("survives the VRM scene document envelope", () => {
    const avatarForge = withAvatarForgeVrmAuthoring(createAvatarForgeState("wave-diva"), {
      hairSway: { global: { stiffness: 2, bones: 8 } },
      outfit: { bottoms: { style: "skirt", length: 1, flare: 0.25 } },
    });
    const scene = {
      ...createDefaultStudioVrmSceneDocument(),
      appearance: { ...createDefaultStudioVrmSceneDocument().appearance, avatarForge },
    };
    const serialized = serializeStudioVrmSceneDocument(scene);
    expect(serialized).not.toBeNull();
    const restored = parseStudioVrmSceneDocument(serialized!)?.appearance.avatarForge;
    expect(restored).toEqual(avatarForge);
    expect(readAvatarForgeVrmAuthoring(sanitizeAvatarForgeState(restored))?.outfit).toEqual({
      bottoms: { style: "skirt", length: 1, flare: 0.25 },
    });
  });
});

describe("outfit authoring: skirt plan", () => {
  const neutral = rigOf(createAvatarForgeState("natural-short"));

  it("lowers the hem monotonically with the length and keeps the root under the hips", () => {
    const hems = [0, 0.15, 0.3, 0.5, 0.75, 1].map((length) => resolveStudioVrmSkirtPlan(neutral, { style: "skirt", length }));
    for (let index = 1; index < hems.length; index += 1) {
      expect(hems[index]!.hemY).toBeLessThan(hems[index - 1]!.hemY);
    }
    const hipsY = neutral.worldRest.hips[1];
    for (const plan of hems) {
      expect(plan.rootY).toBeLessThan(hipsY);
      expect(plan.hemY).toBeLessThan(plan.rootY);
      expect(plan.boneLength).toBeCloseTo((plan.rootY - plan.hemY) / STUDIO_VRM_SKIRT_BONES, 12);
      expect(plan.stiffness).toBeCloseTo(23.7 * plan.boneLength, 12);
    }
    // 중립 체형: 길이 0 / 0.3 / 1 의 밑단(설계서 6절).
    expect(hems[0]!.hemY).toBeCloseTo(0.832, 3);
    expect(hems[2]!.hemY).toBeCloseTo(0.789, 3);
    expect(hems[5]!.hemY).toBeCloseTo(0.688, 3);
    // 가장 긴 치마도 무릎 위 여유에서 멈춘다.
    expect(hems[5]!.hemY).toBeGreaterThan(neutral.worldRest.leftLowerLeg[1]);
    expect(hems[0]!.adjustable).toBe(true);
  });

  it("maps the flare to a flare tangent between 0.45 and 0.62", () => {
    expect(resolveStudioVrmSkirtPlan(neutral, { style: "skirt" }).flareTan).toBeCloseTo(0.45, 12);
    expect(resolveStudioVrmSkirtPlan(neutral, { style: "skirt", flare: 1 }).flareTan).toBeCloseTo(0.62, 12);
    expect(resolveStudioVrmSkirtPlan(neutral, { style: "skirt", flare: 0.5 }).flareTan).toBeCloseTo(0.535, 12);
  });

  it("locks the length on short-legged bodies", () => {
    const chibi = rigOf(withProportions({ ...createStudioVrmProportions("sd-chibi-3") }));
    const short = resolveStudioVrmSkirtPlan(chibi, { style: "skirt", length: 0 });
    const long = resolveStudioVrmSkirtPlan(chibi, { style: "skirt", length: 1 });
    expect(short.adjustable).toBe(false);
    expect(long.hemY).toBe(short.hemY);
    expect(short.hemY).toBeCloseTo(0.505, 3);
    const chibiState = withProportions({ ...createStudioVrmProportions("sd-chibi-3") });
    expect(resolveStudioVrmGenerateSkirtPlan(chibiState).adjustable).toBe(false);
    expect(resolveStudioVrmGenerateSkirtPlan(createAvatarForgeState("natural-short")).adjustable).toBe(true);
  });

  it("stays finite on extreme bodies", () => {
    for (const patch of [{ legLength: 1.55 }, { overallHeight: 0.55 }, { overallHeight: 1.6 }, { torsoLength: 1.3, legLength: 0.7 }]) {
      const plan = resolveStudioVrmGenerateSkirtPlan(
        withAvatarForgeVrmAuthoring(withProportions(patch), { outfit: { bottoms: { style: "skirt", length: 1, flare: 1 } } }),
      );
      for (const value of [plan.rootY, plan.hemY, plan.shortY, plan.longY, plan.flareTan, plan.boneLength, plan.stiffness]) {
        expect(Number.isFinite(value), JSON.stringify(patch)).toBe(true);
      }
      expect(plan.boneLength, JSON.stringify(patch)).toBeGreaterThan(0);
    }
  });
});
