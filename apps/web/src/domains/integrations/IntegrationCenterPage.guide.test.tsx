// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { IntegrationCenterPage } from "./IntegrationCenterPage";

const api = vi.hoisted(() => ({ catalog: vi.fn(), runtimeConnectors: vi.fn(), executeRuntime: vi.fn() }));
const clipboard = vi.hoisted(() => vi.fn());

vi.mock("./integration-platform-client", () => ({ integrationPlatformClient: api }));
vi.mock("@/shared/lib/copy-text", () => ({ copyText: clipboard }));
vi.mock("@/platform/api", () => ({ getApiErrorMessage: async () => "연동 목록을 불러오지 못했어요." }));
vi.mock("./IpfsContentAddressPanel", () => ({ IpfsContentAddressPanel: () => null }));

const initialLang = useI18n.getState().lang;

function Route() {
  const location = useLocation();
  return (
    <>
      <IntegrationCenterPage />
      <output data-testid="current-view">{location.search}</output>
    </>
  );
}

function openPage(search = "?view=guide") {
  return render(<MemoryRouter initialEntries={["/settings/integrations" + search]}><Route /></MemoryRouter>);
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  api.catalog.mockResolvedValue({ generatedAt: "2026-12-12", categories: [], providers: [] });
  api.runtimeConnectors.mockResolvedValue({ connectors: [] });
  clipboard.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function chooseScreen(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /(외부 연동|External integrations)$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

describe("작가용 Google 웹 안내", () => {
  it("연동 조회나 로그인 요청 없이 한도와 공식 웹 링크를 제공한다", () => {
    const network = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal("fetch", network);
    const { container } = openPage("?view=guide&q=local-draft");
    expect(screen.getByRole("link", { name: /^Flow 열기/u }).getAttribute("href"))
      .toBe("https://labs.google/fx/tools/flow");
    expect(screen.getByRole("link", { name: /^구독자 사용 내역/u }).getAttribute("href"))
      .toBe("https://one.google.com/ai/activity");
    expect(screen.getByText(/로그인 여부와 잔액을 조회하지 않아요/u)).toBeTruthy();
    expect(screen.getByText(/0크레딧이에요/u)).toBeTruthy();
    fireEvent.click(screen.getByText("요금제별 이미지 한도"));
    const table = screen.getByRole("table", { name: "요금제별 이미지 한도" });
    expect(within(table).getByText("150")).toBeTruthy();
    expect(within(table).getByText("75")).toBeTruthy();
    expect(container.querySelector("input[type=password], iframe")).toBeNull();
    expect(api.catalog).not.toHaveBeenCalled();
    expect(api.runtimeConnectors).not.toHaveBeenCalled();
    expect(api.executeRuntime).not.toHaveBeenCalled();
    expect(clipboard).not.toHaveBeenCalled();
    expect(network.mock.calls.some(([url]) => /google\.com|google\.dev/u.test(String(url)))).toBe(false);
  });

  it("영상과 콘티를 선택하면 모델별 안내가 바뀌고 API 요금은 따로 표시한다", () => {
    const { container } = openPage("?view=guide&q=local-draft");
    fireEvent.click(screen.getByRole("button", { name: /^영상/u }));
    expect(screen.getByRole("button", { name: /^영상/u }).getAttribute("aria-pressed")).toBe("true");
    expect(within(document.getElementById("integration-google-scene") as HTMLElement).getByRole("img").getAttribute("src")).toBe("/brand/ink-tide/chase-small.jpg");
    expect(screen.queryByText("요금제별 이미지 한도")).toBeNull();
    fireEvent.click(screen.getByText("영상 크레딧 지급 기준"));
    expect(screen.getByText(/매일 50크레딧/u)).toBeTruthy();
    expect(screen.getByText("1,000")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /^콘티/u }));
    expect(screen.getByRole("link", { name: /^AI Studio 열기/u }).getAttribute("href"))
      .toBe("https://aistudio.google.com/");
    expect(screen.getByText(/유료 키나 충전/u)).toBeTruthy();
    fireEvent.click(screen.getByText("웹 구독과 API 요금 차이"));
    expect(screen.getByText(/무료 구간이 없어/u)).toBeTruthy();
    fireEvent.click(screen.getByText("API 연결과 사용량"));
    expect(screen.getByRole("link", { name: "API 키 관리" }).getAttribute("href")).toBe("/settings/api-keys");
    const links = [...container.querySelectorAll<HTMLAnchorElement>("a[target=_blank]")];
    expect(links.map((link) => link.href)).toEqual(expect.arrayContaining([
      "https://aistudio.google.com/usage", "https://aistudio.google.com/billing",
      "https://ai.google.dev/gemini-api/docs/google-ai-plans",
    ]));
    for (const link of links) {
      expect(link.rel).toContain("noopener");
      expect(link.rel).toContain("noreferrer");
      expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
      expect(link.href).not.toContain("local-draft");
    }
    expect(api.catalog).not.toHaveBeenCalled();
    expect(api.runtimeConnectors).not.toHaveBeenCalled();
  });

  it("저장한 콘티 주소로 돌아오면 선택과 검색 조건을 복원하고 외부 링크에는 전달하지 않는다", () => {
    openPage("?view=guide&scene=board&q=clouds");
    expect(screen.getByRole("button", { name: /^콘티/u }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: /^AI Studio 열기/u }).getAttribute("href")).toBe("https://aistudio.google.com/");
    fireEvent.click(screen.getByRole("button", { name: /^영상/u }));
    const params = new URLSearchParams(screen.getByTestId("current-view").textContent ?? "");
    expect(params.getAll("scene")).toEqual(["motion"]);
    expect(params.get("q")).toBe("clouds");
    expect(params.get("view")).toBe("guide");
    fireEvent.click(screen.getByRole("button", { name: /^배경/u }));
    expect(screen.getByTestId("current-view").textContent).not.toContain("scene=");
    expect(screen.getByRole("link", { name: /^Flow 열기/u }).getAttribute("href")).toBe("https://labs.google/fx/tools/flow");
    expect(api.catalog).not.toHaveBeenCalled();
  });

  it("알 수 없는 주소는 배경 예시를 열고 데이터 절약 중에는 작은 원화만 쓴다", () => {
    vi.stubGlobal("navigator", { connection: { saveData: true } });
    openPage("?view=guide&scene=unknown");
    expect(screen.getByRole("button", { name: /^배경/u }).getAttribute("aria-pressed")).toBe("true");
    const picture = within(document.getElementById("integration-google-scene") as HTMLElement).getByRole("img");
    expect(picture.getAttribute("src")).toBe("/brand/ink-tide/sunset-small.jpg");
    expect(picture.hasAttribute("srcset")).toBe(false);
    expect(api.executeRuntime).not.toHaveBeenCalled();
  });

  it("선택한 공개 예시만 복사하고 실패하면 수동 복사 방법을 제시한다", async () => {
    clipboard.mockResolvedValueOnce(false);
    openPage("?view=guide&q=local-draft");
    fireEvent.click(screen.getByRole("button", { name: "예시 문구 복사" }));
    expect(await screen.findByText(/복사가 차단됐어요/u)).toBeTruthy();
    expect(clipboard).toHaveBeenCalledWith(expect.stringContaining("방파제"));
    expect(clipboard).not.toHaveBeenCalledWith(expect.stringContaining("local-draft"));
    fireEvent.click(screen.getByRole("button", { name: /^콘티/u }));
    expect(screen.queryByText(/복사가 차단됐어요/u)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "예시 문구 복사" }));
    expect(await screen.findByText("문구 복사됨")).toBeTruthy();
    expect(clipboard).toHaveBeenLastCalledWith(expect.stringContaining("세로 네 컷"));
  });

  it("연동 목록이 실패해도 공식 링크를 유지하고 사용자가 선택한 조회만 재시도한다", async () => {
    api.catalog.mockRejectedValueOnce(new Error("unavailable"));
    openPage();
    fireEvent.click(screen.getByRole("button", { name: "상태 조회" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Flow 열기/u })).toBeTruthy();
    expect(api.runtimeConnectors).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "다시 확인" }));
    await waitFor(() => expect(api.catalog).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    chooseScreen("실행 상태");
    await waitFor(() => expect(api.runtimeConnectors).toHaveBeenCalledTimes(1));
    expect(api.executeRuntime).not.toHaveBeenCalled();
  });

  it("영문 첫 화면에서 안내로 이동해도 검색 조건을 보존한다", async () => {
    useI18n.setState({ lang: "en" });
    openPage("?q=cover&execOnly=1");
    await screen.findByText("No integrations match the filters.");
    fireEvent.click(screen.getByRole("button", { name: "Connection guide" }));
    expect(screen.getByRole("heading", { name: "Check on Google" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /^Open Flow/u })).toBeTruthy();
    expect(screen.getByTestId("current-view").textContent).toContain("view=guide");
    chooseScreen("Find a service");
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Search integrations" }).value).toBe("cover");
    expect(screen.getByTestId("current-view").textContent).toContain("execOnly=1");
  });
});
