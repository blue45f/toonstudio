import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { requestOpenRouterTransferReview } from "@/shared/ai/ai-data-transfer-review";
import { TEST_OPENROUTER_CONNECTION, TEST_PUBLIC_TRANSFER_CONSENT, setReviewedFixtureConfiguration } from "@/shared/ai/ai-data-transfer.test-fixtures";
import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { UserAiTransportError } from "@/shared/ai/user-ai-transport-error";
import { completeStudioServerText } from "../workspace/server-ai-client";

// UI 상호작용은 별도 jsdom 테스트가 검증한다. 여기서는 실제 앱→BYOK→fetch 경로의 전달 횟수를 검증한다.
vi.mock("@/shared/ai/ai-data-transfer-review", () => ({ requestOpenRouterTransferReview: vi.fn() }));

const input = { task: "composition" as const, promptVersion: 1 as const, system: "합성 작업 지시", user: "허구의 숲 장면", operationId: "transmission-test-00000000000001" };
const config = { version: 1 as const, connections: [TEST_OPENROUTER_CONNECTION], assignments: { text: TEST_OPENROUTER_CONNECTION.id, image: null, inference: null, "three-d": null } };

beforeEach(() => {
  lockUserAi(false); resetFreeAiRuntimeBudget();
  vi.mocked(requestOpenRouterTransferReview).mockReset().mockResolvedValue(TEST_PUBLIC_TRANSFER_CONSENT);
  setReviewedFixtureConfiguration(config);
});
afterEach(() => { lockUserAi(false); resetFreeAiRuntimeBudget(); vi.unstubAllGlobals(); });

describe("Studio의 OpenRouter 승인 경로 유지", () => {
  it("부분 답이 성공해도 같은 원고를 운영 AI로 자동 재전송하지 않는다", async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ choices: [{ message: { content: "부분 창작 결과" }, finish_reason: "length" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(completeStudioServerText(input)).resolves.toMatchObject({ ok: true, data: { content: "부분 창작 결과", provider: "user" } });
    expect(requestOpenRouterTransferReview).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe("https://openrouter.ai/api/v1/chat/completions");
  });

  it("동의 취소는 운영 AI fallback으로 해석하지 않는다", async () => {
    vi.mocked(requestOpenRouterTransferReview).mockRejectedValue(new UserAiTransportError("privacy-blocked", "합성 취소"));
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(completeStudioServerText(input)).resolves.toMatchObject({ ok: false, code: "http_error" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("미확인 수동 키는 운영 AI를 호출하지 않는다", async () => {
    lockUserAi(false);
    setUserAiConfiguration({ ...config, routing: { mode: "manual", allowPaidFallback: false, managedPoolPriority: 50, serverProviderOrder: [] } });
    const fetchMock = vi.fn(); vi.stubGlobal("fetch", fetchMock);
    await expect(completeStudioServerText(input)).resolves.toMatchObject({ ok: false, code: "free_exhausted" });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(requestOpenRouterTransferReview).not.toHaveBeenCalled();
  });
});
