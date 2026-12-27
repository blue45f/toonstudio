import { afterEach, describe, expect, it, vi } from "vitest";

import { getFreeAiPoolStatus, getFreeAiPoolStatusQuiet, OFFLINE_FREE_AI_POOL_STATUS } from "./free-ai-pool-status";
import { fetchStudioAiStatusRaw } from "./studio-ai-status-circuit";

vi.mock("./studio-ai-status-circuit", () => ({ fetchStudioAiStatusRaw: vi.fn() }));
afterEach(() => vi.resetAllMocks());

describe("개인 키 설정에서 공용 AI 상태를 확인할 때", () => {
  it.each([
    { enabled: true, configuredProviders: ["gemini"], paidBillingBlocked: true },
    { configured: false, providers: [], requiresAuth: true },
    { ...OFFLINE_FREE_AI_POOL_STATUS, providers: [null] },
    { ...OFFLINE_FREE_AI_POOL_STATUS, selection: { order: [{}] } },
  ])("순서나 공급자 목록을 읽을 수 없으면 상태 확인 실패만 전달한다", async status => {
    vi.mocked(fetchStudioAiStatusRaw).mockResolvedValue(status);
    await expect(getFreeAiPoolStatus()).rejects.toThrow("공용 AI 연결 순서");
    await expect(getFreeAiPoolStatusQuiet()).resolves.toBe(OFFLINE_FREE_AI_POOL_STATUS);
  });

  it("정상적으로 받은 공급자 정보와 순서를 그대로 보존한다", async () => {
    const status = { ...OFFLINE_FREE_AI_POOL_STATUS, configured: true, provider: "gemini",
      providers: [{ id: "gemini", label: "Gemini", configured: true, model: "managed" }],
      selection: { default: "auto", order: ["gemini"], fallback: false } };
    vi.mocked(fetchStudioAiStatusRaw).mockResolvedValue(status);
    await expect(getFreeAiPoolStatus()).resolves.toBe(status);
  });
});
