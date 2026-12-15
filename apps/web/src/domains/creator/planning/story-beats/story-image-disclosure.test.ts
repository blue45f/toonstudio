import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import { createStoryRaster } from "./story-export-raster";
import { exportStoryImages } from "./story-image-export";
import type { StoryCutRenderer } from "./story-image-export-renderer";
import { decodeStoryOriginalRaster } from "./story-source-archive";

const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j+XcAAAAASUVORK5CYII=";
const renderer: StoryCutRenderer = async (_doc, cut, options) => ({ ...createStoryRaster(options.widthPx ?? 128, 8), cutId: cut.id, preview: !cut.generatedImage, layers: [] });
function document() {
  const value = createPlotrDocumentFromTemplate("disclosure", "rofan"); const first = value.cuts[0]; if (!first) throw new Error("fixture cut");
  return { ...value, cuts: [{ ...first, generatedImage: { dataUrl: png, width: 1, height: 1, model: "fixture", provider: "fixture", prompt: "원본 프롬프트는 원본 ZIP에 보존", createdAtIso: "2026-12-09T00:00:00Z", inputFingerprint: "a".repeat(64) } }] };
}
describe("정지 출력의 서명하지 않은 실제 파일 연결", () => {
  it("실제 인코딩 결과·원본의 SHA와 AI 표시 기록을 함께 반환한다", async () => {
    const value = document(); const before = JSON.stringify(value);
    const result = await exportStoryImages(value, { format: "panels-png-zip", widthPx: 128 }, renderer);
    const record = result.disclosure; if (!record) throw new Error("출처 기록 없음");
    expect(record.output.requestedWidthPx).toBe(128); expect(record.output).not.toHaveProperty("widthPx");
    expect(record.output.sha256).toBe(createHash("sha256").update(result.bytes).digest("hex"));
    expect(record.cuts[0]?.provenance?.sourceSha256).toBe(createHash("sha256").update(decodeStoryOriginalRaster(png).bytes).digest("hex"));
    expect(record.cuts[0]?.provenance?.inputFingerprint).toBe("a".repeat(64)); expect(record.cuts[0]?.omittedLegacyFields).toEqual([]);
    expect(record.visibleLabel).toBe("AI GENERATED"); expect(record.verification.authenticatedSignature).toBe(false);
    expect(record.verification.c2paSignatureStatus).toBe("not-verified"); expect(record.verification.synthIdStatus).toBe("not-verified");
    expect(JSON.stringify(value)).toBe(before); expect(JSON.stringify(record)).not.toContain("원본 프롬프트는");
  });
  it("오래된 비표준 지문을 인증된 해시로 위장하지 않고 누락 필드를 명시한다", async () => {
    const value = document(); const first = value.cuts[0]; if (!first?.generatedImage) throw new Error("fixture image");
    const result = await exportStoryImages({ ...value, cuts: [{ ...first, generatedImage: { ...first.generatedImage, inputFingerprint: "legacy input" } }] }, { format: "long-png", widthPx: 128 }, renderer);
    expect(result.disclosure?.cuts[0]?.omittedLegacyFields).toEqual(["inputFingerprint"]);
    expect(result.disclosure?.cuts[0]?.provenance?.inputFingerprint).toBeUndefined();
  });
  it("생성 이미지가 없는 구도 미리보기에는 AI 생성 표시를 붙이지 않는다", async () => {
    const value = document(); const first = value.cuts[0]; if (!first) throw new Error("fixture cut");
    const result = await exportStoryImages({ ...value, cuts: [{ ...first, generatedImage: undefined }] }, { format: "long-png", widthPx: 128 }, renderer);
    expect(result.disclosure?.visibleLabel).toBeNull(); expect(result.disclosure?.cuts[0]?.content).toBe("composition-preview");
    expect(result.disclosure?.cuts[0]?.provenance).toBeUndefined();
  });
});
