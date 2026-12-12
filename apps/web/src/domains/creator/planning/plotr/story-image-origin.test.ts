import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { validateStoryDocument } from "./story-document-validation";
import { createStoryImageDisclosure } from "./story-image-disclosure";
import { isStoryAiGeneratedImage } from "./story-image-origin";
import { storyNativeImagePlacement } from "./story-native-image-placement";
import { decodeStoryOriginalRaster, exportStorySourceArchive } from "./story-source-archive";
import { requireStoryProductionCut, storyProductionDocument, storyProductionPng } from "./story-production-test-utils";

describe("가져온 원고와 네이티브 렌더의 출처 보존", () => {
  it.each(["imported", "rendered"] as const)("%s 원본은 저장 후에도 비AI 출처를 유지한다", async (origin) => {
    const before = storyProductionDocument(); const source = requireStoryProductionCut(before); if (!source.generatedImage) throw new Error("원본 fixture 없음");
    const cut = { ...source, generatedImage: { ...source.generatedImage, origin } };
    const document = validateStoryDocument({ ...before, cuts: [cut] });
    const disclosure = await createStoryImageDisclosure(document, { format: "long-png" }, { bytes: decodeStoryOriginalRaster(storyProductionPng).bytes, filename: "output.png", mimeType: "image/png", renderedCutCount: 1, previewCutCount: 0 });
    expect(document.cuts[0]?.generatedImage?.origin).toBe(origin); expect(disclosure.aiGeneratedCutCount).toBe(0); expect(disclosure.visibleLabel).toBeNull();
    expect(disclosure.cuts[0]).toMatchObject({ content: origin, provenance: { origin: "unknown" } });
    const image = storyNativeImagePlacement(cut, "page", 128).elements.find((element) => element.type === "image");
    expect(image?.aiProvenance).toBeUndefined(); expect(isStoryAiGeneratedImage(cut.generatedImage)).toBe(false);
    expect(isStoryAiGeneratedImage(source.generatedImage)).toBe(true);
  });
  it("원고 크롭 ZIP은 정확한 PNG 바이트와 전체 원고 해시·원본 좌표를 보존한다", async () => {
    const before = storyProductionDocument(); const source = requireStoryProductionCut(before); if (!source.generatedImage) throw new Error("원본 fixture 없음");
    const importSource = { sha256: "a".repeat(64), fileName: "manuscript.png", width: 800, height: 6000, rect: { left: 300, top: 5600, width: 1, height: 1 } };
    const document = validateStoryDocument({ ...before, cuts: [{ ...source, generatedImage: { ...source.generatedImage, origin: "imported" }, importSource }] });
    const archive = unzipSync((await exportStorySourceArchive(document)).bytes); const manifestBytes = archive["manifest.json"]; if (!manifestBytes) throw new Error("출처 목록 없음");
    const manifest = JSON.parse(strFromU8(manifestBytes));
    expect(manifest.sources[0].imported.source).toEqual(importSource); expect(manifest.sources[0].generation).toBeUndefined();
    expect(archive[manifest.sources[0].path]).toEqual(decodeStoryOriginalRaster(storyProductionPng).bytes);
  });
  it("원본 밖 좌표·픽셀 상한·현재 크롭과 불일치한 영수증은 저장 전에 거절한다", () => {
    const document = storyProductionDocument(); const cut = requireStoryProductionCut(document); if (!cut.generatedImage) throw new Error("원본 fixture 없음");
    const base = { sha256: "a".repeat(64), fileName: "source.png", width: 100, height: 100, rect: { left: 0, top: 0, width: 1, height: 1 } };
    for (const importSource of [{ ...base, rect: { ...base.rect, top: 100 } }, { ...base, width: 100000, height: 100000 }, { ...base, rect: { ...base.rect, width: 2 } }]) {
      expect(() => validateStoryDocument({ ...document, cuts: [{ ...cut, generatedImage: { ...cut.generatedImage, origin: "imported" }, importSource }] })).toThrow();
    }
  });
});
