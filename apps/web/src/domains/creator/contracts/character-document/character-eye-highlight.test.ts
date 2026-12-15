/**
 * 눈 하이라이트 계약(G10): 관대한 정규화, 좌우 대칭, 함께/따로 편집, 저작 문서 V3 의 추가형 필드 왕복.
 */
import { describe, expect, it } from "vitest";

import { createCharacterDocumentV2, projectCharacterRecipeV1 } from "../../character-platform/document/character-document";
import { CHARACTER_SLOT_KINDS, type CharacterRecipe } from "../../character-platform/sculpt-workspace/character-sculpt-contract";

import { migrateCharacterDocumentV2ToV3, parseCharacterDocumentV3, serializeCharacterDocumentV3, validateCharacterDocumentV3 } from "./character-document";
import {
  characterEyeHighlightLookKey,
  DEFAULT_CHARACTER_EYE_HIGHLIGHT,
  DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT,
  editCharacterEyeHighlight,
  mirrorCharacterEyeHighlightSpot,
  sanitizeCharacterEyeHighlightLook,
  sanitizeCharacterEyeHighlightSpot,
} from "./character-eye-highlight";

function documentV3() {
  const recipe: CharacterRecipe = {
    version: 1,
    slots: Object.fromEntries(CHARACTER_SLOT_KINDS.map((slot) => [slot, slot === "accessory" ? [] : null])) as unknown as CharacterRecipe["slots"],
    colors: { skin: null, hairBase: null, hairTip: null, iris: null, top: null, bottom: null, shoes: null },
    handSide: "both",
  };
  return migrateCharacterDocumentV2ToV3(createCharacterDocumentV2({
    documentId: "eye-doc", model: { assetId: "eye-model", assetVersion: "1", contentSha256: null, mode: "compatible" },
    compatibility: { grade: "A", supported: [], partial: [], unsupported: [], sourceRevision: "test" },
    recipe: projectCharacterRecipeV1(recipe), colors: recipe.colors, now: "2026-12-03T00:00:00.000Z",
  }));
}

describe("눈 하이라이트 계약 — 정규화", () => {
  it("객체가 아니면 값이 없는 것으로 읽고, 모르는 모양 · 기준은 기본값으로, 수치는 경계로 자른다", () => {
    expect(sanitizeCharacterEyeHighlightLook(null)).toBeUndefined();
    expect(sanitizeCharacterEyeHighlightLook("screen")).toBeUndefined();
    const look = sanitizeCharacterEyeHighlightLook({
      enabled: true, mode: "orbit", linked: false, mirror: "yes", hideModelHighlight: true,
      left: { shape: "comet", size: 9, opacity: -2, offsetX: 3, offsetY: -3, rotation: 720, flip: true },
      right: { size: Number.NaN },
    });
    expect(look?.mode).toBe("screen");
    expect(look?.linked).toBe(false);
    expect(look?.mirror).toBe(false);
    expect(look?.hideModelHighlight).toBe(true);
    expect(look?.left).toEqual({ shape: "classic-round", size: 3, opacity: 0, offsetX: 1, offsetY: -1, rotation: 180, flip: true });
    expect(look?.right).toEqual(DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT);
  });

  it("슬라이더 잔차를 1e-4 로 반올림해 같은 값은 같은 지문이 된다", () => {
    const a = sanitizeCharacterEyeHighlightSpot({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT, size: 1.2000000001 });
    expect(a.size).toBe(1.2);
    expect(characterEyeHighlightLookKey({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, left: a, right: a }))
      .toBe(characterEyeHighlightLookKey({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, left: { ...a, size: 1.2 }, right: { ...a, size: 1.2 } }));
    expect(characterEyeHighlightLookKey(undefined)).toBe("");
  });
});

describe("눈 하이라이트 계약 — 편집", () => {
  it("좌우 대칭은 가로 위치 · 회전 부호를 바꾸고 모양을 뒤집으며, 두 번 적용하면 원래 값이다", () => {
    const spot = sanitizeCharacterEyeHighlightSpot({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT_SPOT, offsetX: -0.4, rotation: 30 });
    const mirrored = mirrorCharacterEyeHighlightSpot(spot);
    expect(mirrored).toMatchObject({ offsetX: 0.4, rotation: -30, flip: true, offsetY: spot.offsetY, size: spot.size });
    expect(mirrorCharacterEyeHighlightSpot(mirrored)).toEqual(spot);
  });

  it("함께 편집하면 오른눈을 고치고 왼눈을 그대로(대칭이면 대칭으로) 맞춘다", () => {
    const linked = editCharacterEyeHighlight(DEFAULT_CHARACTER_EYE_HIGHLIGHT, { spot: { offsetX: 0.5, shape: "heart-glint" } });
    expect(linked.right).toMatchObject({ offsetX: 0.5, shape: "heart-glint" });
    expect(linked.left).toEqual(linked.right);
    const mirrored = editCharacterEyeHighlight(linked, { look: { mirror: true } });
    expect(mirrored.left).toEqual(mirrorCharacterEyeHighlightSpot(mirrored.right));
    expect(mirrored.left.offsetX).toBe(-0.5);
  });

  it("따로 편집하면 고른 눈만 바꾸고, 대칭 설정은 쓰지 않는다", () => {
    const separate = editCharacterEyeHighlight({ ...DEFAULT_CHARACTER_EYE_HIGHLIGHT, linked: false, mirror: true },
      { spot: { size: 2 }, side: "left" });
    expect(separate.left.size).toBe(2);
    expect(separate.right).toEqual(DEFAULT_CHARACTER_EYE_HIGHLIGHT.right);
  });
});

describe("눈 하이라이트 계약 — 저작 문서 V3", () => {
  it("값이 없는 예전 문서는 그대로 읽히고 필드가 생기지 않는다", () => {
    const document = documentV3();
    expect(document.look.eyeHighlight).toBeUndefined();
    expect(parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(document))).look.eyeHighlight).toBeUndefined();
  });

  it("추가형 필드를 정규화해 직렬화 · 파싱 왕복으로 보존한다", () => {
    const document = documentV3();
    const look = editCharacterEyeHighlight(DEFAULT_CHARACTER_EYE_HIGHLIGHT, { look: { mode: "light", mirror: true }, spot: { size: 1.4 } });
    const withLook = validateCharacterDocumentV3({ ...document, look: { ...document.look, eyeHighlight: look } });
    const restored = parseCharacterDocumentV3(JSON.parse(serializeCharacterDocumentV3(withLook)));
    expect(restored.look.eyeHighlight).toEqual(look);
    const broken = parseCharacterDocumentV3({ ...JSON.parse(serializeCharacterDocumentV3(withLook)), look: { ...withLook.look, eyeHighlight: 7 } });
    expect(broken.look.eyeHighlight).toBeUndefined();
  });
});
