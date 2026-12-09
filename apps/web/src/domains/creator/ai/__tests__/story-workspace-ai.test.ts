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
});
