// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { setReviewedFixtureConfiguration as setUserAiConfiguration } from "./ai-data-transfer.test-fixtures";
import * as freeAiPoolStatus from "./free-ai-pool-status";
import { UnifiedAiSettings, UnifiedAiSettingsEntryCard } from "./UnifiedAiSettings";
import type { UnifiedAiSettingsView } from "./UnifiedAiSettingsShared";
import { getUserAiSnapshot, lockUserAi } from "./user-ai-store";
import { EMPTY_AI_CONNECTION } from "./user-ai-types";
import type { UserAiConnection, UserAiRoutingMode } from "./user-ai-types";

const INITIAL_LANGUAGE = useI18n.getState().lang;
const HANGUL = /[ㄱ-ㅎㅏ-ㅣ가-힣]/u;

function paidConnection(id: string, label: string): UserAiConnection {
  return {
    ...structuredClone(EMPTY_AI_CONNECTION),
    id,
    label,
    baseUrl: "https://api.deepseek.com",
    apiKey: `key-${id}`,
    textModel: "deepseek-chat",
    costPolicy: "user-funded-byok",
    apiKeys: [{ id: `key-${id}`, label: "Key 1", apiKey: `key-${id}`, enabled: true, priority: 10 }],
    models: [{ id: `model-${id}`, label: "deepseek-chat", model: "deepseek-chat", capability: "text", enabled: true, priority: 10 }],
  };
}

function configure(mode: UserAiRoutingMode, connections: UserAiConnection[] = [paidConnection("one", "DeepSeek")]) {
  setUserAiConfiguration({
    version: 1,
    connections,
    assignments: { text: connections[0]?.id ?? null, image: null, inference: null, "three-d": null },
    routing: { mode, allowPaidFallback: true, preferPaidKeys: false, managedPoolPriority: 50, serverProviderOrder: ["gemini", "groq"], paidAutoUsePerKey: true },
  });
}

/** 화면에 보이거나 읽히는 글에 한글이 남았는지 본다. */
function expectNoHangul() {
  const attributes = [...document.body.querySelectorAll("*")].flatMap((element) =>
    ["aria-label", "title", "placeholder", "alt"].map((name) => element.getAttribute(name) ?? ""));
  expect([document.body.textContent ?? "", ...attributes].filter((text) => HANGUL.test(text))).toEqual([]);
}

async function renderView(view: UnifiedAiSettingsView) {
  render(<UnifiedAiSettings view={view} onViewChange={() => undefined} />);
  await act(async () => { await Promise.resolve(); });
}

describe("UnifiedAiSettings in English", () => {
  beforeEach(() => {
    useI18n.setState({ lang: "en" });
    localStorage.clear();
    sessionStorage.clear();
    lockUserAi(false);
    vi.spyOn(freeAiPoolStatus, "getFreeAiPoolStatus").mockRejectedValue(new Error("offline"));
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

  it("shows the overview and its vault notice without Hangul", async () => {
    await renderView("home");
    expect(screen.getByRole("heading", { name: "Connect an AI to get started" })).toBeTruthy();
    act(() => configure("automatic"));
    expect(screen.getByRole("heading", { name: "AI is ready to use" })).toBeTruthy();
    expect(screen.getByText(/^AI settings applied in memory/u)).toBeTruthy();
    expectNoHangul();
  });

  it.each(["automatic", "priority", "manual"] as const)("shows the %s order without Hangul", async (mode) => {
    configure(mode);
    await renderView("order");
    expect(screen.getByRole("radio", { name: "Automatic" })).toBeTruthy();
    expectNoHangul();
    if (mode === "priority") expect(screen.getByRole("button", { name: "Move DeepSeek up" })).toBeTruthy();
  });

  it("shows paid use, its result and the pinned warning without Hangul", async () => {
    configure("automatic");
    await renderView("cost");
    expect(screen.getByText("Paid keys not used automatically: DeepSeek")).toBeTruthy();
    expectNoHangul();
    fireEvent.click(screen.getByRole("button", { name: "Use these automatically too" }));
    expect(screen.getByText("Added to automatic paid keys: DeepSeek")).toBeTruthy();
    act(() => configure("manual"));
    expect(screen.getByText(/^Paid keys chosen with “Pin one” \(DeepSeek\)/u)).toBeTruthy();
    expectNoHangul();
  });

  it("walks the connection wizard from search to saved key without Hangul", async () => {
    await renderView("keys");
    fireEvent.click(screen.getByRole("button", { name: "목록에 없는 서비스 직접 연결" }));
    expectNoHangul();
    fireEvent.change(screen.getByRole("textbox", { name: "Search AI services" }), { target: { value: "zzz" } });
    expect(screen.getByText(/^No results\./u)).toBeTruthy();
    fireEvent.change(screen.getByRole("textbox", { name: "Search AI services" }), { target: { value: "other ai" } });
    fireEvent.click(screen.getByRole("button", { name: /Other AI service/u }));
    expectNoHangul();
    fireEvent.click(screen.getByRole("button", { name: "← Choose another AI" }));
    fireEvent.change(screen.getByRole("textbox", { name: "Search AI services" }), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: /Groq/u }));
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Enter an API key.");
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "gsk_test" } });
    fireEvent.change(screen.getByLabelText(/^Model to use/u), { target: { value: "llama-test" } });
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Connect" }));
    expect(await screen.findByText("Groq connected")).toBeTruthy();
    expectNoHangul();
    expect(getUserAiSnapshot().configuration.connections[0]?.apiKeys?.[0]?.label).toBe("Default key");
  });

  it("shows the entry card without Hangul", () => {
    const { unmount } = render(<UnifiedAiSettingsEntryCard />);
    expect(screen.getByRole("link", { name: "Open AI settings" })).toBeTruthy();
    expectNoHangul();
    unmount();
    configure("priority");
    render(<UnifiedAiSettingsEntryCard />);
    expect(screen.getByText("My AI: 1 connected · My order")).toBeTruthy();
    expectNoHangul();
  });
});
