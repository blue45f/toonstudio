import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { Image, encodePng } from "image-js";
import { unzipSync } from "fflate";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrDocumentState, StoryCutImage } from "./story-beat-types";
import { exportStoryImages } from "./story-image-export";
import { decodeStoryOriginalRaster, exportStorySourceArchive } from "./story-source-archive";

const bytes = encodePng(new Image(2, 1, { colorModel: "RGBA", data: Uint8Array.of(80, 40, 20, 255, 20, 80, 40, 255) }));
const dataUrl = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
const generated: StoryCutImage = {
  dataUrl, width: 2, height: 1, model: "test-fixture", prompt: "검증용 원문 프롬프트", provider: "fixture",
  createdAtIso: "2026-12-09T00:00:00.000Z", inputFingerprint: "fixture-fingerprint",
};

function fixture(): PlotrDocumentState {
  const document = createPlotrDocumentFromTemplate("source-archive-test", "rofan");
  const cut = document.cuts[0];
  const asset = document.assets[0];
  if (!cut || !asset) throw new Error("원본 검증용 템플릿이 없어요.");
  return {
    ...document,
    cuts: [{ ...cut, generatedImage: generated, sourceImages: [generated] }],
    assets: [{ ...asset, generatedImage: generated, referenceImageDataUrl: dataUrl }],
    artStyle: { ...document.artStyle, referenceImages: [dataUrl] },
  };
}

describe("원본 출처 ZIP", () => {
  it("모든 출처를 기록하면서 원본 바이트와 실제 SHA-256을 정확히 보존한다", async () => {
    const result = await exportStorySourceArchive(fixture());
    const files = unzipSync(result.bytes);
    const originals = Object.entries(files).filter(([name]) => name.startsWith("originals/"));
    expect(result.sourceImageCount).toBe(5);
    expect(result.uniqueFileCount).toBe(1);
    expect(originals).toHaveLength(1);
    expect(originals[0]?.[1]).toEqual(bytes);
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
    expect(manifest.sources).toHaveLength(5);
    expect(manifest.sources.map((entry: { scope: string }) => entry.scope)).toEqual(["cut", "merged-cut", "asset", "asset-reference", "style-reference"]);
    expect(manifest.sources[0].sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
    expect(manifest.sources[0].generation.prompt).toBe(generated.prompt);
    expect(manifest.provenance).toEqual({ originalBytesPreserved: true, c2paSignatureStatus: "not-verified", synthIdStatus: "not-verified", derivedExportWatermarkPreservation: "not-guaranteed" });
    expect(manifest.integrity.authenticatedSignature).toBe(false);
    expect(Object.keys(files).every((name) => !name.includes("..") && !name.includes("\\"))).toBe(true);
  });

  it("공개 출력 API에서 출처 ZIP이 실제 선택 가능하며 시각 합성기를 호출하지 않는다", async () => {
    const result = await exportStoryImages(fixture(), { format: "source-zip" }, async () => { throw new Error("출처 보관에는 합성하면 안 돼요."); });
    expect(result.filename).toMatch(/-sources\.zip$/u);
    expect(result.renderedCutCount).toBe(0);
    expect(result.sourceImageCount).toBe(5);
  });

  it("생성 컷이 없어도 첨부 원본을 보관한다", async () => {
    const document = fixture();
    const result = await exportStorySourceArchive({ ...document, cuts: [] });
    expect(result.sourceImageCount).toBe(3);
  });

  it("소재를 비우기 직전의 문서 내 원본 스냅샷도 보존한다", async () => {
    const document = fixture();
    const asset = document.assets[0];
    if (!asset) throw new Error("검증할 소재가 없어요.");
    const result = await exportStorySourceArchive({ ...document, cuts: [], artStyle: { ...document.artStyle, referenceImages: [] },
      assets: [{ ...asset, generatedImage: undefined, referenceImageDataUrl: undefined,
        originalVisualSnapshot: { visualNote: "수정 전", costumeOrMaterial: "원본 의상", savedAtIso: generated.createdAtIso, referenceImageDataUrl: dataUrl } }] });
    const files = unzipSync(result.bytes);
    const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
    expect(manifest.sources).toHaveLength(1);
    expect(manifest.sources[0].scope).toBe("asset-snapshot");
    expect(files[manifest.sources[0].path]).toEqual(bytes);
  });

  it.each([
    "https://example.invalid/image.png",
    "blob:https://example.invalid/image",
    "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,AAAA",
    "data:image/jpeg;base64,iVBORw0KGgo=",
  ])("래스터 원본이 아닌 %s를 거부한다", (input) => {
    expect(() => decodeStoryOriginalRaster(input)).toThrow();
  });

  it("실제 원본이 없거나 취소되면 빈 성공 ZIP을 만들지 않는다", async () => {
    await expect(exportStorySourceArchive(createPlotrDocumentFromTemplate("empty-source", "rofan"))).rejects.toThrow("원본");
    const controller = new AbortController();
    await expect(exportStorySourceArchive(fixture(), { signal: controller.signal, onProgress: (completed) => { if (completed === 1) controller.abort(); } })).rejects.toMatchObject({ name: "AbortError" });
  });

  it("원본 한 장의 용량 한도를 해독 전에 검사한다", () => {
    const huge = `data:image/png;base64,${"A".repeat(12 * 1024 * 1024 * 4 / 3 + 4)}`;
    expect(() => decodeStoryOriginalRaster(huge)).toThrow("12 MiB");
  });
});
