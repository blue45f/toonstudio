import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { inferAiRecoveryCode } from "@/shared/ai/ai-recovery-code";
import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { EMPTY_AI_CONFIGURATION } from "@/shared/ai/user-ai-types";
import { useI18n } from "@/shared/lib/i18n";

import {
  generateFreeServerBackgroundImage,
  generateFreeServerCharacterImage,
  generateFreeServerReferenceImage,
  translateFreeImageBatchPrompts,
} from "./studio-ai-free-image";
import * as freeImageReference from "./studio-ai-free-image-reference";
import {
  generateStudioServerFreeImage,
  getStudioServerAiStatus,
  readStudioServerFreeImageQuota,
  STUDIO_SERVER_FREE_IMAGE_COOLDOWN_MS,
} from "../workspace/server-ai-client";

const OPERATION_ID = "free-image-00000000-0000-4000-8000-000000000001";
const IMAGE_RESPONSE = {
  image: { base64: "aW1hZ2UtYnl0ZXM=", contentType: "image/jpeg", width: 1024, height: 1024 },
  provider: "cloudflare",
  model: "@cf/black-forest-labs/flux-1-schnell",
  quota: { userDailyLimit: 10, userRemaining: 7 },
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json" } });
}

interface CapturedRequest {
  path: string;
  idempotencyKey: string | null;
  body: Record<string, unknown> | null;
}

/** 요청 본문은 응답 처리 뒤에는 읽을 수 없으므로 fetch 모의 안에서 바로 기록한다. */
function capturingFetch(respond: (path: string) => Response) {
  const captured: CapturedRequest[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const path = new URL(request.url).pathname;
    const text = request.method === "GET" ? "" : await request.clone().text();
    captured.push({
      path,
      idempotencyKey: request.headers.get("Idempotency-Key"),
      body: text ? JSON.parse(text) as Record<string, unknown> : null,
    });
    return respond(path);
  });
  return { fetchMock, captured };
}

describe("서버 무료 이미지 AI 클라이언트", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    resetFreeAiRuntimeBudget();
    setUserAiConfiguration(EMPTY_AI_CONFIGURATION);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    resetFreeAiRuntimeBudget();
    setUserAiConfiguration(EMPTY_AI_CONFIGURATION);
  });

  it("상태 응답에서 무료 이미지·참조 생성 준비 여부를 읽고, 모르는 서버면 비워 둔다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({
      configured: true,
      images: {
        configured: true,
        provider: "cloudflare",
        model: "@cf/black-forest-labs/flux-1-schnell",
        width: 1024,
        height: 1024,
        userDailyLimit: 10,
        requiresAuth: true,
        dataUsage: "unconfirmed",
        dataTermsLabel: "약관 확인 필요",
        references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 9, maxEdge: 512 },
      },
    })));
    await expect(getStudioServerAiStatus()).resolves.toMatchObject({
      images: {
        configured: true,
        model: "@cf/black-forest-labs/flux-1-schnell",
        width: 1024,
        height: 1024,
        userDailyLimit: 10,
        dataUsage: "unconfirmed",
        dataTermsLabel: "약관 확인 필요",
        references: { configured: true, model: "@cf/black-forest-labs/flux-2-klein-4b", maxReferences: 4, maxEdge: 512 },
      },
    });

    // 모르는 학습 정책 분류는 버린다(화면에 엉뚱한 약관을 옮겨 적지 않는다).
    vi.stubGlobal("fetch", vi.fn(async () => json({
      configured: true,
      images: { configured: true, width: 1024, height: 1024, userDailyLimit: 10, dataUsage: "sometimes" },
    })));
    expect((await getStudioServerAiStatus()).images).not.toHaveProperty("dataUsage");

    vi.stubGlobal("fetch", vi.fn(async () => json({ configured: true })));
    expect((await getStudioServerAiStatus()).images).toBeUndefined();

    vi.stubGlobal("fetch", vi.fn(async () => json({ configured: true, images: { configured: true, width: "1024" } })));
    expect((await getStudioServerAiStatus()).images).toBeUndefined();
  });

  it("작업 식별자를 붙여 한 번만 요청하고 data URL과 남은 장수를 돌려준다", async () => {
    const { fetchMock, captured } = capturingFetch(() => json(IMAGE_RESPONSE));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateStudioServerFreeImage({ prompt: "  rainy alley at night  ", seed: 7, operationId: OPERATION_ID });

    expect(result).toMatchObject({
      ok: true,
      data: { dataUrl: "data:image/jpeg;base64,aW1hZ2UtYnl0ZXM=", width: 1024, height: 1024, userRemaining: 7, userDailyLimit: 10 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(captured[0]).toMatchObject({
      path: "/api/studio-ai/images",
      idempotencyKey: OPERATION_ID,
      body: { promptVersion: 1, prompt: "rainy alley at night", seed: 7 },
    });
  });

  it("생성 응답의 남은 장수와 하루 한도 오류를 오늘(UTC) 장수로 받아 두고, 날짜가 지나면 비운다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(IMAGE_RESPONSE)));
    await generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID });
    expect(readStudioServerFreeImageQuota()).toEqual({ userRemaining: 7, userDailyLimit: 10, utcDate: expect.any(String) });

    vi.stubGlobal("fetch", vi.fn(async () => json({ code: "FREE_AI_IMAGE_DAILY_LIMIT", message: "limit" }, 429)));
    await generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID });
    expect(readStudioServerFreeImageQuota()).toMatchObject({ userRemaining: 0, userDailyLimit: 10 });

    // UTC 자정이 지나면 장수가 다시 차므로 받아 둔 값을 쓰지 않는다.
    expect(readStudioServerFreeImageQuota(new Date(Date.now() + 24 * 60 * 60 * 1000))).toBeNull();
  });

  it("서비스 전체 한도 오류는 제공자의 짧은 속도 제한과 같은 코드라 하루 잠그지 않고 잠시만 쉰다", async () => {
    // UTC 날짜가 바뀌지 않는 시각에 고정한다(장수는 UTC 날짜별이다).
    vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date("2026-12-01T12:00:00.000Z") });
    try {
      vi.stubGlobal("fetch", vi.fn(async () => json(IMAGE_RESPONSE)));
      await generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID });
      vi.stubGlobal("fetch", vi.fn(async () => json({ code: "FREE_AI_IMAGE_POOL_EXHAUSTED", message: "pool" }, 429)));
      const before = Date.now();
      const pooled = await generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID });
      // 문구도 하루를 기다리라고만 하지 않는다. 잠시 뒤 다시 해 보고, 계속 막힐 때만 UTC 자정을 말한다.
      expect(pooled).toMatchObject({ ok: false, code: "free_exhausted", error: expect.stringMatching(/잠시 뒤 다시 시도.*계속 막히면 UTC 자정/u) });
      const cooling = readStudioServerFreeImageQuota();
      expect(cooling).toMatchObject({ userRemaining: 7, userDailyLimit: 10 });
      expect(cooling?.coolingDownUntil).toBeGreaterThanOrEqual(before + STUDIO_SERVER_FREE_IMAGE_COOLDOWN_MS);
      expect(cooling?.coolingDownUntil).toBeLessThan(before + STUDIO_SERVER_FREE_IMAGE_COOLDOWN_MS + 5_000);
      vi.advanceTimersByTime(STUDIO_SERVER_FREE_IMAGE_COOLDOWN_MS);
      const after = readStudioServerFreeImageQuota();
      expect(after).toMatchObject({ userRemaining: 7, userDailyLimit: 10 });
      expect(after && "coolingDownUntil" in after).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("이미지가 base64가 아니거나 모르는 형식이면 그림으로 쓰지 않는다", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ...IMAGE_RESPONSE, image: { ...IMAGE_RESPONSE.image, base64: "<script>" } })));
    await expect(generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID })).resolves.toMatchObject({ ok: false, code: "parse_error" });

    vi.stubGlobal("fetch", vi.fn(async () => json({ ...IMAGE_RESPONSE, image: { ...IMAGE_RESPONSE.image, contentType: "image/svg+xml" } })));
    await expect(generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID })).resolves.toMatchObject({ ok: false, code: "parse_error" });
  });

  it.each([
    [401, "FREE_AI_LOGIN_REQUIRED", "login_required", /로그인/u],
    [429, "FREE_AI_IMAGE_DAILY_LIMIT", "free_exhausted", /무료 이미지를 모두/u],
    [429, "FREE_AI_IMAGE_POOL_EXHAUSTED", "free_exhausted", /서비스 전체/u],
    [503, "FREE_AI_IMAGE_UNAVAILABLE", "http_error", /지금 쓸 수 없어요/u],
    [422, "FREE_AI_IMAGE_REJECTED", "invalid_input", /표현을 바꿔/u],
    [422, "FREE_AI_IMAGE_REFERENCE_INVALID", "invalid_input", /참조 이미지/u],
  ] as const)("%i %s는 %s로 알리고 다시 보내지 않는다", async (status, code, resultCode, message) => {
    const fetchMock = vi.fn(async () => json({ code, message: "server text" }, status));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID });

    expect(result).toMatchObject({ ok: false, code: resultCode, error: expect.stringMatching(message) });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // 채색·배경·캐릭터 화면은 까닭의 문장만 들고 다닌다. 그 문장으로도 로그인·설정 단추가 맞게 나와야 한다.
  it.each([
    ["FREE_AI_LOGIN_REQUIRED", "login_required"],
    ["FREE_AI_IMAGE_DAILY_LIMIT", "free_exhausted"],
    ["FREE_AI_IMAGE_POOL_EXHAUSTED", "free_exhausted"],
    ["FREE_AI_IMAGE_REJECTED", "invalid_input"],
    ["FREE_AI_IMAGE_REFERENCE_INVALID", "invalid_input"],
    ["FREE_AI_IMAGE_UNAVAILABLE", "not_configured"],
    ["ANYTHING_ELSE", "http_error"],
  ] as const)("%s의 안내 문장은 두 언어에서 모두 %s로 이어진다", async (code, expected) => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ code, message: "" }, 429)));
    const inferred: string[] = [];
    try {
      for (const lang of ["ko", "en"] as const) {
        useI18n.getState().setLang(lang);
        const result = await generateStudioServerFreeImage({ prompt: "x", operationId: OPERATION_ID });
        inferred.push(result.ok ? "ok" : inferAiRecoveryCode(result.error));
      }
    } finally {
      useI18n.getState().setLang("ko");
    }
    expect(inferred).toEqual([expected, expected]);
  });

  it("한국어 설명은 자동 무료 텍스트 AI로 영어 프롬프트로 바꾼 뒤 그린다", async () => {
    const { fetchMock, captured } = capturingFetch((path) => path === "/api/studio-ai/chat"
      ? json({ content: "\"A rainy neon alley at night, cinematic webtoon background\"", provider: "gemini", model: "gemini-3.8-flash" })
      : json(IMAGE_RESPONSE));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateFreeServerBackgroundImage("비 오는 밤 네온 골목");

    expect(result).toMatchObject({ ok: true, data: { dataUrl: "data:image/jpeg;base64,aW1hZ2UtYnl0ZXM=", width: 1024, height: 1024 } });
    expect(captured.map((request) => request.path)).toEqual(["/api/studio-ai/chat", "/api/studio-ai/images"]);
    expect(captured[0]?.body).toMatchObject({ task: "translation", user: "비 오는 밤 네온 골목" });
    expect(captured[1]?.body).toMatchObject({ prompt: "A rainy neon alley at night, cinematic webtoon background" });
  });

  it("번역을 못 하면 원문 설명으로 그리고, 영어 설명은 번역 없이 바로 보낸다", async () => {
    const first = capturingFetch((path) => path === "/api/studio-ai/chat"
      ? json({ code: "FREE_AI_POOL_EXHAUSTED", message: "x" }, 429)
      : json(IMAGE_RESPONSE));
    vi.stubGlobal("fetch", first.fetchMock);
    await generateFreeServerBackgroundImage("비 오는 골목");
    expect(first.captured.at(-1)).toMatchObject({ path: "/api/studio-ai/images", body: { prompt: "비 오는 골목" } });

    const second = capturingFetch(() => json(IMAGE_RESPONSE));
    vi.stubGlobal("fetch", second.fetchMock);
    await generateFreeServerBackgroundImage("a quiet classroom at noon");
    expect(second.captured).toHaveLength(1);
    expect(second.captured[0]).toMatchObject({ path: "/api/studio-ai/images", body: { prompt: "a quiet classroom at noon" } });
  });

  it("참조와 함께 보내면 본문에 참조를 싣고, PNG 응답도 그림으로 받는다", async () => {
    const { fetchMock, captured } = capturingFetch(() => json({
      ...IMAGE_RESPONSE,
      image: { ...IMAGE_RESPONSE.image, contentType: "image/png" },
      model: "@cf/black-forest-labs/flux-2-klein-4b",
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateStudioServerFreeImage({
      prompt: "image 0 is the hero",
      operationId: OPERATION_ID,
      references: [{ contentType: "image/jpeg", base64: "cmVm" }],
    });

    expect(result).toMatchObject({ ok: true, data: { dataUrl: "data:image/png;base64,aW1hZ2UtYnl0ZXM=" } });
    expect(captured[0]?.body).toMatchObject({ references: [{ contentType: "image/jpeg", base64: "cmVm" }] });
  });

  it("참조 생성은 줄인 참조와 역할 범례를 앞에 둔 영어 프롬프트로 보낸다", async () => {
    vi.spyOn(freeImageReference, "prepareStudioFreeImageReference").mockImplementation(async (dataUrl) =>
      dataUrl.includes("broken") ? null : { contentType: "image/jpeg", base64: "c21hbGw=" });
    const { fetchMock, captured } = capturingFetch((path) => path === "/api/studio-ai/chat"
      ? json({ content: "The hero runs through the rain.", provider: "gemini", model: "gemini-3.8-flash" })
      : json({ ...IMAGE_RESPONSE, model: "@cf/black-forest-labs/flux-2-klein-4b" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateFreeServerReferenceImage("주인공이 빗속을 달린다", [
      { referenceId: "hero", role: "character", dataUrl: "data:image/png;base64,aGVybw==", label: "주인공 \"하나\"" },
      { referenceId: "broken", role: "style", dataUrl: "data:image/png;base64,broken" },
      { referenceId: "style", role: "style", dataUrl: "data:image/png;base64,c3R5bGU=" },
    ], { maxReferences: 4, maxEdge: 512 });

    expect(result).toMatchObject({ ok: true, data: { referenceCount: 2, model: "@cf/black-forest-labs/flux-2-klein-4b" } });
    const imageRequest = captured.find((request) => request.path === "/api/studio-ai/images");
    expect(imageRequest?.body?.references).toEqual([
      { contentType: "image/jpeg", base64: "c21hbGw=" },
      { contentType: "image/jpeg", base64: "c21hbGw=" },
    ]);
    const prompt = String(imageRequest?.body?.prompt);
    expect(prompt.startsWith("Reference images:\nimage 0: character reference")).toBe(true);
    expect(prompt).toContain("(label: \"주인공 '하나'\")");
    expect(prompt).toContain("image 1: style reference");
    expect(prompt).not.toContain("image 2:");
    expect(prompt.endsWith("Scene: The hero runs through the rain.")).toBe(true);
  });

  it("참조를 하나도 준비하지 못하면 참조 없는 무료 생성으로 그린다", async () => {
    vi.spyOn(freeImageReference, "prepareStudioFreeImageReference").mockResolvedValue(null);
    const { fetchMock, captured } = capturingFetch(() => json(IMAGE_RESPONSE));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateFreeServerReferenceImage("a hero in the rain", [
      { referenceId: "hero", role: "character", dataUrl: "data:image/png;base64,aGVybw==" },
    ], { maxReferences: 4, maxEdge: 512 });

    expect(result).toMatchObject({ ok: true, data: { referenceCount: 0 } });
    expect(captured).toHaveLength(1);
    expect(captured[0]?.body).toEqual({ promptVersion: 1, prompt: "a hero in the rain" });
  });

  it("캐릭터 일관성 생성은 기준 이미지를 캐릭터 참조 하나로 보내 같은 캐릭터를 새 상황에 그린다", async () => {
    vi.spyOn(freeImageReference, "prepareStudioFreeImageReference").mockResolvedValue({ contentType: "image/jpeg", base64: "Y2hhcg==" });
    const { fetchMock, captured } = capturingFetch((path) => path === "/api/studio-ai/chat"
      ? json({ content: "Standing on a rainy rooftop at night.", provider: "gemini", model: "gemini-3.8-flash" })
      : json({ ...IMAGE_RESPONSE, model: "@cf/black-forest-labs/flux-2-klein-4b" }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await generateFreeServerCharacterImage("data:image/png;base64,Y2hhcg==", "밤의 빗속 옥상에 서 있다", { maxEdge: 512 });

    expect(result).toMatchObject({ ok: true, data: { width: 1024, height: 1024, model: "@cf/black-forest-labs/flux-2-klein-4b" } });
    const imageRequest = captured.find((request) => request.path === "/api/studio-ai/images");
    expect(imageRequest?.body?.references).toEqual([{ contentType: "image/jpeg", base64: "Y2hhcg==" }]);
    const prompt = String(imageRequest?.body?.prompt);
    expect(prompt.startsWith("Reference images:\nimage 0: character reference")).toBe(true);
    expect(prompt.endsWith("Draw this same character in a new scene: Standing on a rainy rooftop at night.")).toBe(true);
  });

  it("기준 이미지를 읽지 못하면 엉뚱한 캐릭터를 그리지 않고 요청하지 않는다", async () => {
    vi.spyOn(freeImageReference, "prepareStudioFreeImageReference").mockResolvedValue(null);
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(generateFreeServerCharacterImage("https://example.invalid/char.png", "옥상", { maxEdge: 512 }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input", error: "기준 이미지를 읽지 못했어요." });
    await expect(generateFreeServerCharacterImage("data:image/png;base64,Y2hhcg==", "   ", { maxEdge: 512 }))
      .resolves.toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("빈 설명은 요청하지 않는다", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(generateFreeServerBackgroundImage("   ")).resolves.toMatchObject({ ok: false, code: "invalid_input" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("translateFreeImageBatchPrompts는 24개 비라틴 장면을 한 번의 /studio-ai/chat 호출로 번역해 장면당 2슬롯 소모를 막는다", async () => {
    const koreanScenes = Array.from({ length: 24 }, (_, idx) => `${idx + 1}번 컷 비 오는 밤 골목`);
    const { fetchMock, captured } = capturingFetch((path) => path === "/api/studio-ai/chat"
      ? json({
          content: JSON.stringify(koreanScenes.map((_, idx) => `Scene ${idx + 1} rainy night alley`)),
          provider: "gemini",
          model: "gemini-3.8-flash",
        })
      : json(IMAGE_RESPONSE));
    vi.stubGlobal("fetch", fetchMock);

    const translated = await translateFreeImageBatchPrompts([...koreanScenes, koreanScenes[0]!, "already english"]);
    const batchCache = new Map(translated);
    for (const scene of koreanScenes) {
      const generated = await generateFreeServerBackgroundImage(scene, {
        translationCache: batchCache,
        skipTranslation: true,
      });
      expect(generated.ok).toBe(true);
    }

    const chatCalls = captured.filter((entry) => entry.path === "/api/studio-ai/chat");
    const imageCalls = captured.filter((entry) => entry.path === "/api/studio-ai/images");
    expect(chatCalls).toHaveLength(1);
    expect(imageCalls).toHaveLength(24);
    expect(imageCalls[0]?.body).toMatchObject({ prompt: "Scene 1 rainy night alley" });
    expect(imageCalls[23]?.body).toMatchObject({ prompt: "Scene 24 rainy night alley" });
  });
});
