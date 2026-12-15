import { describe, expect, it } from "vitest";
import { sha256HexPortable } from "@/shared/lib/sha256-portable";
import { blankDrawingStyle } from "../../ai/studio-drawing-style-model";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { buildStoryCutImageRequest, buildStoryAssetImageRequest } from "./story-image-generation";
import { buildStoryDurablePlan } from "./story-durable-image-plan";
import { validateStoryDocument } from "./story-document-validation";
import { applyStoryStyleRecipe, describeStoryStyle, type StoryStyleAnalysis } from "./story-style-recipe";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==";
const recipe: StoryStyleAnalysis["recipe"] = { name: "작업실 화풍", line: "얇은 잉크선", figure: "웹툰 비례", color: "청록 셀 채색", texture: "종이 질감", background: "차분한 실내",
  visualProfile: { lineWeight: 2.5, proportionStyle: "webtoon", coloringTone: "cel", textureGrain: 20, backgroundAtmosphere: "은은한 빛" } };

describe("검토한 화풍 특징의 실제 생성·저장 연결", () => {
  it("기존 문서를 그대로 읽으며 선택 적용 후 참조와 생성 원본의 바이트를 보존한다", () => {
    const base = createPlotrDocumentFromTemplate("style-project", "rofan");
    expect(validateStoryDocument(base).artStyle.traitRecipe).toBeUndefined(); const first = base.cuts[0]; if (!first) throw new Error("컷 fixture가 필요해요.");
    const generatedImage = { dataUrl: png, width: 1, height: 1, model: "fixture", prompt: "original", inputFingerprint: "original", createdAtIso: "2026-12-09T00:00:00.000Z" };
    const original = { ...base, artStyle: { ...base.artStyle, referenceImages: [png] }, cuts: [{ ...first, generatedImage }] };
    const beforeHash = sha256HexPortable(new TextEncoder().encode(JSON.stringify(original)));
    const next = applyStoryStyleRecipe(original, recipe); const restored = validateStoryDocument(JSON.parse(JSON.stringify(next)));
    expect(next.artStyle).toMatchObject({ presetId: "custom", labelKo: recipe.name, ...recipe.visualProfile, traitRecipe: recipe, referenceImages: [png] });
    expect(restored.artStyle.traitRecipe).toEqual(recipe); expect(restored.cuts[0]?.generatedImage?.dataUrl).toBe(png);
    expect(next.cuts).toBe(original.cuts); expect(next.assets).toBe(original.assets); expect(next.rawScript).toBe(original.rawScript);
    expect(sha256HexPortable(new TextEncoder().encode(JSON.stringify(original)))).toBe(beforeHash);
  });

  it("적용한 특징은 컷·소재·백그라운드 큐의 실제 요청 지시에 모두 들어간다", () => {
    const base = createPlotrDocumentFromTemplate("style-project", "rofan"); const first = base.cuts[0]; const asset = base.assets[0]; if (!first || !asset) throw new Error("생성 fixture가 필요해요.");
    const document = applyStoryStyleRecipe({ ...base, cuts: [{ ...first, referencedAssetIds: [asset.id] }], assets: [asset] }, recipe);
    const cutRequest = buildStoryCutImageRequest({ ...document, assets: [{ ...asset, referenceImageDataUrl: png }] }, first.id);
    const assetRequest = buildStoryAssetImageRequest(document, asset.id); const durable = buildStoryDurablePlan(document, 1);
    for (const prompt of [cutRequest.prompt, assetRequest.prompt, ...durable.request.items.map((item) => item.prompt)]) {
      for (const trait of [recipe.line, recipe.figure, recipe.color, recipe.texture, recipe.background]) expect(prompt).toContain(trait);
      expect(prompt).not.toContain(png);
    }
    expect(cutRequest.references.some((reference) => reference.role === "style")).toBe(false);
  });

  it("특징만 저장된 레거시 recipe도 가져오되 존재하지 않는 참조나 오래된 숫자를 만들어 내지 않는다", () => {
    const base = createPlotrDocumentFromTemplate("style-project", "rofan");
    const next = applyStoryStyleRecipe(base, { ...blankDrawingStyle, name: "먹선", line: "잔잔한 먹선" });
    expect(next.artStyle.referenceImages).toBeUndefined(); expect(describeStoryStyle(next.artStyle)).toContain("잔잔한 먹선");
    expect(describeStoryStyle(next.artStyle)).not.toContain("Visual profile"); expect(describeStoryStyle(next.artStyle)).not.toContain("reference");
    const changed = { ...applyStoryStyleRecipe(base, recipe).artStyle, lineWeight: 6 };
    expect(describeStoryStyle(changed)).toContain('"lineWeight":6');
  });

  it("저장된 recipe의 잘못된 수치와 빈 내용은 원고 검증에서 거부한다", () => {
    const base = createPlotrDocumentFromTemplate("style-project", "rofan"); const next = applyStoryStyleRecipe(base, recipe);
    expect(() => validateStoryDocument({ ...next, artStyle: { ...next.artStyle, traitRecipe: { ...recipe, visualProfile: { ...recipe.visualProfile, textureGrain: 101 } } } })).toThrow();
    expect(() => applyStoryStyleRecipe(base, blankDrawingStyle)).toThrow(); expect(base.artStyle.traitRecipe).toBeUndefined();
  });
});
