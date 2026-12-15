import { describe, expect, it, vi } from "vitest";
import { compareStoryLongImageOverlaps, mapStoryLongImageRect, planStoryLongImageWindows } from "./story-long-image-plan";
import { appendStoryLongImageImport, parseStoryLongImageWindow, storyLongImageDocumentFingerprint, type StoryLongImageCandidate } from "./story-long-image-import";
import { createStoryImageDisclosure } from "./story-image-disclosure";
import { decodeStoryOriginalRaster } from "./story-source-archive";
import { storyProductionDocument, storyProductionPng } from "./story-production-test-utils";

const current = vi.hoisted(() => vi.fn(() => true));
vi.mock("./story-vision-request", () => ({ isStoryVisionSelectionCurrent: current, requestStoryVisionJson: vi.fn() }));
function fixture() {
  const document = storyProductionDocument();
  const candidate: StoryLongImageCandidate = {
    inputFingerprint: storyLongImageDocumentFingerprint(document), source: { width: 1, height: 6_001, fileName: "original.png", sha256: "a".repeat(64) },
    selection: { actorId: "test", authRevision: 1, revision: 1, routeId: "test", consentConfirmed: true },
    panels: [
      { id: "first", windowIndex: 0, rect: { left: 0, top: 5_600, width: 1, height: 1 }, description: "실제 원고 부분", overlaps: ["duplicate"], dataUrl: storyProductionPng },
      { id: "duplicate", windowIndex: 1, rect: { left: 0, top: 5_600, width: 1, height: 1 }, description: "겹치는 원고 부분", overlaps: ["first"], dataUrl: storyProductionPng },
    ],
  };
  return { document, candidate };
}
describe("긴 원고의 원본 좌표와 실제 크롭 검토", () => {
  it("6,000px 이하 창과 정확한 600px 겹침으로 마지막 픽셀까지 포함한다", () => {
    expect(planStoryLongImageWindows(800, 12_001)).toEqual([
      { index: 0, left: 0, top: 0, width: 800, height: 6_000 },
      { index: 1, left: 0, top: 5_400, width: 800, height: 6_000 },
      { index: 2, left: 0, top: 10_800, width: 800, height: 1_201 },
    ]);
    expect(planStoryLongImageWindows(800, 6_000)).toHaveLength(1);
    expect(planStoryLongImageWindows(800, 6_001)[1]?.height).toBe(601);
    expect(() => planStoryLongImageWindows(10_000, 10_000)).toThrow();
  });
  it("AI 좌표는 각 실제 창에서 원본 좌표로 되돌리고 경계 밖 응답은 거절한다", () => {
    const window = { index: 1, left: 0, top: 5_400, width: 800, height: 6_000 };
    expect(mapStoryLongImageRect(window, { x: 0.25, y: 0.25, width: 0.5, height: 0.25 })).toEqual({ left: 200, top: 6_900, width: 400, height: 1_500 });
    expect(() => parseStoryLongImageWindow({ panels: [{ x: 0, y: 0.9, width: 1, height: 0.2, description: "범위 밖" }] }, window)).toThrow();
    expect(() => parseStoryLongImageWindow({ panels: [{ x: 0, y: 0, width: 1, height: 1, description: "컷", dialogue: "새 대사" }] }, window)).toThrow();
  });
  it("겹치는 창의 동일·부분 후보를 지우지 않고 양쪽에 검토 연결을 남긴다", () => {
    const input = [{ id: "a", windowIndex: 0, rect: { left: 0, top: 5_600, width: 800, height: 300 }, description: "컷" },
      { id: "b", windowIndex: 1, rect: { left: 0, top: 5_600, width: 800, height: 300 }, description: "같은 컷" },
      { id: "c", windowIndex: 1, rect: { left: 0, top: 6_000, width: 800, height: 200 }, description: "다음 컷" }];
    const result = compareStoryLongImageOverlaps(input);
    expect(result).toHaveLength(3); expect(result.map((panel) => panel.overlaps)).toEqual([["b"], ["a"], []]);
  });
  it("검토 전 문서는 불변이고 선택한 실제 PNG만 기존 컷 뒤에 추가한다", () => {
    const { document, candidate } = fixture(); const before = JSON.stringify(document);
    expect(() => appendStoryLongImageImport(document, candidate, ["first", "duplicate"], false)).toThrow();
    expect(JSON.stringify(document)).toBe(before);
    const result = appendStoryLongImageImport(document, candidate, ["first"], false, () => "imported");
    expect(result.cuts.slice(0, document.cuts.length)).toEqual(document.cuts);
    const appended = result.cuts.at(-1); expect(appended?.generatedImage?.dataUrl).toBe(storyProductionPng);
    expect(appended?.generatedImage?.origin).toBe("imported"); expect(appended?.dialogues).toEqual([]);
    expect(appended?.importSource).toEqual({ ...candidate.source, rect: candidate.panels[0]?.rect });
  });
  it("원고·인증 변경과 가짜 크롭 치수를 적용 전에 차단한다", () => {
    const { document, candidate } = fixture();
    expect(() => appendStoryLongImageImport({ ...document, title: "바뀐 원고" }, candidate, ["first"], false)).toThrow();
    current.mockReturnValueOnce(false); expect(() => appendStoryLongImageImport(document, candidate, ["first"], false)).toThrow();
    const first = candidate.panels[0]; if (!first) throw new Error("fixture panel");
    expect(() => appendStoryLongImageImport(document, { ...candidate, panels: [{ ...first, rect: { ...first.rect, height: 2 } }] }, ["first"], false)).toThrow();
  });
  it("가져온 원고 크롭을 앱 AI 생성으로 표시하지 않는다", async () => {
    const { document, candidate } = fixture();
    const before = { ...document, cuts: [] };
    const result = appendStoryLongImageImport(before, { ...candidate, inputFingerprint: storyLongImageDocumentFingerprint(before) }, ["first"], false, () => "imported");
    const disclosure = await createStoryImageDisclosure(result, { format: "long-png" }, { bytes: decodeStoryOriginalRaster(storyProductionPng).bytes, mimeType: "image/png", filename: "imported.png", renderedCutCount: 1, previewCutCount: 0 });
    expect(disclosure.aiGeneratedCutCount).toBe(0); expect(disclosure.visibleLabel).toBeNull();
    expect(disclosure.cuts[0]).toMatchObject({ content: "imported", provenance: { origin: "unknown" } });
  });
});
