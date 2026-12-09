import { describe, expect, it } from "vitest";
import { mergeStoryProjectAssets } from "./story-project-assets";
import type { PlotrConsistencyAsset } from "./plotr-types";

const createAsset = (category: PlotrConsistencyAsset["category"], name: string): PlotrConsistencyAsset => ({
  id: crypto.randomUUID(), category, name, visualNote: "", costumeOrMaterial: "", swatchOklch: "oklch(0.5 0.1 250)",
});

describe("다른 프로젝트 소재의 이름 정규화와 원본 보존", () => {
  it("전각·반복 공백·대소문자가 달라도 같은 종류의 기존 소재 ID를 유지한다", () => {
    const existing = { ...createAsset("character", "ＡＬＩＣＥ　 ＫＩＭ"), id: "existing", visualNote: "직접 고친 외형" };
    const imported = { ...createAsset("character", " alice   kim "), referenceImageDataUrl: "data:image/png;base64,AAAA", visualNote: "다른 외형" };
    const result = mergeStoryProjectAssets([existing], [imported], "다른 작품");
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: "existing", name: existing.name, visualNote: "직접 고친 외형", referenceImageDataUrl: imported.referenceImageDataUrl });
    expect(existing.referenceImageDataUrl).toBeUndefined();
  });
  it("이미 채워진 이미지·메모를 덮어쓰지 않고 다른 종류는 별도 소재로 가져온다", () => {
    const existing = { ...createAsset("character", "민지"), referenceImageDataUrl: "data:image/png;base64,AAAA", costumeOrMaterial: "원래 의상" };
    const incoming = { ...existing, id: "foreign", referenceImageDataUrl: "data:image/png;base64,BBBB", costumeOrMaterial: "다른 의상" };
    const location = createAsset("location", "민지");
    const result = mergeStoryProjectAssets([existing], [incoming, location], "이웃 작품");
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ id: existing.id, referenceImageDataUrl: existing.referenceImageDataUrl, costumeOrMaterial: "원래 의상" });
    expect(result[1]).toMatchObject({ name: "민지", category: "location" });
    expect(result[1]?.id).not.toBe(location.id);
  });
});
