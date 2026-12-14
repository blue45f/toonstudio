import { afterEach, describe, expect, it } from "vitest";

import { Studio3dGenerationService } from "./studio-3d-generation.service";
import { STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION } from "./studio-3d-generation-provider";
import {
  TRIPO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  TRIPO_3D_PROVIDER_ID,
  TRIPO_STUDIO_ADVANCED_TASK_KINDS,
  TRIPO_STUDIO_CAPABILITY_DESCRIPTORS,
  TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS,
  TRIPO_STUDIO_TOOL_COUNT,
  TRIPO_STUDIO_ZERO_CREDIT_TOOLS,
  buildTripoStudioTaskPayload,
  createTripo3dProvider,
  isTripo3dCreditsExhaustedError,
  selectTripo3dModelVersion,
  type Tripo3dFetch,
} from "./studio-tripo3d-provider";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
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

describe("Tripo3dProvider", () => {
  it("H3.1 별칭을 공식 모델로 변환하고 P1/P2 모델 자동 라우팅을 수행한다", () => {
    expect(selectTripo3dModelVersion({ requestedModel: "h3.1", prompt: "hero" })).toBe(
      "v3.1-20260211",
    );
    expect(selectTripo3dModelVersion({ prompt: "detailed webtoon hero" })).toBe("v3.1-20260211");
    expect(selectTripo3dModelVersion({ prompt: "low-poly street bench" })).toBe("P1-20260311");
    expect(selectTripo3dModelVersion({ prompt: "low-poly street bench", quad: true })).toBe(
      "P2-20260801",
    );
  });

  it("text-to-3d 및 image-to-3d 제출·폴링·GLB 다운로드를 수행한다", async () => {
    const requests: Array<{ url: string; method: string; headers: Headers; bodyText?: string }> = [];
    const glbBytes = createValidGlbBytes();

    const fetchImpl: Tripo3dFetch = async (input, init) => {
      const url =
        typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const bodyText = typeof init?.body === "string" ? init.body : undefined;
      requests.push({
        url,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        bodyText,
      });

      if (url.endsWith("/v3/files")) {
        return new Response(
          JSON.stringify({ code: 0, data: { file_token: "file_tripo_1" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/v3/generation/image-to-model")) {
        return new Response(
          JSON.stringify({ code: 0, data: { task_id: "task-tripo-101" } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/v3/tasks/task-tripo-101")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              task_id: "task-tripo-101",
              status: "success",
              progress: 100,
              output: { model_url: "https://cdn.tripo3d.ai/models/task-tripo-101.glb" },
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://cdn.tripo3d.ai/models/task-tripo-101.glb") {
        return new Response(new Uint8Array(glbBytes), {
          status: 200,
          headers: { "Content-Type": "model/gltf-binary" },
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    const provider = createTripo3dProvider({
      apiKey: "tripo:tsk_test_tripo_key",
      fetchImpl,
      now: () => 1_760_000_000_000,
    });

    const caps = await provider.capabilities();
    expect(caps.providerId).toBe(TRIPO_3D_PROVIDER_ID);
    expect(caps.modes).toEqual(["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"]);

    const signal = new AbortController().signal;
    const submission = await provider.submit(
      {
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId: "studio-tripo-req-1",
        mode: "image-to-3d",
        images: [
          {
            filename: "hero.png",
            mimeType: "image/png",
            bytes: new Uint8Array([137, 80, 78, 71]),
          },
        ],
        options: {
          meshMode: "Raw",
          targetFaceCount: 40_000,
        },
      },
      signal,
    );

    expect(submission.taskUuid).toBe("task-tripo-101");
    expect(submission.subscriptionKey).toBe("tripo-v3:v3.1-20260211");
    expect(requests[0]?.url).toBe("https://openapi.tripo3d.ai/v3/files");
    expect(JSON.parse(requests[1]?.bodyText ?? "{}")).toEqual({
      model: "v3.1-20260211", input: "file_tripo_1", face_limit: 40_000,
      texture: true, pbr: true, texture_quality: "standard", auto_size: true,
    });
    expect(requests[0]?.headers.get("authorization")).toBe("Bearer tsk_test_tripo_key");

    const progress = await provider.poll(submission, signal);
    expect(progress.state).toBe("succeeded");

    const downloaded = await provider.download(submission, signal);
    expect(downloaded.bytes).toEqual(glbBytes);
    expect(requests.at(-1)?.headers.has("authorization")).toBe(false);
  });

  it("크레딧 소진(코드 2010 / HTTP 402) 오류를 감지하고 Studio3dGenerationService와 통합 동작한다", async () => {
    delete process.env.DATABASE_URL;
    process.env.STUDIO_3D_JOB_SECRET = "test-secret-for-tripo-3d-provider-123456";
    const glbBytes = createValidGlbBytes();

    const exhaustedProvider = createTripo3dProvider({
      apiKey: "tsk_exhausted_key",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ code: 2010, message: "You have exceeded your credit limit." }),
          { status: 402, headers: { "Content-Type": "application/json" } },
        ),
    });

    await expect(
      exhaustedProvider.submit(
        {
          schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
          requestId: "req-402",
          mode: "text-to-3d",
          prompt: "castle tower",
        },
        new AbortController().signal,
      ),
    ).rejects.toSatisfy((err: unknown) => {
      expect(isTripo3dCreditsExhaustedError(err)).toBe(true);
      expect((err as { providerCode?: string }).providerCode).toBe(
        TRIPO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
      );
      return true;
    });

    const service = new Studio3dGenerationService();
    service.setTripo3dFetchForTesting(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/v3/generation/text-to-model")) {
        return new Response(JSON.stringify({ code: 0, data: { task_id: "svc-tripo-99" } }), {
          status: 200,
        });
      }
      if (url.endsWith("/v3/tasks/svc-tripo-99")) {
        return new Response(
          JSON.stringify({
            code: 0,
            data: {
              task_id: "svc-tripo-99",
              status: "success",
              output: { model_url: "https://cdn.tripo3d.ai/models/svc-tripo-99.glb" },
            },
          }),
          { status: 200 },
        );
      }
      return new Response(new Uint8Array(glbBytes), { status: 200 });
    });

    expect(service.status().supportedProviders).toContain(TRIPO_3D_PROVIDER_ID);

    const created = await service.create(
      "user-tripo-1",
      "idem-tripo-1",
      {
        mode: "text-to-3d",
        prompt: "low-poly webtoon cafe exterior",
        transport: "byok",
        options: { provider: TRIPO_3D_PROVIDER_ID, pose: "T-Pose" },
      },
      "tsk_byok_tripo_key",
    );
    expect(created.request.provider).toBe(TRIPO_3D_PROVIDER_ID);
    expect(created.state).toBe("generating-geometry");

    const ready = await service.advance("user-tripo-1", created.id, "tsk_byok_tripo_key");
    expect(ready.state).toBe("ready");
    expect(ready.artifactRevision?.byteLength).toBe(glbBytes.byteLength);
  });

  it("Tripo Studio 39-도구 고급·0크레딧 12대 기능 디스크립터와 페이로드 검증·제출·시크릿 마스킹을 수행한다", async () => {
    expect(TRIPO_STUDIO_TOOL_COUNT).toBe(39);
    expect(TRIPO_STUDIO_ADVANCED_TASK_KINDS).toHaveLength(12);
    expect(TRIPO_STUDIO_MAX_SMART_LOW_POLY_PARTS).toBe(128);
    expect(TRIPO_STUDIO_ZERO_CREDIT_TOOLS).toEqual([
      "complete_model",
      "generate_multiview_images",
      "split_image",
      "import_model",
      "export_model",
    ]);
    expect(TRIPO_STUDIO_CAPABILITY_DESCRIPTORS.rig_model.supportsAutoRig).toBe(true);
    expect(TRIPO_STUDIO_CAPABILITY_DESCRIPTORS.text_to_motion.segmentRange).toEqual([1, 5]);
    expect(TRIPO_STUDIO_CAPABILITY_DESCRIPTORS.texture_upscale.supportedResolutions).toEqual([
      "4k",
      "8k",
    ]);

    const smartLowPoly = buildTripoStudioTaskPayload({
      kind: "smart_low_poly_model",
      requestId: "req-slp-1",
      originalModelTaskId: "task-base-01",
      maxParts: 128,
      faceLimit: 18_000,
      quad: true,
    });
    expect(smartLowPoly.mcpToolName).toBe("tripo_smart_low_poly_model");
    expect(smartLowPoly.zeroCredit).toBe(false);
    expect(smartLowPoly.body).toMatchObject({
      original_model_task_id: "task-base-01",
      max_parts: 128,
      face_limit: 18_000,
      quad: true,
    });

    const motion = buildTripoStudioTaskPayload({
      kind: "text_to_motion",
      requestId: "req-mot-1",
      prompt: "sword unsheathe and slash combo",
      segments: 5,
      exportVrma: true,
    });
    expect(motion.body).toMatchObject({ segments: 5, export_vrma: true });

    const multiview = buildTripoStudioTaskPayload({
      kind: "generate_multiview_images",
      requestId: "req-mv-1",
      imageToken: "img_tok_hero",
      viewCount: 4,
    });
    expect(multiview.zeroCredit).toBe(true);
    expect(multiview.estimatedCredits).toBe(0);

    // 경계 위반 Fail-Closed 검증 (129 파츠, 6 세그먼트, 비HTTPS 임포트 URL)
    expect(() =>
      buildTripoStudioTaskPayload({
        kind: "smart_low_poly_model",
        requestId: "req-bad-parts",
        originalModelTaskId: "task-base-01",
        maxParts: 129,
      }),
    ).toThrow(/1 and 128/u);
    expect(() =>
      buildTripoStudioTaskPayload({
        kind: "text_to_motion",
        requestId: "req-bad-seg",
        prompt: "jump",
        segments: 6,
      }),
    ).toThrow(/1 and 5/u);
    expect(() =>
      buildTripoStudioTaskPayload({
        kind: "import_model",
        requestId: "req-bad-url",
        modelUrl: "http://example.invalid/model.glb",
      }),
    ).toThrow(/HTTPS/u);

    const secretKey = ["tsk", "secretTripoStudioKey987654"].join("_");
    const submittedUrls: string[] = [];
    const provider = createTripo3dProvider({
      apiKey: secretKey,
      fetchImpl: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        submittedUrls.push(url);
        if (url.endsWith("/v3/postprocess/complete")) {
          return new Response(JSON.stringify({ code: 0, data: { task_id: "task-complete-0cr" } }), {
            status: 200,
          });
        }
        return new Response(
          JSON.stringify({
            code: 2009,
            message: `Rejected for ${secretKey} at https://tripo-internal.example/signed?sig=abc`,
          }),
          { status: 400 },
        );
      },
      now: () => 1_760_000_000_000,
    });

    const summary = provider.studioCapabilities();
    expect(summary.studioToolCount).toBe(39);
    expect(summary.supportsAutoRig).toBe(true);

    const zeroCrSubmission = await provider.submitStudioTask(
      {
        kind: "complete_model",
        requestId: "req-complete-1",
        originalModelTaskId: "task-seg-01",
      },
      new AbortController().signal,
    );
    expect(zeroCrSubmission.taskUuid).toBe("task-complete-0cr");
    expect(zeroCrSubmission.subscriptionKey).toBe("tripo_complete_model");
    expect(zeroCrSubmission.consumedCredits).toBe(0);
    expect(submittedUrls[0]).toContain("/v3/postprocess/complete");

    // 오류 메시지에 원문 API 키나 내부 서명 URL이 절대 노출되지 않는다
    await expect(
      provider.submitStudioTask(
        {
          kind: "texture_upscale",
          requestId: "req-up-1",
          originalModelTaskId: "task-seg-01",
          targetResolution: "8k",
        },
        new AbortController().signal,
      ),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).not.toContain(secretKey);
      expect(msg).not.toContain("tripo-internal.example");
      expect(msg).toContain("[redacted]");
      return true;
    });
  });

  it("SEC-004/SEC-006: SSRF·루프백·file://·자격증명 URL·리다이렉트 Auth 유출·100MiB 초과·poll() 키 노출·잘못된 taskId/mode를 차단한다", async () => {
    // 1) baseUrl: 로컬 개발용 http://127.0.0.1 / http://localhost만 허용, 사설·메타데이터·file://·자격증명 차단
    expect(() => createTripo3dProvider({ apiKey: "tsk_fixture_1234", baseUrl: "http://127.0.0.1:9999" })).not.toThrow();
    expect(() => createTripo3dProvider({ apiKey: "tsk_fixture_1234", baseUrl: "http://localhost:9999" })).not.toThrow();
    for (const badBase of [
      "https://169.254.169.254",
      "https://10.0.0.1",
      "https://172.16.0.1",
      "https://192.168.1.1",
      "https://[::1]",
      "https://[fc00::1]",
      "https://[fe80::1]",
      "file://localhost/etc/passwd",
      `https://${["u", "p"].join(":")}@api.tripo3d.ai`,
    ]) {
      expect(() => createTripo3dProvider({ apiKey: "tsk_fixture_1234", baseUrl: badBase })).toThrow();
    }

    // 2) import_model(assertSafeHttpsUrl) 및 download(): localhost/127.0.0.1 포함 모든 사설·메타데이터·file:// 차단
    const ssrfTargets = [
      "http://169.254.169.254/latest/meta-data/",
      "https://169.254.169.254/latest/meta-data/",
      "http://127.0.0.1:8080/secret.glb",
      "https://127.0.0.1/secret.glb",
      "https://127.0.0.2/secret.glb",
      "http://localhost/secret.glb",
      "https://10.0.0.5/internal.glb",
      "https://172.20.0.1/internal.glb",
      "https://192.168.0.1/internal.glb",
      "https://[::1]/internal.glb",
      "https://[fc00::1]/internal.glb",
      "https://[fe80::1]/internal.glb",
      "file://localhost/etc/passwd",
      `https://${["alice", "pw"].join(":")}@cdn.tripo3d.ai/model.glb`,
    ];
    for (const target of ssrfTargets) {
      expect(() =>
        buildTripoStudioTaskPayload({ kind: "import_model", requestId: "req-ssrf", modelUrl: target }),
      ).toThrow();

      // baseUrl이 로컬 개발용이어도 download()에서는 127.0.0.1 / 메타데이터 / file://를 절대 허용하지 않는다
      const dlProvider = createTripo3dProvider({
        apiKey: "tsk_ssrf_guard_key",
        baseUrl: "http://127.0.0.1:9999",
        fetchImpl: async (input) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.includes("/v2/openapi/task/task-ssrf-1")) {
            return new Response(
              JSON.stringify({ code: 0, data: { status: "success", output: { pbr_model: target } } }),
              { status: 200 },
            );
          }
          throw new Error(`SSRF target should never be fetched: ${url}`);
        },
      });
      await expect(
        dlProvider.download(
          { providerId: TRIPO_3D_PROVIDER_ID, requestId: "r-ssrf", taskUuid: "task-ssrf-1", subscriptionKey: "v3.1-20260211", jobUuids: ["task-ssrf-1"] },
          new AbortController().signal,
        ),
      ).rejects.toMatchObject({ code: "invalid-response" });
    }

    // 3) redirect: "manual" + 교차 호스트 차단 + 교차 출처(포트 변경) Authorization 제거 + 리다이렉트 3회 초과 차단
    const seenRedirects: Array<{ url: string; auth: string | null; redirect?: RequestRedirect }> = [];
    const crossOriginPortProvider = createTripo3dProvider({
      apiKey: "tsk_redirect_secret_key",
      fetchImpl: async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        seenRedirects.push({
          url,
          auth: new Headers(init?.headers).get("authorization"),
          redirect: init?.redirect,
        });
        if (url === "https://api.tripo3d.ai/v2/openapi/task/task-redir-1") {
          return new Response(null, {
            status: 302,
            headers: { Location: "https://api.tripo3d.ai:8443/v2/openapi/task/task-redir-1" },
          });
        }
        return new Response(
          JSON.stringify({ code: 0, data: { status: "running", progress: 50 } }),
          { status: 200 },
        );
      },
    });
    const redirProgress = await crossOriginPortProvider.poll(
      { providerId: TRIPO_3D_PROVIDER_ID, requestId: "r-redir", taskUuid: "task-redir-1", subscriptionKey: "v3.1-20260211", jobUuids: ["task-redir-1"] },
      new AbortController().signal,
    );
    expect(redirProgress.state).toBe("running");
    expect(seenRedirects).toHaveLength(2);
    expect(seenRedirects[0]?.redirect).toBe("manual");
    expect(seenRedirects[0]?.auth).toBe("Bearer tsk_redirect_secret_key");
    expect(seenRedirects[1]?.auth).toBeNull();

    // 교차 호스트 API 리다이렉트는 대상 호스트 호출 전에 차단
    const crossHostCalls: string[] = [];
    const crossHostProvider = createTripo3dProvider({
      apiKey: "tsk_cross_host_secret",
      fetchImpl: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        crossHostCalls.push(url);
        return new Response(null, { status: 302, headers: { Location: "https://evil.example.com/steal" } });
      },
    });
    await expect(
      crossHostProvider.poll(
        { providerId: TRIPO_3D_PROVIDER_ID, requestId: "r-xh", taskUuid: "task-xh-1", subscriptionKey: "v3.1-20260211", jobUuids: ["task-xh-1"] },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-response" });
    expect(crossHostCalls).toEqual(["https://api.tripo3d.ai/v2/openapi/task/task-xh-1"]);

    // 4) > 100 MiB (104_857_600 bytes) 스트리밍 다운로드 차단 (Content-Length 헤더 및 청크 스트림 모두 차단)
    const oneMiBChunk = new Uint8Array(1024 * 1024);
    let streamSignalAborted = false;
    let pulledChunks = 0;
    const hugeStreamProvider = createTripo3dProvider({
      apiKey: "tsk_oom_guard_key",
      fetchImpl: async (input, init) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/v2/openapi/task/task-oom-1")) {
          return new Response(
            JSON.stringify({ code: 0, data: { status: "success", output: { pbr_model: "https://cdn.tripo3d.ai/huge.glb" } } }),
            { status: 200 },
          );
        }
        init?.signal?.addEventListener("abort", () => {
          streamSignalAborted = true;
        });
        const stream = new ReadableStream<Uint8Array>({
          pull(controller) {
            if (pulledChunks >= 120) {
              controller.close();
              return;
            }
            pulledChunks += 1;
            controller.enqueue(oneMiBChunk);
          },
        });
        return new Response(stream, { status: 200 });
      },
    });
    await expect(
      hugeStreamProvider.download(
        { providerId: TRIPO_3D_PROVIDER_ID, requestId: "r-oom", taskUuid: "task-oom-1", subscriptionKey: "v3.1-20260211", jobUuids: ["task-oom-1"] },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-response" });
    expect(streamSignalAborted).toBe(true);
    expect(pulledChunks).toBeLessThan(120);

    // 5) poll() 실패 메시지 및 #fetch 예외에서 API 키·URL 마스킹
    const pollSecret = ["tsk", "pollLeakTestSecret999888"].join("_");
    const pollLeakProvider = createTripo3dProvider({
      apiKey: pollSecret,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            code: 0,
            data: {
              status: "failed",
              message: `Upstream failed with key ${pollSecret} at https://internal.tripo3d.ai/job?token=abc`,
            },
          }),
          { status: 200 },
        ),
    });
    await expect(
      pollLeakProvider.poll(
        { providerId: TRIPO_3D_PROVIDER_ID, requestId: "r-leak", taskUuid: "task-leak-1", subscriptionKey: "v3.1-20260211", jobUuids: ["task-leak-1"] },
        new AbortController().signal,
      ),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).not.toContain(pollSecret);
      expect(msg).not.toContain("internal.tripo3d.ai");
      expect(msg).toContain("[redacted]");
      return true;
    });

    const netErrProvider = createTripo3dProvider({
      apiKey: pollSecret,
      fetchImpl: async () => {
        throw new Error(`ECONNRESET with Bearer ${pollSecret} to https://api.tripo3d.ai/v2`);
      },
    });
    await expect(
      netErrProvider.poll(
        { providerId: TRIPO_3D_PROVIDER_ID, requestId: "r-net", taskUuid: "task-net-1", subscriptionKey: "v3.1-20260211", jobUuids: ["task-net-1"] },
        new AbortController().signal,
      ),
    ).rejects.toSatisfy((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      expect(msg).not.toContain(pollSecret);
      expect(msg).not.toContain("api.tripo3d.ai");
      return true;
    });

    // 6) originalModelTaskId 정규식 검증 및 알 수 없는 mode 거부
    await expect(
      netErrProvider.submit(
        {
          schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
          requestId: "r-bad-task",
          mode: "texture-only",
          options: { originalModelTaskId: "../etc/passwd" } as never,
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-request" });

    await expect(
      netErrProvider.submit(
        {
          schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
          requestId: "r-bad-mode",
          mode: "arbitrary-unknown-mode" as never,
          prompt: "hello",
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-request" });
  });
});
