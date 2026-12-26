// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";

import { getFreeAiRuntimeBudgetSnapshot, resetFreeAiRuntimeBudget } from "./free-ai-runtime-budget";
import {
  buildGeminiNativeEndpoint,
  callGeminiNativeGenerateContent,
  compressImageFileForGeminiVision,
  GEMINI_VISION_MAX_IMAGE_BYTES,
  isGeminiNativeBaseUrl,
  redactGeminiSecret,
} from "./gemini-native-client";
import type { UserAiConnection } from "./user-ai-types";

const SYNTHETIC_FREE_KEY = "AIzaSySyntheticFreeKeyExample000001";
const SYNTHETIC_BYOK_KEY = "AIzaSySyntheticByokKeyExample000002";

function makeConnection(overrides: Partial<UserAiConnection> = {}): UserAiConnection {
  return {
    id: "quick-gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey: SYNTHETIC_FREE_KEY,
    textModel: "gemini-2.5-flash",
    imageModel: "",
    imageGenerationPath: "/images/generations",
    imageEditPath: "/images/edits",
    chatCompletionsPath: "/chat/completions",
    costPolicy: "provider-free-tier",
    enabled: true,
    priority: 100,
    ...overrides,
  };
}

afterEach(() => {
  resetFreeAiRuntimeBudget();
  vi.restoreAllMocks();
});

describe("gemini-native-client", () => {
  it("공식 Gemini 엔드포인트만 허용하고 모델명 경로 삽입을 차단한다", () => {
    expect(isGeminiNativeBaseUrl("https://generativelanguage.googleapis.com/v1beta/openai")).toBe(true);
    expect(isGeminiNativeBaseUrl("http://generativelanguage.googleapis.com/v1beta")).toBe(false);
    expect(isGeminiNativeBaseUrl("https://generativelanguage.googleapis.com/v1beta?key=AIzaFake1234567890")).toBe(false);
    expect(isGeminiNativeBaseUrl("https://evil.example.com/v1beta")).toBe(false);

    expect(buildGeminiNativeEndpoint("gemini-2.5-flash")).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent",
    );
    expect(() => buildGeminiNativeEndpoint("gemini-2.5-flash?key=secret")).toThrow();
    expect(() => buildGeminiNativeEndpoint("../other-model")).toThrow();
  });

  it("x-goog-api-key 헤더와 보안 fetch 옵션, responseSchema, inlineData로 호출하고 JSON을 파싱한다", async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ summaryKo: "시선 흐름 안정적", eyeFlowScore: 92 }) }],
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const result = await callGeminiNativeGenerateContent<{ summaryKo: string; eyeFlowScore: number }>({
      connection: makeConnection(),
      model: "gemini-2.5-flash",
      parts: [
        { text: "컷 가독성을 분석해 주세요." },
        { inlineData: { mimeType: "image/webp", data: "UklGRg==" } },
      ],
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: {
          type: "OBJECT",
          required: ["summaryKo", "eyeFlowScore"],
          properties: {
            summaryKo: { type: "STRING" },
            eyeFlowScore: { type: "INTEGER", minimum: 0, maximum: 100 },
          },
        },
        maxOutputTokens: 256,
        temperature: 0.2,
      },
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    expect(result.ok).toBe(true);
    expect(result.status).toBe("completed");
    expect(result.paidOverageBlocked).toBe(true);
    expect(result.parsedJson).toEqual({ summaryKo: "시선 흐름 안정적", eyeFlowScore: 92 });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent");
    expect(url).not.toContain("?key=");
    expect(url).not.toContain(SYNTHETIC_FREE_KEY);
    expect((init.headers as Record<string, string>)["x-goog-api-key"]).toBe(SYNTHETIC_FREE_KEY);
    expect(init.credentials).toBe("omit");
    expect(init.redirect).toBe("error");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.cache).toBe("no-store");

    const parsedBody = JSON.parse(String(init.body)) as {
      contents: Array<{ parts: unknown[] }>;
      generationConfig: { responseMimeType: string; responseSchema: { type: string }; maxOutputTokens: number; temperature: number };
    };
    expect(parsedBody.contents[0]?.parts).toHaveLength(2);
    expect(parsedBody.generationConfig.responseMimeType).toBe("application/json");
    expect(parsedBody.generationConfig.responseSchema.type).toBe("OBJECT");
    expect(parsedBody.generationConfig.maxOutputTokens).toBe(256);
    expect(parsedBody.generationConfig.temperature).toBe(0.2);
  });

  it("user-funded-byok는 allowUserFundedByok: true가 없으면 fail-closed 차단하고 명시 허용 시에만 호출한다", async () => {
    const fetchSpy = vi.fn(async () =>
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{\"ok\":true}" }] } }] }), { status: 200 }),
    );
    const byokConn = makeConnection({ costPolicy: "user-funded-byok", apiKey: SYNTHETIC_BYOK_KEY });

    const blocked = await callGeminiNativeGenerateContent({
      connection: byokConn,
      parts: [{ text: "테스트" }],
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.status).toBe("paid-blocked");
    expect(blocked.paidOverageBlocked).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();

    const allowed = await callGeminiNativeGenerateContent<{ ok: boolean }>({
      connection: byokConn,
      parts: [{ text: "테스트" }],
      generationConfig: { responseMimeType: "application/json" },
      allowUserFundedByok: true,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });
    expect(allowed.ok).toBe(true);
    expect(allowed.paidOverageBlocked).toBe(false);
    expect(allowed.parsedJson).toEqual({ ok: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("연결 기본 모델과 다른 실제 요청 모델에만 예약 및 한도 응답을 기록한다", async () => {
    const configured = makeConnection({ textModel: "gemini-2.5-pro" });
    const actual = { ...configured, textModel: "gemini-2.5-flash" };
    const fetchSpy = vi.fn(async () => {
      expect(getFreeAiRuntimeBudgetSnapshot(actual).requests).toBe(1);
      expect(getFreeAiRuntimeBudgetSnapshot(configured).requests).toBe(0);
      return new Response("quota", { status: 429 });
    });
    const result = await callGeminiNativeGenerateContent({ connection: configured, model: actual.textModel, parts: [{ text: "검수" }], fetchImpl: fetchSpy as unknown as typeof fetch });
    expect(result.status).toBe("quota-blocked");
    expect(getFreeAiRuntimeBudgetSnapshot(actual).blockedReason).toBeTruthy();
    expect(getFreeAiRuntimeBudgetSnapshot(configured).blockedReason).toBeNull();
  });

  it("무료 Native 요청은 fetch 전에 일일 호출·토큰을 예약하고 동시 초과 호출을 막는다", async () => {
    const conn = makeConnection();
    const fetchSpy = vi.fn(async () => {
      const snapshot = getFreeAiRuntimeBudgetSnapshot(conn);
      expect(snapshot.requests).toBeGreaterThan(0);
      expect(snapshot.reservedTokens).toBeGreaterThan(0);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "ok" }] } }] }), { status: 200 });
    });
    const results = await Promise.all(Array.from({ length: 26 }, () => callGeminiNativeGenerateContent({
      connection: conn, parts: [{ text: "검수" }], generationConfig: { maxOutputTokens: 32 },
      fetchImpl: fetchSpy as unknown as typeof fetch,
    })));
    expect(fetchSpy).toHaveBeenCalledTimes(25);
    expect(results.filter((result) => result.ok)).toHaveLength(25);
    expect(results.filter((result) => result.status === "budget-blocked")).toHaveLength(1);
    expect(getFreeAiRuntimeBudgetSnapshot(conn).requests).toBe(25);
  });

  it("provider-free-tier에서 402/429 응답을 예산 기록에 남기고 이후 호출을 fetch 없이 차단한다", async () => {
    const conn = makeConnection();
    const fetch402 = vi.fn(async () => new Response("payment required", { status: 402 }));
    const first = await callGeminiNativeGenerateContent({
      connection: conn,
      parts: [{ text: "테스트" }],
      fetchImpl: fetch402 as unknown as typeof fetch,
    });
    expect(first.ok).toBe(false);
    expect(first.status).toBe("quota-blocked");
    expect(getFreeAiRuntimeBudgetSnapshot(conn).blockedReason).toBe("payment-required");

    const fetchSecond = vi.fn();
    const second = await callGeminiNativeGenerateContent({
      connection: conn,
      parts: [{ text: "재시도" }],
      fetchImpl: fetchSecond as unknown as typeof fetch,
    });
    expect(second.ok).toBe(false);
    expect(second.status).toBe("budget-blocked");
    expect(fetchSecond).not.toHaveBeenCalled();
  });

  it("HTTP 오류와 네트워크 예외 메시지에서 AIza... API 키를 모두 마스킹한다", async () => {
    expect(redactGeminiSecret(`key=${SYNTHETIC_FREE_KEY} leaked`)).not.toContain("AIza");

    const fetchErr = vi.fn(async () => new Response(`Invalid key ${SYNTHETIC_FREE_KEY}`, { status: 400 }));
    const httpRes = await callGeminiNativeGenerateContent({
      connection: makeConnection(),
      parts: [{ text: "테스트" }],
      fetchImpl: fetchErr as unknown as typeof fetch,
    });
    expect(httpRes.ok).toBe(false);
    expect(httpRes.errorKo).not.toContain("AIza");
    expect(httpRes.errorKo).toContain("[비밀정보 제거]");

    const fetchThrow = vi.fn(async () => {
      throw new Error(`fetch failed for ${SYNTHETIC_FREE_KEY}`);
    });
    const netRes = await callGeminiNativeGenerateContent({
      connection: makeConnection(),
      parts: [{ text: "테스트" }],
      fetchImpl: fetchThrow as unknown as typeof fetch,
    });
    expect(netRes.ok).toBe(false);
    expect(netRes.status).toBe("network-error");
    expect(netRes.errorKo).not.toContain("AIza");
    expect(netRes.errorKo).toContain("[비밀정보 제거]");
  });

  it("compressImageFileForGeminiVision이 jsdom 폴백과 크기·MIME 가드를 안전하게 처리한다", async () => {
    const smallPng = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], "cut.png", { type: "image/png" });
    const compressed = await compressImageFileForGeminiVision(smallPng);
    expect(compressed.mimeType).toBe("image/png");
    expect(compressed.byteLength).toBe(8);
    expect(compressed.base64.length).toBeGreaterThan(0);

    const svgFile = new File(["<svg/>"], "cut.svg", { type: "image/svg+xml" });
    await expect(compressImageFileForGeminiVision(svgFile)).rejects.toThrow("PNG, WebP, JPEG");

    const oversizePng = new File([new Uint8Array(GEMINI_VISION_MAX_IMAGE_BYTES + 1024)], "huge.png", { type: "image/png" });
    await expect(compressImageFileForGeminiVision(oversizePng)).rejects.toThrow("180KiB");
  });

  it("Canvas가 지원되는 브라우저 환경에서는 큰 이미지를 WebP 180KiB 이하로 축소한다", async () => {
    const createObjSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:fake-cut");
    const revokeObjSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => undefined);
    const fakeCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillStyle: "",
    };
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((tagName: string) => {
      if (tagName === "canvas") {
        return {
          width: 0,
          height: 0,
          getContext: () => fakeCtx,
          toDataURL: (mime: string) => `data:${mime};base64,UklGRh4AAABXRUJQVlA4`,
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tagName);
    });
    class MockImage {
      naturalWidth = 2400;
      naturalHeight = 1800;
      width = 2400;
      height = 1800;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_value: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal("Image", MockImage);

    const bigPng = new File([new Uint8Array(GEMINI_VISION_MAX_IMAGE_BYTES + 20_000)], "big-cut.png", { type: "image/png" });
    const compressed = await compressImageFileForGeminiVision(bigPng, 1024);
    expect(compressed.mimeType).toBe("image/webp");
    expect(compressed.byteLength).toBeLessThanOrEqual(GEMINI_VISION_MAX_IMAGE_BYTES);
    expect(compressed.width).toBe(1024);
    expect(compressed.height).toBe(768);
    expect(compressed.downscaled).toBe(true);
    expect(createObjSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjSpy).toHaveBeenCalledWith("blob:fake-cut");
  });
});
