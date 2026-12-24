import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type {
  LayeredStageCharacterSheetRequest,
  RegionGenerationRequest,
} from "@toonstudio/contracts/layered-stage-pipeline";
import {
  TOONSPECTRUM_CSRF_HEADER,
  TOONSPECTRUM_CSRF_HEADER_VALUE,
} from "@toonstudio/contracts/security/csrf";

import { guardGenerativeAiRequests } from "@/shared/ai/generative-ai-request-guard";
import { generativeAiOffMessage, isGenerativeAiOffError, setGenerativeAiOn } from "@/shared/ai/generative-ai-switch";

import {
  LAYERED_TEST_STATUS,
  layeredTestResult,
} from "../../../../../../tests/fixtures/layered-stage";

import {
  createLayeredStageApiClient,
  LayeredStageApiError,
} from "./layered-stage-api";

const session = vi.hoisted(() => ({ token: "signed-session-test" }));
vi.mock("@/shared/lib/store", () => ({
  useApp: { getState: () => ({ sessionToken: session.token }) },
}));

const region: RegionGenerationRequest = {
  requestId: "request-region",
  projectId: "project-test",
  targetStages: ["lineart"],
  regionMask: { kind: "rect", x: 0, y: 0, width: 2, height: 2 },
  characterId: null,
  sceneInstruction: "창가의 인물을 선화로 그려 주세요.",
  backgroundReferenceRef: null,
};
const character: LayeredStageCharacterSheetRequest = {
  requestId: "request-character",
  characterName: "주인공",
  conversationBrief: "푸른 재킷을 입은 인물의 세 구도",
  mode: "initial",
};

beforeEach(() => {
  session.token = "signed-session-test";
});

describe("레이어 생성 API의 세션·CSRF·요청 계약", () => {
  it("현재 서명 세션과 쿠키를 전달하고 읽기 요청에는 생성 헤더를 붙이지 않는다", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(LAYERED_TEST_STATUS));
    const client = createLayeredStageApiClient(fetchImpl);
    const controller = new AbortController();
    session.token = "  signed-session-current  ";
    await expect(client.status(controller.signal)).resolves.toEqual(
      LAYERED_TEST_STATUS,
    );
    const call = fetchImpl.mock.calls[0];
    if (!call) throw new Error("상태 요청이 호출되지 않았어요.");
    expect(call[0]).toBe("/api/studio-ai/layered-stage/status");
    expect(call[1]?.credentials).toBe("include");
    expect(call[1]?.signal).toBe(controller.signal);
    const headers = new Headers(call[1]?.headers);
    expect(headers.get("x-user-id")).toBe("signed-session-current");
    expect(headers.has("Idempotency-Key")).toBe(false);
    expect(headers.has(TOONSPECTRUM_CSRF_HEADER)).toBe(false);
  });

  it.each(["region", "character"] as const)(
    "%s 생성은 CSRF와 동일한 requestId 멱등 키를 보낸다",
    async (kind) => {
      const body = kind === "region" ? region : character;
      const response = layeredTestResult(body.requestId);
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json(response));
      const client = createLayeredStageApiClient(fetchImpl);
      const controller = new AbortController();
      const actual =
        kind === "region"
          ? await client.region(region, controller.signal)
          : await client.character(character, controller.signal);
      expect(actual).toEqual(response);
      const call = fetchImpl.mock.calls[0];
      if (!call) throw new Error("생성 요청이 호출되지 않았어요.");
      expect(call[0]).toBe(
        `/api/studio-ai/layered-stage/${kind === "region" ? "region-generate" : "character-sheet"}`,
      );
      expect(call[1]).toMatchObject({
        method: "POST",
        credentials: "include",
        signal: controller.signal,
      });
      const headers = new Headers(call[1]?.headers);
      expect(headers.get("Content-Type")).toBe("application/json");
      expect(headers.get("Idempotency-Key")).toBe(body.requestId);
      expect(headers.get(TOONSPECTRUM_CSRF_HEADER)).toBe(
        TOONSPECTRUM_CSRF_HEADER_VALUE,
      );
      expect(headers.get("x-user-id")).toBe("signed-session-test");
      expect(call[1]?.body).toBe(JSON.stringify(body));
    },
  );

  it("빈 세션을 사용자 ID로 보내지 않고 주체·요금 필드 위조를 전송 전에 거절한다", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(LAYERED_TEST_STATUS));
    const client = createLayeredStageApiClient(fetchImpl);
    session.token = "  ";
    await client.status();
    expect(
      new Headers(fetchImpl.mock.calls[0]?.[1]?.headers).has("x-user-id"),
    ).toBe(false);
    const forged = {
      ...region,
      actorId: "another-account",
      planId: "studio-max",
      chargedCredits: 0,
    };
    expect(() => client.region(forged)).toThrow();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("영수증 키를 URL 경로로 인코딩하여 조회하고 새 생성 POST를 보내지 않는다", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(layeredTestResult(region.requestId)));
    await createLayeredStageApiClient(fetchImpl).job("job/with?path#fragment");
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(
      "/api/studio-ai/layered-stage/jobs/job%2Fwith%3Fpath%23fragment",
    );
    expect(fetchImpl.mock.calls[0]?.[1]?.method).toBeUndefined();
  });
});

describe("레이어 생성 API의 실패 응답 경계", () => {
  it.each([401, 429, 503])(
    "HTTP %s 오류의 상태와 검증된 설명을 보존한다",
    async (status) => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(
          Response.json(
            {
              message: ["요청을 처리하지 못했어요.", 42, "다시 확인해 주세요."],
            },
            { status },
          ),
        );
      await expect(
        createLayeredStageApiClient(fetchImpl).region(region),
      ).rejects.toMatchObject({
        name: "LayeredStageApiError",
        status,
        message: "요청을 처리하지 못했어요. 다시 확인해 주세요.",
      });
    },
  );

  it("네트워크 실패는 복구 가능한 전송 오류로 바꾸되 AbortError는 그대로 유지한다", async () => {
    const abort = new DOMException("cancelled", "AbortError");
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockRejectedValueOnce(abort);
    const client = createLayeredStageApiClient(fetchImpl);
    await expect(client.region(region)).rejects.toMatchObject({
      name: "LayeredStageApiError",
      status: null,
    });
    await expect(client.region(region)).rejects.toBe(abort);
  });

  it("JSON이 아닌 성공 응답을 이미지 결과로 사용하지 않는다", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("<html>proxy</html>", { status: 200 }));
    await expect(
      createLayeredStageApiClient(fetchImpl).region(region),
    ).rejects.toBeInstanceOf(LayeredStageApiError);
  });

  it.each(["schema", "settlement", "rights"] as const)(
    "%s 계약이 어긋난 성공 응답도 적용 전에 거절한다",
    async (kind) => {
      const valid = layeredTestResult(region.requestId);
      const body =
        kind === "schema"
          ? { ok: true }
          : kind === "settlement"
            ? {
                ...valid,
                settlement: { ...valid.settlement, deliveredSheets: 2 },
              }
            : {
                ...valid,
                commercialRights: {
                  ...valid.commercialRights,
                  commercialUseAllowed: true,
                },
              };
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json(body));
      await expect(
        createLayeredStageApiClient(fetchImpl).region(region),
      ).rejects.toMatchObject({
        name: "LayeredStageApiError",
        status: 200,
        message: expect.stringContaining("결과를 적용하지 않았어요"),
      });
    },
  );
});


it("응답 헤더 뒤 본문을 읽다가 취소해도 AbortError를 그대로 보존한다", async () => {
  const aborted = new DOMException("본문 읽기 취소", "AbortError");
  const response = Response.json(LAYERED_TEST_STATUS);
  vi.spyOn(response, "json").mockRejectedValue(aborted);
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(response);
  await expect(createLayeredStageApiClient(fetchImpl).status()).rejects.toBe(aborted);
});

describe("생성형 AI를 꺼 두었을 때의 레이어 생성 API", () => {
  afterEach(() => { setGenerativeAiOn(true); vi.unstubAllGlobals(); });

  it("보내지 않고, 부른 쪽이 «꺼 두어서»인 것을 알아볼 수 있는 오류를 준다", async () => {
    const network = vi.fn<typeof fetch>();
    vi.stubGlobal("location", new URL("https://www.toonstudio.cloud/studio")); vi.stubGlobal("fetch", guardGenerativeAiRequests(network));
    setGenerativeAiOn(false);
    const error = await createLayeredStageApiClient().character(character).catch((cause: unknown) => cause);
    expect(isGenerativeAiOffError(error)).toBe(true); expect(error).toMatchObject({ message: generativeAiOffMessage(), status: 403 });
    expect(network).not.toHaveBeenCalled();
  });
});
