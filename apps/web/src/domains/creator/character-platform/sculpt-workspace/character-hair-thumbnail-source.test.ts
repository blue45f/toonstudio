import { describe, expect, it } from "vitest";

import { createAvatarForgeState } from "../../vrm/studio-vrm-avatar-forge";

import {
  characterHairThumbnailKey,
  matchesCharacterHairExample,
  resolveCharacterHairCardParams,
  type CharacterHairPreviewSpec,
} from "./character-hair-thumbnail-source";
import { CHARACTER_SLOT_CATALOG } from "./character-sculpt-catalog";

import type { StudioVrmHeadFit } from "../../vrm/studio-vrm-head-fit";

function hairCard(style: string): CharacterHairPreviewSpec {
  const entry = CHARACTER_SLOT_CATALOG.entries.find(
    (item) => item.preview.kind === "hair" && item.preview.style === style,
  );
  if (!entry || entry.preview.kind !== "hair") throw new Error(`헤어 카드 없음: ${style}`);
  return entry.preview;
}

const HEAD: StudioVrmHeadFit = {
  source: "mesh",
  center: [0, 0.086, -0.003],
  eyeCenter: [0, 0.0626, 0.0214],
  radiusX: 0.103,
  radiusY: 0.134,
  radiusZ: 0.119,
  faceFront: 0.104,
  frontSign: 1,
};

describe("헤어 카드 실제 렌더 썸네일(A-07)", () => {
  it("선택된 카드는 지금 헤어 그대로, 다른 카드는 지금 색 + 그 카드의 스타일 형태로 그린다", () => {
    const live = {
      ...createAvatarForgeState().hair,
      style: "bob" as const,
      baseColor: "#123456",
      tipColor: "#abcdef",
      accentMode: "streak" as const,
      accentColor: "#ff0088",
      length: 1.33,
      backPart: "back-low-bun" as const,
      sideTint: "#cc2244",
    };
    expect(resolveCharacterHairCardParams(hairCard("bob"), live, true)).toBe(live);
    const other = resolveCharacterHairCardParams(hairCard("ponytail"), live, false);
    expect(other.style).toBe("ponytail");
    expect(other.backPart).toBeUndefined();
    expect(other.sideTint).toBeUndefined();
    // 색·하이라이트는 지금 헤어를 따른다(카드와 실제 렌더의 색이 어긋나지 않게).
    expect(other.baseColor).toBe("#123456");
    expect(other.tipColor).toBe("#abcdef");
    expect(other.accentMode).toBe("streak");
    expect(other.accentColor).toBe("#ff0088");
    // 형태는 카드 레시피를 따른다(포니테일은 묶음 높이를 가진다).
    expect(other.tailHeight).toBeTypeOf("number");
  });

  it("렌더 캐시 키는 헤어 형태·색과 두상(실측 반경·얼굴 앞면)이 바뀌면 달라지고, 좌우 대칭 두상은 같다", () => {
    const hair = resolveCharacterHairCardParams(hairCard("short"), null, false);
    const base = characterHairThumbnailKey(hair, HEAD);
    expect(characterHairThumbnailKey(hair, HEAD)).toBe(base);
    expect(characterHairThumbnailKey(hair, { ...HEAD, eyeCenter: [0, 0.09, 0.02] })).not.toBe(base);
    expect(characterHairThumbnailKey({ ...hair, baseColor: "#000000" }, HEAD)).not.toBe(base);
    expect(characterHairThumbnailKey(hair, { ...HEAD, radiusX: 0.12 })).not.toBe(base);
    expect(characterHairThumbnailKey(hair, { ...HEAD, faceFront: 0.11 })).not.toBe(base);
    expect(characterHairThumbnailKey(hair, null)).not.toBe(base);
    // VRM0(−z 얼굴) 두상은 카드에서 앞으로 돌려 찍으므로 같은 그림이다.
    expect(characterHairThumbnailKey(hair, { ...HEAD, center: [0, 0.086, 0.003], frontSign: -1 })).toBe(base);
  });
});

describe("예시 사진과 지금 헤어의 구분", () => {
  it.each(["comma", "crop", "quiff"])("%s의 기본 두 색은 촬영 카드, 부위 교체와 염색은 현재 두상으로 그린다", style => {
    const spec = hairCard(style);
    const origin = { baseColor: "#0d1727", tipColor: "#273f75" };
    const live = resolveCharacterHairCardParams(spec, createAvatarForgeState().hair, false, origin);
    expect(live).toMatchObject({ ...origin, style, replaceOriginal: true, bangStyle: spec.bangStyle });
    expect(matchesCharacterHairExample(spec, live, true, origin)).toBe(true);
    for (const patch of [{ fringe: 1.12 }, { frontPart: "front-m-bang" }, { backTint: "#aaccee" }] as const) {
      const edited = { ...live, ...patch };
      expect(matchesCharacterHairExample(spec, edited, true, origin)).toBe(false);
      expect(characterHairThumbnailKey(edited, HEAD)).not.toBe(characterHairThumbnailKey(live, HEAD));
    }
  });

  it("염색과 조형을 반영하고 원본을 겹쳐 보는 경우도 따로 그린다", () => {
    const spec = hairCard("bob");
    const bob = resolveCharacterHairCardParams(spec, null, false);
    expect(matchesCharacterHairExample(spec, null, false)).toBe(true);
    expect(matchesCharacterHairExample(spec, bob, true)).toBe(true);
    expect(matchesCharacterHairExample(spec, { ...bob, length: bob.length * 0.8 }, true)).toBe(false);
    expect(matchesCharacterHairExample(spec, { ...bob, sideTint: "#88dd66" }, true)).toBe(false);
    expect(matchesCharacterHairExample(spec, { ...bob, replaceOriginal: false }, true)).toBe(false);
    expect(matchesCharacterHairExample(spec, { ...bob, tipColor: "#556677" }, false)).toBe(false);
  });

  it("첫 적용 때 물려받는 원래 두 색은 예시와 일치하고 한쪽만 염색하거나 다른 모델로 바꾸면 분리한다", () => {
    const spec = hairCard("short");
    const original = createAvatarForgeState().hair;
    const chestnut = { baseColor: "#654535", tipColor: "#a57655" };
    const ink = { baseColor: "#1f2542", tipColor: "#485789" };
    const inherited = resolveCharacterHairCardParams(spec, original, false, chestnut);
    expect(inherited).toMatchObject({ ...chestnut, replaceOriginal: true });
    expect(matchesCharacterHairExample(spec, original, false, chestnut)).toBe(true);
    expect(matchesCharacterHairExample(spec, inherited, true, chestnut)).toBe(true);
    expect(matchesCharacterHairExample(spec, inherited, true, ink)).toBe(false);
    for (const patch of [{ baseColor: ink.baseColor }, { tipColor: ink.tipColor }, { sideTint: ink.baseColor }, { replaceOriginal: false }]) {
      expect(matchesCharacterHairExample(spec, { ...inherited, ...patch }, true, chestnut)).toBe(false);
    }
    expect(matchesCharacterHairExample(spec, inherited, true, chestnut)).toBe(true);
    expect(matchesCharacterHairExample(hairCard("bob"), inherited, false, chestnut)).toBe(true);
    expect(matchesCharacterHairExample(hairCard("none"), inherited, false, ink)).toBe(true);
  });

  it("캐릭터와 헤어가 같아도 정면과 측면, 뒷모습을 따로 저장한다", () => {
    const params = resolveCharacterHairCardParams(hairCard("twintail"), null, false);
    expect(new Set([
      characterHairThumbnailKey(params, null), characterHairThumbnailKey(params, null, "hair-profile"),
      characterHairThumbnailKey(params, null, "hair-back"),
    ]).size).toBe(3);
  });
});
