import { describe, expect, it } from "vitest";
import { mergeStoryProjectAssets } from "./story-project-assets";
import type { PlotrConsistencyAsset } from "./story-beat-types";

const createAsset = (category: PlotrConsistencyAsset["category"], name: string): PlotrConsistencyAsset => ({
  id: crypto.randomUUID(), category, name, visualNote: "", costumeOrMaterial: "", swatchOklch: "oklch(0.5 0.1 250)",
});

describe("다른 프로젝트 소재의 이름 정규화와 원본 보존", () => {
  it("전각·반복 공백·대소문자가 달라도 같은 종류의 기존 소재 ID를 유지한다", () => {
    const existing = { ...createAsset("character", "ＡＬＩＣＥ　 ＫＩＭ"), id: "existing", visualNote: "직접 고친 외형" };
    const imported = { ...createAsset("character", " alice   kim "), referenceImageDataUrl: "data:image/png;base64,AAAA", visualNote: "다른 외형" };
    const result = mergeStoryProjectAssets([existing], [imported], "다른 작품", new Map([[imported.id, existing.id]]));
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "existing", name: existing.name, visualNote: "직접 고친 외형", referenceImageDataUrl: imported.referenceImageDataUrl });
    expect(existing.referenceImageDataUrl).toBeUndefined();
  });
  it("이미 채워진 이미지·메모를 덮어쓰지 않고 다른 종류는 별도 소재로 가져온다", () => {
    const existing = { ...createAsset("character", "민지"), referenceImageDataUrl: "data:image/png;base64,AAAA", costumeOrMaterial: "원래 의상" };
    const incoming = { ...existing, id: "foreign", referenceImageDataUrl: "data:image/png;base64,BBBB", costumeOrMaterial: "다른 의상" };
    const location = createAsset("location", "민지");
    const result = mergeStoryProjectAssets([existing], [incoming, location], "이웃 작품", new Map([[incoming.id, existing.id]]));
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ id: existing.id, referenceImageDataUrl: existing.referenceImageDataUrl, costumeOrMaterial: "원래 의상" });
    expect(result[0]).toBe(existing);
    expect(result[0]?.sourceProjectLabel).toBeUndefined();
    expect(result[1]).toMatchObject({ name: "민지", category: "location" });
    expect(result[1]?.id).not.toBe(location.id);
  });

  it("공백만 추가되는 경우에는 가져온 작품의 이름을 출처로 기록하지 않는다", () => {
    const existing = createAsset("character", "수현");
    const incoming = { ...createAsset("character", "수현"), visualNote: "  ", costumeOrMaterial: "\t" };
    const result = mergeStoryProjectAssets([existing], [incoming], "이전 작품", new Map([[incoming.id, existing.id]]));
    expect(result[0]).toBe(existing);
    expect(result[0]?.sourceProjectLabel).toBeUndefined();
  });

  it("같은 이름이나 같은 원본 ID만으로 합치지 않고 한 번에 가져오는 동명이인도 구분한다", () => {
    const original = createAsset("character", "민지");
    const existing = [original, createAsset("character", "민지 (2)")];
    const copies = mergeStoryProjectAssets(existing, [{ ...original, visualNote: "첫째" }, createAsset("character", "민지")], "원본");
    expect(copies.map((asset) => asset.name)).toEqual(["민지", "민지 (2)", "민지 (3)", "민지 (4)"]);
    expect(new Set(copies.map((asset) => asset.id)).size).toBe(4);
    expect(copies[0]).toBe(original);
    expect(copies[2]).toMatchObject({ visualNote: "첫째", sourceProjectLabel: "원본" });
  });

  it("대상이 바뀌거나 한 번에 두 원본을 같은 대상으로 지정하면 적용하지 않는다", () => {
    const existing = createAsset("character", "다은");
    const first = { ...createAsset("character", "다은"), visualNote: "원본" };
    const second = createAsset("character", "다은");
    const choices = new Map([[first.id, existing.id], [second.id, existing.id]]);
    expect(() => mergeStoryProjectAssets([existing], [first, second], "원본", choices)).toThrow();
    expect(() => mergeStoryProjectAssets([second], [first], "원본", choices)).toThrow();
    expect(() => mergeStoryProjectAssets([existing, second], [first], "원본", choices)).toThrow();
    expect(existing.visualNote).toBe("");
  });

  it("복사본을 더하면 200개를 넘는 경우 원고를 수정하지 않는다", () => {
    const current = Array.from({ length: 200 }, (_, index) => createAsset("character", String(index)));
    expect(() => mergeStoryProjectAssets(current, [createAsset("character", "0")], "원본")).toThrow(/200/);
    expect(current).toHaveLength(200);
  });
});
