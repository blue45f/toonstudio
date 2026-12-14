import { describe, expect, it, vi } from "vitest";
import {
  STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
  type Studio3dGenerationImage,
  type Studio3dGenerationJobIdentity,
  type Studio3dGenerationOptions,
  type Studio3dGenerationRequest,
} from "./studio-3d-generation-provider";
import { createTripo3dProvider, TRIPO_3D_PROVIDER_ID } from "./studio-tripo3d-provider";

const signal = () => new AbortController().signal;
const json = (data: unknown) => new Response(JSON.stringify({ code: 0, data }), { status: 200 });
const identity = (subscriptionKey = "tripo-v3:v3.1-20260211"): Studio3dGenerationJobIdentity => ({
  providerId: TRIPO_3D_PROVIDER_ID, requestId: "request-v3", taskUuid: "task-v3",
  subscriptionKey, jobUuids: ["task-v3"],
});
const request = (extra: Partial<Studio3dGenerationRequest> = {}): Studio3dGenerationRequest => ({
  schemaVersion: STUDIO_3D_GENERATION_PROVIDER_CONTRACT_VERSION,
  requestId: "request-v3", mode: "text-to-3d", prompt: "wooden bench", ...extra,
});
const image = (label?: Studio3dGenerationImage["label"]): Studio3dGenerationImage => ({
  filename: "reference.png", mimeType: "image/png", bytes: new Uint8Array([137, 80, 78, 71]),
  ...(label ? { label } : {}),
});
function glb(): Uint8Array {
  const bytes = new Uint8Array(28);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, 28, true);
  view.setUint32(12, 8, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(new TextEncoder().encode('{"a":1} '), 20);
  return bytes;
}

describe("Tripo 공식 v3 생성 및 기존 작업 복구 계약", () => {
  it.each([301, 302, 303, 307, 308])("유료 생성 POST의 %i 리다이렉트는 재전송하지 않는다", async (status) => {
    const cancel = vi.fn();
    const fetchImpl = vi.fn(async () => new Response(new ReadableStream({ cancel }), {
      status, headers: { location: "/v3/generation/text-to-model?redirected=1" },
    }));
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl });
    await expect(provider.submit(request(), signal())).rejects.toMatchObject({
      code: "invalid-response", retryable: false, responseStatus: status,
    });
    expect(fetchImpl).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("GLB 다운로드 GET의 안전한 리다이렉트는 인증 없이 이어간다", async () => {
    const urls: string[] = [];
    const bytes = glb();
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl: async (input, init) => {
      const url = String(input);
      urls.push(url);
      expect(init?.method).toBe("GET");
      if (url.endsWith("/v3/tasks/task-v3")) return json({
        status: "success", output: { model_url: "https://cdn.tripo3d.ai/redirect.glb" },
      });
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      if (url.endsWith("/redirect.glb")) return new Response(null, {
        status: 307, headers: { location: "https://cdn.tripo3d.ai/final.glb" },
      });
      return new Response(new Uint8Array(bytes));
    } });
    expect((await provider.download(identity(), signal())).bytes).toEqual(bytes);
    expect(urls).toEqual([
      "https://openapi.tripo3d.ai/v3/tasks/task-v3",
      "https://cdn.tripo3d.ai/redirect.glb",
      "https://cdn.tripo3d.ai/final.glb",
    ]);
  });

  it("공식 host/model을 쓰고 요청 모드별 면수와 텍스처 옵션을 전달한다", async () => {
    const bodies: Record<string, unknown>[] = [];
    const urls: string[] = [];
    const provider = createTripo3dProvider({
      apiKey: "fixture-tripo", baseUrl: "https://api.tripo3d.ai",
      fetchImpl: async (input, init) => {
        urls.push(String(input));
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return json({ task_id: "task-v3" });
      },
    });
    const submitted = await provider.submit(request({ options: {
      material: "None", targetFaceCount: 2_000_000, seed: 42, taPose: true,
    } }), signal());
    expect(submitted.subscriptionKey).toBe("tripo-v3:v3.1-20260211");
    expect(urls).toEqual(["https://openapi.tripo3d.ai/v3/generation/text-to-model"]);
    expect(bodies[0]).toEqual({
      model: "v3.1-20260211", prompt: "wooden bench, T-pose", model_seed: 42,
      texture: false, pbr: false, texture_quality: "standard", auto_size: true,
      face_limit: 1_500_000,
    });
    await provider.submit(request({ prompt: "low-poly wooden bench", options: {
      quality: "high", material: "Shaded", highDefinitionTexture: true, targetFaceCount: 100_000,
    } }), signal());
    expect(bodies[1]).toEqual({
      model: "P1-20260311", prompt: "low-poly wooden bench", texture: true, pbr: false,
      texture_quality: "detailed", auto_size: true, face_limit: 20_000,
    });
  });

  it.each([
    { name: "위치 순서", images: [image(), image(), image(), image()], views: ["front", "left", "back", "right"] },
    { name: "명시 방향", images: [image("R"), image("F")], views: ["right", "front"] },
  ])("다각도 $name 입력을 v3 inputs의 방향 키에 연결한다", async ({ images, views }) => {
    const bodies: Record<string, unknown>[] = [];
    let uploads = 0;
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl: async (input, init) => {
      if (String(input).endsWith("/v3/files")) {
        expect(init?.body).toBeInstanceOf(FormData);
        expect((init?.body as FormData).get("file")).toBeInstanceOf(Blob);
        return json({ file_token: `file_${++uploads}` });
      }
      expect(String(input)).toBe("https://openapi.tripo3d.ai/v3/generation/multiview-to-model");
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return json({ task_id: "task-v3" });
    } });
    await provider.submit(request({ mode: "multiview-to-3d", images }), signal());
    expect(uploads).toBe(images.length);
    expect(bodies[0]?.inputs).toEqual(views.map((view, index) => ({ [view]: `file_${index + 1}` })));
    expect(bodies[0]).not.toHaveProperty("files");
    expect(bodies[0]).not.toHaveProperty("model_version");
  });

  it("지원하지 않는 출력·퇴역 모델·잘못된 다각도 입력을 업로드와 과금 전에 거부한다", async () => {
    const fetchImpl = vi.fn(async () => json({ task_id: "task-v3" }));
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl });
    for (const input of [
      request({ options: { meshMode: "Quad" } }),
      request({ options: { geometryFormat: "fbx" } }),
      request({ options: { tripoModelVersion: "v2.5-20250123" } as Studio3dGenerationOptions }),
      request({ mode: "image-to-3d", images: [image(), image()] }),
      request({ mode: "multiview-to-3d", images: [image()] }),
      request({ mode: "multiview-to-3d", images: Array.from({ length: 5 }, () => image()) }),
      request({ mode: "multiview-to-3d", images: [image("F"), image("F")] }),
      request({ mode: "multiview-to-3d", images: [image("B"), image("L")] }),
      request({ mode: "multiview-to-3d", images: [image("F"), image("FL")] }),
      request({ prompt: "x".repeat(1025) }),
    ]) {
      await expect(provider.submit(input, signal())).rejects.toMatchObject({ code: "invalid-request" });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("복원한 v3 식별자로 공식 task endpoint와 model_url을 다시 조회해 다운로드한다", async () => {
    const urls: string[] = [];
    const bytes = glb();
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl: async (input, init) => {
      const url = String(input);
      urls.push(url);
      if (url.endsWith("/v3/generation/text-to-model")) return json({ task_id: "task-v3" });
      if (url.endsWith("/v3/tasks/task-v3")) return json({
        task_id: "task-v3", status: "success", progress: 100, files_expired: false,
        output: { model_url: "https://cdn.tripo3d.ai/v3.glb" },
      });
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      return new Response(new Uint8Array(bytes));
    } });
    const submission = await provider.submit(request(), signal());
    const restored = JSON.parse(JSON.stringify(submission)) as Studio3dGenerationJobIdentity;
    expect((await provider.poll(restored, signal())).state).toBe("succeeded");
    expect((await provider.download(restored, signal())).bytes).toEqual(bytes);
    expect(urls).toEqual([
      "https://openapi.tripo3d.ai/v3/generation/text-to-model",
      "https://openapi.tripo3d.ai/v3/tasks/task-v3",
      "https://openapi.tripo3d.ai/v3/tasks/task-v3",
      "https://cdn.tripo3d.ai/v3.glb",
    ]);
  });

  it("기존 v2 식별자는 v2 조회와 기존 pbr_model 형식으로 복구한다", async () => {
    const urls: string[] = [];
    const bytes = glb();
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl: async (input) => {
      urls.push(String(input));
      if (String(input).includes("/v2/openapi/task/")) return json({
        status: "success", output: { pbr_model: "https://cdn.tripo3d.ai/legacy.glb" },
      });
      return new Response(new Uint8Array(bytes));
    } });
    const legacy = identity("v2.5-20250123");
    expect((await provider.poll(legacy, signal())).state).toBe("succeeded");
    expect((await provider.download(legacy, signal())).bytes).toEqual(bytes);
    expect(urls.slice(0, 2)).toEqual(Array(2).fill("https://api.tripo3d.ai/v2/openapi/task/task-v3"));
  });

  it("URL이 있어도 미완료 작업은 성공 처리하지 않고 공식 실패 원인을 보존한다", async () => {
    const statuses = ["running", "unknown", "queued", "failed"];
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl: async () => json({
      status: statuses.shift(), progress: 50, error_code: 2008, error_message: "Input rejected",
      output: { model_url: "https://cdn.tripo3d.ai/stale.glb" },
    }) });
    expect((await provider.poll(identity(), signal())).state).toBe("running");
    expect((await provider.poll(identity(), signal())).state).toBe("running");
    expect((await provider.poll(identity(), signal())).state).toBe("queued");
    await expect(provider.poll(identity(), signal())).rejects.toMatchObject({
      code: "generation-failed", providerCode: "2008", message: "Input rejected",
    });
  });

  it("만료된 출력 및 GLB가 아닌 파일을 ready 아티팩트로 반환하지 않는다", async () => {
    let expired = true;
    const download = vi.fn(async () => new Response("Kaydara FBX Binary"));
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl: async (input) => {
      if (String(input).endsWith("/v3/tasks/task-v3")) return json({
        status: "success", files_expired: expired,
        output: { model_url: "https://cdn.tripo3d.ai/wrong.glb" },
      });
      return download();
    } });
    await expect(provider.download(identity(), signal())).rejects.toMatchObject({ code: "invalid-response" });
    expect(download).not.toHaveBeenCalled();
    expired = false;
    await expect(provider.download(identity(), signal())).rejects.toMatchObject({ code: "invalid-response" });
    expect(download).toHaveBeenCalledOnce();
  });

  it("기존 Tripo 작업 재질 요청도 v3 models/texture 계약으로 제출한다", async () => {
    const fetchImpl = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      expect(String(input)).toBe("https://openapi.tripo3d.ai/v3/models/texture");
      expect(JSON.parse(String(init?.body))).toEqual({
        input: "original-task", model: "v3.5-20260815", pbr: true,
        texture_quality: "standard", texture_prompt: { text: "worn wood" }, delight: true,
      });
      return json({ task_id: "task-v3" });
    });
    const provider = createTripo3dProvider({ apiKey: "fixture-tripo", fetchImpl });
    await provider.submit(request({ mode: "texture-only", prompt: "worn wood", options: {
      originalModelTaskId: "original-task", textureDelight: true,
    } as Studio3dGenerationOptions }), signal());
    expect(fetchImpl).toHaveBeenCalledOnce();
  });
});
