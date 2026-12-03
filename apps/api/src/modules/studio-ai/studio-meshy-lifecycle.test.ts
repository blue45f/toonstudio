import { afterEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
  type Studio3dGenerationJobIdentity,
  type Studio3dGenerationRequest,
} from "./studio-3d-generation-provider";
import {
  MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE,
  MESHY_3D_PROVIDER_ID,
  createMeshy3dProvider,
  type Meshy3dFetch,
  type MeshyPostProcessRequest,
} from "./studio-meshy-provider";

const apiKey = "existing-meshy-credential";
const taskId = "018a210d-8ba4-705c-b111-1f1776f7f578";
const assetUrl = "https://assets.meshy.ai/models/generated.glb?Expires=1800000000";
const signal = () => new AbortController().signal;
type MeshyRequest = Omit<Studio3dGenerationRequest, "options"> & {
  options?: NonNullable<Studio3dGenerationRequest["options"]> & Record<string, unknown>;
};

function request(overrides: Partial<MeshyRequest> = {}): Studio3dGenerationRequest {
  return {
    schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
    requestId: "request-1", mode: "text-to-3d", prompt: "ceramic teapot", ...overrides,
  };
}

function job(subscriptionKey = "/openapi/v2/image-to-3d", taskUuid = taskId): Studio3dGenerationJobIdentity {
  return { providerId: MESHY_3D_PROVIDER_ID, requestId: "request-1", taskUuid, subscriptionKey, jobUuids: [taskUuid] };
}

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: taskId, type: "image-to-3d", status: "PENDING", progress: 0,
    created_at: 1_796_253_200_000, started_at: null, finished_at: null, expires_at: null,
    preceding_tasks: 1, consumed_credits: null, task_error: null, input: {}, output: null,
    ...overrides,
  };
}

function body(fetcher: ReturnType<typeof vi.fn<Meshy3dFetch>>, index = 0): Record<string, unknown> {
  return JSON.parse(String(fetcher.mock.calls[index]?.[1]?.body)) as Record<string, unknown>;
}

function validGlb(): Uint8Array<ArrayBuffer> {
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

afterEach(() => vi.useRealTimers());

describe("Meshy 생성 요청과 기존 키", () => {
  it.each([apiKey, `  ${apiKey}  `, `meshy: ${apiKey} `])("기존 키 %s를 재발급 없이 Bearer로 전달하고 정식 id를 선택한다", async (credential) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task({ result: "obsolete-result-id" }), { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey: credential, fetchImpl: fetcher, now: () => 1_796_253_200_000 });
    const submitted = await provider.submit(request(), signal());
    expect(submitted).toMatchObject({
      taskUuid: taskId, requestId: "request-1", subscriptionKey: "/openapi/v2/text-to-3d", consumedCredits: null,
    });
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("authorization")).toBe(`Bearer ${apiKey}`);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.meshy.ai/openapi/v2/text-to-3d");
    expect(String(fetcher.mock.calls[0]?.[1]?.body)).not.toContain(apiKey);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["", "meshy:   "])("빈 키는 전송 전에 거부한다: %j", async (credential) => {
    const fetcher = vi.fn<Meshy3dFetch>();
    const provider = createMeshy3dProvider({ apiKey: credential, fetchImpl: fetcher });
    await expect(provider.submit(request(), signal())).rejects.toMatchObject({ code: "not-configured" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { result: taskId }, { id: "bad/task" }, { id: "." }, { id: ".." }, { id: "a".repeat(129) }, { id: null },
  ])("Image 생성의 잘못된 id를 거부하고 유료 요청을 반복하지 않는다: %j", async (payload) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(payload, { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request({ mode: "image-to-3d", options: { imageUrl: "https://images.example.org/photo.png" } }), signal()))
      .rejects.toMatchObject({ code: "invalid-response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("새 텍스트 요청은 mode 없이 메시만 생성하고 텍스처는 명시적으로 선택한다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async () => Response.json(task({ type: "text-to-3d" }), { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await provider.submit(request(), signal());
    await provider.submit(request({ options: { shouldTexture: true } }), signal());
    expect(body(fetcher)).toMatchObject({ prompt: "ceramic teapot", should_texture: false });
    expect(body(fetcher)).not.toHaveProperty("mode");
    expect(body(fetcher)).not.toHaveProperty("texture_model");
    expect(body(fetcher, 1)).toMatchObject({ should_texture: true, texture_model: "meshy-7", enable_pbr: true });
    expect(body(fetcher, 1)).not.toHaveProperty("mode");
  });

  it("기존 refine 의도를 Retexture 한 번으로 옮기고 원본 prompt를 조회해 잇는다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>()
      .mockResolvedValueOnce(Response.json(task({ type: "text-to-3d-preview", status: "SUCCEEDED", input: { prompt: "old ceramic teapot" } })))
      .mockResolvedValueOnce(Response.json(task({ id: "retexture-1", type: "retexture" }), { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    const submitted = await provider.submit(request({ prompt: undefined, options: { previewTaskId: taskId, meshyTextMode: "refine" } }), signal());
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [`https://api.meshy.ai/openapi/v2/tasks/${taskId}`, "GET"],
      ["https://api.meshy.ai/openapi/v2/retexture", "POST"],
    ]);
    expect(body(fetcher, 1)).toMatchObject({ input_task_id: taskId, texture_prompt: "old ceramic teapot", texture_model: "meshy-7" });
    expect(body(fetcher, 1)).not.toHaveProperty("mode");
    expect(body(fetcher, 1)).not.toHaveProperty("preview_task_id");
    expect(submitted).toMatchObject({ taskUuid: "retexture-1", subscriptionKey: "/openapi/v2/retexture" });
  });

  it("명시적 refine prompt가 있으면 원본 조회 없이 Retexture를 한 번만 제출한다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task({ type: "retexture" }), { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await provider.submit(request({ prompt: "matte blue ceramic", options: { previewTaskId: taskId } }), signal());
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[0]).toBe("https://api.meshy.ai/openapi/v2/retexture");
    expect(body(fetcher)).toMatchObject({ input_task_id: taskId, texture_prompt: "matte blue ceramic" });
  });

  it.each([null, {}])("원본 input에 prompt가 없으면 추가 유료 작업을 만들지 않는다: %j", async (input) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task({ type: "text-to-3d-preview", status: "SUCCEEDED", input })));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request({ prompt: undefined, options: { previewTaskId: taskId } }), signal()))
      .rejects.toMatchObject({ code: "invalid-request" });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe("GET");
  });
});

describe("Meshy 텍스처 모델별 재질 계약", () => {
  const image = { filename: "prop.png", mimeType: "image/png", bytes: new Uint8Array([137, 80, 78, 71]) };
  const cases: Array<{ name: string; input: Partial<MeshyRequest> }> = [
    { name: "텍스트 단일 생성", input: { options: { shouldTexture: true } } },
    { name: "이미지 생성", input: { mode: "image-to-3d", images: [image] } },
    { name: "다중 이미지 생성", input: { mode: "multiview-to-3d", images: [image, image] } },
    { name: "이미지 재텍스처", input: { mode: "texture-only", prompt: undefined, images: [image], options: { inputTaskId: taskId } } },
    { name: "다중 이미지 재텍스처", input: { mode: "texture-only", prompt: undefined, images: [image, image], options: { inputTaskId: taskId } } },
  ];

  it.each(cases)("N1 $name의 기본·Shaded·None 재질은 PBR 없이 한 번만 제출한다", async ({ input }) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async () => Response.json(task(), { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    for (const material of [undefined, "Shaded", "None"] as const) {
      await provider.submit(request({ ...input, options: { ...input.options, textureModel: "meshy-n1", material } }), signal());
    }
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (let index = 0; index < 3; index += 1) {
      expect(body(fetcher, index)).toMatchObject({ texture_model: "meshy-n1", enable_pbr: false });
    }
  });

  it.each(cases)("N1 $name에서 명시한 PBR·Hybrid·All 재질은 전송 전에 거부한다", async ({ input }) => {
    const fetcher = vi.fn<Meshy3dFetch>();
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    for (const material of ["PBR", "Hybrid", "All"] as const) {
      await expect(provider.submit(request({
        ...input, options: { ...input.options, textureModel: "meshy-n1", material },
      }), signal())).rejects.toMatchObject({ code: "invalid-request", message: expect.stringContaining("PBR") });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { name: "텍스트 재텍스처", input: { mode: "texture-only", options: { inputTaskId: taskId } } },
    { name: "명시적 refine", input: { options: { previewTaskId: taskId, meshyTextMode: "refine" } } },
    { name: "원본 prompt 조회 refine", input: { prompt: undefined, options: { previewTaskId: taskId } } },
    { name: "Meshy 6 텍스트 생성", input: { options: { aiModel: "meshy-6", shouldTexture: true } } },
  ] satisfies Array<{ name: string; input: Partial<MeshyRequest> }>)("N1 $name은 이미지 입력이 필요하므로 조회·제출하지 않는다", async ({ input }) => {
    const fetcher = vi.fn<Meshy3dFetch>();
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request({
      ...input, options: { ...input.options, textureModel: "meshy-n1" },
    }), signal())).rejects.toMatchObject({ code: "invalid-request", message: expect.stringContaining("image") });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(cases.slice(0, 3))("N1 $name에서 Quad 요청을 자동 변경하지 않는다", async ({ input }) => {
    const fetcher = vi.fn<Meshy3dFetch>();
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request({
      ...input, options: { ...input.options, textureModel: "meshy-n1", meshMode: "Quad" },
    }), signal())).rejects.toMatchObject({ code: "invalid-request", message: expect.stringContaining("triangle") });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(cases.filter(({ name }) => name.startsWith("다중")))("Meshy 6 Lite $name은 다중 시점 텍스처를 전송하지 않는다", async ({ input }) => {
    const fetcher = vi.fn<Meshy3dFetch>();
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request({
      ...input, options: { ...input.options, textureModel: "meshy-6-lite" },
    }), signal())).rejects.toMatchObject({ code: "invalid-request" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(cases.slice(0, 3))("$name의 메시 전용 요청은 텍스처 모델·PBR 선택을 무시한다", async ({ input }) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async () => Response.json(task(), { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    for (const textureModel of ["meshy-n1", "meshy-6-lite", "unsupported-texture"]) {
      await provider.submit(request({
        ...input, options: { ...input.options, textureModel, material: "PBR", meshMode: "Quad", shouldTexture: false },
      }), signal());
    }
    expect(fetcher).toHaveBeenCalledTimes(3);
    for (let index = 0; index < 3; index += 1) {
      expect(body(fetcher, index)).toMatchObject({ should_texture: false });
      expect(body(fetcher, index)).not.toHaveProperty("texture_model");
      expect(body(fetcher, index)).not.toHaveProperty("enable_pbr");
    }
  });

  it.each(["meshy-7", "meshy-6-lite"])("%s의 기존 재질 기본값과 명시적 PBR을 유지한다", async (textureModel) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async () => Response.json(task(), { status: 202 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    for (const input of [cases[0]!.input, cases[1]!.input, cases[3]!.input]) {
      for (const material of [undefined, "PBR", "Shaded", "None"] as const) {
        await provider.submit(request({ ...input, options: { ...input.options, textureModel, material } }), signal());
      }
    }
    expect(fetcher).toHaveBeenCalledTimes(12);
    expect(fetcher.mock.calls.map((_, index) => body(fetcher, index).enable_pbr))
      .toEqual([true, true, false, true, true, true, false, false, true, true, false, true]);
  });
});

describe("Meshy 작업 조회와 취소", () => {
  it.each([
    "/openapi/v2/text-to-3d", "/openapi/v1/image-to-3d", "/openapi/v1/multi-image-to-3d",
    "/openapi/v1/retexture", "/openapi/v1/remesh", "/openapi/v1/rigging", "/openapi/v1/animation",
    "/openapi/v1/animations", "/openapi/v1/uv-unwrap", "/openapi/v1/printability", "/openapi/v1/multicolor-3mf",
  ])("저장된 %s 식별자로도 통합 Tasks GET과 DELETE를 호출한다", async (subscriptionKey) => {
    const fetcher = vi.fn<Meshy3dFetch>()
      .mockResolvedValueOnce(Response.json(task()))
      .mockResolvedValueOnce(new Response(null, { status: 200 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.poll(job(subscriptionKey), signal())).resolves.toMatchObject({ state: "queued", retryAfterMs: 5_000 });
    await provider.cancel(job(subscriptionKey), signal());
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [`https://api.meshy.ai/openapi/v2/tasks/${taskId}`, "GET"],
      [`https://api.meshy.ai/openapi/v2/tasks/${taskId}`, "DELETE"],
    ]);
  });

  it.each([
    { header: "7", delay: 7_000 }, { header: null, delay: 5_000 },
    { header: "invalid", delay: 5_000 }, { header: "-1", delay: 5_000 },
  ])("진행 중 null output에서 Retry-After $header를 지킨다", async ({ header, delay }) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task({ status: "IN_PROGRESS", progress: 37, output: null }), {
      headers: header === null ? {} : { "Retry-After": header },
    }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.poll(job(), signal())).resolves.toMatchObject({
      state: "running", retryAfterMs: delay, jobs: [{ jobUuid: taskId, status: "IN_PROGRESS", progressPercent: 37 }],
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([{ id: "different-task" }, { id: null }, { status: "UNKNOWN" }, { status: null }, { status: ["SUCCEEDED"] }])(
    "잘못된 통합 작업 객체를 실행 중으로 숨기지 않는다: %j", async (overrides) => {
      const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task(overrides)));
      const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
      await expect(provider.poll(job(), signal())).rejects.toMatchObject({ code: "invalid-response" });
    },
  );

  it.each([
    { type: "timeout", code: "timeout", expected: "timeout" },
    { type: "server_error", code: null, expected: "server_error" },
    { type: "service_unavailable", code: "future-error", expected: "future-error" },
  ])("종료된 실패 작업은 $expected 오류로 유지하고 다시 생성하지 않는다", async ({ type, code, expected }) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task({
      status: "FAILED", task_error: { type, code, doc_url: null, message: `${apiKey} https://example.org/model?token=secret failed` },
    })));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.poll(job(), signal())).rejects.toMatchObject({
      code: "generation-failed", providerCode: expected, retryable: false, message: "[redacted] [redacted-url] failed",
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("취소 완료 상태를 실행 중이나 재시도 가능한 실패로 처리하지 않는다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task({ status: "CANCELED" })));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.poll(job(), signal())).rejects.toMatchObject({ code: "cancelled", providerCode: "CANCELED", retryable: false });
  });

  it("DELETE task_not_found만 이미 취소된 것으로 보고 route_not_found는 보고한다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>()
      .mockResolvedValueOnce(Response.json({ type: "not_found", code: "task_not_found", message: "Not found", doc_url: null }, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ type: "not_found", code: "route_not_found", message: "Not found", doc_url: null }, { status: 404 }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.cancel(job(), signal())).resolves.toBeUndefined();
    await expect(provider.cancel(job(), signal())).rejects.toMatchObject({ code: "provider-rejected", providerCode: "route_not_found" });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe("Meshy 결과 파일과 후처리", () => {
  it.each([
    { type: "image-to-3d", output: { model_urls: { glb: assetUrl, usdz: null }, texture_urls: [] } },
    { type: "rig", output: { rigged_character_glb_url: assetUrl, rigged_character_fbx_url: null, basic_animations: {} } },
    { type: "animate", output: { animation_glb_url: assetUrl, animation_fbx_url: null } },
  ])("$type의 중첩 결과를 GLB로 받고 외부 호스트에 API 키를 보내지 않는다", async ({ type, output }) => {
    const bytes = validGlb();
    const fetcher = vi.fn<Meshy3dFetch>()
      .mockResolvedValueOnce(Response.json(task({ status: "SUCCEEDED", type, output })))
      .mockResolvedValueOnce(new Response(bytes, { headers: { "Content-Type": "model/gltf-binary" } }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    const result = await provider.download(job(), signal());
    expect(result.bytes).toEqual(bytes);
    expect(result.artifacts).toEqual([{ name: `${taskId}.glb`, url: assetUrl }]);
    expect(fetcher.mock.calls[1]?.[0]).toBe(assetUrl);
    expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get("authorization")).toBe(`Bearer ${apiKey}`);
    expect(new Headers(fetcher.mock.calls[1]?.[1]?.headers).get("authorization")).toBeNull();
  });

  it.each([
    { status: "PENDING", output: null },
    { status: "SUCCEEDED", output: null },
    { status: "SUCCEEDED", output: { model_urls: { glb: null } } },
  ])("GLB가 없는 $status 결과에서 이전 최상위 URL로 우회하지 않는다", async (overrides) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json(task({
      ...overrides, model_urls: { glb: assetUrl }, result: { rigged_character_glb_url: assetUrl },
    })));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.download(job(), signal())).rejects.toMatchObject({ code: "invalid-response" });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  const postProcesses: Array<{ spec: MeshyPostProcessRequest; path: string; type: string }> = [
    { spec: { kind: "remesh", requestId: "remesh", inputTaskId: taskId }, path: "/openapi/v2/remesh", type: "remesh" },
    { spec: { kind: "rigging", requestId: "rig", inputTaskId: taskId, faceCount: 3_000 }, path: "/openapi/v2/rigging", type: "rig" },
    { spec: { kind: "animation", requestId: "animate", rigTaskId: taskId, actionId: 0 }, path: "/openapi/v2/animations", type: "animate" },
    { spec: { kind: "uv-unwrap", requestId: "uv", inputTaskId: taskId, faceCount: 3_000 }, path: "/openapi/v2/uv-unwrap", type: "uv-unwrap" },
    { spec: { kind: "printability", requestId: "print", inputTaskId: taskId }, path: "/openapi/v2/print/analyze", type: "print-analyze" },
    { spec: { kind: "multicolor-3mf", requestId: "color", inputTaskId: taskId }, path: "/openapi/v2/print/multi-color", type: "print-multi-color" },
  ];
  it.each(postProcesses)("$spec.kind는 $path에 생성하고 Tasks에서 조회한다", async ({ spec, path, type }) => {
    const fetcher = vi.fn<Meshy3dFetch>()
      .mockResolvedValueOnce(Response.json(task({ type }), { status: 202 }))
      .mockResolvedValueOnce(Response.json(task({ type, status: "SUCCEEDED", progress: 100 })));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    const submitted = await provider.submitPostProcess(spec, signal());
    expect(submitted).toMatchObject({ subscriptionKey: path, taskUuid: taskId, consumedCredits: null });
    await expect(provider.poll(submitted, signal())).resolves.toMatchObject({ state: "succeeded", retryAfterMs: null });
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      [`https://api.meshy.ai${path}`, "POST"], [`https://api.meshy.ai/openapi/v2/tasks/${taskId}`, "GET"],
    ]);
  });

  it.each([
    { type: "print-analyze", output: { printability: { printable: true } } },
    { type: "print-multi-color", output: { model_urls: { "3mf": "https://assets.meshy.ai/model.3mf" } } },
  ])("$type 성공을 GLB 생성 성공으로 오해하지 않는다", async ({ type, output }) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async () => Response.json(task({ type, status: "SUCCEEDED", output })));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.poll(job(), signal())).resolves.toMatchObject({ state: "succeeded" });
    await expect(provider.download(job(), signal())).rejects.toMatchObject({ code: "invalid-response" });
    expect(fetcher.mock.calls.every(([, init]) => init?.method === "GET")).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("Creative Lab은 v1 생성·조회·결과 형식을 유지한다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>()
      .mockResolvedValueOnce(Response.json({ result: "creative-task" }))
      .mockResolvedValueOnce(Response.json({ status: "SUCCEEDED", model_urls: { glb: assetUrl } }))
      .mockResolvedValueOnce(Response.json({ status: "SUCCEEDED", model_urls: { glb: assetUrl } }))
      .mockResolvedValueOnce(new Response(validGlb()));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    const submitted = await provider.submitPostProcess({ kind: "creative-lab", requestId: "creative", merchType: "figure", prompt: "teapot" }, signal());
    expect(submitted).toMatchObject({ taskUuid: "creative-task", subscriptionKey: "/openapi/v1/creative-lab" });
    await expect(provider.poll(submitted, signal())).resolves.toMatchObject({ state: "succeeded" });
    await expect(provider.download(submitted, signal())).resolves.toMatchObject({ filename: "creative-task.glb" });
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      "https://api.meshy.ai/openapi/v1/creative-lab",
      "https://api.meshy.ai/openapi/v1/creative-lab/creative-task",
      "https://api.meshy.ai/openapi/v1/creative-lab/creative-task",
      assetUrl,
    ]);
  });
});

describe("Meshy 요청 실패와 중복 생성 방지", () => {
  it.each([301, 302, 303, 307, 308])("같은 API 호스트의 HTTP %i 리다이렉트에서도 유료 POST를 재전송하지 않는다", async (status) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(new Response(null, {
      status, headers: { Location: "https://api.meshy.ai/openapi/v2/text-to-3d" },
    }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request(), signal())).rejects.toMatchObject({ code: "invalid-response", responseStatus: status });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: 400, type: "invalid_input", code: "parameter_unknown", expected: "provider-rejected", retryable: false },
    { status: 401, type: "authentication_error", code: "api_key_invalid", expected: "authentication", retryable: false },
    { status: 402, type: "insufficient_credits", code: "insufficient_credits", expected: "provider-rejected", retryable: false },
    { status: 402, type: "permission_denied", code: "plan_upgrade_required", expected: "provider-rejected", retryable: false },
    { status: 403, type: "permission_denied", code: "ip_not_authorized", expected: "provider-rejected", retryable: false },
    { status: 403, type: "invalid_input", code: "moderation_blocked_nsfw", expected: "provider-rejected", retryable: false },
    { status: 404, type: "not_found", code: "task_not_found", expected: "provider-rejected", retryable: false },
    { status: 404, type: "not_found", code: "route_not_found", expected: "provider-rejected", retryable: false },
    { status: 429, type: "rate_limited", code: "rate_limit_exceeded", expected: "rate-limited", retryable: true },
    { status: 500, type: "server_error", code: null, expected: "provider-unavailable", retryable: true },
    { status: 503, type: "service_unavailable", code: null, expected: "provider-unavailable", retryable: true },
  ])("HTTP $status $code를 분류하고 생성 요청을 자동 반복하지 않는다", async ({ status, type, code, expected, retryable }) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(Response.json({
      type, code, doc_url: null, message: `provider rejected ${apiKey} https://example.org/private?token=value`,
    }, { status, headers: { "Retry-After": "11" } }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request(), signal())).rejects.toMatchObject({
      code: expected, retryable, responseStatus: status,
      providerCode: code === "insufficient_credits" ? MESHY_3D_CREDITS_EXHAUSTED_PROVIDER_CODE : code ?? type,
      ...(status === 429 ? { retryAfterMs: 11_000 } : {}),
    });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([
    { status: 401, expected: "authentication" }, { status: 429, expected: "rate-limited" },
    { status: 503, expected: "provider-unavailable" }, { status: 200, expected: "invalid-response" },
  ])("JSON이 아닌 HTTP $status 응답에서도 본문을 노출하지 않는다", async ({ status, expected }) => {
    const fetcher = vi.fn<Meshy3dFetch>().mockResolvedValue(new Response(`<html>${apiKey}</html>`, { status }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request(), signal())).rejects.toMatchObject({ code: expected, message: expect.not.stringContaining(apiKey) });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("네트워크 연결 실패 후 POST를 다시 보내지 않는다", async () => {
    const fetcher = vi.fn<Meshy3dFetch>().mockRejectedValue(new TypeError("network unavailable"));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request(), signal())).rejects.toMatchObject({ code: "provider-unavailable", retryable: true });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("HTTP 응답을 기다리다 시간 초과되면 한 번의 요청만 종료한다", async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher, timeoutMs: 1_000 });
    const result = expect(provider.submit(request(), signal())).rejects.toMatchObject({ code: "timeout", retryable: true });
    await vi.advanceTimersByTimeAsync(1_000);
    await result;
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("사용자 중단은 진행 중 요청을 취소하고 재제출하지 않는다", async () => {
    const controller = new AbortController();
    const fetcher = vi.fn<Meshy3dFetch>().mockImplementation(async (_url, init) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")), { once: true });
    }));
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    const result = expect(provider.submit(request(), controller.signal)).rejects.toMatchObject({ code: "cancelled", retryable: false });
    controller.abort();
    await result;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("이미 중단된 요청은 공급자에게 전송하지 않는다", async () => {
    const controller = new AbortController();
    controller.abort();
    const fetcher = vi.fn<Meshy3dFetch>();
    const provider = createMeshy3dProvider({ apiKey, fetchImpl: fetcher });
    await expect(provider.submit(request(), controller.signal)).rejects.toMatchObject({ code: "cancelled" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
