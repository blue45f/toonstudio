// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import * as freeAiPoolStatus from "./free-ai-pool-status";
import { TEST_OPENROUTER_PRIVACY, setReviewedFixtureConfiguration as setUserAiConfiguration } from "./ai-data-transfer.test-fixtures";
import { guardFreeAiRuntimeRequest, resetFreeAiRuntimeBudget } from "./free-ai-runtime-budget";
import { setGenerativeAiOn } from "./generative-ai-switch";
import { getUserAiSnapshot, lockUserAi, userAiConnectionsForCapability } from "./user-ai-store";
import { EMPTY_AI_CONNECTION, userAiRoutingSettings, type UserAiConnection } from "./user-ai-types";
import { UnifiedAiSettings, UnifiedAiSettingsEntryCard } from "./UnifiedAiSettings";

import { useI18n } from "@/shared/lib/i18n";

const INITIAL_LANGUAGE = useI18n.getState().lang;

function textConnection(id: string, label: string, priority: number): UserAiConnection {
  return {
    ...structuredClone(EMPTY_AI_CONNECTION),
    id,
    label,
    priority,
    baseUrl: "https://openrouter.ai/api/v1",
    apiKey: `key-${id}`,
    textModel: "openrouter/free",
    imageModel: "",
    costPolicy: "openrouter-free",
    openRouterFreeBillingConfirmed: true,
    apiKeys: [{ id: `key-${id}`, label: "기본 키", apiKey: `key-${id}`, enabled: true, openRouterFreeBillingConfirmed: true, openRouterPrivacy: TEST_OPENROUTER_PRIVACY, priority: 10 }],
    models: [{ id: `model-${id}`, label: "무료 자동", model: "openrouter/free", capability: "text", enabled: true, priority: 10 }],
  };
}
const POOL_STATUS: freeAiPoolStatus.FreeAiPoolStatus = {
  configured: true,
  provider: "gemini",
  model: "managed-free-model",
  providers: [
    { id: "gemini", label: "Google Gemini", configured: true, model: "managed-free-model" },
    { id: "groq", label: "Groq", configured: true, model: "managed-free-model" },
  ],
  selection: { default: "auto", order: ["gemini", "groq"], fallback: true },
  requiresAuth: true,
  freePool: true,
};

/** 이름표를 열어 다른 AI 설정 화면으로 간다. */
function openView(name: string) {
  fireEvent.keyDown(screen.getByRole("button", { name: /, AI 설정 화면$/u }), { key: "Enter" });
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
}

describe("UnifiedAiSettings guided setup", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "ko" });
    localStorage.clear();
    sessionStorage.clear();
    lockUserAi(false);
    vi.spyOn(freeAiPoolStatus, "getFreeAiPoolStatus").mockResolvedValue(POOL_STATUS);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ data: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })));
  });

  afterEach(() => {
    cleanup();
    lockUserAi(false);
    useI18n.setState({ lang: INITIAL_LANGUAGE });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("첫 화면 맨 위에서 생성형 AI를 끌 수 있고, 꺼 두면 AI를 쓸 준비가 됐다고 하지 않으며 키는 그대로 관리한다", async () => {
    setUserAiConfiguration({
      version: 1, connections: [textConnection("mine", "내 무료 키", 10)],
      assignments: { text: "mine", image: null, inference: null, "three-d": null },
    });
    render(<UnifiedAiSettings />);
    const ready = await screen.findByRole("heading", { name: "AI를 사용할 준비가 됐어요" });
    const generative = screen.getByRole("switch", { name: "생성형 AI 쓰기" });
    expect(generative.compareDocumentPosition(ready) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    try {
      fireEvent.click(generative);
      expect(screen.queryByRole("heading", { name: "AI를 사용할 준비가 됐어요" })).toBeNull(); expect(screen.queryByRole("list", { name: "AI 사용 순서" })).toBeNull();
      expect(getUserAiSnapshot().configuration.connections.map((connection) => connection.apiKey)).toEqual(["key-mine"]);
      openView("내 키");
      expect(screen.queryByRole("switch", { name: "생성형 AI 쓰기" })).toBeNull();
    } finally { act(() => { setGenerativeAiOn(true); }); }
  });

  it("applies the paid-key choice to every paid key and offers to include a paid key connected without consent", async () => {
    const paid = (id: string, label: string, paidAutoUse?: boolean): UserAiConnection => ({
      ...textConnection(id, label, 20),
      baseUrl: "https://api.deepseek.com",
      textModel: "deepseek-chat",
      costPolicy: "user-funded-byok",
      models: [{ id: `model-${id}`, label: "deepseek-chat", model: "deepseek-chat", capability: "text", enabled: true, priority: 10 }],
      ...(paidAutoUse ? { paidAutoUse } : {}),
    });
    setUserAiConfiguration({
      version: 1,
      connections: [paid("consented", "동의한 유료 키", true), paid("dialog-only", "대화상자용 유료 키")],
      assignments: { text: "consented", image: null, inference: null, "three-d": null },
      routing: { mode: "automatic", allowPaidFallback: true, preferPaidKeys: true, managedPoolPriority: 50, serverProviderOrder: [], paidAutoUsePerKey: true },
    });
    render(<UnifiedAiSettings />);

    openView("유료 사용");
    // 동의하지 않은 유료 키는 자동으로 쓰지 않는다고 알리고, 한 번에 포함할 수 있게 한다.
    expect(await screen.findByText("자동으로 쓰지 않는 유료 키: 대화상자용 유료 키")).toBeTruthy();
    const include = screen.getByRole("button", { name: "이 키도 자동으로 쓰기" });
    include.focus();
    fireEvent.click(include);
    expect(getUserAiSnapshot().configuration.connections.every((item) => item.paidAutoUse === true)).toBe(true);
    expect(screen.queryByText(/자동으로 쓰지 않는 유료 키/u)).toBeNull();
    // 버튼이 사라져도 포커스를 잃지 않고(지금 고른 선택지로 옮긴다), 결과를 알림 영역으로 알린다.
    expect(document.activeElement).toBe(screen.getByRole("radio", { name: "내 유료 키를 먼저 사용" }));
    const announcement = screen.getByText("자동으로 쓰는 유료 키에 넣었어요: 대화상자용 유료 키");
    expect(announcement.getAttribute("role")).toBe("status");

    // "자동으로 사용하지 않음"은 모든 유료 키의 동의를 지운다.
    fireEvent.click(screen.getByRole("radio", { name: "자동으로 사용하지 않음" }));
    const off = getUserAiSnapshot().configuration;
    expect(off.connections.some((item) => item.paidAutoUse === true)).toBe(false);
    expect(userAiRoutingSettings(off)).toMatchObject({ allowPaidFallback: false, preferPaidKeys: false });
    // 지난 결과("넣었어요")가 알림 영역에 남아 지금 상태와 어긋나지 않는다.
    expect(announcement.textContent).toBe("");

    // 다시 "먼저 사용"을 고르고 대화상자용 키를 다시 연결하면(AI 보조 카드에서 삭제 후 연결) 같은 안내가 다시 나온다.
    fireEvent.click(screen.getByRole("radio", { name: "내 유료 키를 먼저 사용" }));
    act(() => {
      const current = getUserAiSnapshot().configuration;
      setUserAiConfiguration({
        ...current,
        connections: [...current.connections.filter((item) => item.id !== "dialog-only"), paid("dialog-only", "대화상자용 유료 키")],
      });
    });
    fireEvent.click(await screen.findByRole("button", { name: "이 키도 자동으로 쓰기" }));
    // 같은 문구라도 알림 영역에 새로 써지므로 화면 읽기 프로그램이 다시 읽는다.
    expect(announcement.textContent).toBe("자동으로 쓰는 유료 키에 넣었어요: 대화상자용 유료 키");
  });

  it("in the single fixed mode, does not list the fixed paid key as unused and says it is billed on every request", async () => {
    setUserAiConfiguration({
      version: 1,
      connections: [{
        ...textConnection("claude-fixed", "Claude (Anthropic)", 10),
        baseUrl: "https://api.deepseek.com",
        textModel: "deepseek-chat",
        costPolicy: "user-funded-byok",
        models: [{ id: "model-claude-fixed", label: "deepseek-chat", model: "deepseek-chat", capability: "text", enabled: true, priority: 10 }],
      }],
      assignments: { text: "claude-fixed", image: null, inference: null, "three-d": null },
      routing: { mode: "manual", allowPaidFallback: true, preferPaidKeys: false, managedPoolPriority: 50, serverProviderOrder: [], paidAutoUsePerKey: true },
    });
    render(<UnifiedAiSettings />);

    // 고른 유료 키는 첫 화면에서도 비용 표시가 붙는다.
    expect(screen.getByText("유료 고정")).toBeTruthy();
    openView("유료 사용");
    expect(await screen.findByText("“하나만 고정”으로 고른 유료 키(Claude (Anthropic))는 이 설정과 상관없이 요청마다 내 계정에 비용이 청구돼요.")).toBeTruthy();
    expect(screen.queryByText(/자동으로 쓰지 않는 유료 키/u)).toBeNull();
    expect(screen.queryByRole("button", { name: "이 키도 자동으로 쓰기" })).toBeNull();
  });

  it("shows today's real remaining app safety limit for a free connection, read from its key routes", async () => {
    resetFreeAiRuntimeBudget();
    setUserAiConfiguration({
      version: 1,
      connections: [textConnection("free-a", "무료 연결", 10)],
      assignments: { text: "free-a", image: null, inference: null, "three-d": null },
    });
    const route = userAiConnectionsForCapability("text")[0]!;
    for (let index = 0; index < 3; index += 1) {
      await guardFreeAiRuntimeRequest(route, "text", "/models", "GET", undefined);
    }
    render(<UnifiedAiSettings />);
    openView("고급 설정");

    expect(await screen.findByText("오늘 남은 앱 안전 한도 22회", {}, { timeout: 10_000 })).toBeTruthy();
    resetFreeAiRuntimeBudget();
  });

  it("counts a safety record once when two key profiles of one connection hold the same key", async () => {
    resetFreeAiRuntimeBudget();
    const connection = textConnection("free-a", "무료 연결", 10);
    setUserAiConfiguration({
      version: 1,
      connections: [{
        ...connection,
        apiKeys: [
          ...(connection.apiKeys ?? []),
          { id: "key-free-a-copy", label: "같은 키", apiKey: "key-free-a", enabled: true, openRouterFreeBillingConfirmed: true, openRouterPrivacy: TEST_OPENROUTER_PRIVACY, priority: 20 },
        ],
      }],
      assignments: { text: "free-a", image: null, inference: null, "three-d": null },
    });
    const routes = userAiConnectionsForCapability("text");
    expect(routes).toHaveLength(2);
    for (let index = 0; index < 3; index += 1) {
      await guardFreeAiRuntimeRequest(routes[0]!, "text", "/models", "GET", undefined);
    }
    render(<UnifiedAiSettings />);
    openView("고급 설정");

    // 두 경로가 같은 기록을 쓰므로 22회다(44회가 아니다).
    expect(await screen.findByText("오늘 남은 앱 안전 한도 22회", {}, { timeout: 10_000 })).toBeTruthy();
    resetFreeAiRuntimeBudget();
  });

  it("shows the beginner flow first and keeps technical controls behind advanced settings", async () => {
    render(<UnifiedAiSettings />);

    // 첫 화면은 지금 상태 한 장이다: 내 키 다음 ToonStudio AI, 그리고 각각의 비용.
    expect(await screen.findByText("AI를 사용할 준비가 됐어요")).toBeTruthy();
    const order = within(screen.getByRole("list", { name: "AI 사용 순서" }));
    expect(order.getAllByText(/^(?:내 키|ToonStudio AI)$/u).map((node) => node.textContent)).toEqual(["내 키", "ToonStudio AI"]);
    expect(order.getByText("0개")).toBeTruthy();
    expect(order.getByText("켜짐")).toBeTruthy();
    expect(order.getByText("돈 안 듦")).toBeTruthy();
    expect(order.getByText("키 없이 무료")).toBeTruthy();
    openView("내 키");
    expect(screen.getByRole("button", { name: "목록에 없는 서비스 직접 연결" })).toBeTruthy();
    expect(screen.queryByText("API 키 프로필")).toBeNull();
    expect(screen.queryByText("공개 HTTPS API baseURL")).toBeNull();

    openView("고급 설정");

    expect(await screen.findByText("전문가용 설정")).toBeTruthy();
    expect(await screen.findByText(
      "API 키 프로필",
      {},
      { timeout: 10_000 },
    )).toBeTruthy();
    expect(screen.getByText("클라우드 연결 편집")).toBeTruthy();
  });

  it("saves and assigns an OpenRouter key, then requires explicit privacy review before text use", async () => {
    render(<UnifiedAiSettings />);

    openView("내 키");
    fireEvent.click(screen.getByRole("button", { name: "목록에 없는 서비스 직접 연결" }));
    fireEvent.click(screen.getByRole("button", { name: /OpenRouter/ }));
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "sk-or-test-key" } });
    expect(screen.getByRole("checkbox", { name: /작업물이 OpenRouter로 전송.*유료 플러그인/u })).toBeTruthy();
    act(() => useI18n.setState({ lang: "en" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /sent to OpenRouter.*additional charges.*paid plugins/u }));
    act(() => useI18n.setState({ lang: "ko" }));
    fireEvent.click(screen.getByRole("button", { name: "연결하기" }));

    expect(await screen.findByText("OpenRouter 키 저장 완료")).toBeTruthy();
    // 완료 문구에는 키 확인 결과도 함께 들어간다. 개인정보 안내 전체는 그대로 보여야 한다.
    expect(screen.getAllByText(/고급 설정에서 이 OpenRouter 키의 데이터 처리 조건과 허용 제공자를 확인해 주세요\. 확인 전에는 전송하지 않아요\./u).length).toBeGreaterThan(0);

    const snapshot = getUserAiSnapshot();
    expect(snapshot.configuration.connections).toHaveLength(1);
    expect(snapshot.configuration.connections[0]?.label).toBe("OpenRouter");
    expect(snapshot.configuration.assignments.text).toBe(snapshot.configuration.connections[0]?.id);
    const providerCalls = vi.mocked(globalThis.fetch).mock.calls.filter(([url]) =>
      String(url).startsWith("https://openrouter.ai/"),
    );
    expect(providerCalls).toHaveLength(1);
    expect(String(providerCalls[0]?.[0])).toBe("https://openrouter.ai/api/v1/key");
    expect(snapshot.configuration.connections[0]?.apiKeys?.[0]?.openRouterFreeBillingConfirmed).toBe(true);
    expect(snapshot.configuration.connections[0]?.apiKeys?.[0]?.openRouterPrivacy).toBeUndefined();
    expect(userAiConnectionsForCapability("text")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: /^완료$/u }));
    openView("고급 설정");
    fireEvent.click(await screen.findByRole("button", { name: "수정·키 교체" }));
    const privacy = within(screen.getByRole("group", { name: /OpenRouter 데이터 처리 확인/u }));
    fireEvent.change(privacy.getByRole("textbox"), { target: { value: "synthetic-provider" } });
    expect(userAiConnectionsForCapability("text")).toHaveLength(0);
    fireEvent.click(privacy.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("checkbox", { name: /이 주소가 신뢰/u }));
    fireEvent.click(screen.getByRole("checkbox", { name: /무료 플랜, 모델/u }));
    fireEvent.click(screen.getByRole("button", { name: "클라우드 연결 적용" }));

    expect(userAiConnectionsForCapability("text").map((route) => route.apiKey)).toEqual(["sk-or-test-key"]);
    expect(getUserAiSnapshot().configuration.connections[0]?.apiKeys?.[0]?.openRouterPrivacy).toEqual(TEST_OPENROUTER_PRIVACY);
    // 설정 확인은 작품을 전송하지 않는다. 실제 전송 동의는 요청마다 별도로 받아야 한다.
    expect(vi.mocked(globalThis.fetch).mock.calls.filter(([url]) => String(url).startsWith("https://openrouter.ai/"))).toEqual(providerCalls);
  });

  it("빠른 등록과 고급 설정의 기존 키 안내는 열린 화면에서 언어를 바꾸면 갱신된다", async () => {
    const free = textConnection("free", "기존 OpenRouter", 10);
    setUserAiConfiguration({
      version: 1, assignments: { text: "free", image: null, inference: null, "three-d": null },
      connections: [{ ...free, apiKeys: free.apiKeys?.map((key) => ({ ...key, openRouterFreeBillingConfirmed: false })) }],
    });
    render(<UnifiedAiSettings />);
    openView("내 키");
    expect(screen.getByText("고급 설정에서 이 키의 무료 계정 조건을 확인해 주세요.")).toBeTruthy();
    act(() => useI18n.setState({ lang: "en" }));
    expect(screen.getByText("Confirm the free account settings for this key in advanced settings.")).toBeTruthy();
    act(() => useI18n.setState({ lang: "ko" }));
    openView("고급 설정");
    fireEvent.click(await screen.findByRole("button", { name: "수정·키 교체" }));
    expect(screen.getByRole("checkbox", { name: /기본 키 · .*추가 과금.*유료 플러그인/u })).toBeTruthy();
    act(() => useI18n.setState({ lang: "en-GB" }));
    expect(screen.getByRole("checkbox", { name: /기본 키 · .*additional charges.*paid plugins/u })).toBeTruthy();
  });

  it("기존 키를 다시 입력하지 않고 선택한 키만 무료로 확인하고 키 교체 시 확인을 해제한다", async () => {
    const connection = textConnection("free", "기존 OpenRouter", 10);
    setUserAiConfiguration({
      version: 1, assignments: { text: "free", image: null, inference: null, "three-d": null },
      connections: [{ ...connection, apiKeys: [
        { id: "first", apiKey: "old-first", label: "첫 키", priority: 10, enabled: true },
        { id: "second", apiKey: "old-second", label: "둘째 키", priority: 20, enabled: true },
      ] }],
    });
    expect(userAiConnectionsForCapability("text")).toHaveLength(0);
    render(<UnifiedAiSettings />);
    openView("고급 설정");
    fireEvent.click(await screen.findByRole("button", { name: "수정·키 교체" }));
    expect((screen.getByLabelText("키 2 값") as HTMLInputElement).value).toBe("");
    const confirmation = screen.getByRole("checkbox", { name: /둘째 키 ·/u });
    fireEvent.click(confirmation);
    const privacy = within(screen.getByRole("group", { name: "둘째 키 · OpenRouter 데이터 처리 확인" }));
    fireEvent.change(privacy.getByRole("textbox"), { target: { value: "synthetic-provider" } });
    fireEvent.click(privacy.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("checkbox", { name: /이 주소가 신뢰/u }));
    fireEvent.click(screen.getByRole("checkbox", { name: /무료 플랜, 모델/u }));
    fireEvent.click(screen.getByRole("button", { name: "클라우드 연결 적용" }));
    expect(userAiConnectionsForCapability("text").map((route) => route.apiKey)).toEqual(["old-second"]);
    fireEvent.click(await screen.findByRole("button", { name: "수정·키 교체" }));
    fireEvent.change(screen.getByLabelText("키 2 값"), { target: { value: "replacement" } });
    expect((screen.getByRole("checkbox", { name: /둘째 키 ·/u }) as HTMLInputElement).checked).toBe(false);
    expect((within(screen.getByRole("group", { name: "둘째 키 · OpenRouter 데이터 처리 확인" })).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole("checkbox", { name: /이 주소가 신뢰/u }));
    fireEvent.click(screen.getByRole("checkbox", { name: /무료 플랜, 모델/u }));
    expect((screen.getByRole("button", { name: "클라우드 연결 적용" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox", { name: "이 연결 활성화" }));
    fireEvent.click(screen.getByRole("button", { name: "클라우드 연결 적용" }));
    expect(userAiConnectionsForCapability("text")).toHaveLength(0);
    expect(getUserAiSnapshot().configuration.connections[0]?.apiKeys?.[1]?.openRouterFreeBillingConfirmed).not.toBe(true);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("does not save a key when provider authentication fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "invalid key" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    })));
    render(<UnifiedAiSettings />);

    openView("내 키");
    fireEvent.click(screen.getByRole("button", { name: "목록에 없는 서비스 직접 연결" }));
    fireEvent.click(screen.getByRole("button", { name: /OpenRouter/ }));
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "invalid-key" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "연결하기" }));

    expect((await screen.findByRole("alert")).textContent).toContain("키를 확인해 주세요");
    expect(getUserAiSnapshot().configuration.connections).toHaveLength(0);
  });

  it("saves a valid key even when the provider reports exhausted free quota", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ error: "quota exhausted" }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    })));
    render(<UnifiedAiSettings />);

    openView("내 키");
    fireEvent.click(screen.getByRole("button", { name: "목록에 없는 서비스 직접 연결" }));
    fireEvent.click(screen.getByRole("button", { name: /OpenRouter/ }));
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "quota-limited-key" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "연결하기" }));

    expect(await screen.findByText("OpenRouter 키 저장 완료")).toBeTruthy();
    expect(screen.getByText(/키는 저장했지만 현재 무료 사용량이 소진되어 있어요.*데이터 처리 조건/u)).toBeTruthy();
    expect(getUserAiSnapshot().configuration.connections).toHaveLength(1);
  });

  it("stores accessible priority changes made with the up and down controls", async () => {
    setUserAiConfiguration({
      version: 1,
      connections: [textConnection("first", "첫 번째", 10), textConnection("second", "두 번째", 20)],
      assignments: { text: "first", image: null, inference: null, "three-d": null },
    });
    render(<UnifiedAiSettings />);

    openView("AI 사용 순서");
    fireEvent.click(screen.getByRole("radio", { name: "내가 정한 순서" }));
    fireEvent.click(screen.getByRole("button", { name: "두 번째 위로" }));

    const connections = getUserAiSnapshot().configuration.connections;
    expect(connections.find((item) => item.id === "second")?.priority).toBe(10);
    expect(connections.find((item) => item.id === "first")?.priority).toBe(20);
  });

  it("renders a secret-free compact entry card for embedded Studio surfaces", () => {
    render(<UnifiedAiSettingsEntryCard source="studio" />);

    const link = screen.getByRole("link", { name: /AI 설정 열기/ });
    expect(link.getAttribute("href")).toBe("/settings/ai?source=studio");
    expect(screen.getByText("키 없이 ToonStudio AI로 바로 시작할 수 있어요")).toBeTruthy();
    expect(document.body.textContent).not.toContain("sk-");
  });
});
