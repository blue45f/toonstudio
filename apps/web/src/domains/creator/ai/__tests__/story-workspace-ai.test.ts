import { beforeEach, describe, expect, it, vi } from "vitest";

import { generateStoryWorkspaceText } from "../story-workspace-ai";
import type { StudioServerAiCompletion, StudioServerAiResult } from "../../studio-server-ai-client";

const { complete } = vi.hoisted(() => ({ complete: vi.fn<() => Promise<StudioServerAiResult<StudioServerAiCompletion>>>() }));
vi.mock("../../studio-server-ai-client", () => ({ completeStudioServerText: complete }));

beforeEach(() => { complete.mockReset(); });

function request(text = "이 이야기를 이어 주세요") {
  return { prompt: text, agentCategory: "webtoon" as const, concepts: [], canvasText: "기존 원고", signal: new AbortController().signal };
}

describe("스토리 AI 요청", () => {
  it("기존 서버 AI 경로에 원고와 취소 신호를 보내고 응답 본문을 돌려준다", async () => {
    complete.mockResolvedValue({ ok: true, data: { content: "  다음 장면  ", model: "configured-model", provider: "user" } });
    const input = request();
    expect(await generateStoryWorkspaceText(input)).toBe("다음 장면");
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ task: "scenario", promptVersion: 1, user: expect.stringContaining("기존 원고") }), input.signal);
  });

  it("이어 쓰기에서 원문과 지시를 보내고 다음 컷의 새 문단만 요청한다", async () => {
    complete.mockResolvedValue({ ok: true, data: { content: "다음 장면", model: "configured-model", provider: "user" } });
    const input = { ...request("역에서 시작해 주세요"), intent: "continue" as const };
    expect(await generateStoryWorkspaceText(input)).toBe("다음 장면");
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({
      user: expect.stringContaining("역에서 시작해 주세요"),
      system: expect.stringContaining("마지막 컷의 다음 번호"),
    }), input.signal);
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ user: expect.stringContaining("기존 원고") }), input.signal);
  });

  it("이어 쓸 원고가 없으면 AI 요청을 보내지 않는다", async () => {
    await expect(generateStoryWorkspaceText({ ...request(), intent: "continue", canvasText: " " })).rejects.toThrow("본문");
    expect(complete).not.toHaveBeenCalled();
  });

  it("실패 응답을 성공한 본문으로 취급하지 않는다", async () => {
    complete.mockResolvedValue({ ok: false, code: "login_required", error: "로그인이 필요합니다." });
    await expect(generateStoryWorkspaceText(request())).rejects.toThrow("로그인");
  });

  it("길이 초과와 취소된 요청은 서버에 전송하지 않는다", async () => {
    await expect(generateStoryWorkspaceText(request("가".repeat(30_001)))).rejects.toThrow("30,000");
    const controller = new AbortController();
    controller.abort();
    await expect(generateStoryWorkspaceText({ ...request(), signal: controller.signal })).rejects.toThrow("취소");
    expect(complete).not.toHaveBeenCalled();
  });

  it("추가 질문은 이전 대화를 포함하되 본문 전체 수정과 구분해 요청한다", async () => {
    complete.mockResolvedValue({ ok: true, data: { content: "추가 답변", model: "configured-model", provider: "user" } });
    await generateStoryWorkspaceText({ ...request("그 이유는 무엇인가요?"), intent: "question", conversation: [
      { id: "turn-a", intent: "question", prompt: "이전 질문", response: "이전 답변", basisRevision: 0, createdAt: "2026-12-10T00:00:00.000Z" },
    ] });
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({ system: expect.stringContaining("추가 질문"),
      user: expect.stringContaining("이전 답변") }), expect.any(AbortSignal));
  });

  it("이전 대화가 길어도 현재 요청과 본문은 자르지 않는다", async () => {
    complete.mockResolvedValue({ ok: true, data: { content: "답변", model: "configured-model", provider: "user" } });
    await generateStoryWorkspaceText({ ...request("현재 요청을 보존해 주세요"), conversation: [
      { id: "turn-a", intent: "question", prompt: "아주 오래된 질문", response: "기록".repeat(16_000), basisRevision: 0, createdAt: "2026-12-10T00:00:00.000Z" },
    ] });
    expect(complete).toHaveBeenCalledWith(expect.objectContaining({
      user: "현재 요청을 보존해 주세요\n\n[현재 본문]\n기존 원고",
    }), expect.any(AbortSignal));
  });
});
