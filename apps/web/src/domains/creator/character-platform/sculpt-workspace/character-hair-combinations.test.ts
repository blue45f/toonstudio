import { describe, expect, it } from "vitest";

import {
  buildAvatarForgeHairParts,
  createAvatarForgeState,
  parseAvatarForgeState,
  sanitizeAvatarForgeState,
  serializeAvatarForgeState,
  type AvatarForgeHairParams,
} from "../../vrm/studio-vrm-avatar-forge";
import { expandAvatarForgeHairPartsForRender } from "../../vrm/studio-vrm-avatar-forge-hair-object";
import { mergeAvatarForgeHair } from "../../vrm/studio-vrm-hair-sections";
import { HAIR_COMBINATIONS, currentHairPalette, fringeCombinationPlan, hairCombinationPlan, rememberedHairPlan } from "./character-hair-combinations";

const forge = createAvatarForgeState();
const dye = {
  baseColor: "#524168", tipColor: "#9074aa", shadowColor: "#281835", shine: 0.56, gradientPosition: 0.24,
  gradientSoftness: 0.34, accentMode: "inner", accentColor: "#ef9bdc", frontTint: "#aa44bb", sideTint: "#a846dd",
  backTint: "#331e37",
} as const;
const previous: AvatarForgeHairParams = { ...forge.hair, style: "twintail", replaceOriginal: true, ...dye };

describe.each(HAIR_COMBINATIONS)("추천 헤어 $ko", combination => {
  it("원래 색과 부위색을 정리하고 카드와 저장 후 다시 만든 세 부위의 실제 모양이 일치한다", () => {
    const { patch, preview } = hairCombinationPlan(combination);
    const next = sanitizeAvatarForgeState({ ...forge, hair: mergeAvatarForgeHair(previous, patch) });
    expect(next.hair).toEqual(preview);
    expect(preview).toMatchObject({ ...combination.cut, ...combination.palette, replaceOriginal: true });
    const restored = parseAvatarForgeState(JSON.stringify(serializeAvatarForgeState(next)));
    expect(restored.hair).toEqual(preview);
    const parts = buildAvatarForgeHairParts(restored, expandAvatarForgeHairPartsForRender);
    expect(parts).toEqual(buildAvatarForgeHairParts(preview, expandAvatarForgeHairPartsForRender));
    for (const [role, tint] of [["bang", preview.frontTint], ["side", preview.sideTint], ["back", preview.backTint]] as const) {
      const strands = parts.filter(part => role === "back" ? ["back", "tail", "bun"].includes(part.role) : role === part.role);
      expect(strands.length).toBeGreaterThan(0);
      expect(strands.every(part => part.baseColor === (tint ?? preview.baseColor))).toBe(true);
    }
  });

  it("앞머리만 적용한 카드와 실제 파츠가 일치하고 옆·뒷머리와 색·가닥 폭을 유지한다", () => {
    const current: AvatarForgeHairParams = {
      ...previous, replaceOriginal: false, frontPart: "front-full-bang", sidePart: "side-wave",
      backPart: "back-bob", frontStrandWidth: 93, sideLength: 101, backStrandWidth: 106,
    };
    const { patch, preview } = fringeCombinationPlan(combination, current);
    const next = sanitizeAvatarForgeState({ ...forge, hair: mergeAvatarForgeHair(current, patch) });
    expect(preview).toEqual({ ...current, frontPart: combination.cut.frontPart, fringe: hairCombinationPlan(combination).preview.fringe });
    expect(next.hair).toEqual(preview);
    const otherParts = (hair: AvatarForgeHairParams) =>
      buildAvatarForgeHairParts(hair, expandAvatarForgeHairPartsForRender).filter(part => part.role !== "bang");
    expect(otherParts(next.hair)).toEqual(otherParts(current));
    expect(parseAvatarForgeState(JSON.stringify(serializeAvatarForgeState(next))).hair).toEqual(preview);
  });

  it("내 색 유지로 채색만 보존하고 커트를 바꾼다", () => {
    const palette = currentHairPalette(previous, null, null);
    if (!palette) throw new Error("사용자 색 누락");
    const { patch, preview } = hairCombinationPlan(combination, palette);
    expect(preview).toMatchObject({ ...combination.cut, ...dye });
    expect(sanitizeAvatarForgeState({ ...forge, hair: mergeAvatarForgeHair(previous, patch) }).hair).toEqual(preview);
  });
});

it("원본 모발색을 읽지 못하면 색 유지를 막고 직접 정한 색이 있으면 샘플보다 우선한다", () => {
  const sample = { baseColor: "#352233", tipColor: "#543348" };
  expect(currentHairPalette(forge.hair, null, null)).toBeNull();
  expect(currentHairPalette(forge.hair, sample, null)).toMatchObject(sample);
  expect(currentHairPalette({ ...forge.hair, ...dye }, sample, null)).toMatchObject(dye);
  expect(currentHairPalette(forge.hair, sample, "#ee88cc")).toMatchObject({ baseColor: "#ee88cc", tipColor: "#ee88cc" });
});

it("원본을 염색해도 직접 정한 끝 색을 유지하고 끝 색만 골랐으면 나머지에는 실제 원본색을 쓴다", () => {
  const original = { baseColor: "#342932", tipColor: "#553948" };
  expect(currentHairPalette(forge.hair, original, "#9d174d", "#fbcfe8")).toMatchObject({
    baseColor: "#9d174d", tipColor: "#fbcfe8",
  });
  expect(currentHairPalette(forge.hair, original, null, "#fbcfe8")).toMatchObject({
    baseColor: original.baseColor, tipColor: "#fbcfe8",
  });
});

it("기준 커트 복원은 이전 치수를 돌리고 지금의 색·움직임·원본 노출을 유지한다", () => {
  const before: AvatarForgeHairParams = { ...forge.hair, style: "long", sideLength: 116, frontStrandWidth: 83 };
  const hair: AvatarForgeHairParams = {
    ...previous, frontPart: "front-curtain", sidePart: "side-tucked", backPart: "back-bob",
    frontStrandWidth: 96, backLength: 84, motionDrag: 0.6, fringe: 0.52,
  };
  const { preview } = rememberedHairPlan(before, hair, false);
  expect(preview).toEqual({ ...before, ...dye, motionDrag: 0.6, replaceOriginal: true });
  expect(rememberedHairPlan(before, hair, true).preview).toEqual({
    ...hair, frontPart: undefined, frontStrandWidth: 83, fringe: before.fringe,
  });
  const otherBase = { ...hair, bangStyle: "none" as const };
  const fit = rememberedHairPlan(before, otherBase, true);
  expect(fit.fitOnly).toBe(true);
  expect(fit.preview).toEqual({ ...otherBase, frontStrandWidth: 83, fringe: before.fringe });
});
