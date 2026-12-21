// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { getUserAiSnapshot, lockUserAi } from "@/shared/ai/user-ai-store";

import { getStudioServerAiStatus } from "../workspace/server-ai-client";

import { PersonalInferencePage } from "./PersonalInferencePage";
import { detectByokFromConfiguration } from "./personal-inference-byok";

import type { PropsWithChildren } from "react";

const mocks = vi.hoisted(() => ({
  configured: false,
  capabilities: vi.fn(),
  jobs: vi.fn(),
}));

vi.mock("@/shared/ai/unified-ai-settings", () => ({
  useUnifiedAiAuxSettings: () => ({
    revision: 0,
    settings: mocks.configured
      ? { creatorRuntimeBaseUrl: "https://runtime.example.test", creatorRuntimeToken: "x".repeat(32) }
      : { creatorRuntimeBaseUrl: "", creatorRuntimeToken: "" },
  }),
}));

vi.mock("@/shared/components/section", () => ({
  Container: ({ children }: PropsWithChildren) => <div>{children}</div>,
}));

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
}));

vi.mock("../workspace/server-ai-client", () => ({
  getStudioServerAiStatus: vi.fn().mockRejectedValue(new Error("offline")),
  completeStudioServerText: vi.fn(),
  studioServerAiProviderLabel: (provider: string) => provider,
  studioTextKeyOrder: () => "none",
}));

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({ data: null }),
}));

vi.mock("./personal-inference-client", () => ({
  personalInferenceCapabilities: mocks.capabilities,
  listPersonalInferenceJobs: mocks.jobs,
  cancelPersonalInferenceJob: vi.fn(),
  downloadPersonalInferenceArtifact: vi.fn(),
  submitPersonalInferenceJob: vi.fn(),
  uploadPersonalInferenceAsset: vi.fn(),
}));

function renderPage(entry = "/studio/ai-lab") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <PersonalInferencePage />
    </MemoryRouter>,
  );
}

function runtimeDisclosure(): HTMLDetailsElement {
  const element = document.querySelector("details[data-ai-runtime-disclosure]");
  if (!(element instanceof HTMLDetailsElement)) throw new Error("내 AI 런타임 접이식이 없습니다");
  return element;
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.removeItem("toonstudio:ai-lab:simple-preferences:v1");
  lockUserAi(false);
  vi.mocked(getStudioServerAiStatus).mockRejectedValue(new Error("offline"));
  // 해시로 들어오면 알려진 구역으로 스크롤하는데, jsdom에는 scrollIntoView가 없다.
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, writable: true, value: vi.fn() });
  mocks.configured = false;
  mocks.capabilities.mockResolvedValue({ enabled: true, engines: {} });
  mocks.jobs.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  localStorage.removeItem("toonstudio:ai-lab:simple-preferences:v1");
  lockUserAi(false);
});

describe("PersonalInferencePage AI hub", () => {
  it("starts with Luna's suggestions and compares every AI entry before the runtime", () => {
    renderPage();

    expect(screen.getByRole("heading", { level: 1, name: "AI와 함께, 아이디어를 장면으로" })).toBeTruthy();
    const nav = screen.getByRole("navigation", { name: "AI 도구 이동" });
    expect(within(nav).getByRole("link", { name: /AI 크리에이티브 디렉터/u }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: /생성 실험실/u }).getAttribute("href")).toBe("/studio/generate");
    expect(screen.getByRole("list", { name: "제안 목록" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "AI로 할 수 있는 일 · 사용 조건" })).toBeTruthy();
    expect(screen.getByText("AI 창작 허브")).toBeTruthy();
    const creation = screen.getByRole("region", { name: "집필에서 코믹 제작까지" });
    expect(within(creation).getByRole("link", { name: /집필 도구 75개 열기/u }).getAttribute("href")).toBe("/studio/story-tools");
    expect(within(creation).getByRole("link", { name: /코믹 제작 시작/u }).getAttribute("href")).toBe("/studio/compose/new");
    expect(screen.getByText("단계별 AI 보조 도구")).toBeTruthy();
    expect(screen.getByText("지원 범위와 조건")).toBeTruthy();
    expect(screen.queryByText("AI Creative Hub")).toBeNull();
    expect(screen.queryByText("SMART AI ASSIST BY STAGE")).toBeNull();
    expect(screen.queryByText("What AI can do")).toBeNull();
    const step6Ctas = screen.getAllByRole("link", { name: /연재 관리 열기/u });
    expect(step6Ctas.length).toBeGreaterThanOrEqual(1);
    for (const cta of step6Ctas) expect(cta.getAttribute("href")).toBe("/production");
    expect(document.querySelector('a[href="/studio/ops"]')).toBeNull();
    // 고급 기능인 내 AI 런타임은 접어 두되, 기능과 주소(#ai-runtime)는 그대로 있다.
    const disclosure = runtimeDisclosure();
    expect(disclosure.open).toBe(false);
    expect(within(disclosure).getByText("내 AI 런타임 · 고급")).toBeTruthy();
    expect(within(disclosure).getByRole("heading", { name: "내 AI 런타임으로 영상·3D 변환", hidden: true })).toBeTruthy();
    expect(document.getElementById("ai-runtime")).toBeTruthy();
  });

  it("opens the advanced runtime when the visitor comes for it or already connected one", () => {
    renderPage("/studio/ai-lab#ai-runtime");
    expect(runtimeDisclosure().open).toBe(true);
    cleanup();

    renderPage("/studio/ai-lab#ai-generation-settings");
    expect(runtimeDisclosure().open).toBe(true);
    cleanup();

    renderPage("/studio/ai-lab#ai-tools");
    expect(runtimeDisclosure().open).toBe(false);
    cleanup();

    mocks.configured = true;
    renderPage();
    expect(runtimeDisclosure().open).toBe(true);
  });
});

describe("PersonalInferencePage empty workflow", () => {
  it("turns an unconfigured runtime into a direct setup and diagnostics path", () => {
    renderPage();

    expect(screen.getByRole("heading", { name: "런타임을 연결하면 작업 기록이 여기에 모여요", hidden: true })).toBeTruthy();
    expect(screen.getAllByRole("link", { name: /클라우드 런타임 연결|클라우드 런타임 설정/, hidden: true })
      .some((link) => link.getAttribute("href") === "/settings/ai")).toBe(true);
    expect(screen.getByRole("link", { name: "연결 문제 진단", hidden: true }).getAttribute("href")).toBe("/help");
    expect(screen.queryByText("아직 작업이 없습니다.")).toBeNull();
    expect(mocks.capabilities).not.toHaveBeenCalled();
    expect(mocks.jobs).not.toHaveBeenCalled();
  });

  it("guides an idle configured runtime back to the generation form", async () => {
    mocks.configured = true;

    renderPage();

    expect(await screen.findByRole("heading", { name: "첫 변환 작업을 시작하세요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "생성 설정으로 이동" }).getAttribute("href")).toBe(
      "/studio/ai-lab#ai-generation-settings",
    );
    expect(document.getElementById("ai-generation-settings")).toBeTruthy();
    expect(mocks.capabilities).toHaveBeenCalledOnce();
    expect(mocks.jobs).toHaveBeenCalledOnce();
  });
});

describe("PersonalInferencePage simple AI setup persistence & live status", () => {
  it("displays real server Claude status, saves user API key to store, and persists preferences across toggles", async () => {
    vi.mocked(getStudioServerAiStatus).mockResolvedValue({
      configured: true,
      provider: "anthropic",
      model: "claude-opus-5-5",
      providers: [],
      selection: { default: "auto", order: ["anthropic"], fallback: false },
      capabilities: ["dialogue"],
      requiresAuth: true,
      premium: { configured: true, automatic: true, model: "claude-sonnet-5-5" },
      quota: { enforced: true, timezone: "UTC", failureMode: "closed", dailyRequestLimit: 30, dailyTokenLimit: 120_000 },
    } as never);

    renderPage();
    const disclosure = document.querySelector<HTMLDetailsElement>('details[data-testid="studio-simple-ai-setup-disclosure"]');
    if (!disclosure) throw new Error("간단 AI 설정 접이식이 없습니다");
    const summary = disclosure.querySelector("summary");
    if (!summary) throw new Error("간단 AI 설정 요약이 없습니다");

    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));

    await waitFor(() => {
      expect(screen.getByTestId("ai-lab-server-status").textContent).toContain("서버 Claude 연결됨 (claude-sonnet-5-5)");
    });
    expect(screen.getByTestId("ai-lab-user-key-status").textContent).toContain("내 연결 키 없음");

    // BYOK 연결 배너를 열어 OpenRouter 개인 키 저장
    fireEvent.click(screen.getByTestId("ai-open-byok-banner-btn"));
    fireEvent.click(screen.getByTestId("ai-byok-provider-openrouter"));
    const sampleUserKey = ["or", "user", "persisted", "key", "2026"].join("-");
    fireEvent.change(screen.getByTestId("ai-byok-key-input"), { target: { value: sampleUserKey } });
    fireEvent.click(screen.getByTestId("ai-byok-submit-btn"));

    await waitFor(() => {
      expect(getUserAiSnapshot().configuration.connections).toHaveLength(1);
    });
    expect(getUserAiSnapshot().configuration.connections[0]).toMatchObject({
      label: "OpenRouter",
      apiKey: sampleUserKey,
    });
    expect(screen.getByTestId("ai-lab-user-key-status").textContent).toContain("내 키 연결됨 (OpenRouter");
    expect(screen.getByTestId("ai-byok-success-notice").textContent).toContain("OpenRouter 연결을 마쳤어요");
    expect(screen.getByTestId("ai-simple-status-badge").textContent).toContain("최상 품질 무료 AI 사용 가능");

    // 오프라인 모드 선택이 localStorage에 저장되는지 확인
    fireEvent.click(screen.getByTestId("ai-auto-best-quality-switch"));
    expect(localStorage.getItem("toonstudio:ai-lab:simple-preferences:v1")).toContain('"autoBestQuality":false');

    // 접었다 다시 열어도 저장된 상태와 사용자 키 연결이 초기화되지 않고 유지되어야 한다
    disclosure.open = false;
    fireEvent(disclosure, new Event("toggle"));
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));

    await waitFor(() => {
      expect(screen.getByTestId("ai-lab-user-key-status").textContent).toContain("내 키 연결됨 (OpenRouter");
      expect(screen.getByTestId("ai-auto-best-quality-switch").getAttribute("aria-checked")).toBe("false");
    });
  });

  it("손상된 저장 JSON에서도 안전하게 기본값으로 복구하고 localStorage 저장 거부 시 세션 상태를 유지한다", async () => {
    localStorage.setItem("toonstudio:ai-lab:simple-preferences:v1", "{corrupt-json");
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("QuotaExceededError", "QuotaExceededError");
    });
    try {
      renderPage();
      const disclosure = document.querySelector<HTMLDetailsElement>('details[data-testid="studio-simple-ai-setup-disclosure"]');
      if (!disclosure) throw new Error("간단 AI 설정 접이식이 없습니다");
      disclosure.open = true;
      fireEvent(disclosure, new Event("toggle"));
      const autoSwitch = await screen.findByTestId("ai-auto-best-quality-switch");
      expect(autoSwitch.getAttribute("aria-checked")).toBe("true");
      fireEvent.click(autoSwitch);
      expect(autoSwitch.getAttribute("aria-checked")).toBe("false");
      expect(setItemSpy).toHaveBeenCalledWith(
        "toonstudio:ai-lab:simple-preferences:v1",
        expect.stringContaining('"autoBestQuality":false'),
      );
    } finally {
      setItemSpy.mockRestore();
      localStorage.removeItem("toonstudio:ai-lab:simple-preferences:v1");
    }
  });

  it("서버 공용 AI가 아직 연결되지 않았을 때 거짓 소진 대신 솔직한 연결 전 안내를 보여준다", async () => {
    vi.mocked(getStudioServerAiStatus).mockRejectedValue(new Error("offline"));
    renderPage();

    const disclosure = document.querySelector<HTMLDetailsElement>('details[data-testid="studio-simple-ai-setup-disclosure"]');
    if (!disclosure) throw new Error("간단 AI 설정 접이식이 없습니다");
    disclosure.open = true;
    fireEvent(disclosure, new Event("toggle"));

    const badge = await screen.findByTestId("ai-simple-status-badge");
    expect(badge.textContent).toContain("서버 공용 AI 연결 전 · 내 API 키 연결 또는 기기 내 로컬 모드(₩0) 사용 가능");
    expect(badge.textContent).not.toContain("무료 토큰 모두 소진");
    expect(screen.getByTestId("ai-free-remaining-summary").textContent).toContain("서버 공용 AI 연결 전");
    expect(screen.getByTestId("ai-byok-exhausted-banner").textContent).not.toContain("무료 토큰이 모두 소진됐어요");
  });
});


describe("PersonalInferencePage 간편 연결 표시", () => {
  function detectTextConnection(baseUrl: string) {
    return detectByokFromConfiguration({
      version: 1,
      connections: [{
        id: "test-text",
        label: "Test connection",
        baseUrl,
        apiKey: "example-test-key",
        textModel: "test-model",
        imageModel: "",
        chatCompletionsPath: "/chat/completions",
        imageGenerationPath: "/images/generations",
        imageEditPath: "/images/edits",
        costPolicy: "user-funded-byok",
        enabled: true,
      }],
      assignments: { text: "test-text", image: null, inference: null, "three-d": null },
    });
  }

  it.each([
    ["https://generativelanguage.googleapis.com/v1beta/openai", "gemini"],
    ["https://openrouter.ai/api/v1/", "openrouter"],
    ["https://api.openai.com/v1", "openai"],
    ["https://api.anthropic.com/v1", "anthropic"],
  ])("공식 연결 주소 %s만 제공자 이름으로 표시한다", (baseUrl, providerId) => {
    expect(detectTextConnection(baseUrl)?.providerId).toBe(providerId);
  });

  it.each([
    "https://api.example.test/v1",
    "https://api.openai.com/v2",
    "https://openrouter.ai:8443/api/v1",
    "http://api.openai.com/v1",
    "https://api.openai.com/v1?language=ko",
    "https://api.openai.com/v1#chat",
    "not an address",
  ])("지원하지 않는 주소 %s는 간편 연결로 표시하지 않는다", (baseUrl) => {
    expect(detectTextConnection(baseUrl)).toBeNull();
  });
});
