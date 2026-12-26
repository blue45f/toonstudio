import { afterEach, describe, expect, it } from "vitest";

import { validModelImageBase64 } from "./studio-3d-model-views";
import { Studio3dGenerationService } from "./studio-3d-generation.service";
import { STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION } from "./studio-3d-generation-provider";
import {
  createVarco3dProvider,
  isVarco3dCreditsExhaustedError,
  VARCO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  VARCO_3D_PROVIDER_ID,
  type Varco3dFetch,
} from "./studio-varco3d-provider";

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

const studioBase = "https://3d.varco.ai/api/rest/v1";
const objectPath = "/api/objects/0123456789abcdef0123456789abcdef.jpeg";
const studioKey = "varco:model-fixture";
const studioTask = {
  providerId: VARCO_3D_PROVIDER_ID, requestId: "local-job", taskUuid: "studio-id", subscriptionKey: "studio",
  jobUuids: ["studio-id"],
};

function studioService(fetchImpl: Varco3dFetch): Studio3dGenerationService {
  process.env.NODE_ENV = "test";
  process.env.STUDIO_3D_JOB_SECRET = "test-studio-3d-job-secret-value-123456";
  delete process.env.DATABASE_URL;
  const service = new Studio3dGenerationService();
  service.setVarco3dFetchForTesting(fetchImpl);
  return service;
}

function modelInput(labels: readonly string[]) {
  return {
    mode: labels.length === 1 ? "image-to-3d" as const : "multiview-to-3d" as const,
    images: labels.map((label) => ({
      filename: "scene.png", mimeType: "image/png", label, dataBase64: "iVBORw0KGgo=",
    })),
    options: { provider: "varco-3d", surface: "studio", meshMode: "Raw", targetFaceCount: 20_000, textureResolution: 2048 },
    transport: "byok" as const,
  };
}

function singleRequest() {
  return {
    schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
    requestId: "studio-req",
    mode: "image-to-3d" as const,
    images: [{ filename: "a.png", mimeType: "image/png", bytes: new Uint8Array([1, 2]) }],
    options: { surface: "studio" as const },
  };
}

describe("Varco3dProvider", () => {
  it("submits, polls, and downloads via NC AI OpenAPI surface", async () => {
    const requests: Array<{ url: string; method: string; headers: Headers }> = [];
    const glbBytes = createValidGlbBytes();

    const fetchImpl: Varco3dFetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      requests.push({
        url,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
      });

      if (url.endsWith("/3d/varco/v1/image-to-3d")) {
        return new Response(
          JSON.stringify({ requestId: "req-nc-101", status: "COMPLETED" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.endsWith("/inference/result/req-nc-101")) {
        return new Response(
          JSON.stringify({
            requestId: "req-nc-101",
            status: "COMPLETED",
            model_url: "https://cdn.varco.ai/models/req-nc-101.glb",
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "https://cdn.varco.ai/models/req-nc-101.glb") {
        return new Response(new Uint8Array(glbBytes), {
          status: 200,
          headers: { "Content-Type": "model/gltf-binary" },
        });
      }
      return new Response("Not Found", { status: 404 });
    };

    const provider = createVarco3dProvider({
      apiKey: "varco:test-nc-openapi-key",
      surface: "nc-openapi",
      fetchImpl,
      now: () => 1_760_000_000_000,
    });

    const caps = await provider.capabilities();
    expect(caps.providerId).toBe(VARCO_3D_PROVIDER_ID);
    expect(caps.modes).toEqual(["image-to-3d", "multiview-to-3d"]);

    const signal = new AbortController().signal;
    const submission = await provider.submit(
      {
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId: "studio-req-1",
        mode: "image-to-3d",
        images: [
          {
            filename: "character.png",
            mimeType: "image/png",
            bytes: new Uint8Array([137, 80, 78, 71]),
          },
        ],
        options: {
          meshMode: "Quad",
          targetFaceCount: 150_000,
          seed: 42,
        },
      },
      signal,
    );

    expect(submission).toEqual({
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      providerId: VARCO_3D_PROVIDER_ID,
      requestId: "studio-req-1",
      taskUuid: "req-nc-101",
      subscriptionKey: "nc-openapi",
      jobUuids: ["req-nc-101"],
      consumedCredits: null,
      submittedAt: new Date(1_760_000_000_000).toISOString(),
    });
    expect(requests[0]?.headers.get("openapi_key")).toBe("test-nc-openapi-key");

    const progress = await provider.poll(submission, signal);
    expect(progress.state).toBe("succeeded");
    expect(progress.jobs[0]?.status).toBe("Completed");

    const downloaded = await provider.download(submission, signal);
    expect(downloaded.bytes).toEqual(glbBytes);
    expect(downloaded.mimeType).toBe("model/gltf-binary");
    expect(downloaded.filename).toBe("req-nc-101.glb");
  });

  it("Studio에서 오른쪽만 추가한 사진을 순서대로 업로드하고 공개 CDN으로 인증을 전달하지 않는다", async () => {
    const requests: Array<{url: string; method: string; headers: Headers; body: BodyInit | null | undefined}> = [];
    const glbBytes = createValidGlbBytes();
    const cdnUrl = "https://cdn.example.com/models/hero.glb";
    const paths = ["png", "jpg", "webp"].map((ext, index) => `/api/objects/${String(index).repeat(32)}.${ext}`);
    const replies = [
      Response.json({ url: paths[0] }),
      Response.json({ url: `https://3d.varco.ai${paths[1]}` }),
      Response.json({ url: paths[2] }),
      Response.json({ id: "mv-task-202", status: "PENDING" }),
      Response.json({ id: "mv-task-202", status: "COMPLETED" }),
      new Response(null, { status: 302, headers: { Location: cdnUrl } }),
      new Response(new Uint8Array(glbBytes)),
    ];
    const provider = createVarco3dProvider({
      apiKey: "varco:local-test",
      surface: "studio",
      fetchImpl: async (input, init) => {
        requests.push({
          url: String(input), method: init?.method ?? "GET", headers: new Headers(init?.headers), body: init?.body,
        });
        expect(init?.redirect).toBe("manual");
        return replies.shift()!;
      },
    });
    const signal = new AbortController().signal;
    const images = ["front", "back", "right"].map((label, index) => ({
      label, filename: `${label}.png`, mimeType: "image/png", bytes: new Uint8Array([index + 1, 2]),
    }));
    const submission = await provider.submit({
      schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
      requestId: "studio-req-mv",
      mode: "multiview-to-3d",
      images,
      options: { meshMode: "Quad", targetFaceCount: 20_000, textureResolution: 2048, material: "PBR", pose: "T-pose" },
    }, signal);
    expect(submission.subscriptionKey).toBe("studio");
    expect(submission.taskUuid).toBe("mv-task-202");
    expect((await provider.poll(submission, signal)).state).toBe("succeeded");
    const artifact = await provider.download(submission, signal);
    expect(artifact.bytes).toEqual(glbBytes);
    await expect(provider.download(submission, signal)).rejects.toMatchObject({ code: "invalid-request" });
    expect(requests.map(({ url, method }) => `${method} ${url}`)).toEqual([
      ...images.map(() => `POST ${studioBase}/uploads`),
      `POST ${studioBase}/tasks/generate-textured-mesh`,
      `GET ${studioBase}/tasks/mv-task-202`,
      `GET ${studioBase}/tasks/mv-task-202/model?format=glb&pivotToBottom=true`,
      `GET ${cdnUrl}`,
    ]);
    for (const { headers } of requests.slice(0, -1)) {
      expect(headers.get("authorization")).toBe("Bearer local-test");
      expect(headers.has("x-api-key")).toBe(false);
      expect(headers.has("openapi_key")).toBe(false);
    }
    expect(requests.at(-1)?.headers.has("authorization")).toBe(false);
    for (const [index, image] of images.entries()) {
      expect(requests[index]?.headers.get("content-type")).toBe("application/octet-stream");
      expect(requests[index]?.body).toEqual(image.bytes);
    }
    expect(requests[3]?.headers.get("content-type")).toBe("application/json");
    expect(JSON.parse(String(requests[3]?.body))).toEqual({
      workspace: "personal",
      images: { front: paths[0], back: paths[1], right: paths[2] },
      topology: "quad", polygonCount: 20_000, textureSize: 2048, usePbrTexture: true, useTPoseEdit: true,
    });
  });

  it("integrates end-to-end with Studio3dGenerationService for varco-3d jobs", async () => {
    process.env.NODE_ENV = "test";
    process.env.STUDIO_3D_JOB_SECRET = "test-studio-3d-job-secret-value-123456";
    delete process.env.DATABASE_URL;

    const glbBytes = createValidGlbBytes();
    const fetchImpl: Varco3dFetch = async (input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/3d/varco/v1/image-to-3d")) {
        return new Response(JSON.stringify({ requestId: "varco-job-777" }), { status: 200 });
      }
      if (url.endsWith("/inference/result/varco-job-777")) {
        return new Response(
          JSON.stringify({
            requestId: "varco-job-777",
            status: "COMPLETED",
            model_url: "https://cdn.varco.ai/models/varco-job-777.glb",
          }),
          { status: 200 },
        );
      }
      if (url === "https://cdn.varco.ai/models/varco-job-777.glb") {
        return new Response(new Uint8Array(glbBytes), { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const service = new Studio3dGenerationService();
    service.setVarco3dFetchForTesting(fetchImpl);

    expect(service.status().supportedProviders).toEqual([
      "hyper3d-rodin",
      "varco-3d",
      "tripo-3d",
      "meshy-3d",
    ]);

    const created = await service.create(
      "user-varco-1",
      "idem-varco-1",
      {
        mode: "image-to-3d",
        images: [
          {
            filename: "hero.png",
            mimeType: "image/png",
            dataBase64: Buffer.from([137, 80, 78, 71]).toString("base64"),
          },
        ],
        options: {
          provider: "varco-3d",
          targetFaceCount: 200_000,
        },
        transport: "byok",
      },
      "varco:user-supplied-openapi-key",
    );

    expect(created.state).toBe("generating-geometry");
    expect(created.request.provider).toBe("varco-3d");
    expect(created.providerTaskId).toBe("varco-job-777");

    const ready = await service.advance(
      "user-varco-1",
      created.id,
      "varco:user-supplied-openapi-key",
    );

    expect(ready.state).toBe("ready");
    expect(ready.artifactRevision).toBeDefined();

    const stored = await service.artifact("user-varco-1", ready.artifactRevision!.id);
    expect(stored.bytes).toEqual(glbBytes);
    expect(stored.revision.mimeType).toBe("model/gltf-binary");
  });

  it("maps HTTP 402 No available credits to non-retryable credits-exhausted error", async () => {
    const fetchImpl: Varco3dFetch = async () =>
      new Response(
        JSON.stringify({
          statusCode: 402,
          error: "No available credits to process the request",
        }),
        { status: 402, headers: { "Content-Type": "application/json" } },
      );

    const provider = createVarco3dProvider({
      apiKey: "varco:credit-depleted-key",
      surface: "nc-openapi",
      fetchImpl,
    });

    let caught: unknown = null;
    try {
      await provider.submit(
        {
          schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
          requestId: "req-402",
          mode: "image-to-3d",
          images: [
            {
              filename: "prop.png",
              mimeType: "image/png",
              bytes: new Uint8Array([137, 80, 78, 71]),
            },
          ],
        },
        new AbortController().signal,
      );
    } catch (err) {
      caught = err;
    }

    expect(isVarco3dCreditsExhaustedError(caught)).toBe(true);
    expect(caught).toMatchObject({
      code: "provider-rejected",
      retryable: false,
      responseStatus: 402,
      providerCode: VARCO_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
    });
  });

  it("업로드와 원장 기록 전에 VARCO 방향·개수·용량·형식·옵션을 검사하고 방향 변경은 충돌로 돌려준다", async () => {
    const calls: string[] = [];
    const service = studioService(async (input) => {
      calls.push(String(input));
      return String(input).endsWith("/uploads")
        ? Response.json({ url: objectPath }) : Response.json({ id: "studio-id", status: "PENDING" });
    });
    const create = (body: Parameters<typeof service.create>[2]) => service.create("owner", "one", body, studioKey);
    const valid = modelInput(["front", "back", "right"]);
    const single = modelInput(["front"]);
    const options = valid.options;
    for (const body of [
      modelInput(["front", "left"]),
      modelInput(["back", "front"]),
      modelInput(["front", "back", ""]),
      modelInput(["front", "back", "right", "left"]),
      modelInput(["front", "back", "left", "left"]),
      modelInput(["front", "back", "left", "right", "side"]),
      { mode: "text-to-3d" as const, prompt: "나무", options },
      { ...valid, options: { provider: "varco-3d" } },
      { ...valid, options: {} },
      { ...valid, options: { ...options, surface: "nc-openapi" } },
      { ...valid, options: { ...options, textureResolution: 512 } },
      { ...valid, options: { ...options, targetFaceCount: 999 } },
      { ...valid, options: { ...options, meshMode: "Quad", targetFaceCount: 100_001 } },
      { ...single, options: { ...options, surface: "nc-openapi", targetFaceCount: 300_001 } },
      { ...single, images: [{ ...single.images[0], mimeType: "image/gif" }] },
      { ...single, images: [{ ...single.images[0], dataBase64: "iV!BORw0KGgo=" }] },
      { ...single, images: [{ ...single.images[0], dataBase64: "A".repeat(13_333_336) }] },
      { ...valid, images: valid.images.slice(0, 2).map((image) => ({ ...image, dataBase64: "A".repeat(6_990_508) })) },
    ]) {
      await expect(create(body)).rejects.toMatchObject({ status: 400 });
    }
    expect(calls).toHaveLength(0);
    expect(await service.list("owner")).toHaveLength(0);
    const created = await create(valid);
    expect((await create(valid)).id).toBe(created.id);
    await expect(create(modelInput(["front", "back", "left"]))).rejects.toMatchObject({ status: 409 });
    expect(calls).toEqual([
      ...valid.images.map(() => `${studioBase}/uploads`),
      `${studioBase}/tasks/generate-textured-mesh`,
    ]);
    expect(await service.list("owner")).toHaveLength(1);
  });

  it("한 장은 정면으로 보내며 무료 설정을 유지하고 동일 사진의 NC 요청·다른 사용자의 접근을 분리한다", async () => {
    const requests: string[] = [];
    let mesh: unknown;
    let downloadEncoding: string | null = null;
    const glb = createValidGlbBytes();
    const service = studioService(async (input, init) => {
      const url = String(input);
      requests.push(url);
      if (url === `${studioBase}/uploads`) return Response.json({ url: objectPath });
      if (url === `${studioBase}/tasks/generate-textured-mesh`) {
        mesh = JSON.parse(String(init?.body));
        return Response.json({ id: "studio-id", status: "PENDING" });
      }
      if (url === `${studioBase}/tasks/studio-id`) {
        return Response.json({ id: "studio-id", status: "COMPLETED", license: "PRIVATE" });
      }
      downloadEncoding = new Headers(init?.headers).get("accept-encoding");
      // fetch가 이미 본문을 풀어도 원본 gzip 헤더는 남아 있다.
      return new Response(new Uint8Array(glb), { headers: { "Content-Encoding": "gzip" } });
    });
    const single = modelInput(["front"]);
    const body = { ...single, options: { ...single.options, targetFaceCount: 500_000, textureResolution: 1024 } };
    const job = await service.create("owner", "single", body, studioKey);
    expect(mesh).toEqual({
      workspace: "personal", images: { front: objectPath }, topology: "tri",
      polygonCount: 500_000, textureSize: 1024, usePbrTexture: false, useTPoseEdit: false,
    });
    const interrupted = new AbortController();
    interrupted.abort();
    await expect(service.advance("owner", job.id, studioKey, interrupted.signal)).rejects.toMatchObject({ code: "cancelled" });
    expect((await service.get("owner", job.id)).state).toBe("generating-geometry");
    const ready = await service.advance("owner", job.id, studioKey);
    expect(ready.state).toBe("ready");
    const revision = ready.artifactRevision!.id;
    expect((await service.artifact("owner", revision)).bytes).toEqual(glb);
    await expect(service.artifact("other", revision)).rejects.toThrow(/does not belong/u);
    expect(downloadEncoding).toBe("gzip");
    expect(requests).toEqual([
      `${studioBase}/uploads`, `${studioBase}/tasks/generate-textured-mesh`,
      `${studioBase}/tasks/studio-id`, `${studioBase}/tasks/studio-id/model?format=glb&pivotToBottom=true`,
    ]);
    await service.create("owner", "surface", single, studioKey);
    await expect(service.create("owner", "surface", {
      ...single, options: { ...single.options, surface: "nc-openapi" },
    }, studioKey)).rejects.toMatchObject({ status: 409 });
    expect(requests).toHaveLength(6);
  });

  it.each(["CANCELLED", "FAILED", "DELETED"])("공급자가 보낸 %s 결과를 종결하고 파일을 요청하지 않는다", async (status) => {
    const requests: string[] = [];
    const service = studioService(async (input) => {
      requests.push(String(input));
      if (String(input).endsWith("/uploads")) return Response.json({ url: objectPath });
      const current = requests.length === 2 ? "PENDING" : status;
      return Response.json({ id: "studio-id", status: current, glbUrl: "https://cdn.example.com/already.glb" });
    });
    const job = await service.create("owner", "terminal", modelInput(["front"]), studioKey);
    const terminal = await service.advance("owner", job.id, studioKey);
    expect(terminal.state).toBe(status === "CANCELLED" ? "cancelled" : "failed");
    expect((await service.advance("owner", job.id, studioKey)).state).toBe(terminal.state);
    expect(requests).toHaveLength(3);
  });

  it("여러 장이라는 이유로 NC 요청을 자동 전환하지 않고 4장의 방향별 위치도 유지한다", async () => {
    let count = 0;
    let images: unknown;
    const provider = createVarco3dProvider({
      apiKey: studioKey,
      fetchImpl: async (input, init) => {
        if (String(input).endsWith("/uploads")) return Response.json({ url: `/api/objects/${String(++count).repeat(32)}.png` });
        images = JSON.parse(String(init?.body)).images;
        return Response.json({ id: "studio-id" });
      },
    });
    const signal = new AbortController().signal;
    const request = {
      ...singleRequest(), mode: "multiview-to-3d" as const,
      images: ["front", "back", "left", "right"].map((label) => ({ ...singleRequest().images[0], label })),
    };
    await expect(provider.submit({ ...request, options: {} }, signal)).rejects.toMatchObject({ code: "invalid-request" });
    expect(count).toBe(0);
    await provider.submit(request, signal);
    expect(images).toEqual({
      front: `/api/objects/${"1".repeat(32)}.png`, back: `/api/objects/${"2".repeat(32)}.png`,
      left: `/api/objects/${"3".repeat(32)}.png`, right: `/api/objects/${"4".repeat(32)}.png`,
    });
  });

  it.each([
    `http://3d.varco.ai${objectPath}`, `https://3d.varco.ai.example.com${objectPath}`, `//3d.varco.ai${objectPath}`,
    `${objectPath}?key=value`, `${objectPath}#fragment`, `${objectPath}.svg`, "/api/objects/abcd.png",
  ])("허용하지 않은 업로드 응답 %s에 대해 모델 작업을 만들지 않는다", async (url) => {
    let calls = 0;
    const provider = createVarco3dProvider({
      apiKey: studioKey,
      fetchImpl: async () => { calls += 1; return Response.json({ url }); },
    });
    await expect(provider.submit(singleRequest(), new AbortController().signal)).rejects.toMatchObject({ code: "invalid-response" });
    expect(calls).toBe(1);
  });

  it.each([{ taskId: "old-id" }, { id: "../other" }, { id: "task?other=1" }])(
    "생성 응답의 유효한 id만 사용한다",
    async (result) => {
      const provider = createVarco3dProvider({
        apiKey: studioKey,
        fetchImpl: async (url) => Response.json(String(url).endsWith("/uploads") ? { url: objectPath } : result),
      });
      await expect(provider.submit(singleRequest(), new AbortController().signal)).rejects.toMatchObject({ code: "invalid-response" });
    },
  );

  it.each([
    ["PENDING", "queued"], ["IN_PROGRESS", "running"], ["DONE", null], ["UNKNOWN", null],
  ])("Studio %s 상태에서 파일 주소가 있어도 내보내기를 요청하지 않는다", async (status, state) => {
    const calls: string[] = [];
    const provider = createVarco3dProvider({
      apiKey: studioKey,
      fetchImpl: async (input) => {
        calls.push(String(input));
        return Response.json({ id: "studio-id", status, model_url: "https://cdn.example.com/wrong.glb" });
      },
    });
    const signal = new AbortController().signal;
    const result = provider.poll(studioTask, signal);
    if (state) await expect(result).resolves.toMatchObject({ state });
    else await expect(result).rejects.toMatchObject({ code: "invalid-response" });
    await expect(provider.download(studioTask, signal)).rejects.toMatchObject({ code: "invalid-request" });
    expect(calls).toEqual([`${studioBase}/tasks/studio-id`]);
  });

  it("다른 작업의 완료 응답을 사용하지 않는다", async () => {
    const provider = createVarco3dProvider({
      apiKey: studioKey, fetchImpl: async () => Response.json({ id: "other", status: "COMPLETED" }),
    });
    const signal = new AbortController().signal;
    await expect(provider.poll(studioTask, signal)).rejects.toMatchObject({ code: "invalid-response" });
    await expect(provider.download(studioTask, signal)).rejects.toMatchObject({ code: "invalid-request" });
  });

  it.each([
    [studioBase + "/tasks/studio-id/model?format=glb&pivotToBottom=true", 302, 2],
    [studioBase + "/tasks/studio-id/model", 303, 2],
    ["http://cdn.example.com/model.glb", 302, 2],
    ["https://127.0.0.1/model.glb", 302, 2],
    ["https://user@cdn.example.com/model.glb", 302, 2],
    ["https://cdn.example.com/model.glb", 303, 2],
    ["https://cdn.example.com/model.glb", 302, 3],
  ] as const)("모델 파일 이동을 공개 HTTPS 302 한 번으로 제한한다 (%s, %i)", async (location, status, total) => {
    let calls = 0;
    const provider = createVarco3dProvider({
      apiKey: studioKey,
      fetchImpl: async () => ++calls === 1
        ? Response.json({ id: "studio-id", status: "COMPLETED" })
        : new Response(null, { status, headers: { location } }),
    });
    const signal = new AbortController().signal;
    await provider.poll(studioTask, signal);
    await expect(provider.download(studioTask, signal)).rejects.toMatchObject({ code: "invalid-response" });
    expect(calls).toBe(total);
  });

  it.each(["too-large", "stream-limit", "truncated", "empty"])("모델 파일 응답 %s을 원고로 넘기지 않는다", async (problem) => {
    const provider = createVarco3dProvider({
      apiKey: studioKey,
      fetchImpl: async (url) => {
        if (!String(url).includes("/model?")) return Response.json({ id: "studio-id", status: "COMPLETED" });
        if (problem === "empty") return new Response(null);
        if (problem === "stream-limit") {
          const chunk = new Uint8Array(1024 * 1024);
          let count = 0;
          return new Response(new ReadableStream({
            pull(stream) {
              if (count++ < 101) stream.enqueue(chunk);
              else stream.close();
            },
          }));
        }
        const data = createValidGlbBytes().slice();
        if (problem === "truncated") return new Response(data.slice(0, -1));
        return new Response(data, { headers: { "content-length": String(100 * 1024 * 1024 + 1) } });
      },
    });
    const signal = new AbortController().signal;
    await provider.poll(studioTask, signal);
    await expect(provider.download(studioTask, signal)).rejects.toMatchObject({
      code: "invalid-response",
      message: expect.stringContaining(problem === "too-large" || problem === "stream-limit" ? "용량" : "손상"),
    });
  });

  it.each(["timeout", "cancelled"])("모델 본문을 읽는 도중 %s을 처리하고 스트림을 닫는다", async (code) => {
    let cancelled = false;
    const controller = new AbortController();
    const provider = createVarco3dProvider({
      apiKey: studioKey, timeoutMs: 50,
      fetchImpl: async (url) => {
        if (!String(url).includes("/model?")) return Response.json({ id: "studio-id", status: "COMPLETED" });
        return new Response(new ReadableStream({
          start(stream) { stream.enqueue(new Uint8Array([1])); },
          pull() { if (code === "cancelled") controller.abort(); },
          cancel() { cancelled = true; },
        }));
      },
    });
    await provider.poll(studioTask, controller.signal);
    await expect(provider.download(studioTask, controller.signal)).rejects.toMatchObject({ code });
    expect(cancelled).toBe(true);
  });

  it.each([
    [401, "INVALID_API_KEY", "authentication"],
    [400, "INSUFFICIENT_POINT", "provider-rejected"],
    [429, "RATE_LIMITED", "rate-limited"],
    [500, "INTERNAL_ERROR", "provider-unavailable"],
  ] as const)("Studio HTTP %i 공급자 오류 본문을 작업에 기록하지 않는다", async (status, errorCode, code) => {
    const service = studioService(async () => Response.json({
      error: { code: errorCode, message: "응답에 포함된 민감한 문구" },
    }, { status }));
    await expect(service.create("owner", "bad", modelInput(["front"]), studioKey)).rejects.toMatchObject({ code });
    const jobs = await service.list("owner");
    expect(jobs[0]?.state).toBe("failed");
    expect(jobs[0]?.terminalReason).not.toContain("응답에 포함된 민감한 문구");
  });
});

it("두 API가 같은 데이터의 표준·URL 안전 인코딩과 공백을 받아들인다", () => {
  for (const data of ["+/8=", "-_8=", "-_8", "-_ 8\n"]) {
    expect(validModelImageBase64(data)).toBe(true);
    expect(Buffer.from(data, "base64")).toEqual(Buffer.from([251, 255]));
  }
  for (const data of ["", "-", "==", "AA=BB", "AA!"]) expect(validModelImageBase64(data)).toBe(false);
});
