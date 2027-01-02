import { BadRequestException, ConflictException, HttpException, ServiceUnavailableException, UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Studio3dGenerationController } from "./studio-3d-generation.controller";
import {
  Studio3dGenerationService,
  computeServerStudio3dEstimatedCredits,
  validateStudio3dGenerationCreateInput,
} from "./studio-3d-generation.service";
import { MESHY_3D_PROVIDER_ID, type Meshy3dFetch } from "./studio-meshy-provider";
import { InMemoryStudio3dGenerationProviderIdentityStore } from "./studio-3d-generation-provider-identity-store";
import { Studio3dGenerationProviderError } from "./studio-3d-generation-provider";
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
  it.each([[401, 400], [403, 400], [409, 409], [429, 429], [503, 503]] as const)(
    "공급자 취소 HTTP %s를 안전한 HTTP %s로 매핑하고 비밀을 노출하지 않는다", async (upstreamStatus, expectedStatus) => {
      delete process.env.DATABASE_URL;
      const service = new Studio3dGenerationService();
      vi.spyOn(service, "cancel").mockRejectedValue(new Studio3dGenerationProviderError({
        code: "provider-rejected", responseStatus: upstreamStatus, retryAfterMs: 7_500,
        message: "private-api-key https://assets.meshy.ai/model.glb?signature=private", providerCode: "private-provider-detail",
      }));
      const controller = new Studio3dGenerationController(service);
      const response = { setHeader: vi.fn() };
      const error: unknown = await controller.cancel("cancel-owner", statusTestKey, "job-1", response as never).catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(HttpException);
      if (!(error instanceof HttpException)) throw new Error("HTTP 예외가 필요합니다.");
      expect(error.getStatus()).toBe(expectedStatus);
      const body = JSON.stringify(error.getResponse());
      expect(body).toContain("기존 작업");
      expect(body).not.toContain("private");
      expect(body).not.toContain("https://");
      expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "8");
    },
  );

  it.each(["create", "advance"] as const)("%s의 공급자 429와 대기 시간을 HTTP 경계에서 보존한다", async (operation) => {
    delete process.env.DATABASE_URL;
    const service = new Studio3dGenerationService();
    vi.spyOn(service, operation).mockRejectedValue(new Studio3dGenerationProviderError({
      code: "rate-limited", responseStatus: 429, retryable: true, retryAfterMs: 9_000_000, message: "private-api-key",
    }));
    const controller = new Studio3dGenerationController(service);
    const request = { once: vi.fn(), off: vi.fn(), aborted: false };
    const response = { once: vi.fn(), off: vi.fn(), setHeader: vi.fn(), destroyed: false, writableEnded: false };
    const call = operation === "create"
      ? controller.create("owner", "request-1", statusTestKey, statusTestInput, request as never, response as never)
      : controller.advance("owner", statusTestKey, "job-1", request as never, response as never);
    await expect(call).rejects.toMatchObject({ status: 429, response: { retryable: true, retryAfterSeconds: 3_600 } });
    expect(response.setHeader).toHaveBeenCalledWith("Retry-After", "3600");
    expect(request.off).toHaveBeenCalledWith("aborted", expect.any(Function));
    expect(response.off).toHaveBeenCalledWith("close", expect.any(Function));
  });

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

  it("일반 모델도 파일 내용이 같을 때 작업별로 소유권을 분리한다", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "local-artifact-ledger-fixture";
    const service = new Studio3dGenerationService();
    const binary = createValidGlbBytes();
    service.setMeshy3dFetchForTesting(makeMeshyMockFetch(binary, []));
    const complete = async (owner: string) => {
      const key = "meshy:test-model";
      const job = await service.create(owner, "teapot", {
        mode: "text-to-3d", prompt: "청자 주전자", transport: "byok", options: { provider: MESHY_3D_PROVIDER_ID },
      }, key);
      const { artifactRevision } = await service.advance(owner, job.id, key);
      if (!artifactRevision) throw new Error("완료한 작업에 모델이 없습니다.");
      return artifactRevision;
    };
    const first = await complete("artist-a");
    const second = await complete("artist-b");
    expect(second.contentHashSha256).toBe(first.contentHashSha256);
    expect(second.id).not.toBe(first.id);
    expect((await service.artifact("artist-a", first.id)).bytes).toEqual(binary);
    expect((await service.artifact("artist-b", second.id)).bytes).toEqual(binary);
    await expect(service.artifact("artist-b", first.id)).rejects.toThrow("does not belong");
  });

  it.each(["prompt", "image"] as const)("Meshy 재질 %s 입력이 HTTP 검증과 원장을 거쳐 GLB까지 완료된다", async (style) => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-meshy-retexture";
    const glbBytes = createValidGlbBytes();
    const normalFetch = makeMeshyMockFetch(glbBytes, []);
    const fetchImpl = vi.fn<Meshy3dFetch>(async (input, init) => String(input).endsWith("/openapi/v2/retexture") && init?.method === "POST"
      ? Response.json({ id: "svc-meshy-job-1", status: "PENDING", output: null }, { status: 202 }) : normalFetch(input, init));
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(fetchImpl);
    const controller = new Studio3dGenerationController(service);
    const input = {
      mode: "texture-only" as const,
      model: { filename: "desk.glb", mimeType: "model/gltf-binary", dataBase64: Buffer.from(glbBytes).toString("base64") },
      ...(style === "prompt" ? { prompt: "따뜻한 목재 무늬" }
        : { images: [{ filename: "wood.png", mimeType: "image/png", dataBase64: Buffer.from("wood-reference").toString("base64") }] }),
      options: { provider: MESHY_3D_PROVIDER_ID, textureModel: "meshy-7" },
      transport: "byok" as const,
    };
    const request = { once: vi.fn(), off: vi.fn(), aborted: false };
    const response = { once: vi.fn(), off: vi.fn(), setHeader: vi.fn(), destroyed: false, writableEnded: false };
    const created = await controller.create("texture-owner", "texture-request", `meshy:${statusTestKey}`, input, request as never, response as never);
    expect(created.state).toBe("generating-geometry");
    const paidCalls = fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(paidCalls).toHaveLength(1);
    expect(String(paidCalls[0]?.[0])).toBe("https://api.meshy.ai/openapi/v2/retexture");
    const payload = JSON.parse(String(paidCalls[0]?.[1]?.body)) as Record<string, unknown>;
    expect(payload.model_url).toBe(`data:model/gltf-binary;base64,${input.model.dataBase64}`);
    expect(payload.texture_prompt).toBe(style === "prompt" ? "따뜻한 목재 무늬" : undefined);
    expect(typeof payload.texture_image_url).toBe(style === "image" ? "string" : "undefined");
    expect((await service.advance("texture-owner", created.id, `meshy:${statusTestKey}`)).state).toBe("ready");
  });

  it("Meshy 재질 입력의 배타성과 Rodin·VARCO의 이미지 필수 조건을 유지한다", () => {
    const model = { filename: "desk.glb", mimeType: "model/gltf-binary", dataBase64: "Z2xi" };
    const image = { filename: "wood.png", mimeType: "image/png", dataBase64: "aW1hZ2U=" };
    const texture = { mode: "texture-only", model, options: { provider: MESHY_3D_PROVIDER_ID } };
    expect(() => validateStudio3dGenerationCreateInput(texture)).toThrow(BadRequestException);
    expect(() => validateStudio3dGenerationCreateInput({ ...texture, prompt: "wood", images: [image] })).toThrow(BadRequestException);
    expect(() => validateStudio3dGenerationCreateInput({ ...texture, prompt: "wood", model: undefined })).toThrow(BadRequestException);
    for (const provider of ["hyper3d-rodin", VARCO_3D_PROVIDER_ID]) {
      expect(() => validateStudio3dGenerationCreateInput({ ...texture, prompt: "wood", options: { provider } })).toThrow(BadRequestException);
      expect(validateStudio3dGenerationCreateInput({ ...texture, prompt: "wood", images: [image], options: { provider } }).images).toHaveLength(1);
    }
  });

  it("조직 식별자를 검증하고 요청 요약에 보존한다", () => {
    expect(validateStudio3dGenerationCreateInput({
      mode: "text-to-3d",
      prompt: "wooden bench",
      organizationId: " org-1 ",
    }).organizationId).toBe("org-1");
    expect(() => validateStudio3dGenerationCreateInput({
      mode: "text-to-3d",
      prompt: "wooden bench",
      organizationId: " ",
    })).toThrow(BadRequestException);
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

  it("원격 취소를 지원하지 않는 Tripo 작업을 보존하고 결과를 회수한다", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "tripo-cancellation-recovery-fixture";
    const glbBytes = createValidGlbBytes();
    const service = new Studio3dGenerationService();
    service.setTripo3dFetchForTesting(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/v3/generation/text-to-model")) {
        return Response.json({ code: 0, data: { task_id: "recoverable-tripo-1" } });
      }
      if (url.endsWith("/v3/tasks/recoverable-tripo-1")) {
        return Response.json({ code: 0, data: {
          task_id: "recoverable-tripo-1",
          status: "success",
          output: { model_url: "https://cdn.tripo3d.ai/models/recoverable-tripo-1.glb" },
        } });
      }
      return new Response(new Uint8Array(glbBytes), { status: 200 });
    });

    const key = "tsk_tripo_cancel_recovery";
    const created = await service.create("tripo-owner", "tripo-cancel-request", {
      mode: "text-to-3d",
      prompt: "a wooden bookshelf",
      transport: "byok",
      options: { provider: TRIPO_3D_PROVIDER_ID },
    }, key);
    expect(created.state).toBe("generating-geometry");
    await expect(service.cancel("tripo-owner", created.id, key)).rejects.toBeInstanceOf(ConflictException);
    expect(await service.get("tripo-owner", created.id)).toEqual(created);
    expect((await service.get("tripo-owner", created.id)).cancellationRequestedAtMs).toBeUndefined();

    const ready = await service.advance("tripo-owner", created.id, key);
    expect(ready.state).toBe("ready");
    expect(ready.artifactRevision?.byteLength).toBe(glbBytes.byteLength);
  });

  it("Meshy 제출 중 식별자가 없으면 취소하지 않고 제출 결과를 보존한다", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "meshy-pending-submission-fixture";
    const normalFetch = makeMeshyMockFetch(createValidGlbBytes(), []);
    let releaseSubmission: ((response: Response) => void) | undefined;
    const pendingSubmission = new Promise<Response>((resolve) => { releaseSubmission = resolve; });
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/openapi/v2/text-to-3d") && init?.method === "POST") {
        return pendingSubmission;
      }
      return normalFetch(input, init);
    });

    const key = `meshy:${statusTestKey}`;
    const creating = service.create("pending-owner", "pending-meshy-request", statusTestInput, key);
    await vi.waitFor(async () => {
      const jobs = await service.list("pending-owner");
      expect(jobs).toHaveLength(1);
      expect(jobs[0]?.state).toBe("uploading");
    });
    const [pending] = await service.list("pending-owner");
    if (!pending) throw new Error("생성 중인 작업이 필요합니다.");
    await expect(service.cancel("pending-owner", pending.id, key)).rejects.toBeInstanceOf(ConflictException);
    expect(await service.get("pending-owner", pending.id)).toEqual(pending);
    releaseSubmission?.(Response.json({ id: "svc-meshy-job-1", status: "PENDING", output: null }, { status: 202 }));

    const submitted = await creating;
    expect(submitted.state).toBe("generating-geometry");
    expect((await service.advance("pending-owner", submitted.id, key)).state).toBe("ready");
  });

  it("제출된 작업의 식별자가 없으면 소유자를 먼저 확인하고 503으로 작업을 보존한다", async () => {
    const { service, fetchImpl } = meshStatusFixture(() => Response.json({
      id: "svc-meshy-status-1", status: "PENDING", progress: 0, output: null, task_error: null,
    }));
    const key = `meshy:${statusTestKey}`;
    const created = await service.create("cancel-owner", "missing-identity-request", statusTestInput, key);
    const readIdentity = vi.spyOn(InMemoryStudio3dGenerationProviderIdentityStore.prototype, "get").mockResolvedValue(undefined);
    const deleteIdentity = vi.spyOn(InMemoryStudio3dGenerationProviderIdentityStore.prototype, "delete");

    await expect(service.cancel("other-user", created.id, key)).rejects.toThrow("3D generation job does not belong to the user.");
    expect(readIdentity).not.toHaveBeenCalled();
    await expect(service.cancel("cancel-owner", created.id, key)).rejects.toBeInstanceOf(ServiceUnavailableException);
    await expect(service.cancel("cancel-owner", created.id, key)).rejects.toMatchObject({
      message: "3D 공급자 작업 식별자가 없어 취소를 확인할 수 없습니다.",
    });
    expect(await service.get("cancel-owner", created.id)).toEqual(created);
    expect(deleteIdentity).not.toHaveBeenCalled();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(await service.create("cancel-owner", "missing-identity-request", statusTestInput, key)).toEqual(created);
  });

  it.each(["conflict", "network"] as const)("원격 취소 %s 오류 후 같은 유료 작업의 GLB를 회수할 수 있다", async (failure) => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-cancel-recovery";
    const deleteIdentity = vi.spyOn(InMemoryStudio3dGenerationProviderIdentityStore.prototype, "delete");
    const glbBytes = createValidGlbBytes();
    const normalFetch = makeMeshyMockFetch(glbBytes, []);
    const fetchImpl = vi.fn<Meshy3dFetch>(async (input, init) => {
      if (init?.method === "DELETE") {
        if (failure === "network") throw new TypeError("connection closed");
        return Response.json({ type: "invalid_request_error", code: "task_not_cancellable", message: "생성이 진행 중이에요." }, { status: 409 });
      }
      return normalFetch(input, init);
    });
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(fetchImpl);
    const created = await service.create("cancel-owner", "cancel-request", statusTestInput, `meshy:${statusTestKey}`);
    await expect(service.cancel("cancel-owner", created.id, `meshy:${statusTestKey}`)).rejects.toMatchObject(failure === "conflict"
      ? { code: "provider-rejected", responseStatus: 409, providerCode: "task_not_cancellable" }
      : { code: "provider-unavailable", retryable: true });
    const preserved = await service.get("cancel-owner", created.id);
    expect(preserved).toEqual(created);
    expect(preserved.cancellationRequestedAtMs).toBeUndefined();
    expect(deleteIdentity).not.toHaveBeenCalled();
    expect(await service.create("cancel-owner", "cancel-request", statusTestInput, `meshy:${statusTestKey}`)).toEqual(created);
    const ready = await service.advance("cancel-owner", created.id, `meshy:${statusTestKey}`);
    expect(ready.state).toBe("ready");
    expect(ready.artifactRevision?.byteLength).toBe(glbBytes.byteLength);
    expect(deleteIdentity).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "POST")).toHaveLength(1);
    expect(fetchImpl.mock.calls.filter(([, init]) => init?.method === "DELETE")).toHaveLength(1);
  });

  it("원격 취소 응답보다 결과 수집이 먼저 끝나면 준비된 GLB를 보존한다", async () => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "service-test-secret-for-cancel-race";
    let resolveDelete: ((value: Response) => void) | undefined;
    const normalFetch = makeMeshyMockFetch(createValidGlbBytes(), []);
    const fetchImpl = vi.fn<Meshy3dFetch>((input, init) => init?.method === "DELETE"
      ? new Promise((resolve) => { resolveDelete = resolve; }) : normalFetch(input, init));
    const service = new Studio3dGenerationService();
    service.setMeshy3dFetchForTesting(fetchImpl);
    const created = await service.create("cancel-owner", "cancel-request", statusTestInput, `meshy:${statusTestKey}`);
    const cancelling = service.cancel("cancel-owner", created.id, `meshy:${statusTestKey}`);
    await vi.waitFor(() => expect(resolveDelete).toBeTypeOf("function"));
    const ready = await service.advance("cancel-owner", created.id, `meshy:${statusTestKey}`);
    resolveDelete?.(new Response(null, { status: 200 }));
    expect(await cancelling).toEqual(ready);
    expect(ready.cancellationRequestedAtMs).toBeUndefined();
    expect(ready.artifactRevision).toBeDefined();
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
