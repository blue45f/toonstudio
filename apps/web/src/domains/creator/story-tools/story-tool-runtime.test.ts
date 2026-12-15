import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deviceKey, records } from "../planning/__tests__/planning-device-database";
import type { StudioServerAiCompletion, StudioServerAiResult } from "../workspace/server-ai-client";
import { storyToolHistoryKey } from "./story-tool-history";
import { createStoryToolRuntime } from "./story-tool-runtime";

const live = vi.hoisted(() => ({
  scope: { userId: "A" as string | null, authGeneration: 1, sessionToken: "session-one" as string | null },
  complete: vi.fn(),
}));
vi.mock("@/shared/lib/store", () => ({ useApp: { getState: () => live.scope } }));
vi.mock("../workspace/server-ai-client", () => ({ completeAutomaticFreeText: live.complete }));
vi.mock("../ai/studio-director-device-draft", () => ({ writeDirectorDeviceDraft: vi.fn() }));

const response: StudioServerAiResult<StudioServerAiCompletion> = { ok: true, data: { content: "계정 A의 생성 원문", provider: "user", model: "fixture-provider" } };
const localStorage = { getItem: vi.fn(() => null), setItem: vi.fn() };
beforeEach(() => {
  live.scope = { userId: "A", authGeneration: 1, sessionToken: "session-one" };
  live.complete.mockReset();
  localStorage.setItem.mockClear();
  vi.stubGlobal("localStorage", localStorage);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("집필 런타임의 실제 완료 경로와 인증 경계", () => {
  it("자동 완료 API를 호출하고 실제 응답만 기기 기록에 저장한다", async () => {
    live.complete.mockResolvedValue(response);
    const runner = createStoryToolRuntime({ ...live.scope });
    await runner.run("story-idea", { values: {}, language: "ja" });
    expect(live.complete).toHaveBeenCalledOnce();
    expect(live.complete.mock.calls[0]?.[0]).toContain("Japanese");
    expect(runner.getSnapshot()).toMatchObject({ phase: "complete", result: { provider: "user", model: "fixture-provider", input: { language: "ja" } } });
    const saved = records.get(deviceKey("studio-story-tool-history", storyToolHistoryKey("A")));
    expect(saved).toContain("계정 A의 생성 원문");
    expect(saved).not.toContain("session-one");
    expect(localStorage.setItem).not.toHaveBeenCalled();
    runner.dispose();
  });

  it.each([
    ["사용자", { userId: "B" }],
    ["인증 세대", { authGeneration: 2 }],
    ["세션 토큰", { sessionToken: "session-two" }],
  ] as const)("%s 변경 후 늦은 완료를 보관하지 않는다", async (_label, patch) => {
    let resolve!: (value: StudioServerAiResult<StudioServerAiCompletion>) => void;
    live.complete.mockImplementation(() => new Promise((done) => { resolve = done; }));
    const runner = createStoryToolRuntime({ ...live.scope });
    const running = runner.run("story-idea", { values: {}, language: "ko" });
    await vi.waitFor(() => expect(live.complete).toHaveBeenCalledOnce());
    live.scope = { ...live.scope, ...patch };
    resolve(response);
    await running;
    expect(runner.getSnapshot().result).toBeNull();
    expect(records.size).toBe(0);
    runner.dispose();
  });

  it("완료 모듈을 읽는 중 계정이 바뀌면 새 계정으로 요청을 보내지 않는다", async () => {
    const runner = createStoryToolRuntime({ ...live.scope });
    const running = runner.run("story-idea", { values: {}, language: "ko" });
    live.scope = { userId: "B", authGeneration: 2, sessionToken: "session-two" };
    await running;
    expect(live.complete).not.toHaveBeenCalled();
    expect(records.size).toBe(0);
    runner.dispose();
  });

  it("로그인 필요나 제공자 실패를 오프라인 생성 성공으로 바꾸지 않는다", async () => {
    live.complete.mockResolvedValue({ ok: false, code: "login_required", error: "로그인이 필요해요." });
    const runner = createStoryToolRuntime({ ...live.scope });
    await runner.run("story-idea", { values: {}, language: "ko" });
    expect(runner.getSnapshot()).toMatchObject({ phase: "error", result: null, error: { ko: "로그인이 필요해요." } });
    expect(records.size).toBe(0);
    runner.dispose();
  });
});
