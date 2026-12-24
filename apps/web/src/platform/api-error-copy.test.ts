import { afterEach, describe, expect, it } from "vitest";

import { getApiErrorMessage } from "./api";
import { observeApiResponse, toAppApiError } from "./api-error";

import { useI18n } from "@/shared/lib/i18n";
import { resolveApiError } from "@/shared/lib/http-safe";

const HANGUL = /[가-힣]/u;
/** 503 안내는 «지금 안 됨» 뒤에 무엇을 할 수 있는지까지 말한다(#3752). */
const SERVICE_PAUSED_KO = "일부 온라인 기능을 일시적으로 사용할 수 없어요. 잠시 뒤 다시 시도해 주세요. 탐색과 로컬 편집은 계속할 수 있어요.";
const SERVICE_PAUSED_EN = "Some online features are temporarily unavailable. Please try again shortly — browsing and local editing still work.";

function jsonResponse(status: number, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...headers } });
}

async function messageOf(status: number, method: string | undefined, body: Record<string, unknown> = {}, fallback?: string) {
  const error = await observeApiResponse(jsonResponse(status, body), fallback, method ? { method } : undefined);
  return error?.message ?? "";
}

afterEach(() => {
  useI18n.setState({ lang: "ko" });
});

describe("오류 안내 문구 — 쓰기에만 '입력한 내용은 그대로 유지돼요'", () => {
  it("읽기(GET) 실패에는 입력 보존 문장을 붙이지 않는다", async () => {
    useI18n.setState({ lang: "ko" });
    const message = await messageOf(503, "GET");
    expect(message).toBe(SERVICE_PAUSED_KO);
    expect(message).not.toContain("입력한 내용");
  });

  it("쓰기(POST) 실패에는 입력 보존 문장을 붙인다", async () => {
    useI18n.setState({ lang: "ko" });
    expect(await messageOf(503, "POST")).toBe(`${SERVICE_PAUSED_KO} 입력한 내용은 그대로 유지돼요.`);
  });

  it("요청 종류를 모르면(전송 실패) 보존을 약속하지 않는다", () => {
    useI18n.setState({ lang: "ko" });
    const error = toAppApiError(new TypeError("Failed to fetch"), "불러오지 못했어요.");
    expect(error.kind).toBe("unreachable");
    expect(error.message).toBe("서버에 연결할 수 없어요. 같은 화면에서 다시 시도해 주세요.");
  });
});

describe("오류 안내 문구 — 영어 화면에 한글 0", () => {
  it.each([
    [503, "GET", {}],
    [503, "POST", {}],
    [429, "GET", {}],
    [401, "POST", {}],
    [403, "GET", {}],
    [403, "GET", { message: "로그인이 필요해요." }],
    [404, "GET", { message: "작품을 찾을 수 없어요." }],
    [409, "PUT", {}],
    [422, "POST", { message: "제목을 입력해 주세요." }],
    [500, "GET", {}],
  ] as const)("%s %s", async (status, method, body) => {
    useI18n.setState({ lang: "en" });
    const message = await messageOf(status, method, body, "요청을 처리하지 못했어요.");
    expect(message.length).toBeGreaterThan(0);
    expect(message).not.toMatch(HANGUL);
  });

  it("쓰기 실패의 영어 문구도 입력 보존을 알린다", async () => {
    useI18n.setState({ lang: "en" });
    expect(await messageOf(503, "POST")).toBe(`${SERVICE_PAUSED_EN} What you entered is still here.`);
    expect(await messageOf(503, "GET")).toBe(SERVICE_PAUSED_EN);
  });

  it("전송 실패·시간 초과도 영어로 안내한다", () => {
    useI18n.setState({ lang: "en" });
    expect(toAppApiError(new TypeError("Failed to fetch"), "불러오지 못했어요.").message).not.toMatch(HANGUL);
    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    expect(toAppApiError(timeout, "불러오지 못했어요.").message).not.toMatch(HANGUL);
  });
});

describe("서버가 조사를 두 벌로 적어 보낸 문구", () => {
  it.each([
    ["초안 상태는 만료됨(으)로 바꿀 수 없어요.", "초안 상태는 만료됨으로 바꿀 수 없어요."],
    ["확인됨 상태는 확인 대기(으)로 바꿀 수 없어요.", "확인됨 상태는 확인 대기로 바꿀 수 없어요."],
    ["응답 시간(분)은(는) 1~10080 범위여야 해요.", "응답 시간(분)은 1~10080 범위여야 해요."],
    ["baseRevision은(는) 1 이상의 정수여야 해요.", "baseRevision은 1 이상의 정수여야 해요."],
  ])("앞말에 맞는 조사 하나로 보여 준다: %s", async (message, expected) => {
    const failure = await observeApiResponse(jsonResponse(400, { message }), "저장하지 못했어요.");
    expect(failure?.message).toBe(expected);
    expect(await getApiErrorMessage(failure, "저장하지 못했어요.")).toBe(expected);
    expect(resolveApiError({ message }, "저장하지 못했어요.")).toBe(expected);
  });
});

describe("NestJS 기본 상태 문구·기계 토큰 필터링", () => {
  it("400 Bad Request + Zod 문자열 배열에서 한국어 안내를 우선 추출한다", async () => {
    useI18n.setState({ lang: "ko" });
    const message = await messageOf(
      400,
      "POST",
      { statusCode: 400, error: "Bad Request", message: ["제목을 입력해 주세요."] },
      "저장하지 못했어요.",
    );
    expect(message).toBe("제목을 입력해 주세요.");
    expect(resolveApiError(
      { statusCode: 400, error: "Bad Request", message: ["제목을 입력해 주세요."] },
      "저장하지 못했어요.",
    )).toBe("제목을 입력해 주세요.");
  });

  it("403 Forbidden · 404 not_found · CORE_API_UPSTREAM_FAILED · unknown 영문 오류를 한국어 기본 안내로 치환한다", async () => {
    useI18n.setState({ lang: "ko" });
    expect(await messageOf(403, "POST", { statusCode: 403, error: "Forbidden", message: "Forbidden" }))
      .toBe("이 작업을 할 권한이 없어요.");
    expect(await messageOf(404, "GET", { statusCode: 404, error: "Not Found", message: "not_found" }))
      .toBe("요청한 항목을 찾을 수 없어요.");
    expect(await messageOf(502, "GET", { error: "CORE_API_UPSTREAM_FAILED" }))
      .toBe(SERVICE_PAUSED_KO);
    expect(toAppApiError(new Error("CORE_API_UPSTREAM_FAILED"), "불러오지 못했어요.").message)
      .toBe("불러오지 못했어요.");
    expect(toAppApiError(new Error("Unexpected token '<'"), "불러오지 못했어요.").message)
      .toBe("불러오지 못했어요.");
  });
});
