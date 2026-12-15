import { describe, expect, it, vi } from "vitest";
import { applyStoryActionRewrite, parseStoryActionRewrite, requestStoryActionRewrite } from "./story-action-rewrite";
import { requireStoryProductionCut, storyProductionDocument } from "./story-production-test-utils";

const complete = vi.hoisted(() => vi.fn());
vi.mock("../../workspace/server-ai-client", () => ({ completeAutomaticFreeText: complete }));
describe("행동 지문 수정의 검토·적용 경계", () => {
  it("AI 요청은 기존 텍스트 경로를 쓰며 반환만으로 문서를 바꾸지 않는다", async () => {
    const document = storyProductionDocument(); const cut = requireStoryProductionCut(document);
    const before = JSON.stringify(document);
    complete.mockResolvedValueOnce({ ok: true, data: { content: JSON.stringify({ actions: [{ cutId: cut.id, actionSummary: "손을 뻗는다." }], analysis: "행동을 구체화했다." }) } });
    const controller = new AbortController(); const candidate = await requestStoryActionRewrite(document, [cut.id], "구체적으로", controller.signal);
    expect(complete).toHaveBeenCalledWith(expect.stringContaining("행동 지문만"), expect.stringContaining(cut.id), controller.signal);
    expect(JSON.stringify(document)).toBe(before);
    const result = applyStoryActionRewrite(document, candidate);
    expect(result.cuts[0]).toEqual({ ...cut, actionSummary: "손을 뻗는다." });
    expect(result.cuts[0]?.dialogues).toBe(cut.dialogues); expect(result.cuts[0]?.generatedImage).toBe(cut.generatedImage); expect(result.cuts[1]).toBe(document.cuts[1]);
  });
  it("응답의 대사 변경·컷 누락·다른 ID는 strict 계약으로 거절한다", () => {
    const document = storyProductionDocument(); const cut = requireStoryProductionCut(document);
    for (const actions of [[], [{ cutId: "foreign", actionSummary: "행동" }], [{ cutId: cut.id, actionSummary: "행동", dialogues: [] }]]) {
      expect(() => parseStoryActionRewrite({ actions, analysis: "근거" }, document, [cut.id])).toThrow();
    }
  });
  it("검토 중 행동·대사가 바뀌면 이전 후보를 덮어쓰지 않는다", () => {
    const document = storyProductionDocument(); const cut = requireStoryProductionCut(document);
    const candidate = parseStoryActionRewrite({ actions: [{ cutId: cut.id, actionSummary: "후보" }], analysis: "근거" }, document, [cut.id]);
    const changed = { ...document, cuts: document.cuts.map((entry) => entry.id === cut.id ? { ...entry, actionSummary: "수동 수정" } : entry) };
    expect(() => applyStoryActionRewrite(changed, candidate)).toThrow(); expect(changed.cuts[0]?.actionSummary).toBe("수동 수정");
  });
  it("취소된 요청은 실제 텍스트 호출 전에 멈춘다", async () => {
    complete.mockClear(); const document = storyProductionDocument(); const controller = new AbortController(); controller.abort();
    await expect(requestStoryActionRewrite(document, [requireStoryProductionCut(document).id], "행동", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(complete).not.toHaveBeenCalled();
  });
});
