// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SERVICE_CAPABILITY_RECOVERY_EVENT } from "@/platform/api-error";

import {
  STUDIO_AI_STATUS_CIRCUIT_COOLDOWN_MS,
  fetchStudioAiStatusRaw,
  isStudioAiStatusTransientUnavailableError,
  resetStudioAiStatusCircuit,
} from "./studio-ai-status-circuit";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("studio-ai status circuit breaker", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    resetStudioAiStatusCircuit();
  });

  afterEach(() => {
    resetStudioAiStatusCircuit();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("로컬 API/DB 503 응답 시 재시도 없이 서킷을 열어 반복 503 호출을 차단한다", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ code: "DATABASE_UNAVAILABLE" }, 503));
    vi.stubGlobal("fetch", fetchMock);

    const firstErr = await fetchStudioAiStatusRaw().catch((error: unknown) => error);
    expect(firstErr).toBeDefined();
    expect(isStudioAiStatusTransientUnavailableError(firstErr)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(fetchStudioAiStatusRaw()).rejects.toBeDefined();
    await expect(fetchStudioAiStatusRaw()).rejects.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(STUDIO_AI_STATUS_CIRCUIT_COOLDOWN_MS + 100);
    await expect(fetchStudioAiStatusRaw()).rejects.toBeDefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("동시에 여러 스튜디오 패널이 상태를 조회해도 네트워크 요청은 1회만 보낸다", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ configured: false, provider: "none" }, 200));
    vi.stubGlobal("fetch", fetchMock);

    const [first, second, third] = await Promise.all([
      fetchStudioAiStatusRaw(),
      fetchStudioAiStatusRaw(),
      fetchStudioAiStatusRaw(),
    ]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
    expect(second).toEqual(third);
  });

  it("서버 회복 이벤트가 도착하면 쿨다운 중이어도 서킷을 즉시 닫는다", async () => {
    let healthy = false;
    const fetchMock = vi.fn(async () => (
      healthy
        ? jsonResponse({ configured: true, provider: "gemini" }, 200)
        : jsonResponse({ code: "SERVICE_NOT_READY" }, 503)
    ));
    vi.stubGlobal("fetch", fetchMock);

    const firstErr = await fetchStudioAiStatusRaw().catch((error: unknown) => error);
    expect(firstErr).toBeDefined();
    expect(isStudioAiStatusTransientUnavailableError(firstErr)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    healthy = true;
    globalThis.dispatchEvent(new CustomEvent(SERVICE_CAPABILITY_RECOVERY_EVENT));

    await expect(fetchStudioAiStatusRaw()).resolves.toMatchObject({ configured: true, provider: "gemini" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
