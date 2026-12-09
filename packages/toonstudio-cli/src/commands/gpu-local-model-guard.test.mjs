import http from "node:http";

import { describe, expect, it, vi } from "vitest";

import { verifyLocalOllamaModel } from "./gpu-local-model-guard.mjs";

const baseUrl = "http://127.0.0.1:11434";
const localModel = {
  details: { format: "gguf", family: "qwen2", parameter_size: "7.6B", quantization_level: "Q4_K_M" },
  model_info: { "general.architecture": "qwen2", "qwen2.context_length": 32768 },
  capabilities: ["completion", "tools"],
};

function metadataFetch(metadata = localModel) {
  return vi.fn(async () => Response.json(metadata));
}

describe("로컬 추론 전 Ollama 모델 검증", () => {
  it("설치된 GGUF 모델과 로컬 별칭은 원고 없는 메타데이터 요청만으로 확인한다", async () => {
    const fetchImpl = metadataFetch();
    const result = await verifyLocalOllamaModel({ baseUrl, model: "my-writing-alias:latest", fetchImpl });
    expect(result).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0];
    expect(url).toBe(`${baseUrl}/api/show`);
    expect(JSON.parse(init.body)).toEqual({ model: "my-writing-alias:latest", verbose: false });
    expect(init).toMatchObject({ method: "POST", credentials: "omit", redirect: "error", cache: "no-store" });
    expect(init.headers).toEqual({ "content-type": "application/json" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("정상 safetensors/MLX 모델과 명시적인 빈 원격 필드도 확인한다", async () => {
    const fetchImpl = metadataFetch({
      ...localModel,
      remote_model: "", remote_host: "",
      details: { format: "safetensors", family: "qwen3" },
      model_info: { "general.architecture": "qwen3", "general.parameter_count": 8_000_000_000 },
    });
    await expect(verifyLocalOllamaModel({ baseUrl: "http://localhost:11434/", model: "qwen3:8b", fetchImpl })).resolves.toEqual({ ok: true });
    expect(fetchImpl.mock.calls[0][0]).toBe(`${baseUrl}/api/show`);
  });

  it.each(["gpt-oss:120b-cloud", "qwen3:cloud", "org/model:CLOUD", "cloud/model", "model-cloud:latest"])(
    "명시적인 cloud 모델 %s는 메타데이터 조회 전 차단한다", async (model) => {
      const fetchImpl = metadataFetch();
      await expect(verifyLocalOllamaModel({ baseUrl, model, fetchImpl })).resolves.toEqual({ ok: false, code: "local_model_cloud_name" });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it.each(["", " model", "model\n", "model@cloud", "https://ollama.com/model", "a".repeat(161)])(
    "잘못된 모델 이름 %j는 전송하지 않는다", async (model) => {
      const fetchImpl = metadataFetch();
      await expect(verifyLocalOllamaModel({ baseUrl, model, fetchImpl })).resolves.toEqual({ ok: false, code: "local_model_invalid_name" });
      expect(fetchImpl).not.toHaveBeenCalled();
    },
  );

  it.each([
    "https://127.0.0.1:11434", "http://169.254.169.254", "http://localhost.example", "http://example.com",
    Object.assign(new URL("http://127.0.0.1:11434"), { username: "fixture-user", password: "fixture-value" }).href,
    "http://127.0.0.1:11434/extra",
    "http://127.0.0.1:11434?model=x", "http://127.0.0.1:11434#fragment", "http://127.0.0.1:0", "invalid",
  ])("루프백이 아니거나 자격증명·경로가 있는 주소 %s를 거절한다", async (url) => {
    const fetchImpl = metadataFetch();
    await expect(verifyLocalOllamaModel({ baseUrl: url, model: "qwen2:7b", fetchImpl })).resolves.toEqual({ ok: false, code: "local_model_loopback_required" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    { remote_model: "gpt-oss:120b", remote_host: "https://ollama.com" },
    { remote_model: "gpt-oss:120b" }, { remote_host: "https://ollama.com" },
    { remote_host: "http://127.0.0.1:11434" }, { remote_host: null }, { remote_model: false }, { remote_host: " " },
  ])("일반 이름의 원격 별칭이나 불명확한 원격 필드는 차단한다: %j", async (remote) => {
    const fetchImpl = metadataFetch({ ...localModel, ...remote });
    await expect(verifyLocalOllamaModel({ baseUrl, model: "harmless-alias", fetchImpl })).resolves.toEqual({ ok: false, code: "local_model_remote" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([null, [], { ...localModel, error: "fixture-sensitive-error-body" }])("유효하지 않은 응답 %j를 거절한다", async (metadata) => {
    await expect(verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl: metadataFetch(metadata) })).resolves.toEqual({ ok: false, code: "local_model_metadata_invalid" });
  });

  it.each([
    {}, { ...localModel, details: null }, { ...localModel, model_info: null },
    { ...localModel, details: { ...localModel.details, format: "remote" } },
    { ...localModel, details: { ...localModel.details, family: "" } },
    { ...localModel, model_info: {} },
    { ...localModel, model_info: { "general.architecture": "qwen2" } },
    { ...localModel, model_info: { "general.architecture": "qwen2", "qwen2.context_length": "32768" } },
    { ...localModel, model_info: { "general.architecture": "qwen2", "general.parameter_count": -1 } },
  ])("로컬 가중치를 확인할 정보가 부족하면 거절한다: %j", async (metadata) => {
    await expect(verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl: metadataFetch(metadata) })).resolves.toEqual({ ok: false, code: "local_model_metadata_insufficient" });
  });

  it.each([undefined, ["embedding"], ["completion", null]])("텍스트 생성 기능이 확인되지 않으면 거절한다: %j", async (capabilities) => {
    await expect(verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl: metadataFetch({ ...localModel, capabilities }) })).resolves.toEqual({ ok: false, code: "local_model_completion_required" });
  });

  it("모델 별칭이 원격으로 바뀌면 이전 허용 결과를 재사용하지 않는다", async () => {
    const fetchImpl = metadataFetch();
    fetchImpl.mockResolvedValueOnce(Response.json(localModel));
    fetchImpl.mockResolvedValueOnce(Response.json({ ...localModel, remote_host: "https://ollama.com", remote_model: "gpt-oss:120b" }));
    await expect(verifyLocalOllamaModel({ baseUrl, model: "my-alias", fetchImpl })).resolves.toEqual({ ok: true });
    await expect(verifyLocalOllamaModel({ baseUrl, model: "my-alias", fetchImpl })).resolves.toEqual({ ok: false, code: "local_model_remote" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("실패 응답·예외·잘못된 JSON의 민감한 본문을 반환하지 않는다", async () => {
    const sensitive = "fixture-sensitive-value";
    for (const fetchImpl of [
      vi.fn(async () => { throw new Error(sensitive); }),
      vi.fn(async () => new Response(sensitive, { status: 503 })),
      vi.fn(async () => new Response(sensitive)),
      vi.fn(async () => new Response(null)),
    ]) {
      const result = await verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl });
      expect(result).toEqual({ ok: false, code: "local_model_metadata_unavailable" });
      expect(JSON.stringify(result)).not.toContain(sensitive);
    }
  });

  it("제한보다 큰 메타데이터 스트림은 중단한다", async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(1_048_577)); }, cancel,
    }));
    await expect(verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl: async () => response })).resolves.toEqual({ ok: false, code: "local_model_metadata_unavailable" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("비정상 출처의 응답은 읽지 않고 중단한다", async () => {
    const cancel = vi.fn();
    const response = new Response(new ReadableStream({ cancel }));
    Object.defineProperty(response, "url", { value: "https://ollama.com/api/show" });
    await expect(verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl: async () => response })).resolves.toEqual({ ok: false, code: "local_model_metadata_invalid" });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it("호출 전 취소와 메타데이터 조회 중 취소를 모두 전달한다", async () => {
    const controller = new AbortController();
    const fetchImpl = metadataFetch();
    controller.abort();
    await expect(verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl, signal: controller.signal })).resolves.toEqual({ ok: false, code: "local_model_verification_aborted" });
    expect(fetchImpl).not.toHaveBeenCalled();
    const pending = new AbortController();
    const abortingFetch = vi.fn(async (_url, init) => {
      pending.abort();
      init.signal.throwIfAborted();
    });
    await expect(verifyLocalOllamaModel({ baseUrl, model: "qwen2:7b", fetchImpl: abortingFetch, signal: pending.signal })).resolves.toEqual({ ok: false, code: "local_model_verification_aborted" });
  });

  it("실제 HTTP에서도 리디렉션을 따라 추론 경로를 호출하지 않는다", async () => {
    const paths = [];
    const server = http.createServer((req, res) => {
      paths.push(req.url);
      if (req.url === "/api/show") {
        res.writeHead(302, { location: "/api/chat" });
        res.end();
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(localModel));
      }
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    try {
      const address = server.address();
      const result = await verifyLocalOllamaModel({ baseUrl: `http://127.0.0.1:${address.port}`, model: "qwen2:7b" });
      expect(result).toEqual({ ok: false, code: "local_model_metadata_unavailable" });
      expect(paths).toEqual(["/api/show"]);
    } finally {
      server.closeIdleConnections();
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});
