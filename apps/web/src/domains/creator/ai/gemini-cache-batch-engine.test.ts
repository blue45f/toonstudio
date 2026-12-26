// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { getFreeAiRuntimeBudgetSnapshot, resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import type { UserAiConfiguration } from "@/shared/ai/user-ai-types";

import {
  GEMINI_BATCH_MAX_EPISODES,
  GEMINI_CONTEXT_CACHE_MIN_TOKENS,
  buildGeminiBatchJsonl,
  buildGeminiCachedContentPayload,
  buildSingleEpisodeDryRunPayload,
  createSampleGeminiBatchWorkspace,
  estimateConservativeGeminiTokens,
  estimateGeminiCacheBatchPlan,
  parseEpisodeScriptsInput,
  redactGeminiSecrets,
  resolveGeminiSingleCheckAccess,
  runSingleEpisodeGeminiCheck,
  type GeminiBatchPlanInput,
} from "./gemini-cache-batch-engine";

function makeGeminiConfig(
  costPolicy: "provider-free-tier" | "user-funded-byok" | "unverified",
  apiKey = "AIzaSyTestFakeKey1234567890",
): UserAiConfiguration {
  return {
    version: 1,
    connections: [
      {
        id: "gemini-conn",
        label: "Google Gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        apiKey,
        textModel: "gemini-2.5-flash",
        imageModel: "",
        imageGenerationPath: "/images/generations",
        imageEditPath: "/images/edits",
        chatCompletionsPath: "/chat/completions",
        costPolicy,
        enabled: true,
        priority: 10,
      },
    ],
    assignments: { text: "gemini-conn", image: null, inference: null, "three-d": null },
  };
}

function makeSamplePlan(overrides: Partial<GeminiBatchPlanInput> = {}): GeminiBatchPlanInput {
  const sample = createSampleGeminiBatchWorkspace();
  return {
    mode: "continuity-qa",
    model: "gemini-2.5-flash",
    storyBible: sample.storyBible,
    episodes: sample.episodes,
    targetLanguages: ["en", "ja"],
    ttlMinutes: 60,
    projectedEpisodeCount: 10,
    ...overrides,
  };
}

afterEach(() => {
  resetFreeAiRuntimeBudget();
  vi.restoreAllMocks();
});

describe("gemini-cache-batch-engine", () => {
  it("한국어·영문 보수적 토큰 추정기가 결정론적이고 단조 증가하며 빈 문자열에 0을 반환한다", () => {
    expect(estimateConservativeGeminiTokens("")).toBe(0);
    expect(estimateConservativeGeminiTokens("   \n\t ")).toBe(0);

    const ko = estimateConservativeGeminiTokens("서해원은 별빛 세탁소의 3대 주인장이다.");
    const en = estimateConservativeGeminiTokens("Starlight Laundromat opens only between midnight and 4 AM.");
    const combined = estimateConservativeGeminiTokens(
      "서해원은 별빛 세탁소의 3대 주인장이다. Starlight Laundromat opens only between midnight and 4 AM.",
    );
    expect(ko).toBeGreaterThan(15);
    expect(en).toBeGreaterThan(12);
    expect(combined).toBeGreaterThanOrEqual(ko);
    expect(combined).toBeGreaterThanOrEqual(en);
    expect(estimateConservativeGeminiTokens("반복 검증")).toBe(estimateConservativeGeminiTokens("반복 검증"));
  });

  it("회차 원고 파서가 최대 50화까지만 안정적으로 분할한다", () => {
    const raw = Array.from({ length: 65 }, (_, idx) => `=== ${idx + 1}화: 에피소드 ${idx + 1}\n서해원: "테스트 대사 ${idx + 1}."`).join("\n\n");
    const parsed = parseEpisodeScriptsInput(raw);
    expect(parsed).toHaveLength(GEMINI_BATCH_MAX_EPISODES);
    expect(parsed[0]?.episodeNumber).toBe(1);
    expect(parsed[49]?.episodeNumber).toBe(50);
  });

  it("번호가 건너뛴 한글 회차의 검수·번역 JSONL과 드라이런에 원래 번호를 유지한다", () => {
    const episodes = parseEpisodeScriptsInput("=== 10화: 첫 회\r\n대사 가\r\n# 12화\r\n대사 나\r\n--- 7 화 (회상)\r\n대사 다");
    expect(episodes.map(({ episodeNumber, script }) => [episodeNumber, script])).toEqual([
      [10, "대사 가"], [12, "대사 나"], [7, "대사 다"],
    ]);

    const qa = makeSamplePlan({ episodes });
    const localization = makeSamplePlan({
      episodes, mode: "multilingual-localization", targetLanguages: ["en", "ja", "zh-TW", "es", "id", "th"],
    });
    expect(buildGeminiBatchJsonl(qa).entries.map(({ key }) => key)).toEqual(["ep-10-qa", "ep-12-qa", "ep-07-qa"]);
    const { entries, jsonl } = buildGeminiBatchJsonl(localization);
    expect(jsonl).toBe(entries.map((entry) => JSON.stringify(entry)).join("\n"));
    expect(entries.map(({ key }) => key)).toEqual(
      ["10", "12", "07"].flatMap((episode) => ["en", "ja", "zh-tw", "es", "id", "th"].map((lang) => `ep-${episode}-${lang}`)),
    );
    expect(buildSingleEpisodeDryRunPayload(qa, 1).episodeKey).toBe("ep-12-qa");
    expect(buildSingleEpisodeDryRunPayload(localization, 2).episodeKey).toBe("ep-07-en");
  });

  it("회차 제목의 '화요일'을 회차 접미사로 해석하지 않는다", () => {
    expect(parseEpisodeScriptsInput("# 10 화요일\n대사")).toMatchObject([{ episodeNumber: 1 }]);
  });

  it("공유 접두사 >= 2,048토큰일 때 Context Cache(75% 읽기 할인) + Batch(50%) 결합 절감 배수를 정확히 계산한다", () => {
    const sampleEstimate = estimateGeminiCacheBatchPlan(makeSamplePlan({ ttlMinutes: 180, projectedEpisodeCount: 25 }));
    expect(sampleEstimate.sharedPrefixTokens).toBeGreaterThanOrEqual(GEMINI_CONTEXT_CACHE_MIN_TOKENS);
    expect(sampleEstimate.cacheEligible).toBe(true);
    expect(sampleEstimate.ttlSeconds).toBe(10_800);
    expect(sampleEstimate.lanes.standard.relativeInputMultiplier).toBe(1);
    expect(sampleEstimate.lanes.batchOnly.relativeInputMultiplier).toBe(0.5);
    expect(sampleEstimate.lanes.contextCache.relativeInputMultiplier).toBeLessThan(0.5);
    expect(sampleEstimate.lanes.combined.relativeInputMultiplier).toBeLessThan(0.25);

    const shortEstimate = estimateGeminiCacheBatchPlan(makeSamplePlan({ storyBible: "짧은 메모 1줄", ttlMinutes: 15 }));
    expect(shortEstimate.cacheEligible).toBe(false);
    expect(shortEstimate.ttlSeconds).toBe(900);
    expect(shortEstimate.lanes.contextCache.relativeInputMultiplier).toBe(1);
    expect(shortEstimate.lanes.combined.relativeInputMultiplier).toBe(0.5);
  });

  it("cachedContents JSON과 다국어 6개 언어 Batch API .jsonl 페이로드를 올바른 형식으로 생성한다", () => {
    const plan = makeSamplePlan({
      mode: "multilingual-localization",
      model: "gemini-2.5-pro",
      targetLanguages: ["en", "ja", "zh-TW", "es", "id", "th"],
      ttlMinutes: 60,
    });
    const cachePayload = buildGeminiCachedContentPayload(plan);
    expect(cachePayload.model).toBe("models/gemini-2.5-pro");
    expect(cachePayload.ttl).toBe("3600s");
    expect(cachePayload.contents[0]?.parts[0]?.text).toContain("별빛 세탁소");

    const batch = buildGeminiBatchJsonl(plan);
    expect(batch.entries).toHaveLength(18);
    const lines = batch.jsonl.split("\n");
    expect(lines).toHaveLength(18);
    const first = JSON.parse(lines[0] ?? "{}") as { key: string; request: { contents: unknown[]; generationConfig: { responseMimeType: string } } };
    expect(first.key).toBe("ep-01-en");
    expect(first.request.generationConfig.responseMimeType).toBe("application/json");
    expect(batch.entries.map((entry) => entry.key)).toContain("ep-03-zh-tw");
    expect(batch.entries.map((entry) => entry.key)).toContain("ep-03-th");

    const cachedBatch = buildGeminiBatchJsonl({ ...plan, cachedContentRef: "cachedContents/story-bible-1" });
    expect(cachedBatch.entries[0]?.request.cachedContent).toBe("cachedContents/story-bible-1");
    expect(cachedBatch.entries[0]?.request.systemInstruction).toBeUndefined();
  });

  it("드라이런과 Fail-Closed 가드가 키 부재·유료 미동의·무료 한도 초과 시 네트워크 호출 0건으로 차단한다", async () => {
    const plan = makeSamplePlan();
    const dryPayload = buildSingleEpisodeDryRunPayload(plan, 0);
    expect(dryPayload.endpoint).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    expect(dryPayload.headers["x-goog-api-key"]).toBe("<GEMINI_API_KEY>");

    const fetchSpy = vi.fn();
    const defaultDry = await runSingleEpisodeGeminiCheck({ plan, configuration: makeGeminiConfig("provider-free-tier"), fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(defaultDry.executionMode).toBe("dry-run");
    expect(defaultDry.status).toBe("dry-run");
    expect(fetchSpy).not.toHaveBeenCalled();

    const emptyConfig: UserAiConfiguration = { version: 1, connections: [], assignments: { text: null, image: null, inference: null, "three-d": null } };
    const noKey = await runSingleEpisodeGeminiCheck({ plan, executeLive: true, configuration: emptyConfig, fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(noKey.ok).toBe(false);
    expect(noKey.status).toBe("no-key");
    expect(fetchSpy).not.toHaveBeenCalled();

    const paidBlocked = await runSingleEpisodeGeminiCheck({
      plan,
      executeLive: true,
      configuration: makeGeminiConfig("user-funded-byok"),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(paidBlocked.ok).toBe(false);
    expect(paidBlocked.status).toBe("paid-consent-required");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("회차 검사 선택 모델이 연결 기본 모델과 다르면 실제 모델의 예산만 사용한다", async () => {
    const config = makeGeminiConfig("provider-free-tier");
    const configured = config.connections[0]!;
    const actual = { ...configured, textModel: "gemini-2.5-flash-lite" };
    const plan = makeSamplePlan({ model: "gemini-2.5-flash-lite" });
    const fetchMock = vi.fn(async () => {
      expect(getFreeAiRuntimeBudgetSnapshot(actual).requests).toBe(1);
      expect(getFreeAiRuntimeBudgetSnapshot(configured).requests).toBe(0);
      return new Response("quota", { status: 429 });
    });
    expect((await runSingleEpisodeGeminiCheck({ plan, executeLive: true, configuration: config, fetchImpl: fetchMock as unknown as typeof fetch })).status).toBe("quota-blocked");
    expect(resolveGeminiSingleCheckAccess(config, { model: plan.model }).reason).toBe("budget-blocked");
    expect(resolveGeminiSingleCheckAccess(config, { model: "gemini-2.5-flash" }).reason).toBe("ready-free-tier");
  });

  it("무료 티어 키로 단일 회차 실행 시 x-goog-api-key 헤더를 전송하고 예산 기록·AIza 키 마스킹을 수행한다", async () => {
    const secretKey = "AIzaSySecretKeyForUnitTest987654321";
    const config = makeGeminiConfig("provider-free-tier", secretKey);
    const plan = makeSamplePlan();

    const fetchMock = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(headers["x-goog-api-key"]).toBe(secretKey);
      const budget = getFreeAiRuntimeBudgetSnapshot(config.connections[0]!);
      expect(budget.requests).toBe(1);
      expect(budget.reservedTokens).toBeGreaterThan(0);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: `{"summaryKo":"점검 완료 ${secretKey}"}` }] } }],
          usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 140, totalTokenCount: 1340 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const okRes = await runSingleEpisodeGeminiCheck({
      plan,
      executeLive: true,
      configuration: config,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    expect(okRes.ok).toBe(true);
    expect(okRes.status).toBe("completed");
    expect(okRes.outputText).not.toContain(secretKey);
    expect(okRes.outputText).toContain("[API 키 숨김]");

    // 402 응답 이후 무료 예산 가드가 즉시 잠겨 다음 요청을 차단해야 한다.
    const quotaMock = vi.fn(async () => new Response(`billing error ${secretKey}`, { status: 402 }));
    const blocked402 = await runSingleEpisodeGeminiCheck({
      plan,
      executeLive: true,
      configuration: config,
      fetchImpl: quotaMock as unknown as typeof fetch,
    });
    expect(blocked402.status).toBe("quota-blocked");
    expect(resolveGeminiSingleCheckAccess(config).reason).toBe("budget-blocked");

    const networkMock = vi.fn(async () => {
      throw new Error(`request failed with key ${secretKey}`);
    });
    const paidWithConsent = await runSingleEpisodeGeminiCheck({
      plan,
      executeLive: true,
      allowUserFundedByok: true,
      configuration: makeGeminiConfig("user-funded-byok", secretKey),
      fetchImpl: networkMock as unknown as typeof fetch,
    });
    expect(paidWithConsent.status).toBe("network-error");
    expect(paidWithConsent.noticeKo).not.toContain(secretKey);
    expect(redactGeminiSecrets(`leak=${secretKey}`)).toBe("leak=[API 키 숨김]");
  });
});
