import { describe, expect, it, vi } from "vitest";

import {
  STUDIO_3D_INLINE_INPUT_MAX_BYTES,
  Studio3dGenerationHttpClient,
  Studio3dGenerationRequestError,
  type Studio3dGenerationJob,
} from "./studio-3d-generation-client";

const job: Studio3dGenerationJob = {
  id: "job-1",
  state: "generating-geometry",
  generation: 2,
  estimatedCredits: 1,
  createdAtMs: 1,
  updatedAtMs: 2,
  deadlineAtMs: 100,
  request: {
    mode: "text-to-3d",
    provider: "hyper3d-rodin",
    model: "Rodin Gen-2.5",
    tier: "Gen-2.5-Medium",
    seed: 7,
    transport: "server",
  },
};

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("Studio3dGenerationHttpClient", () => {
  it("공급자 장애의 공통 서버 본문은 로컬 복구 안내로 표시한다", async () => {
    const client = new Studio3dGenerationHttpClient({ userId: "user-1",
      fetchImpl: vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse({
        code: "STUDIO_3D_PROVIDER_UNAVAILABLE", message: "Internal server error",
      }, 503)) });
    await expect(client.list()).rejects.toMatchObject({ code: "server_unavailable", status: 503 });
    await expect(client.list()).rejects.toThrow("원본을 유지한 채");
  });

  it("생성한 공급자의 키만 전송하고 조회에는 공급자 비밀을 보내지 않는다", async () => {
    const meshyJob = { ...job, request: { ...job.request, provider: "meshy-3d" } };
    const tripoJob = { ...job, id: "job-2", request: { ...job.request, provider: "tripo-3d" } };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(meshyJob))
      .mockResolvedValueOnce(jsonResponse(tripoJob))
      .mockResolvedValueOnce(jsonResponse(meshyJob))
      .mockResolvedValueOnce(jsonResponse([meshyJob, tripoJob]));
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock,
      providerApiKey: () => "legacy-key-must-not-leak",
      providerApiKeyFor: (provider) => provider === "meshy-3d" ? "fixture-meshy-key" : "fixture-tripo-key" });
    await client.create({ mode: "text-to-3d", prompt: "bench", options: { provider: "meshy-3d" } }, "meshy-create");
    await client.create({ mode: "text-to-3d", prompt: "lamp", options: { provider: "tripo-3d" } }, "tripo-create");
    await client.advance("job-1");
    await client.list();
    expect(fetchMock.mock.calls.map(([, init]) => new Headers(init?.headers).get("X-Studio-3D-Provider-Key")))
      .toEqual(["fixture-meshy-key", "fixture-tripo-key", "fixture-meshy-key", null]);
    for (const [, init] of fetchMock.mock.calls) expect(init?.body ?? "").not.toContain("fixture-");
  });

  it("새 클라이언트가 기존 작업을 재개할 때 저장된 공급자를 먼저 확인한다", async () => {
    const meshyJob = { ...job, request: { ...job.request, provider: "meshy-3d" } };
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse(meshyJob));
    const resolveKey = vi.fn((provider: string) => provider === "meshy-3d" ? "fixture-meshy-key" : undefined);
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock, providerApiKeyFor: resolveKey });
    await client.cancel("job-1");
    expect(fetchMock.mock.calls.map(([url, init]) => [String(url), init?.method, new Headers(init?.headers).get("X-Studio-3D-Provider-Key")]))
      .toEqual([["/api/studio-ai/3d/jobs/job-1", "GET", null],
        ["/api/studio-ai/3d/jobs/job-1/cancel", "POST", "fixture-meshy-key"]]);
    expect(resolveKey).toHaveBeenCalledExactlyOnceWith("meshy-3d");
  });

  it("키가 잠겼으면 다른 공급자 키로 바꾸거나 유료 요청을 전송하지 않는다", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock,
      providerApiKey: () => "legacy-key-must-not-leak", providerApiKeyFor: () => undefined });
    await expect(client.create({ mode: "text-to-3d", options: { provider: "meshy-3d" } }, "missing-key"))
      .rejects.toMatchObject({ code: "auth_required" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses authenticated idempotent endpoints without placing provider keys in JSON", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse(job));
    const client = new Studio3dGenerationHttpClient({
      userId: "user-1",
      fetchImpl: fetchMock,
      providerApiKey: () => "session-provider-key",
    });
    await client.create(
      {
        mode: "text-to-3d",
        prompt: "wooden stool",
        transport: "byok",
        options: { seed: 7 },
      },
      "idempotent-1",
    );
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url).endsWith("/api/studio-ai/3d/jobs")).toBe(true);
    const headers = new Headers(init?.headers);
    expect(headers.get("X-User-Id")).toBe("user-1");
    expect(headers.get("Idempotency-Key")).toBe("idempotent-1");
    expect(headers.get("X-Studio-3D-Provider-Key")).toBe("session-provider-key");
    expect(String(init?.body)).not.toContain("session-provider-key");
  });


  it("publishes the truthful inline upload contract", async () => {
    const client = new Studio3dGenerationHttpClient({
      userId: "user-1",
      fetchImpl: vi.fn<typeof fetch>().mockImplementation(async () => jsonResponse({
        configured: true,
        durable: true,
        provider: "hyper3d-rodin",
        modes: ["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"],
        apiKeyExposedToClient: false,
        inputTransport: "inline-json",
        maxInlineInputBytes: STUDIO_3D_INLINE_INPUT_MAX_BYTES,
        largerInputsRequireObjectStorage: true,
      })),
    });
    await expect(client.status()).resolves.toMatchObject({
      inputTransport: "inline-json",
      maxInlineInputBytes: 10 * 1024 * 1024,
      largerInputsRequireObjectStorage: true,
    });
  });

  it("blocks oversized inline assets before a network request", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const client = new Studio3dGenerationHttpClient({
      userId: "user-1",
      fetchImpl: fetchMock,
    });
    const encoded = "A".repeat(
      Math.ceil(STUDIO_3D_INLINE_INPUT_MAX_BYTES * 4 / 3) + 129,
    );
    await expect(client.create({
      mode: "image-to-3d",
      images: [{
        filename: "oversized.png",
        mimeType: "image/png",
        dataBase64: encoded,
      }],
    }, "idempotent-large")).rejects.toThrow("10MB");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("advances, cancels and restores jobs through stable URLs", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => jsonResponse(job));
    const client = new Studio3dGenerationHttpClient({ userId: "user-1", fetchImpl: fetchMock });
    await client.advance("job/1");
    await client.cancel("job/1");
    await client.get("job/1");
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toEqual([
      "/api/studio-ai/3d/jobs/job%2F1/advance",
      "/api/studio-ai/3d/jobs/job%2F1/cancel",
      "/api/studio-ai/3d/jobs/job%2F1",
    ]);
  });

  it("surfaces bounded server error messages", async () => {
    const client = new Studio3dGenerationHttpClient({
      userId: "user-1",
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockImplementation(async () =>
          jsonResponse({ message: "credit budget exceeded" }, 429),
        ),
    });
    await expect(client.list()).rejects.toThrow("credit budget exceeded");
  });

  it("keeps the server message as the body but tags it with the server_message code (T3)", async () => {
    const client = new Studio3dGenerationHttpClient({
      userId: "user-1",
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockImplementation(async () =>
          jsonResponse({ message: "credit budget exceeded" }, 429),
        ),
    });
    const caught: unknown = await client.list().catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(Studio3dGenerationRequestError);
    expect((caught as Studio3dGenerationRequestError).code).toBe("server_message");
    expect((caught as Studio3dGenerationRequestError).status).toBe(429);
  });

  it("uses the status-based default message and code when the server sends no message (T3)", async () => {
    const client = new Studio3dGenerationHttpClient({
      userId: "user-1",
      fetchImpl: vi
        .fn<typeof fetch>()
        .mockImplementation(async () => jsonResponse({}, 429)),
    });
    const caught: unknown = await client.list().catch((error: unknown) => error);
    expect(caught).toBeInstanceOf(Studio3dGenerationRequestError);
    expect((caught as Studio3dGenerationRequestError).code).toBe("rate_limited");
    expect((caught as Studio3dGenerationRequestError).message).toContain("잠시 후 다시 시도해 주세요");
  });
});
