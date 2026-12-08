import { afterEach, describe, expect, it } from "vitest";

import { STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION } from "./studio-3d-generation-provider";
import {
  MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  MESHY_3D_MAX_INPUT_BYTES,
  MESHY_3D_PROVIDER_ID,
  MESHY_3D_RIGGING_MAX_FACES,
  MESHY_3D_UV_UNWRAP_MAX_FACES,
  MESHY_CREATIVE_LAB_TYPES,
  assertValidGlbV2Bytes,
  buildMeshyPostProcessRequest,
  createMeshy3dProvider,
  getMeshyCreativeLabCreditCost,
  isMeshy3dCreditsExhaustedError,
  type Meshy3dFetch,
} from "./studio-meshy-provider";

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

describe("Meshy3dProvider", () => {
  it("텍스트 메시·재텍스처와 이미지·다중 이미지의 생성·조회·다운로드·취소를 v2로 처리한다", async () => {
    const requests: Array<{ url: string; method: string; auth: string | null; body?: Record<string, unknown> }> = [];
    const glbBytes = createValidGlbBytes();

    const fetchImpl: Meshy3dFetch = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      const headers = new Headers(init?.headers);
      const body = typeof init?.body === "string" ? (JSON.parse(init.body) as Record<string, unknown>) : undefined;
      requests.push({ url, method: init?.method ?? "GET", auth: headers.get("authorization"), body });

      if (url.endsWith("/openapi/v2/text-to-3d") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "task-txt-1", status: "PENDING", output: null }), { status: 202 });
      }
      if (url.endsWith("/openapi/v2/retexture") && init?.method === "POST") {
        return Response.json({ id: "task-refine-1", status: "PENDING", output: null }, { status: 202 });
      }
      if (url.endsWith("/openapi/v2/image-to-3d") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "task-img-2", status: "PENDING", output: null }), { status: 202 });
      }
      if (url.endsWith("/openapi/v2/multi-image-to-3d") && init?.method === "POST") {
        return new Response(JSON.stringify({ id: "task-mv-3", status: "PENDING", output: null }), { status: 202 });
      }
      if (url.endsWith("/openapi/v2/tasks/task-img-2") && init?.method === "GET") {
        return new Response(
          JSON.stringify({
            id: "task-img-2",
            status: "SUCCEEDED",
            progress: 100,
            output: { model_urls: {
              glb: "https://assets.meshy.ai/models/task-img-2.glb",
              usdz: "https://assets.meshy.ai/models/task-img-2.usdz",
            } },
          }),
          { status: 200 },
        );
      }
      if (url === "https://assets.meshy.ai/models/task-img-2.glb") {
        return new Response(new Uint8Array(glbBytes), { status: 200, headers: { "Content-Type": "model/gltf-binary" } });
      }
      if (url.endsWith("/openapi/v2/tasks/task-img-2") && init?.method === "DELETE") {
        return new Response(null, { status: 200 });
      }
      return new Response("Not Found", { status: 404 });
    };

    const provider = createMeshy3dProvider({
      apiKey: "meshy:unit-fixture-credential",
      fetchImpl,
      now: () => 1_760_000_000_000,
    });
    const signal = new AbortController().signal;

    const caps = await provider.capabilities();
    expect(caps.providerId).toBe(MESHY_3D_PROVIDER_ID);
    expect(caps.supportsCancellation).toBe(true);
    expect(caps.modes).toEqual(["text-to-3d", "image-to-3d", "multiview-to-3d", "texture-only"]);

    const txtPreview = await provider.submit(
      {
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId: "req-txt-preview",
        mode: "text-to-3d",
        prompt: "stylized ceramic mug",
        options: { meshMode: "Quad", taPose: true },
      },
      signal,
    );
    expect(txtPreview.taskUuid).toBe("task-txt-1");
    expect(txtPreview.subscriptionKey).toBe("/openapi/v2/text-to-3d");
    expect(requests[0]?.body).toMatchObject({ should_texture: false, topology: "quad", pose_mode: "t-pose" });

    await provider.submit(
      {
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId: "req-txt-refine",
        mode: "text-to-3d",
        prompt: "matte celadon glaze",
        options: { previewTaskId: "task-txt-1" } as never,
      },
      signal,
    );
    expect(requests[1]?.body).toMatchObject({ input_task_id: "task-txt-1", texture_model: "meshy-7", texture_prompt: "matte celadon glaze", remove_lighting: true });

    const imgSub = await provider.submit(
      {
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId: "req-img-smart",
        mode: "image-to-3d",
        images: [{ filename: "prop.png", mimeType: "image/png", bytes: new Uint8Array([137, 80, 78, 71]) }],
        options: { modelType: "smart-topology", aiModel: "meshy-t2.5", taPose: true } as never,
      },
      signal,
    );
    expect(imgSub.taskUuid).toBe("task-img-2");
    expect(requests[2]?.body).toMatchObject({
      ai_model: "meshy-t2.5",
      pose_mode: "t-pose",
      remove_lighting: true,
    });

    const mvSub = await provider.submit(
      {
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId: "req-mv-3",
        mode: "multiview-to-3d",
        images: [
          { filename: "front.png", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3]) },
          { filename: "side.png", mimeType: "image/png", bytes: new Uint8Array([4, 5, 6]) },
          { filename: "back.png", mimeType: "image/png", bytes: new Uint8Array([7, 8, 9]) },
        ],
      },
      signal,
    );
    expect(mvSub.subscriptionKey).toBe("/openapi/v2/multi-image-to-3d");
    expect((requests[3]?.body?.image_urls as string[]).length).toBe(3);

    const progress = await provider.poll(imgSub, signal);
    expect(progress.state).toBe("succeeded");
    expect(progress.jobs[0]?.progressPercent).toBe(100);

    const downloaded = await provider.download(imgSub, signal);
    expect(downloaded.bytes).toEqual(glbBytes);
    expect(downloaded.artifacts.map((a) => a.name)).toEqual(["task-img-2.glb", "task-img-2.usdz"]);
    expect(requests.find((r) => r.url === "https://assets.meshy.ai/models/task-img-2.glb")?.auth).toBeNull();

    await provider.cancel(imgSub, signal);
    expect(requests.at(-1)?.method).toBe("DELETE");
  });

  it("migrates explicit geometry model 7 without changing Retexture model 7", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const provider = createMeshy3dProvider({
      apiKey: "meshy:compatibility-fixture",
      fetchImpl: async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return Response.json({ id: "task-model-compat", status: "PENDING", output: null });
      },
    });
    const signal = new AbortController().signal;
    const schemaVersion = STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION;
    const image = { filename: "prop.png", mimeType: "image/png", bytes: new Uint8Array([137, 80, 78, 71]) };
    await provider.submit({ schemaVersion, requestId: "legacy-text", mode: "text-to-3d", prompt: "prop", options: { aiModel: "meshy-7" } } as never, signal);
    await provider.submit({ schemaVersion, requestId: "legacy-img", mode: "image-to-3d", images: [image], options: { aiModel: "meshy-7" } } as never, signal);
    await provider.submit({ schemaVersion, requestId: "legacy-views", mode: "multiview-to-3d", images: [image, image], options: { aiModel: "meshy-7" } } as never, signal);
    await provider.submit({ schemaVersion, requestId: "current-geometry", mode: "text-to-3d", prompt: "prop", options: { aiModel: "meshy-7.1" } } as never, signal);
    await provider.submit({ schemaVersion, requestId: "texture", mode: "texture-only", prompt: "ceramic", options: { inputTaskId: "task-1", aiModel: "meshy-7" } } as never, signal);
    await provider.submit({ schemaVersion, requestId: "default-text", mode: "text-to-3d", prompt: "prop" } as never, signal);
    await provider.submit({ schemaVersion, requestId: "default-img", mode: "image-to-3d", images: [image] } as never, signal);
    await provider.submit({ schemaVersion, requestId: "default-views", mode: "multiview-to-3d", images: [image, image] } as never, signal);
    await provider.submit({ schemaVersion, requestId: "explicit-latest", mode: "text-to-3d", prompt: "prop", options: { aiModel: "latest" } } as never, signal);
    expect(bodies.map(body => body.ai_model)).toEqual(["meshy-7.1", "meshy-7.1", "meshy-7.1", "meshy-7.1", undefined, "meshy-7.1", "meshy-7.1", "meshy-7.1", "latest"]);
    expect(bodies[4]?.texture_model).toBe("meshy-7");
  });

  it("migrates legacy lowpoly without silently changing quads or accepting invalid face counts", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const provider = createMeshy3dProvider({
      apiKey: "meshy:topology-fixture",
      fetchImpl: async (_input, init) => {
        bodies.push(JSON.parse(String(init?.body)));
        return Response.json({ id: "task-smart-compat", status: "PENDING", output: null });
      },
    });
    const signal = new AbortController().signal;
    const base = { schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION, requestId: "topology", mode: "image-to-3d", images: [{ filename: "prop.png", mimeType: "image/png", bytes: new Uint8Array([137, 80, 78, 71]) }] };
    await provider.submit({ ...base, options: { modelType: "lowpoly", targetFaceCount: 500 } } as never, signal);
    await provider.submit({ ...base, mode: "text-to-3d", prompt: "prop", options: { aiModel: "meshy-t2.5", targetFaceCount: 30_000 } } as never, signal);
    await expect(provider.submit({ ...base, options: { modelType: "lowpoly", meshMode: "Quad" } } as never, signal)).rejects.toMatchObject({ code: "invalid-request" });
    await expect(provider.submit({ ...base, options: { modelType: "smart-topology", aiModel: "meshy-t2", targetFaceCount: 15_001 } } as never, signal)).rejects.toMatchObject({ code: "invalid-request" });
    await expect(provider.submit({ ...base, options: { modelType: "lowpoly", targetFaceCount: 99 } } as never, signal)).rejects.toMatchObject({ code: "invalid-request" });
    await expect(provider.submit({ ...base, mode: "multiview-to-3d", options: { aiModel: "meshy-t2.5" } } as never, signal)).rejects.toMatchObject({ code: "invalid-request" });
    expect(bodies).toEqual([
      expect.objectContaining({ ai_model: "meshy-t2.5", topology: "triangle", target_polycount: 500 }),
      expect.objectContaining({ ai_model: "meshy-t2.5", topology: "triangle", target_polycount: 30_000 }),
    ]);
  });

  it("enforces strict mutual exclusion on texture-only retexture style inputs", async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const provider = createMeshy3dProvider({
      apiKey: "meshy:retexture-fixture",
      fetchImpl: async (_input, init) => {
        if (typeof init?.body === "string") capturedBodies.push(JSON.parse(init.body) as Record<string, unknown>);
        return new Response(JSON.stringify({ id: "task-retex-1", status: "PENDING", output: null }), { status: 202 });
      },
    });
    const signal = new AbortController().signal;

    // 기존 텍스트 스타일과 UV 유지 의도를 v2 필드로 전달한다.
    const sub = await provider.submit(
      {
        schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
        requestId: "req-retex-ok",
        mode: "texture-only",
        prompt: "rainy night neon wet asphalt",
        options: { inputTaskId: "base-task-1" } as never,
      },
      signal,
    );
    expect(sub.subscriptionKey).toBe("/openapi/v2/retexture");
    expect(capturedBodies[0]).toMatchObject({
      input_task_id: "base-task-1",
      texture_prompt: "rainy night neon wet asphalt",
      remove_lighting: true,
      uv_mode: "preserve",
      texture_model: "meshy-7",
    });

    // Prompt + image -> mutually exclusive Fail-Closed
    await expect(
      provider.submit(
        {
          schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
          requestId: "req-retex-conflict",
          mode: "texture-only",
          prompt: "sunset",
          images: [{ filename: "ref.png", mimeType: "image/png", bytes: new Uint8Array([1, 2, 3]) }],
          options: { inputTaskId: "base-task-1" } as never,
        },
        signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-request" });

    // Neither style provided -> Fail-Closed
    await expect(
      provider.submit(
        {
          schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
          requestId: "req-retex-empty",
          mode: "texture-only",
          options: { inputTaskId: "base-task-1" } as never,
        },
        signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-request" });
  });

  it("validates post-processing helpers (remesh, rigging 300K, animation, uv-unwrap 40K, creative-lab 7 merch, printability 0cr, multicolor 10cr)", async () => {
    expect(buildMeshyPostProcessRequest({ kind: "remesh", requestId: "r1", inputTaskId: "t1", targetPolycount: 35_000 })).toMatchObject({
      endpoint: "/openapi/v2/remesh",
      estimatedCredits: 5,
    });
    expect(buildMeshyPostProcessRequest({ kind: "rigging", requestId: "r2", inputTaskId: "t1", faceCount: MESHY_3D_RIGGING_MAX_FACES })).toMatchObject({
      endpoint: "/openapi/v2/rigging",
      estimatedCredits: 5,
    });
    expect(() =>
      buildMeshyPostProcessRequest({ kind: "rigging", requestId: "r2-over", inputTaskId: "t1", faceCount: MESHY_3D_RIGGING_MAX_FACES + 1 }),
    ).toThrow(/300000/);

    expect(buildMeshyPostProcessRequest({ kind: "animation", requestId: "r3", rigTaskId: "rig-1", actionId: 12, fps: 30 })).toMatchObject({
      endpoint: "/openapi/v2/animations",
      estimatedCredits: 3,
    });

    expect(buildMeshyPostProcessRequest({ kind: "uv-unwrap", requestId: "r4", inputTaskId: "t1", faceCount: MESHY_3D_UV_UNWRAP_MAX_FACES })).toMatchObject({
      endpoint: "/openapi/v2/uv-unwrap",
      estimatedCredits: 5,
    });
    expect(() =>
      buildMeshyPostProcessRequest({ kind: "uv-unwrap", requestId: "r4-over", inputTaskId: "t1", faceCount: MESHY_3D_UV_UNWRAP_MAX_FACES + 1 }),
    ).toThrow(/40000/);

    for (const merchType of MESHY_CREATIVE_LAB_TYPES) {
      const expectedCost = merchType === "keycap" ? 62 : 36;
      expect(getMeshyCreativeLabCreditCost(merchType)).toBe(expectedCost);
      const built = buildMeshyPostProcessRequest({
        kind: "creative-lab",
        requestId: `cl-${merchType}`,
        merchType,
        prompt: "mascot",
        ...(merchType === "keycap" ? { headSizeMm: 18 } : {}),
      });
      expect(built.estimatedCredits).toBe(expectedCost);
    }
    expect(() =>
      buildMeshyPostProcessRequest({ kind: "creative-lab", requestId: "cl-bad-kc", merchType: "keycap", prompt: "cat", headSizeMm: 55 }),
    ).toThrow(/10\.\.40mm/);

    expect(buildMeshyPostProcessRequest({ kind: "printability", requestId: "r5", inputTaskId: "t1" }).estimatedCredits).toBe(0);
    expect(buildMeshyPostProcessRequest({ kind: "multicolor-3mf", requestId: "r6", inputTaskId: "t1", maxColors: 4 }).estimatedCredits).toBe(10);
  });

  it("blocks SSRF hosts, cross-host API redirects, invalid GLB magic bytes, >10MiB inputs, and redacts API keys & URLs on errors", async () => {
    expect(() => createMeshy3dProvider({ apiKey: "fixture", baseUrl: "http://api.meshy.ai" })).toThrow(/HTTPS/);
    expect(() => createMeshy3dProvider({ apiKey: "fixture", baseUrl: "https://169.254.169.254" })).toThrow(/restricted/);
    expect(() => createMeshy3dProvider({ apiKey: "fixture", baseUrl: "https://10.0.0.1" })).toThrow(/restricted/);
    expect(() => createMeshy3dProvider({ apiKey: "fixture", baseUrl: "http://127.0.0.1:9999" })).not.toThrow();

    const secretFixture = "unit-secret-value-xyz";
    const exhaustedProvider = createMeshy3dProvider({
      apiKey: secretFixture,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({ code: "PaymentRequired", message: `Failed at https://api.meshy.ai/v2 with ${secretFixture}` }),
          { status: 402 },
        ),
    });

    await expect(
      exhaustedProvider.submit(
        { schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION, requestId: "req-402", mode: "text-to-3d", prompt: "chair" },
        new AbortController().signal,
      ),
    ).rejects.toSatisfy((err: unknown) => {
      expect(isMeshy3dCreditsExhaustedError(err)).toBe(true);
      expect((err as Error).message).not.toContain(secretFixture);
      expect((err as Error).message).not.toContain("https://api.meshy.ai");
      expect((err as { providerCode?: string }).providerCode).toBe(MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE);
      return true;
    });

    // Cross-host redirect on API call is blocked
    const redirectProvider = createMeshy3dProvider({
      apiKey: "fixture-redirect",
      fetchImpl: async () =>
        new Response(null, { status: 302, headers: { Location: "https://evil.example.com/steal" } }),
    });
    await expect(
      redirectProvider.submit(
        { schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION, requestId: "req-redir", mode: "text-to-3d", prompt: "chair" },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-response" });

    // 10 MiB limit check
    const oversized = new Uint8Array(MESHY_3D_MAX_INPUT_BYTES + 1);
    await expect(
      redirectProvider.submit(
        {
          schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
          requestId: "req-big",
          mode: "image-to-3d",
          images: [{ filename: "huge.png", mimeType: "image/png", bytes: oversized }],
        },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-request" });

    // Invalid GLB magic bytes rejected
    expect(() => assertValidGlbV2Bytes(new Uint8Array([0, 1, 2, 3, 4]))).toThrow();
    const badMagicProvider = createMeshy3dProvider({
      apiKey: "fixture-bad-glb",
      fetchImpl: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/openapi/v2/tasks/task-bad")) {
          return new Response(JSON.stringify({ id: "task-bad", status: "SUCCEEDED", output: { model_urls: { glb: "https://assets.meshy.ai/bad.glb" } } }), { status: 200 });
        }
        return new Response(new Uint8Array(32).fill(0x41), { status: 200 });
      },
    });
    await expect(
      badMagicProvider.download(
        { providerId: MESHY_3D_PROVIDER_ID, requestId: "r-bad", taskUuid: "task-bad", subscriptionKey: "/openapi/v2/image-to-3d", jobUuids: ["task-bad"] },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ code: "invalid-response" });
  });
});
