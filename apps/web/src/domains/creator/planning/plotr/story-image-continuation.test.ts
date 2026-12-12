import { describe, expect, it } from "vitest";
import { insertStoryContinuation } from "./story-image-continuation";
import { buildStoryCutImageRequest } from "./story-image-generation";
import { buildStoryDurablePlan } from "./story-durable-image-plan";
import { requireStoryProductionCut, storyProductionDocument } from "./story-production-test-utils";

describe("이전 컷의 실제 이미지에서 이어 그리기", () => {
  it("중간 컷 다음에 빈 컷을 넣고 기존 원본과 뒤 컷을 보존한다", () => {
    const before = storyProductionDocument(); const source = requireStoryProductionCut(before);
    const { document, cut } = insertStoryContinuation(before, source.id, "문을 연다.", "continued");
    expect(document.cuts.map((entry) => entry.id)).toEqual(["panel-1", "continued", "panel-2"]);
    expect(document.cuts.map((entry) => entry.orderIndex)).toEqual([0, 1, 2]);
    expect(cut.generatedImage).toBeUndefined(); expect(cut.renderReady).toBe(false);
    expect(document.cuts[0]?.generatedImage).toBe(source.generatedImage); expect(document.cuts[2]?.generatedImage).toBe(before.cuts[1]?.generatedImage);
  });
  it("실제 원본 바이트가 foreground와 durable 생성 참조에 들어간다", () => {
    const before = storyProductionDocument(); const source = requireStoryProductionCut(before);
    const { document, cut } = insertStoryContinuation(before, source.id, "문을 연다.", "continued");
    const request = buildStoryCutImageRequest(document, cut.id);
    expect(request.references).toContainEqual(expect.objectContaining({ referenceId: `previous-${source.id}`, role: "method", dataUrl: source.generatedImage?.dataUrl }));
    expect(request.prompt).toContain("immediately preceding panel");
    const durable = buildStoryDurablePlan(document, 1); expect(durable.uploads).toHaveLength(1);
    expect(durable.request.items.find((item) => item.kind === "cut")?.references).toContainEqual(expect.objectContaining({ source: "upload", role: "method", id: durable.uploads[0]?.key }));
  });
  it("원본 이미지가 바뀌면 요청 지문이 바뀌어 기존 결과 검증과 연결된다", () => {
    const before = storyProductionDocument(); const source = requireStoryProductionCut(before);
    const { document, cut } = insertStoryContinuation(before, source.id, "문을 연다.", "continued");
    const oldRequest = buildStoryCutImageRequest(document, cut.id);
    const changed = { ...document, cuts: document.cuts.map((entry) => entry.id === source.id && entry.generatedImage ? { ...entry, generatedImage: { ...entry.generatedImage, dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC", prompt: "새 원본", inputFingerprint: "b".repeat(64) } } : entry) };
    expect(buildStoryCutImageRequest(changed, cut.id).inputFingerprint).not.toBe(oldRequest.inputFingerprint);
  });
  it("이전 원본 없음·순서 이동·중복 합성 참조를 이미지 없이 대신 진행하지 않는다", () => {
    const before = storyProductionDocument(); const source = requireStoryProductionCut(before);
    expect(() => insertStoryContinuation({ ...before, cuts: [{ ...source, generatedImage: undefined }] }, source.id, "행동")).toThrow();
    const { document, cut } = insertStoryContinuation(before, source.id, "행동", "continued");
    expect(() => buildStoryCutImageRequest({ ...document, cuts: [...document.cuts].reverse() }, cut.id)).toThrow();
    expect(() => buildStoryCutImageRequest(document, cut.id, { referenceCutIds: [source.id] })).toThrow();
  });
  it("restyle은 계속 기존 원본을 쓰며 과거 continuation 원본을 다시 합성하지 않는다", () => {
    const document = storyProductionDocument(); const source = requireStoryProductionCut(document); const target = requireStoryProductionCut(document, 1);
    const withHistory = { ...document, cuts: [source, { ...target, continuationCutId: source.id }] };
    const request = buildStoryCutImageRequest(withHistory, target.id, { mode: "restyle" });
    expect(request.references.map((reference) => reference.referenceId)).toEqual(["original-composition"]);
    expect(request.references[0]?.dataUrl).toBe(target.generatedImage?.dataUrl);
  });
});
