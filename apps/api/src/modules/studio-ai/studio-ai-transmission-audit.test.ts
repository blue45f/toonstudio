import { afterEach, describe, expect, it, vi } from "vitest";

import { beginStudioAiOpenRouterAudit } from "./studio-ai-transmission-audit";

const input = {
  privacy: { confirmed: true, policyVersion: "2027-01-10", region: "europe" as const, allowedProviders: ["testprovider"] },
  consent: { dataClass: "private" as const, openRouterPolicyVersion: "2027-01-10" },
  model: "openrouter/free", channel: "chat" as const,
};

describe("OpenRouter content-free transmission metadata", () => {
  afterEach(() => vi.restoreAllMocks());

  it("정책·지역·응답 모델은 남기고 원고·응답 본문·사용자 ID는 기록하지 않는다", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const audit = beginStudioAiOpenRouterAudit(input);
    audit?.response({ provider: "TestProvider", model: "vendor/actual-model", choices: [{ message: { content: "미공개 결말" } }], user: "author@example.com" }, 200);
    expect(info).toHaveBeenCalledTimes(2);
    expect(info.mock.calls[1][1]).toMatchObject({ phase: "response", policyVersion: "2027-01-10", region: "europe", dataClass: "private", reportedProvider: "TestProvider", reportedModel: "vendor/actual-model", providerCheck: "exact_allowlist_match" });
    const logs = JSON.stringify(info.mock.calls);
    expect(logs).not.toContain("미공개 결말");
    expect(logs).not.toContain("author@example.com");
  });

  it("표시명을 slug와 같다고 단정하지 않고 확인 필요 경고를 남긴다", () => {
    vi.spyOn(console, "info").mockImplementation(() => undefined);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    beginStudioAiOpenRouterAudit(input)?.response({ provider: "Different Display Name", model: "vendor/model" }, 200);
    expect(warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ providerCheck: "unverified_label" }));
  });

  it("오류 본문·개인정보·개행을 메타데이터에 숨겨도 로그에서 버린다", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    const audit = beginStudioAiOpenRouterAudit(input);
    audit?.response({ provider: "author@example.com", model: "private\nmanuscript", error: { message: "원문 전체" } }, 400);
    audit?.transportError();
    expect(info).toHaveBeenCalledTimes(2);
    expect(info.mock.calls[1][1]).toMatchObject({ reportedProvider: null, reportedModel: null, providerCheck: "not_reported" });
    expect(JSON.stringify(info.mock.calls)).not.toContain("원문 전체");
  });
});
