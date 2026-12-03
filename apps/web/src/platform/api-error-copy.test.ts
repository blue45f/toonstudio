import { afterEach, describe, expect, it } from "vitest";

import { observeApiResponse, toAppApiError } from "./api-error";

import { useI18n } from "@/shared/lib/i18n";

const HANGUL = /[가-힣]/u;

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
    expect(message).toBe("일부 온라인 기능을 일시적으로 사용할 수 없어요.");
    expect(message).not.toContain("입력한 내용");
  });

  it("쓰기(POST) 실패에는 입력 보존 문장을 붙인다", async () => {
    useI18n.setState({ lang: "ko" });
    expect(await messageOf(503, "POST")).toBe("일부 온라인 기능을 일시적으로 사용할 수 없어요. 입력한 내용은 그대로 유지돼요.");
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
    expect(await messageOf(503, "POST")).toBe("Some online features are temporarily unavailable. What you entered is still here.");
    expect(await messageOf(503, "GET")).toBe("Some online features are temporarily unavailable.");
  });

  it("전송 실패·시간 초과도 영어로 안내한다", () => {
    useI18n.setState({ lang: "en" });
    expect(toAppApiError(new TypeError("Failed to fetch"), "불러오지 못했어요.").message).not.toMatch(HANGUL);
    const timeout = Object.assign(new Error("timeout"), { name: "TimeoutError" });
    expect(toAppApiError(timeout, "불러오지 못했어요.").message).not.toMatch(HANGUL);
  });
});
