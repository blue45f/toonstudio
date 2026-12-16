// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AdminSupportAiStatus } from "./AdminSupportAiStatus";

import type { SupportAdminAiStatus } from "@toonstudio/contracts/customer-support";
import "../admin-i18n-loader";

const get = vi.hoisted(() => vi.fn<(path: string, options?: unknown) => Promise<unknown>>());
vi.mock("../../../platform/http/web-api", () => ({
  api: { get },
  getApiErrorMessage: async (_cause: unknown, fallback: string) => fallback,
  httpStatus: (cause: unknown) => cause && typeof cause === "object" && "status" in cause ? cause.status : null,
}));
vi.mock("../../../shared/lib/i18n-bilingual-copy", () => {
  const bilingual = (ko: string) => ko;
  return {
    translateCurrentStaticSourceText: (_id: string, _lang: string, text: string) => text,
    formatI18nTemplate: (template: string) => template,
    useBilingual: () => bilingual,
    getCurrentUiLocale: () => "ko-KR",
  };
});

const runningStatus: SupportAdminAiStatus = {
  premium: {
    available: true,
    reason: "configured",
    model: "claude-opus-5-5",
    daily: { requests: 12, requestsLimit: 400, tokens: 3456, tokensLimit: 3000000 },
    monthly: { requests: 120, requestsLimit: 4000, tokens: 34567, tokensLimit: 30000000 },
  },
  freeChat: { activeCloudCount: 2, configuredCloudCount: 2, blockedCloudCount: 0, localFallbackReady: true },
  freeFallbackEnabled: true,
};

beforeEach(() => {
  get.mockReset();
  get.mockResolvedValue(runningStatus);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("AdminSupportAiStatus", () => {
  it("운영 중이면 상태 배지와 오늘·이번 달 사용량을 보여준다", async () => {
    render(<AdminSupportAiStatus />);
    expect(await screen.findByText("AI 상담 운영 중")).toBeTruthy();
    expect(screen.getByText("12 / 400 · 3%")).toBeTruthy();
    expect(screen.getByText("120 / 4,000 · 3%")).toBeTruthy();
    expect(screen.getByText("3,456 / 3,000,000 · 0%")).toBeTruthy();
    expect(screen.getByText("claude-opus-5-5")).toBeTruthy();
    expect(screen.getByText(/활성 공급자 2개/)).toBeTruthy();
    expect(screen.getByText("켜짐")).toBeTruthy();
  });

  it("키가 없으면 꺼짐 상태와 키 충전 안내를 보여준다", async () => {
    get.mockResolvedValue({
      ...runningStatus,
      premium: { ...runningStatus.premium, available: false, reason: "missing_key" },
    });
    render(<AdminSupportAiStatus />);
    expect(await screen.findByText("프리미엄 AI 꺼짐 — 키 없음")).toBeTruthy();
    expect(screen.getByText(/운영 서버의 Anthropic API 키 설정과 크레딧 잔액을 확인/)).toBeTruthy();
    expect(document.body.textContent).not.toContain("STUDIO_AI_ANTHROPIC_API_KEY");
  });

  it("한도에 도달하면 한도 도달 상태와 무료 안내 중임을 보여준다", async () => {
    get.mockResolvedValue({
      ...runningStatus,
      premium: {
        ...runningStatus.premium,
        daily: { requests: 400, requestsLimit: 400, tokens: 3456, tokensLimit: 3000000 },
      },
    });
    render(<AdminSupportAiStatus />);
    expect(await screen.findByText("한도 도달 — 무료 안내로 답변 중")).toBeTruthy();
    expect(screen.getByText("400 / 400 · 100%")).toBeTruthy();
  });

  it("불러오기에 실패하면 오류와 다시 시도를 보여주고 재시도하면 상태를 갱신한다", async () => {
    get.mockRejectedValueOnce(new Error("network down"));
    render(<AdminSupportAiStatus />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("AI 문의 응대 상태를 불러오지 못했습니다.")).toBeTruthy();
    get.mockResolvedValue(runningStatus);
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(await screen.findByText("AI 상담 운영 중")).toBeTruthy();
  });

  it("형태가 다른 응답은 오류 상태로 보여주고 화면을 깨뜨리지 않는다", async () => {
    get.mockResolvedValue({ items: [], total: 0 });
    render(<AdminSupportAiStatus />);
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("AI 문의 응대 상태를 불러오지 못했습니다.")).toBeTruthy();
  });

  it("새로고침 버튼으로 상태를 다시 불러온다", async () => {
    render(<AdminSupportAiStatus />);
    expect(await screen.findByText("AI 상담 운영 중")).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "상태 새로고침" }));
    expect(await screen.findByText("AI 상담 운영 중")).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(2);
  });
});
