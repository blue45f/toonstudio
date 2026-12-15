import { describe, expect, it } from "vitest";
import type { PlotrConsistencyAsset } from "./story-beat-types";
import { appendStoryCharacterGroup, parseStoryCharacterGroup, storyCharacterNameKey } from "./story-character-group";
import { storyProductionDocument } from "./story-production-test-utils";

const members = (count: number) => Array.from({ length: count }, (_, index) => ({ name: `인물 ${index + 1}`, visualNote: `외형 ${index + 1}`, costumeOrMaterial: "일상복" }));
const asset = (index: number): PlotrConsistencyAsset => ({ id: `asset-${index}`, name: `기존 ${index}`, category: "character", visualNote: "보존", costumeOrMaterial: "옷", swatchOklch: "oklch(0.5 0.1 0)" });
describe("단체 인물 후보의 원자적 추가", () => {
  it.each([2, 12])("%i명 후보를 기존 소재 뒤에 추가하고 원래 객체를 보존한다", (count) => {
    const document = { ...storyProductionDocument(), assets: [asset(1)] };
    const candidate = parseStoryCharacterGroup({ characters: members(count) }, document, count);
    let next = 0; const applied = appendStoryCharacterGroup(document, candidate, () => `new-${++next}`);
    expect(applied.assets).toHaveLength(count + 1); expect(applied.assets[0]).toBe(document.assets[0]); expect(document.assets).toHaveLength(1);
    expect(applied.assets.slice(1).every((value) => value.category === "character" && !value.generatedImage)).toBe(true);
  });
  it("NFKC 전각·반각과 공백·대소문자 중복을 기존 소재와 후보 사이에서 함께 막는다", () => {
    const document = { ...storyProductionDocument(), assets: [{ ...asset(1), name: "Ａｌｉｃｅ　Ｋ" }] };
    expect(storyCharacterNameKey(" Alice   K ")).toBe(storyCharacterNameKey("Ａｌｉｃｅ　Ｋ"));
    expect(() => parseStoryCharacterGroup({ characters: [{ ...members(2)[0], name: "alice k" }, members(2)[1]] }, document, 2)).toThrow();
    expect(() => parseStoryCharacterGroup({ characters: [{ ...members(2)[0], name: "Ａ" }, { ...members(2)[1], name: "a" }] }, storyProductionDocument(), 2)).toThrow();
  });
  it("1·13명·요청 인원 불일치는 수량을 임의 보정하지 않고 거절한다", () => {
    for (const count of [1, 13]) expect(() => parseStoryCharacterGroup({ characters: members(count) }, storyProductionDocument(), count)).toThrow();
    expect(() => parseStoryCharacterGroup({ characters: members(2) }, storyProductionDocument(), 3)).toThrow();
  });
  it("1,998+2만 허용하며 2,000개 한도에서 일부만 추가하지 않는다", () => {
    const document = { ...storyProductionDocument(), assets: Array.from({ length: 1_998 }, (_, index) => asset(index)) };
    const candidate = parseStoryCharacterGroup({ characters: members(2) }, document, 2); let next = 0;
    expect(appendStoryCharacterGroup(document, candidate, () => `new-${++next}`).assets).toHaveLength(2_000);
    expect(() => parseStoryCharacterGroup({ characters: members(2) }, { ...document, assets: [...document.assets, asset(1_999)] }, 2)).toThrow();
    expect(document.assets).toHaveLength(1_998);
  });
  it("목록 변경·새 ID 충돌 때 기존 문서 전체가 그대로 남는다", () => {
    const document = { ...storyProductionDocument(), assets: [asset(1)] };
    const candidate = parseStoryCharacterGroup({ characters: members(2) }, document, 2);
    expect(() => appendStoryCharacterGroup({ ...document, assets: [asset(2)] }, candidate)).toThrow();
    expect(() => appendStoryCharacterGroup(document, candidate, () => "asset-1")).toThrow();
    expect(() => appendStoryCharacterGroup(document, candidate, () => "   ")).toThrow();
    expect(document.assets).toEqual([asset(1)]);
  });
});
