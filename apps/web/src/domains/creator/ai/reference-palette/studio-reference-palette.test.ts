import { describe, expect, it } from "vitest";

import { composeColorizeContextPrompt } from "../studio-ai-context-prompt";
import {
  addReferencePaletteRegions, applyReferencePalettePrompt, createReferencePaletteRegions,
  fitReferencePalettePrompt, parseReferencePalettePrompt, REFERENCE_PALETTE_END,
  REFERENCE_PALETTE_FILE_MAX_BYTES, REFERENCE_PALETTE_PROMPT_MAX, REFERENCE_PALETTE_START,
  removeReferencePalettePrompt, serializeReferencePalette, validateReferencePaletteFile,
  validateReferencePaletteRegions,
} from "./studio-reference-palette";

const regions = Array.from({ length: 16 }, (_, index) => ({
  region: "region_" + index + "_long_name",
  color: "#" + (index * 3217).toString(16).padStart(6, "0"),
}));

function applied(base = "셀 채색") {
  const result = applyReferencePalettePrompt(base, regions);
  if (!result.ok) throw new Error(result.error);
  return result.value;
}

describe("참조 배색 조건", () => {
  it("기본 8부위는 색을 임의 추론하지 않고 미지정으로 시작한다", () => {
    expect(createReferencePaletteRegions().map((entry) => entry.region)).toEqual([
      "hair", "skin", "eyes", "mouth", "top", "bottom", "accessory", "background",
    ]);
    expect(createReferencePaletteRegions().every((entry) => entry.color === null)).toBe(true);
    expect(serializeReferencePalette(createReferencePaletteRegions())).toEqual({ ok: true, value: "" });
  });

  it("정규화된 중복을 무시하고 16부위를 넘기면 일부도 추가하지 않는다", () => {
    const defaults = createReferencePaletteRegions();
    const result = addReferencePaletteRegions(defaults, " HAIR, ｈａｉｒ, 신발, 신발 ");
    expect(result.ok && result.value.length).toBe(9);
    expect(addReferencePaletteRegions(regions, "new_region")).toEqual({ ok: false, error: "tooManyRegions" });
    expect(regions).toHaveLength(16);
  });

  it("부위와 색상 문법을 검증해 조건 구분자가 이름에 끼어들지 못한다", () => {
    expect(addReferencePaletteRegions([], "hair=#000000")).toEqual({ ok: false, error: "invalidRegion" });
    expect(addReferencePaletteRegions([], "a".repeat(25))).toEqual({ ok: false, error: "invalidRegion" });
    expect(validateReferencePaletteRegions([{ region: "hair", color: "red" }])).toEqual({ ok: false, error: "invalidColor" });
    expect(validateReferencePaletteRegions([{ region: "hair", color: "#FFFFFF" }, { region: "HAIR", color: null }]))
      .toEqual({ ok: false, error: "duplicateRegion" });
  });

  it("배색을 반복 적용하거나 교체해도 조건 블록을 하나만 유지한다", () => {
    const prompt = applied();
    expect(applyReferencePalettePrompt(prompt, regions)).toEqual({ ok: true, value: prompt });
    const replacement = applyReferencePalettePrompt(prompt, [{ region: "hair", color: "#ABCDEF" }]);
    expect(replacement.ok && replacement.value).toBe("셀 채색\n\n[Region colors]\nhair=#abcdef\n[/Region colors]");
    expect(applyReferencePalettePrompt(prompt, [])).toEqual({ ok: true, value: "셀 채색" });
  });

  it("자유 지시300자를 유지하며 맥락 합성 뒤 16부위를 모두 보존한다", () => {
    const prompt = composeColorizeContextPrompt({ basePrompt: applied("x".repeat(300)), hintFragments: ["추가 지시"] });
    expect(prompt.length).toBeLessThanOrEqual(REFERENCE_PALETTE_PROMPT_MAX);
    for (const entry of regions) expect(prompt).toContain(entry.region + "=" + entry.color);
    expect(parseReferencePalettePrompt(prompt)).toMatchObject({ ok: true, value: { basePrompt: "x".repeat(300), regions } });
    expect(composeColorizeContextPrompt({ basePrompt: "x".repeat(500) })).toHaveLength(300);
    expect(applyReferencePalettePrompt("x".repeat(301), regions)).toEqual({ ok: false, error: "promptTooLong" });
  });

  it.each([
    REFERENCE_PALETTE_START + "\nhair=#112233",
    REFERENCE_PALETTE_START + "\nhair=#123\n" + REFERENCE_PALETTE_END,
    REFERENCE_PALETTE_START + "\nhair=#112233; HAIR=#334455\n" + REFERENCE_PALETTE_END,
    applied() + "\n" + applied(),
  ])("깨진 조건은 부분 채색 지시로 조용히 보내지 않는다: %s", (prompt) => {
    expect(parseReferencePalettePrompt(prompt).ok).toBe(false);
    expect(composeColorizeContextPrompt({ basePrompt: prompt })).toBe("");
    expect(fitReferencePalettePrompt(prompt, 1_200)).toBe("");
  });

  it("서버 예산이 작아져도 배색 전체를 보존하고 자유 지시만 줄인다", () => {
    const block = serializeReferencePalette(regions);
    if (!block.ok) throw new Error(block.error);
    const prompt = applied("x".repeat(300));
    expect(fitReferencePalettePrompt(prompt, block.value.length)).toBe(block.value);
    expect(fitReferencePalettePrompt(prompt, block.value.length - 1)).toBe("");
    expect(removeReferencePalettePrompt("지시\n\n[Region colors]\nhair=#112233")).toBe("지시");
  });
});

describe("참조 파일 사전 검사", () => {
  it.each(["image/png", "image/jpeg", "image/webp", "image/gif"])("허용 형식 %s의5MB 경계를 처리한다", (type) => {
    expect(validateReferencePaletteFile({ type, size: REFERENCE_PALETTE_FILE_MAX_BYTES })).toBeNull();
    expect(validateReferencePaletteFile({ type, size: REFERENCE_PALETTE_FILE_MAX_BYTES + 1 })).toBe("largeFile");
  });

  it("빈 파일과 비이미지는 디코딩 전에 거절한다", () => {
    expect(validateReferencePaletteFile({ type: "image/png", size: 0 })).toBe("emptyFile");
    expect(validateReferencePaletteFile({ type: "image/svg+xml", size: 500 })).toBe("unsupportedFile");
    expect(validateReferencePaletteFile({ type: "text/plain", size: 500 })).toBe("unsupportedFile");
  });
});
