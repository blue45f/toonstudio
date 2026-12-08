import { BadRequestException, UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Studio3dGenerationController } from "./studio-3d-generation.controller";
import {
  Studio3dGenerationService,
  computeServerStudio3dEstimatedCredits,
} from "./studio-3d-generation.service";
import { MESHY_3D_PROVIDER_ID, type Meshy3dFetch } from "./studio-meshy-provider";
import { InMemoryStudio3dGenerationProviderIdentityStore } from "./studio-3d-generation-provider-identity-store";
import { TRIPO_3D_PROVIDER_ID } from "./studio-tripo3d-provider";
import { VARCO_3D_PROVIDER_ID } from "./studio-varco3d-provider";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.restoreAllMocks();
});

function createValidGlbBytes(): Uint8Array {
  const buffer = new ArrayBuffer(28);
  const view = new DataView(buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 28, true);
  view.setUint32(12, 8, true);
  view.setUint32(16, 0x4e4f534a, true);
  const bytes = new Uint8Array(buffer);
  bytes.set(new TextEncoder().encode('{"a":1} '), 20);
  return bytes;
}

function makeMeshyMockFetch(glbBytes: Uint8Array, capturedAuth: string[]): Meshy3dFetch {
  return async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    const auth = new Headers(init?.headers).get("authorization");
    if (auth) capturedAuth.push(auth);
    if (url.endsWith("/openapi/v2/text-to-3d") && init?.method === "POST") {
      return Response.json({ id: "svc-meshy-job-1", status: "PENDING", output: null }, { status: 202 });
    }
    if (url.endsWith("/openapi/v2/tasks/svc-meshy-job-1") && init?.method === "GET") {
      return new Response(
        JSON.stringify({
          id: "svc-meshy-job-1",
          status: "SUCCEEDED",
          progress: 100,
          output: { model_urls: { glb: "https://assets.meshy.ai/models/svc-meshy-job-1.glb" } },
        }),
        { status: 200 },
      );
    }
    if (url === "https://assets.meshy.ai/models/svc-meshy-job-1.glb") {
      return new Response(new Uint8Array(glbBytes), { status: 200, headers: { "Content-Type": "model/gltf-binary" } });
    }
    if (url.endsWith("/openapi/v2/tasks/svc-meshy-job-1") && init?.method === "DELETE") {
      return new Response(null, { status: 200 });
    }
    return new Response("Not Found", { status: 404 });
  };
}

const statusTestKey = "service-existing-key-fixture";
const statusTestInput = {
  mode: "text-to-3d" as const,
  prompt: "ceramic bowl",
  transport: "byok" as const,
  options: { provider: MESHY_3D_PROVIDER_ID },
};

function meshStatusFixture(getTask: () => Response) {
  delete process.env.DATABASE_URL;
  process.env.NODE_ENV = "test";
  process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-meshy-status-1234";
  const fetchImpl = vi.fn<Meshy3dFetch>(async (input, init) => {
    const url = String(input);
    if (url === "https://api.meshy.ai/openapi/v2/text-to-3d" && init?.method === "POST") {
      return Response.json({ id: "svc-meshy-status-1", status: "PENDING", output: null }, { status: 202 });
    }
    if (url === "https://api.meshy.ai/openapi/v2/tasks/svc-meshy-status-1" && init?.method === "GET") {
      return getTask();
    }
    throw new Error("예상하지 않은 Meshy 요청입니다.");
  });
  const service = new Studio3dGenerationService();
  service.setMeshy3dFetchForTesting(fetchImpl);
  return { service, fetchImpl };
}

describe("Studio3dGenerationService Meshy integration", () => {
  it("exposes meshy-3d in supportedProviders and executes full BYOK lifecycle", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-meshy-byok-1234";
    const glbBytes = createValidGlbBytes();
    const capturedAuth: string[] = [];

    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(makeMeshyMockFetch(glbBytes, capturedAuth));

    expect(service.status().supportedProviders).toEqual([
      "hyper3d-rodin",
      VARCO_3D_PROVIDER_ID,
      TRIPO_3D_PROVIDER_ID,
      MESHY_3D_PROVIDER_ID,
    ]);

    const created = await service.create(
      "user-meshy-byok",
      "idem-meshy-byok-1",
      {
        mode: "text-to-3d",
        prompt: "traditional Korean celadon teapot",
        transport: "byok",
        options: { provider: MESHY_3D_PROVIDER_ID },
      },
      "meshy:user-byok-fixture",
    );
    expect(created.request.provider).toBe(MESHY_3D_PROVIDER_ID);
    expect(created.request.transport).toBe("byok");
    expect(created.state).toBe("generating-geometry");

    const ready = await service.advance("user-meshy-byok", created.id, "meshy:user-byok-fixture");
    expect(ready.state).toBe("ready");
    expect(ready.artifactRevision?.byteLength).toBe(glbBytes.byteLength);
    expect(capturedAuth[0]).toBe("Bearer user-byok-fixture");
  });

  it("supports operator-funded server transport with MESHY_API_KEY and remote cancellation", async () => {
    delete process.env.DATABASE_URL;
    delete process.env.HYPER3D_API_KEY;
    delete process.env.RODIN_API_KEY;
    delete process.env.VARCO_3D_API_KEY;
    delete process.env.OPENAPI_KEY;
    delete process.env.TRIPO_API_KEY;
    delete process.env.TRIPO_3D_API_KEY;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-meshy-server-1234";
    process.env.MESHY_API_KEY = "server-meshy-fixture";

    const glbBytes = createValidGlbBytes();
    const capturedAuth: string[] = [];
    const service = new Studio3dGenerationService();
    const fetchImpl = vi.fn<Meshy3dFetch>(makeMeshyMockFetch(glbBytes, capturedAuth));
    service.setMeshy3dFetchForTesting(fetchImpl);

    expect(service.status().configured).toBe(true);

    const created = await service.create("user-meshy-srv", "idem-meshy-srv-1", {
      mode: "text-to-3d",
      prompt: "wooden bench",
      transport: "server",
      options: { provider: MESHY_3D_PROVIDER_ID },
    });
    expect(created.request.provider).toBe(MESHY_3D_PROVIDER_ID);
    expect(created.request.transport).toBe("server");
    expect(capturedAuth[0]).toBe("Bearer server-meshy-fixture");

    const cancelled = await service.cancel("user-meshy-srv", created.id);
    expect(cancelled.state).toBe("cancelled");
    const deletions = fetchImpl.mock.calls.filter(([, init]) => init?.method === "DELETE");
    expect(deletions.map(([url]) => String(url))).toEqual(["https://api.meshy.ai/openapi/v2/tasks/svc-meshy-job-1"]);
    expect(new Headers(deletions[0]?.[1]?.headers).get("authorization")).toBe("Bearer server-meshy-fixture");
  });

  it.each([
    ["FAILED", "failed"],
    ["CANCELED", "cancelled"],
  ] as const)("Meshy %s를 로컬 %s로 확정하고 같은 유료 작업을 다시 제출하지 않는다", async (providerStatus, state) => {
    const deleteIdentity = vi.spyOn(InMemoryStudio3dGenerationProviderIdentityStore.prototype, "delete");
    const { service, fetchImpl } = meshStatusFixture(() => Response.json({
      id: "svc-meshy-status-1",
      status: providerStatus,
      output: null,
      task_error: providerStatus === "FAILED" ? {
        type: "server_error",
        code: null,
        message: `실패: ${statusTestKey} https://assets.meshy.ai/private.glb?signature=private`,
        doc_url: null,
      } : null,
    }));
    const created = await service.create("status-owner", "status-request", statusTestInput, `meshy:${statusTestKey}`);
    const terminal = await service.advance("status-owner", created.id, `meshy:${statusTestKey}`);
    expect(terminal.state).toBe(state);
    expect(terminal.terminalReason).toBe(providerStatus === "FAILED"
      ? "실패: [redacted] [redacted-url]"
      : "Meshy 3D task was cancelled.");
    expect(terminal.terminalReason).not.toContain(statusTestKey);
    expect(terminal.terminalReason).not.toContain("https://");
    expect(deleteIdentity).toHaveBeenCalledTimes(1);
    expect(deleteIdentity).toHaveBeenCalledWith(created.id);
    expect((await service.get("status-owner", created.id)).state).toBe(state);
    expect(await service.advance("status-owner", created.id, `meshy:${statusTestKey}`)).toEqual(terminal);
    expect(await service.create("status-owner", "status-request", statusTestInput, `meshy:${statusTestKey}`)).toEqual(terminal);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("조회 429는 작업을 종료하거나 유료 POST를 반복하지 않고 다음 조회를 허용한다", async () => {
    let reads = 0;
    const { service, fetchImpl } = meshStatusFixture(() => {
      reads += 1;
      return reads === 1
        ? Response.json({ type: "rate_limited", code: "rate_limit_exceeded", message: "잠시 후 조회" }, {
            status: 429, headers: { "Retry-After": "7" },
          })
        : Response.json({ id: "svc-meshy-status-1", status: "PENDING", progress: 0, output: null, task_error: null });
    });
    const created = await service.create("status-owner", "status-request", statusTestInput, `meshy:${statusTestKey}`);
    await expect(service.advance("status-owner", created.id, `meshy:${statusTestKey}`)).rejects.toMatchObject({
      code: "rate-limited", retryable: true, retryAfterMs: 7_000,
    });
    expect((await service.get("status-owner", created.id)).state).toBe("generating-geometry");
    expect((await service.advance("status-owner", created.id, `meshy:${statusTestKey}`)).state).toBe("generating-geometry");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("호출자 AbortSignal 중단을 공급자가 확정한 작업 취소로 저장하지 않는다", async () => {
    const { service, fetchImpl } = meshStatusFixture(() => Response.json({
      id: "svc-meshy-status-1", status: "PENDING", progress: 0, output: null, task_error: null,
    }));
    const created = await service.create("status-owner", "status-request", statusTestInput, `meshy:${statusTestKey}`);
    const abort = new AbortController();
    abort.abort();
    await expect(service.advance("status-owner", created.id, `meshy:${statusTestKey}`, abort.signal)).rejects.toMatchObject({
      code: "cancelled", providerCode: null,
    });
    expect((await service.get("status-owner", created.id)).state).toBe("generating-geometry");
    expect((await service.advance("status-owner", created.id, `meshy:${statusTestKey}`)).state).toBe("generating-geometry");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
  });

  it("SEC-005: 미인증 401 우선 검사, 잘못된 mode/quality/비문자열 400 거부, estimatedCredits: 0 쿼터 우회 차단을 검증한다", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-sec-005-quota-1234";
    process.env.STUDIO_3D_MAX_CONCURRENT_JOBS = "5";
    process.env.STUDIO_3D_DAILY_CREDIT_BUDGET = "1";
    process.env.STUDIO_3D_MONTHLY_CREDIT_BUDGET = "1";

    const glbBytes = createValidGlbBytes();
    const capturedAuth: string[] = [];
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(makeMeshyMockFetch(glbBytes, capturedAuth));
    const controller = new Studio3dGenerationController(service);

    const fakeReq = { once: () => undefined, off: () => undefined, aborted: false } as never;
    const fakeRes = { once: () => undefined, off: () => undefined, writableEnded: false, destroyed: false } as never;

    // 1) x-user-id 누락은 providerApiKey 누락보다 먼저 401 UnauthorizedException을 반환해야 한다
    await expect(
      controller.create(
        undefined,
        "idem-unauth-1",
        undefined,
        { mode: "text-to-3d", prompt: "chair" },
        fakeReq,
        fakeRes,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    // 2) 잘못된 mode / quality / 비문자열 prompt / 과대 prompt -> 400 BadRequestException
    await expect(
      controller.create(
        "user-sec-005",
        "idem-bad-mode",
        "meshy:valid-user-key-123456",
        { mode: "unknown-mode" as never, prompt: "chair" },
        fakeReq,
        fakeRes,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.create(
        "user-sec-005",
        "idem-bad-quality",
        "meshy:valid-user-key-123456",
        { mode: "text-to-3d", prompt: "chair", options: { quality: "ultra-hack" } as never },
        fakeReq,
        fakeRes,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.create(
        "user-sec-005",
        "idem-non-string-prompt",
        "meshy:valid-user-key-123456",
        { mode: "text-to-3d", prompt: 12345 as never },
        fakeReq,
        fakeRes,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(
      controller.create(
        "user-sec-005",
        "idem-oversized-prompt",
        "meshy:valid-user-key-123456",
        { mode: "text-to-3d", prompt: "a".repeat(1_025) },
        fakeReq,
        fakeRes,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    // 3) 클라이언트가 estimatedCredits: 0을 주입해도 서버 산정 크레딧(>= 1)으로 차감되어 일일 쿼터를 우회할 수 없다
    expect(computeServerStudio3dEstimatedCredits({ mode: "text-to-3d", options: { quality: "high" } })).toBe(2);
    const firstJob = await controller.create(
      "user-sec-005",
      "idem-quota-1",
      "meshy:valid-user-key-123456",
      {
        mode: "text-to-3d",
        prompt: "first wooden stool",
        estimatedCredits: 0,
        options: { provider: MESHY_3D_PROVIDER_ID },
      },
      fakeReq,
      fakeRes,
    );
    expect(firstJob.estimatedCredits).toBe(1);

    await expect(
      controller.create(
        "user-sec-005",
        "idem-quota-2",
        "meshy:valid-user-key-123456",
        {
          mode: "text-to-3d",
          prompt: "second wooden stool trying 0-credit bypass",
          estimatedCredits: 0,
          options: { provider: MESHY_3D_PROVIDER_ID },
        },
        fakeReq,
        fakeRes,
      ),
    ).rejects.toThrow(/daily 3D generation credit budget exceeded/u);
  });

  it("attest3dRightsBom은 완료된 본인 작업 + HMAC-SHA256 서명만 허용하고 타인/미검증 외부 3D 위조를 차단한다(SEC-001)", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-rights-bom-hmac-secret-0123456789";

    const glbBytes = createValidGlbBytes();
    const capturedAuth: string[] = [];
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(makeMeshyMockFetch(glbBytes, capturedAuth));
    const controller = new Studio3dGenerationController(service);

    const fakeReq = { once: () => undefined, off: () => undefined, aborted: false } as never;
    const fakeRes = { once: () => undefined, off: () => undefined, writableEnded: false, destroyed: false } as never;

    const created = await controller.create(
      "owner-user",
      "idem-rights-1",
      "meshy:valid-user-key-123456",
      {
        mode: "text-to-3d",
        prompt: "cathedral pillar",
        transport: "byok",
        options: { provider: MESHY_3D_PROVIDER_ID },
      },
      fakeReq,
      fakeRes,
    );
    const ready = await controller.advance("owner-user", "meshy:valid-user-key-123456", created.id, fakeReq, fakeRes);
    expect(ready.state).toBe("ready");
    const outputSha = ready.artifactRevision!.contentHashSha256;
    const artworkSha = "1".repeat(64);

    // 1) 미존재/미검증 외부 AI 에셋 위조 시도 차단
    await expect(
      controller.attestRightsBom("attacker-user", {
        assetId: "forged-asset",
        providerId: MESHY_3D_PROVIDER_ID,
        licenseTier: "paid-api-commercial",
        sourceArtworkSha256: artworkSha,
        outputGlbSha256: "2".repeat(64),
        no3dAiTrainingClause: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // 2) 타인의 jobId로 Rights BOM 증적 발급 시도 차단 (403)
    await expect(
      controller.attestRightsBom("attacker-user", {
        jobId: ready.id,
        assetId: ready.artifactRevision!.id,
        providerId: MESHY_3D_PROVIDER_ID,
        licenseTier: "paid-api-commercial",
        sourceArtworkSha256: artworkSha,
        outputGlbSha256: outputSha,
        no3dAiTrainingClause: true,
      }),
    ).rejects.toThrow();

    // 3) 본인 작업에 대한 서버 HMAC-SHA256 발급 및 검증 통과 + 키 없는 클라이언트 자체 해시 거부
    const signed = await controller.attestRightsBom("owner-user", {
      jobId: ready.id,
      assetId: ready.artifactRevision!.id,
      providerId: MESHY_3D_PROVIDER_ID,
      licenseTier: "paid-api-commercial",
      sourceArtworkSha256: artworkSha,
      outputGlbSha256: outputSha,
      no3dAiTrainingClause: true,
    });
    expect(signed.signatureAlgorithm).toBe("HMAC-SHA256");
    expect(signed.verifiedJobId).toBe(ready.id);
    expect(controller.verifyRightsBom("owner-user", signed).valid).toBe(true);
    expect(
      controller.verifyRightsBom("owner-user", {
        ...signed,
        signatureAlgorithm: "SHA-256",
        attestationHmacSha256: undefined,
      }).valid,
    ).toBe(false);
  });
});
