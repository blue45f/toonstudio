// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CreatorMarketplaceAiFilters, CreatorMarketplaceAiRecommendationResponse } from "@toonstudio/contracts/creator-marketplace-ai-recommendation";
import { subscribeAuthModalRequests } from "@/domains/auth/public/session/auth-modal-intent";
import { MarketAiRecommendations } from "./MarketAiRecommendations";

const mocks = vi.hoisted(() => ({
  request: vi.fn(), user: "creator" as string | null, revision: 1, listeners: new Set<() => void>(),
}));
vi.mock("../remotes/market-ai-recommendation-client", () => ({ requestMarketAiRecommendations: mocks.request }));
vi.mock("@/domains/auth/public/session/auth-session-state", () => ({
  getAuthUserId: () => mocks.user, getAuthSessionRevision: () => mocks.revision, listeners: mocks.listeners,
}));

const result: CreatorMarketplaceAiRecommendationResponse = {
  source: "ai", candidateCount: 12, provider: "groq", model: "test-model",
  items: [{ id: "11111111-1111-4111-8111-111111111111", name: "학교 배경", kind: "asset", reason: "따뜻한 학교 장면에 어울려요." }],
};
const filters: CreatorMarketplaceAiFilters = { search: "학교", tag: "배경", containsAi: false };
const input = () => screen.getByRole("textbox", { name: "이번 추천에 보낼 제작 설명" });
const classification = () => screen.getByRole("combobox", { name: "전송할 설명의 공개 범위" });
const consent = () => screen.getByRole("checkbox");
const submit = () => screen.getByRole("button", { name: "ToonStudio AI로 추천받기" });

function view(nextFilters = filters, disabled = false) {
  return <MemoryRouter><MarketAiRecommendations filters={nextFilters} disabled={disabled} /></MemoryRouter>;
}
function open() {
  const summary = screen.getByText("공개 후보에서 AI 추천받기");
  const details = summary.closest("details");
  if (details) details.open = true;
}
function review() {
  fireEvent.change(input(), { target: { value: "따뜻한 학교 웹툰 배경" } });
  fireEvent.change(classification(), { target: { value: "private" } });
  fireEvent.click(consent());
}

beforeEach(() => {
  mocks.request.mockReset().mockResolvedValue(result);
  mocks.user = "creator"; mocks.revision = 1; mocks.listeners.clear();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("unexpected network"))));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("사용자 명시적 요청만 전송하는 마켓 AI 패널", () => {
  it("열기·입력·분류·동의만으로 전송하지 않고 요청 버튼에서 한 번만 보낸다", async () => {
    render(view()); open();
    expect(submit()).toHaveProperty("disabled", true);
    fireEvent.change(input(), { target: { value: "따뜻한 학교 웹툰 배경" } });
    expect(submit()).toHaveProperty("disabled", true);
    fireEvent.change(classification(), { target: { value: "private" } });
    expect(submit()).toHaveProperty("disabled", true);
    fireEvent.click(consent());
    expect(mocks.request).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    fireEvent.click(submit());
    await screen.findByRole("region", { name: "AI 추천 결과" });
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(mocks.request.mock.calls[0]?.[0]).toEqual({ brief: "따뜻한 학교 웹툰 배경", filters,
      dataClass: "private", transmissionConfirmed: true,
    });
    expect(mocks.request.mock.calls[0]?.[1]).toMatch(/^[a-f0-9-]{36}$/u);
    expect(screen.getByRole("link", { name: "학교 배경" }).getAttribute("href")).toBe(`/market/resource/${result.items[0]?.id}`);
    expect(screen.getByText("공개 후보 12개 중 1개를 추천했어요.")).toBeTruthy();
  });

  it("설명·데이터 분류·공개 필터가 바뀌면 기존 동의와 결과를 재사용하지 않는다", async () => {
    const mounted = render(view()); open(); review();
    fireEvent.click(submit());
    await screen.findByRole("region", { name: "AI 추천 결과" });
    fireEvent.change(input(), { target: { value: "새로운 창작 구상" } });
    expect(consent()).toHaveProperty("checked", false);
    expect(submit()).toHaveProperty("disabled", true);
    expect(screen.queryByRole("region", { name: "AI 추천 결과" })).toBeNull();
    fireEvent.click(consent());
    fireEvent.change(classification(), { target: { value: "public" } });
    expect(consent()).toHaveProperty("checked", false);
    fireEvent.click(consent());
    mounted.rerender(view({ ...filters, license: "cc0-1.0" }));
    expect(consent()).toHaveProperty("checked", false);
    expect(mocks.request).toHaveBeenCalledOnce();
  });

  it.each(["brief", "classification", "filters", "disabled"])("%s 변경을 되돌려도 동의와 이전 결과가 복원되지 않는다", async (change) => {
    const mounted = render(view()); open(); review();
    fireEvent.click(submit());
    await screen.findByRole("region", { name: "AI 추천 결과" });
    if (change === "brief") {
      fireEvent.change(input(), { target: { value: "새 장면" } });
      fireEvent.change(input(), { target: { value: "따뜻한 학교 웹툰 배경" } });
    } else if (change === "classification") {
      fireEvent.change(classification(), { target: { value: "public" } });
      fireEvent.change(classification(), { target: { value: "private" } });
    } else {
      mounted.rerender(change === "filters" ? view({ ...filters, kind: "brush" }) : view(filters, true));
      mounted.rerender(view());
    }
    expect(consent()).toHaveProperty("checked", false);
    expect(submit()).toHaveProperty("disabled", true);
    fireEvent.click(consent());
    expect(submit()).toHaveProperty("disabled", false);
    expect(screen.queryByRole("region", { name: "AI 추천 결과" })).toBeNull();
    expect(mocks.request).toHaveBeenCalledOnce();
  });

  it("동의 철회 후 다시 동의하면 취소된 요청을 되살리지 않고 재시도 한 건만 보낸다", async () => {
    let finishFirst: ((value: CreatorMarketplaceAiRecommendationResponse) => void) | undefined;
    let finishRetry: ((value: CreatorMarketplaceAiRecommendationResponse) => void) | undefined;
    mocks.request
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
      .mockImplementationOnce(() => new Promise((resolve) => { finishRetry = resolve; }));
    render(view()); open(); review();
    fireEvent.click(submit());
    const firstSignal: AbortSignal = mocks.request.mock.calls[0]?.[2];
    fireEvent.click(consent());
    expect(firstSignal.aborted).toBe(true);
    fireEvent.click(consent());
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: "요청 취소" })).toBeNull();
    const retry = submit();
    expect(retry).toHaveProperty("disabled", false);
    act(() => { retry.click(); retry.click(); });
    expect(mocks.request).toHaveBeenCalledTimes(2);
    expect(mocks.request.mock.calls[0]?.[1]).not.toBe(mocks.request.mock.calls[1]?.[1]);
    const retrySignal: AbortSignal = mocks.request.mock.calls[1]?.[2];
    await act(async () => { finishFirst?.(result); await Promise.resolve(); });
    expect(retrySignal.aborted).toBe(false);
    expect(screen.queryByRole("region", { name: "AI 추천 결과" })).toBeNull();
    expect(screen.getByRole("button", { name: "추천을 요청하고 있어요" })).toHaveProperty("disabled", true);
    await act(async () => { finishRetry?.(result); await Promise.resolve(); });
    expect(screen.getByRole("region", { name: "AI 추천 결과" })).toBeTruthy();
    expect(mocks.request).toHaveBeenCalledTimes(2);
  });

  it("500자 상한을 알리고 개인 원고를 자동으로 읽거나 전송하지 않는다", () => {
    const getItem = vi.spyOn(Storage.prototype, "getItem");
    render(view()); open();
    expect(input().getAttribute("maxlength")).toBe("500");
    expect(screen.getByText(/저장 원고나 보관함을 읽지 않아요/u)).toBeTruthy();
    expect(getItem).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it.each(["guest", "local-filter"])("%s 상태는 설명과 동의가 있어도 요청하지 않는다", (mode) => {
    if (mode === "guest") mocks.user = null;
    render(view(filters, mode === "local-filter")); open(); review();
    expect(submit()).toHaveProperty("disabled", true);
    fireEvent.click(submit());
    expect(mocks.request).not.toHaveBeenCalled();
  });

  it("불명확한 실패 후 일반 검색 안내를 보존하고 사용자가 누를 때만 새 요청을 보낸다", async () => {
    mocks.request.mockRejectedValueOnce(new Error("opaque provider error"));
    render(view()); open(); review();
    fireEvent.click(submit());
    expect((await screen.findByRole("alert")).textContent).toContain("일반 검색 결과를 계속 이용");
    expect(mocks.request).toHaveBeenCalledOnce();
    expect(screen.queryByText("opaque provider error")).toBeNull();
    fireEvent.click(submit());
    await screen.findByRole("region", { name: "AI 추천 결과" });
    expect(mocks.request).toHaveBeenCalledTimes(2);
    expect(mocks.request.mock.calls[0]?.[1]).not.toBe(mocks.request.mock.calls[1]?.[1]);
  });

  it.each(["cancel", "brief", "filters", "account", "unmount"])("%s 변경 후 늦은 응답을 버리고 기존 요청을 취소한다", async (change) => {
    let finish: ((value: CreatorMarketplaceAiRecommendationResponse) => void) | undefined;
    mocks.request.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const mounted = render(view()); open(); review();
    fireEvent.click(submit());
    await waitFor(() => expect(mocks.request).toHaveBeenCalledOnce());
    const signal: AbortSignal = mocks.request.mock.calls[0]?.[2];
    if (change === "cancel") fireEvent.click(screen.getByRole("button", { name: "요청 취소" }));
    if (change === "brief") fireEvent.change(input(), { target: { value: "다른 장면" } });
    if (change === "filters") mounted.rerender(view({ kind: "brush" }));
    if (change === "account") act(() => {
      mocks.user = "other"; mocks.revision += 1;
      for (const notify of mocks.listeners) notify();
    });
    if (change === "unmount") mounted.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => { finish?.(result); await Promise.resolve(); });
    expect(screen.queryByRole("link", { name: "학교 배경" })).toBeNull();
    expect(mocks.request).toHaveBeenCalledOnce();
    if (change === "account") { open(); expect(input()).toHaveProperty("value", ""); expect(consent()).toHaveProperty("checked", false); }
  });

  it("로그아웃 게스트에게 44px 로그인 버튼과 AI 설정 44px 링크를 제공한다", () => {
    mocks.user = null;
    const onAuthRequest = vi.fn();
    const stop = subscribeAuthModalRequests(onAuthRequest);
    try {
      render(view()); open();
      const loginBtn = screen.getByRole("button", { name: "로그인하고 이용하기" });
      expect(loginBtn.className).toContain("min-h-11");
      fireEvent.click(loginBtn);
      expect(onAuthRequest).toHaveBeenCalledWith({
        reason: "protected-action",
        source: "market-ai-recommendations",
        mode: "login",
      });
      const settingsLink = screen.getByRole("link", { name: "AI 설정 확인" });
      expect(settingsLink.className).toContain("min-h-11");
    } finally {
      stop();
    }
  });

  it.each([
    ["MARKET_AI_NO_CANDIDATES", /공개 후보가 없어/u],
    ["MARKET_AI_LIMIT", /요청 한도에 잠시 도달/u],
    ["MARKET_AI_CATALOG_CHANGED", /공개 소재 목록이 바뀌었어요/u],
    ["MARKET_AI_TIMEOUT", /응답 시간이 초과됐어요/u],
  ] as const)("오류 코드 %s에 맞는 자연스러운 한국어 안내를 표시한다", async (code, expected) => {
    mocks.request.mockRejectedValueOnce(Object.assign(new Error("raw"), { code }));
    render(view()); open(); review();
    fireEvent.click(submit());
    const alert = await screen.findByRole("alert");
    expect(alert.getAttribute("data-ai-error-code")).toBe(code);
    expect(alert.textContent).toMatch(expected);
  });

  it("다중 종류 분류가 활성화되면 공개 범위 안내를 띄우고 요청을 차단한다", () => {
    render(
      <MemoryRouter>
        <MarketAiRecommendations
          filters={{ search: "학교" }}
          familyScope={{ label: "3D", kindLabels: ["3D 소재", "3D 프리셋"] }}
        />
      </MemoryRouter>,
    );
    open(); review();
    expect(submit()).toHaveProperty("disabled", true);
    expect(screen.getByText(/“3D” 분류\(3D 소재 · 3D 프리셋\)는 여러 종류를 함께 보여줘요/u)).toBeTruthy();
  });
});
