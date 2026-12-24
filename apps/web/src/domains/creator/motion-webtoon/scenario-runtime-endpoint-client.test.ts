// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GenerativeAiOffError, generativeAiOffMessage, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";
import { deviceCompareAndSet, scenarioTestDatabase } from "./__tests__/scenario-device-database";
import { scenarioDeviceKey } from "./scenario-device-store";

import {
  executeLiveComfyContiRender,
  executeLiveLlmCompletion,
  executeLiveT2vShotRender,
  loadSavedScenarioRuntimeConfig,
  importLegacyScenarioRuntimeConfig,
  probeScenarioEndpoint,
  saveScenarioRuntimeConfig,
  sanitizeEndpointUrl,
  DEFAULT_SCENARIO_RUNTIME_CONFIG,
  type ScenarioFetchFn,
} from "./scenario-runtime-endpoint-client";
import { LAYERED_TEST_PNG } from "../../../../../../tests/fixtures/layered-stage";
import {
  readRuntimeBytes,
  SCENARIO_RUNTIME_LIMITS,
} from "./scenario-runtime-http";

const vault = vi.hoisted(() => ({
  id: "test-route",
  chatCompletionsPath: "/chat/completions",
  baseUrl: "https://trusted.example/v1",
  apiKey: "synthetic-test-value",
  textModel: "example-model",
}));
const eligibility = vi.hoisted(() => ({ allowed: true }));
const vaultFetch = vi.hoisted(() => vi.fn());
vi.mock("@/shared/ai/user-ai-store", () => ({
  userAiAutomaticExternalConnectionsForCapability: () =>
    eligibility.allowed ? [vault] : [],
}));
vi.mock("@/shared/ai/user-ai-transport", () => ({ userAiFetch: vaultFetch }));
const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const llm = {
  baseUrl: "https://different.example/v1",
  bearerToken: "",
  model: "example-model",
  systemPrompt: "문체",
  userPrompt: "원고",
};
const workflowJson = JSON.stringify({
  projectId: "example",
  workflow: {
    "1": {
      class_type: "CheckpointLoaderSimple",
      inputs: { ckpt_name: "example.safetensors" },
    },
  },
});
const comfy = {
  comfyUiUrl: "http://localhost:8188",
  bearerToken: "",
  workflowJson,
  maxPollAttempts: 1,
  pollIntervalMs: 0,
};

beforeEach(() => {
  localStorage.clear();
  eligibility.allowed = true;
  vaultFetch
    .mockReset()
    .mockImplementation(async () =>
      json({ choices: [{ message: { content: "본문" } }] })
    );
});
afterEach(() => {
  setGenerativeAiOn(true);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  localStorage.clear();
});

function credentialUrlFixture(): string {
  const url = new URL("https://example.com");
  url.username = "fixture-user";
  url.password = "fixture-password";
  return url.href;
}

describe("개인 추론 서버의 인증·저장 경계", () => {
  it("사용자 지정 서버와 다른 경로에 보관함 키를 보내지 않는다", async () => {
    const fetcher = vi
      .fn<ScenarioFetchFn>()
      .mockResolvedValue(json({ choices: [{ message: { content: "본문" } }] }));
    expect(await executeLiveLlmCompletion(llm, fetcher)).toEqual({
      ok: true,
      text: "본문",
    });
    expect(
      new Headers(fetcher.mock.calls[0]?.[1]?.headers).has("Authorization")
    ).toBe(false);
    await executeLiveLlmCompletion(
      { ...llm, baseUrl: "https://trusted.example/untrusted" },
      fetcher
    );
    expect(
      new Headers(fetcher.mock.calls[1]?.[1]?.headers).has("Authorization")
    ).toBe(false);
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
    });
  });
  it("보관함의 정확한 서버·경로나 빈 URL 선택일 때만 저장된 키를 쓴다", async () => {
    const fetcher = vi
      .fn<ScenarioFetchFn>()
      .mockImplementation(async () =>
        json({ choices: [{ message: { content: "본문" } }] })
      );
    await executeLiveLlmCompletion(
      { ...llm, baseUrl: "https://trusted.example/v1/" },
      fetcher
    );
    await executeLiveLlmCompletion({ ...llm, baseUrl: "", model: "" }, fetcher);
    expect(fetcher).not.toHaveBeenCalled();
    expect(vaultFetch).toHaveBeenCalledTimes(2);
    expect(vaultFetch.mock.calls[0]?.[3]).toMatchObject({
      connection: vault,
      connectionId: vault.id,
    });
  });
  it("허용되지 않은 보관함 유료 경로를 자동 사용하지 않는다", async () => {
    eligibility.allowed = false;
    const fetcher = vi.fn<ScenarioFetchFn>();
    expect(
      await executeLiveLlmCompletion({ ...llm, baseUrl: "" }, fetcher)
    ).toMatchObject({ ok: false });
    expect(vaultFetch).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it.each([
    "javascript:alert(1)",
    credentialUrlFixture(),
    "https://example.com?token=test",
    "/api/studio-ai/media",
    "https://example.com#secret",
  ])(
    "잘못된 URL %s를 보관함 경로로 조용히 대체하지 않는다",
    async (baseUrl) => {
      const fetcher = vi.fn<ScenarioFetchFn>();
      expect(sanitizeEndpointUrl(baseUrl)).toBeNull();
      expect(
        await executeLiveLlmCompletion({ ...llm, baseUrl }, fetcher)
      ).toMatchObject({ ok: false });
      expect(fetcher).not.toHaveBeenCalled();
    }
  );
  it("URL 설정은 계정별로 분리하며 자격증명·쿼리·임의 항목을 저장하지 않는다", async () => {
    await saveScenarioRuntimeConfig(
      {
        ...DEFAULT_SCENARIO_RUNTIME_CONFIG,
        llmBaseUrl: credentialUrlFixture(),
        t2vBaseUrl: "https://example.com?token=secret",
      },
      "actor-a"
    );
    const stored = await scenarioTestDatabase().kvGet("studio-scenario-runtime-config", scenarioDeviceKey("actor-a")) ?? "";
    expect(stored).not.toContain("pass");
    expect(stored).not.toContain("secret");
    expect((await loadSavedScenarioRuntimeConfig("actor-a")).llmBaseUrl).toBe("");
    expect(await loadSavedScenarioRuntimeConfig("actor-b")).toEqual(
      DEFAULT_SCENARIO_RUNTIME_CONFIG
    );
    expect(
      await saveScenarioRuntimeConfig(DEFAULT_SCENARIO_RUNTIME_CONFIG, null)
    ).toBe(false);
  });
  it("이전 연결 설정은 명시 가져오기만 읽고 저장 실패는 이전 정본을 보존한다", async () => {
    const previous = { ...DEFAULT_SCENARIO_RUNTIME_CONFIG, llmModel: "original-model" };
    localStorage.setItem("ts_scenario_runtime_urls:actor-a", JSON.stringify(previous));
    const write = vi.spyOn(Storage.prototype, "setItem");
    expect(await loadSavedScenarioRuntimeConfig("actor-a")).toEqual(DEFAULT_SCENARIO_RUNTIME_CONFIG);
    expect(await importLegacyScenarioRuntimeConfig("actor-a")).toBe(true);
    expect(await loadSavedScenarioRuntimeConfig("actor-a")).toEqual(previous);
    deviceCompareAndSet.mockRejectedValueOnce(new Error("write failed"));
    expect(await saveScenarioRuntimeConfig({ ...previous, llmModel: "new-model" }, "actor-a")).toBe(false);
    expect(await loadSavedScenarioRuntimeConfig("actor-a")).toEqual(previous);
    expect(write).not.toHaveBeenCalled();
    expect(await importLegacyScenarioRuntimeConfig("actor-a")).toBe(false);
  });
  it("잘못된 LLM 응답을 본문으로 적용하지 않는다", async () => {
    const fetcher = vi
      .fn<ScenarioFetchFn>()
      .mockResolvedValue(json({ choices: [{ message: { content: [] } }] }));
    expect(await executeLiveLlmCompletion(llm, fetcher)).toMatchObject({
      ok: false,
    });
  });
  it("401과 모델 목록을 실제 연결 상태에 반영한다", async () => {
    expect(
      await probeScenarioEndpoint("llm", vault.baseUrl, "", async () =>
        json({}, 401)
      )
    ).toMatchObject({ status: "unauthorized" });
    expect(
      await probeScenarioEndpoint("llm", vault.baseUrl, "", async () =>
        json({ data: [{ id: "real" }, { id: 7 }] })
      )
    ).toMatchObject({ status: "online", models: ["real"] });
  });
});

describe("런타임 요청의 취소·응답 크기와 작업 재조회", () => {
  it("취소하면 응답이 오지 않아도 기다림을 끝낸다", async () => {
    const controller = new AbortController();
    const fetcher = vi
      .fn<ScenarioFetchFn>()
      .mockImplementation(() => new Promise(() => undefined));
    const pending = executeLiveLlmCompletion(
      { ...llm, signal: controller.signal },
      fetcher
    );
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });
  it("요청 시간이 끝나면 서버 요청을 중단하고 오류를 알린다", async () => {
    vi.useFakeTimers();
    const fetcher = vi
      .fn<ScenarioFetchFn>()
      .mockImplementation(() => new Promise(() => undefined));
    const pending = executeLiveLlmCompletion(llm, fetcher);
    await vi.advanceTimersByTimeAsync(SCENARIO_RUNTIME_LIMITS.timeoutMs);
    expect(await pending).toMatchObject({
      ok: false,
      reasonKo: expect.stringContaining("초과"),
    });
    expect(fetcher.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  });
  it("Content-Length가 없거나 거짓이어도 스트림 누적 크기를 제한한다", async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(6));
        controller.enqueue(new Uint8Array(6));
        controller.close();
      },
    });
    await expect(
      readRuntimeBytes(
        new Response(stream, { headers: { "Content-Length": "1" } }),
        10
      )
    ).rejects.toThrow(/크기/u);
  });
  it("Comfy 대기 작업을 같은 prompt_id로 조회해 재제출하지 않는다", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn().mockResolvedValue({ width: 2, height: 2, close: vi.fn() })
    );
    const fetcher = vi
      .fn<ScenarioFetchFn>()
      .mockResolvedValueOnce(json({ prompt_id: "job-1" }))
      .mockResolvedValueOnce(json({}))
      .mockResolvedValueOnce(
        json({
          "job-1": {
            outputs: {
              "9": {
                images: [
                  { filename: "result.png", subfolder: "", type: "output" },
                ],
              },
            },
          },
        })
      )
      .mockResolvedValueOnce(
        new Response(
          Uint8Array.from(atob(LAYERED_TEST_PNG), (value) =>
            value.charCodeAt(0)
          ),
          { headers: { "Content-Type": "image/png" } }
        )
      );
    const accepted = vi.fn();
    expect(
      await executeLiveComfyContiRender(
        { ...comfy, onPromptAccepted: accepted },
        fetcher
      )
    ).toEqual({ ok: true, status: "pending", promptId: "job-1" });
    expect(accepted).toHaveBeenCalledWith("job-1");
    expect(
      await executeLiveComfyContiRender(
        { ...comfy, resumePromptId: "job-1" },
        fetcher
      )
    ).toEqual({
      ok: true,
      status: "complete",
      promptId: "job-1",
      imageDataUrl: `data:image/png;base64,${LAYERED_TEST_PNG}`,
    });
    expect(
      fetcher.mock.calls.filter(([, init]) => init?.method === "POST")
    ).toHaveLength(1);
  });
  it("잘못된 workflow와 무한 조회 설정은 전송 전에 거부한다", async () => {
    const fetcher = vi.fn<ScenarioFetchFn>();
    expect(
      await executeLiveComfyContiRender(
        { ...comfy, workflowJson: "null" },
        fetcher
      )
    ).toMatchObject({ ok: false });
    expect(
      await executeLiveComfyContiRender(
        { ...comfy, maxPollAttempts: Infinity },
        fetcher
      )
    ).toMatchObject({ ok: false });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("T2V의 비활성 내부 경로와 잘못된 샷 길이를 전송하지 않는다", async () => {
    const fetcher = vi.fn<ScenarioFetchFn>();
    const input = {
      t2vBaseUrl: "/api/studio-ai/media",
      bearerToken: "",
      prompt: "원고",
      seed: 1,
      durationSec: 5,
    };
    expect(await executeLiveT2vShotRender(input, fetcher)).toMatchObject({
      ok: false,
    });
    expect(
      await executeLiveT2vShotRender(
        { ...input, t2vBaseUrl: "https://video.example", durationSec: NaN },
        fetcher
      )
    ).toMatchObject({ ok: false });
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("영상의 서명 URL은 보존하되 실행 URL과 자격증명 URL은 거부한다", async () => {
    const input = {
      t2vBaseUrl: "https://video.example",
      bearerToken: "",
      prompt: "원고",
      seed: 1,
      durationSec: 5,
    };
    const fetcher = vi
      .fn<ScenarioFetchFn>()
      .mockResolvedValueOnce(
        json({ video_url: "https://assets.example/video.mp4?signature=test" })
      )
      .mockResolvedValueOnce(
        new Response("not a video", {
          headers: { "Content-Type": "text/html" },
        })
      );
    expect(await executeLiveT2vShotRender(input, fetcher)).toMatchObject({
      ok: false,
    });
    expect(fetcher.mock.calls[1]?.[0]).toBe(
      "https://assets.example/video.mp4?signature=test"
    );
    expect(
      new Headers(fetcher.mock.calls[1]?.[1]?.headers).has("Authorization")
    ).toBe(false);
    expect(
      await executeLiveT2vShotRender(input, async () =>
        json({ video_url: "javascript:alert(1)" })
      )
    ).toMatchObject({ ok: false });
    expect(
      await executeLiveT2vShotRender(input, async () =>
        json({ video_url: "https://u:p@assets.example/video.mp4" })
      )
    ).toMatchObject({ ok: false });
  });
});

describe("생성형 AI를 꺼 두었을 때의 ComfyUI 접수", () => {
  it("보내지 않은 작업을 접수했다고 답하지 않는다", async () => {
    const fetcher = vi.fn<ScenarioFetchFn>().mockResolvedValue(json({ prompt_id: "job-1" }));
    setGenerativeAiOn(false);
    expect(await executeLiveComfyContiRender(comfy, fetcher)).toEqual({ ok: false, reasonKo: generativeAiOffMessage(), submitted: false });
    expect(fetcher).not.toHaveBeenCalled();
    setGenerativeAiOn(true);
    fetcher.mockImplementationOnce(async () => { setGenerativeAiOn(false); throw new GenerativeAiOffError(); });
    expect(await executeLiveComfyContiRender(comfy, fetcher)).toMatchObject({ ok: false, submitted: false });
  });

  it("이미 접수한 작업은 꺼도 같은 작업 번호로 조회한다", async () => {
    setGenerativeAiOn(false);
    const fetcher = vi.fn<ScenarioFetchFn>().mockResolvedValue(json({}));
    expect(await executeLiveComfyContiRender({ ...comfy, resumePromptId: "job-1" }, fetcher)).toEqual({ ok: true, status: "pending", promptId: "job-1" });
    expect(fetcher.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([["http://localhost:8188/history/job-1", undefined]]);
  });
});

describe("생성형 AI를 꺼 두었을 때의 작가 서버", () => {
  afterEach(() => { setGenerativeAiOn(true); });

  it("글과 영상을 만드는 요청은 보내지 않고, 서버 확인은 그대로 한다", async () => {
    const send = vi.fn<ScenarioFetchFn>(async () => json({ data: [{ id: "example-model" }] }));
    eligibility.allowed = false; setGenerativeAiOn(false);
    try {
      const turnedOff = { ok: false, reasonKo: generativeAiOffMessage() };
      expect(await executeLiveLlmCompletion(llm, send)).toEqual(turnedOff);
      expect(await executeLiveT2vShotRender({ t2vBaseUrl: "https://video.example/v1", bearerToken: "", prompt: "비 오는 거리", seed: 1, durationSec: 4 }, send)).toEqual(turnedOff);
      expect(send).not.toHaveBeenCalled();
      expect((await probeScenarioEndpoint("llm", "https://different.example/v1", "", send)).status).toBe("online");
    } finally { eligibility.allowed = true; }
  });
});
