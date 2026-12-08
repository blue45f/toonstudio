import { describe, expect, it, vi } from "vitest";

import { createCreatorIntelligenceCore } from "./creator-intelligence-core";

const apiKey = "existing-meshy-api-key";
const env = { CREATOR_INTELLIGENCE_MESHY_ENABLED: "true", MESHY_API_KEY: `  ${apiKey}  ` };
const jobId = "018a210d-8ba4-705c-b111-1f1776f7f578";
const imageUrl = "https://images.example.org/reference.png";

function task(overrides: Record<string, unknown> = {}) {
  return {
    id: jobId,
    type: "image-to-3d",
    status: "PENDING",
    progress: 0,
    created_at: 1_796_253_200_000,
    started_at: null,
    finished_at: null,
    expires_at: null,
    preceding_tasks: 1,
    consumed_credits: null,
    task_error: null,
    input: { image_url: imageUrl },
    output: null,
    ...overrides,
  };
}

describe("creator intelligence Meshy 계약", () => {
  it("기존 키로 표준 지오메트리와 텍스처 모델을 별도로 지정하고 202 작업 ID를 읽는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(task({ result: "legacy-result" }), { status: 202 }));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });

    await expect(core.createMeshyJob({ imageUrl })).resolves.toEqual({ status: "ready", provider: "meshy", jobId });

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe("https://api.meshy.ai/openapi/v2/image-to-3d");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${apiKey}`);
    expect(init?.redirect).toBe("error");
    expect(init?.credentials).toBe("omit");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init?.body))).toEqual({
      image_url: imageUrl,
      target_formats: ["glb"],
      ai_model: "meshy-7.1",
      moderation: true,
      should_remesh: true,
      should_texture: true,
      texture_model: "meshy-7",
    });
    expect(`${url} ${init?.body}`).not.toContain(apiKey);
  });

  it.each([{ result: jobId }, { id: "bad/task" }, { id: null }, { id: 123456 }, { id: "a".repeat(121) }, { id: "<b>task-123</b>" }, []])(
    "유효한 id가 없는 생성 응답을 거부하며 재제출하지 않는다: %j",
    async (payload) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(payload, { status: 202 }));
      const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
      await expect(core.createMeshyJob({ imageUrl })).rejects.toThrow("upstream_schema");
      expect(fetcher).toHaveBeenCalledTimes(1);
    },
  );

  it("기존 작업 ID를 통합 경로로 조회하고 output의 결과만 사용한다", async () => {
    const glbUrl = "https://assets.meshy.ai/task/output/model.glb?Expires=1800000000";
    const thumbnailUrl = "https://assets.meshy.ai/task/output/preview.png?Expires=1800000000";
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(task({
      status: "SUCCEEDED",
      progress: 100,
      input: null,
      output: { model_urls: { glb: glbUrl, fbx: null }, thumbnail_url: thumbnailUrl, texture_urls: [] },
      model_urls: { glb: "https://example.org/obsolete.glb" },
      thumbnail_url: "https://example.org/obsolete.png",
    })));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });

    await expect(core.getMeshyJob(jobId)).resolves.toEqual({
      status: "ready", provider: "meshy", jobId, jobStatus: "SUCCEEDED", progress: 100,
      glbUrl, thumbnailUrl, taskError: "",
    });
    const [url, init] = fetcher.mock.calls[0] ?? [];
    expect(url).toBe(`https://api.meshy.ai/openapi/v2/tasks/${jobId}`);
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${apiKey}`);
    expect(init?.method ?? "GET").toBe("GET");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each(["PENDING", "IN_PROGRESS", "FAILED", "CANCELED"])(
    "%s의 null output을 빈 결과로 처리하고 상태를 보존한다",
    async (status) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(task({ status, progress: null })));
      const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
      await expect(core.getMeshyJob(jobId)).resolves.toEqual({
        status: "ready", provider: "meshy", jobId, jobStatus: status, progress: null,
        glbUrl: "", thumbnailUrl: "", taskError: "",
      });
    },
  );

  it.each([
    { id: undefined },
    { id: "another-task" },
    { id: ` ${jobId}` },
    { status: undefined },
    { status: "COMPLETED" },
    { status: "unknown-status" },
  ])("작업 ID 또는 상태가 잘못된 조회 응답은 성공으로 처리하지 않는다: %j", async (overrides) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(task(overrides)));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
    await expect(core.getMeshyJob(jobId)).rejects.toThrow("upstream_schema");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("실패 작업의 구조화된 오류에서 키와 서명 URL을 가린다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(task({
      status: "FAILED",
      task_error: {
        type: "invalid_input",
        code: "download_error",
        message: `Cannot download https://assets.example.org/source.glb?token=private using ${apiKey}`,
        doc_url: null,
      },
    })));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
    const result = await core.getMeshyJob(jobId);
    expect(result).toMatchObject({ jobStatus: "FAILED", taskError: "Cannot download [redacted-url] using [redacted]" });
    expect(JSON.stringify(result)).not.toContain(apiKey);
    expect(JSON.stringify(result)).not.toContain("token=private");
  });

  it("오류 길이를 자르기 전에 비밀값 전체를 가린다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(task({
      status: "FAILED",
      task_error: { type: "server_error", code: null, message: `${"x".repeat(490)} ${apiKey}`, doc_url: null },
    })));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
    const result = await core.getMeshyJob(jobId);
    expect(result).toMatchObject({ taskError: `${"x".repeat(490)} [redacted` });
    expect(JSON.stringify(result)).not.toContain("existing-");
  });

  it("null URL과 공개 HTTPS가 아닌 결과 URL을 내려주지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(Response.json(task({
      status: "SUCCEEDED",
      output: { model_urls: { glb: "http://127.0.0.1/internal.glb" }, thumbnail_url: null },
    })));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
    await expect(core.getMeshyJob(jobId)).resolves.toMatchObject({ glbUrl: "", thumbnailUrl: "" });
  });

  it.each([
    {},
    { CREATOR_INTELLIGENCE_MESHY_ENABLED: "true" },
    { MESHY_API_KEY: apiKey },
  ])("명시적 활성화와 키가 모두 있어야 생성·조회한다: %j", async (configuration) => {
    const fetcher = vi.fn<typeof fetch>();
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => configuration });
    await expect(core.createMeshyJob({ imageUrl })).resolves.toEqual({ status: "disabled" });
    await expect(core.getMeshyJob(jobId)).resolves.toEqual({ status: "disabled" });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each(["../another-task", "a".repeat(121), "<b>task-123</b>", 123456])("잘못된 작업 ID %s를 원격으로 전송하지 않는다", async (invalidJobId) => {
    const fetcher = vi.fn<typeof fetch>();
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
    await expect(core.getMeshyJob(invalidJobId)).rejects.toThrow("작업 ID");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [400, "parameter_unknown"],
    [401, "api_key_invalid"],
    [402, "insufficient_credits"],
    [403, "access_denied"],
    [404, "task_not_found"],
    [429, "rate_limit_exceeded"],
    [500, null],
    [503, null],
  ] as const)("HTTP %i 오류를 기존 계약으로 차단하며 유료 생성 요청을 반복하지 않는다", async (status, code) => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => Response.json({
      type: "invalid_input", code, message: `sensitive ${apiKey}`, doc_url: null,
    }, { status, headers: { "retry-after": "5" } }));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
    await expect(core.createMeshyJob({ imageUrl })).rejects.toThrow("upstream_response");
    expect(fetcher).toHaveBeenCalledTimes(1);
    await expect(core.getMeshyJob(jobId)).rejects.toThrow("upstream_response");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("네트워크 오류 뒤에 생성 요청을 자동 재전송하지 않는다", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError("network unavailable"));
    const core = createCreatorIntelligenceCore({ fetch: fetcher, env: () => env });
    await expect(core.createMeshyJob({ imageUrl })).rejects.toThrow("network unavailable");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
