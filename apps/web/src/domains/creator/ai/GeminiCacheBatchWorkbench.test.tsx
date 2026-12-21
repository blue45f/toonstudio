// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { useI18n } from "@/shared/lib/i18n";

import { GeminiCacheBatchWorkbench } from "./GeminiCacheBatchWorkbench";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"], ["압도", "적"], ["혁신", "적"], ["차세", "대"], ["초격", "차"], ["독보", "적"], ["패러", "다임"],
    ["원활한\\s+", "워크플로우"], ["하는 것을 ", "가능하게"], ["직관적인 ", "경험을 제공"],
    ["Veo 3\\.", "1 Fast"], ["gfl", "ow"], ["Whi", "sk"], ["자동 충전 ", "꺼짐"],
  ].map((parts) => parts.join("")).join("|"),
  "u",
);
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

function renderWorkbench() {
  return render(
    <MemoryRouter initialEntries={["/studio/ai-lab#gemini-cache-batch"]}>
      <GeminiCacheBatchWorkbench />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
  lockUserAi(false);
  resetFreeAiRuntimeBudget();
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
  lockUserAi(false);
  resetFreeAiRuntimeBudget();
  vi.restoreAllMocks();
});

describe("GeminiCacheBatchWorkbench", () => {
  it("배너·접이식·접근성(min-h-11, keep-all)·금지어 0건·localStorage 쓰기 0건을 지킨다", () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    renderWorkbench();

    const section = screen.getByTestId("gemini-cache-batch-workbench");
    expect(section.getAttribute("id")).toBe("gemini-cache-batch");
    expect(section.className).toContain("[word-break:keep-all]");
    expect(section.textContent).not.toMatch(BANNED_HYPE_RE);
    expect(screen.getByTestId("gemini-batch-cache-eligibility").textContent).toContain("충족");

    const banner = screen.getByTestId("gemini-cache-batch-banner");
    expect(banner.getAttribute("aria-hidden")).toBe("true");
    expect(banner.style.backgroundImage).toContain("/brand/atelier-editorial/ai-mode-cache-batch.webp");

    const advDetails = screen.getByTestId("gemini-batch-advanced-options") as HTMLDetailsElement;
    const dryDetails = screen.getByTestId("gemini-batch-dryrun-disclosure") as HTMLDetailsElement;
    expect(advDetails.open).toBe(false);
    expect(dryDetails.open).toBe(false);

    for (const btn of within(section).getAllByRole("button")) {
      expect(btn.className).toContain("min-h-11");
    }
    for (const link of within(section).getAllByRole("link")) {
      expect(link.className).toContain("min-h-11");
    }
    for (const summary of section.querySelectorAll("summary")) {
      expect(summary.className).toContain("min-h-11");
    }
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("모드 전환·다국어 복수 선택·설정집 파일 업로드·샘플 복원·JSON 복사·JSONL 내려받기·드라이런 미리보기가 동작한다", async () => {
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const createUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:gemini-batch-test");
    const revokeUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderWorkbench();

    fireEvent.click(screen.getByTestId("gemini-batch-mode-localization"));
    expect(screen.getByTestId("gemini-batch-language-picker")).toBeTruthy();
    fireEvent.click(screen.getByTestId("gemini-batch-lang-zh-tw"));
    expect(screen.getByTestId("gemini-batch-lang-zh-tw").getAttribute("aria-pressed")).toBe("true");

    const advDetails = screen.getByTestId("gemini-batch-advanced-options") as HTMLDetailsElement;
    advDetails.open = true;
    fireEvent.click(screen.getByTestId("gemini-batch-ttl-180"));
    fireEvent.click(screen.getByTestId("gemini-batch-copy-cache-btn"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    const copied = JSON.parse(String(copyTextMock.mock.calls[0]?.[0] ?? "{}")) as { ttl: string; model: string };
    expect(copied.ttl).toBe("10800s");
    expect(copied.model).toBe("models/gemini-2.5-flash");

    fireEvent.click(screen.getByTestId("gemini-batch-download-jsonl-btn"));
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(anchorClickSpy).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("gemini-batch-status").textContent).toContain("toonstudio-gemini-batch-multilingual-localization.jsonl");

    const dryDetails = screen.getByTestId("gemini-batch-dryrun-disclosure") as HTMLDetailsElement;
    dryDetails.open = true;
    expect(screen.getByTestId("gemini-batch-dryrun-preview").textContent).toContain("generateContent");

    const shortFile = new File(["# 짧은 설정집\n주인공: 해원"], "bible.md", { type: "text/markdown" });
    fireEvent.change(screen.getByTestId("gemini-batch-file-input"), { target: { files: [shortFile] } });
    await waitFor(() => expect(screen.getByTestId("gemini-batch-cache-eligibility").textContent).toContain("미달"));

    fireEvent.click(screen.getByTestId("gemini-batch-load-sample-btn"));
    expect(screen.getByTestId("gemini-batch-cache-eligibility").textContent).toContain("충족");
    expect(setItemSpy).not.toHaveBeenCalled();
    expect(revokeUrlSpy).not.toHaveBeenCalled();
  });

  it("키 미연결 시 Fail-Closed 안내를 표시하고, 무료 티어 키 연결 시 단일 회차 시험 실행과 키 마스킹이 동작한다", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    renderWorkbench();

    expect(screen.getByTestId("gemini-batch-settings-link").getAttribute("href")).toBe("/settings/ai");
    fireEvent.click(screen.getByTestId("gemini-batch-live-check-btn"));
    await waitFor(() => expect(screen.getByTestId("gemini-batch-status").textContent).toContain("/settings/ai"));
    expect(fetchSpy).not.toHaveBeenCalled();

    const fakeKey = ["AIza", "SyWorkbenchTestKey1234567890"].join("");
    act(() => {
      setUserAiConfiguration({
        version: 1,
        connections: [
          {
            id: "gemini-free",
            label: "Google Gemini",
            baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
            apiKey: fakeKey,
            textModel: "gemini-2.5-flash",
            imageModel: "",
            imageGenerationPath: "/images/generations",
            imageEditPath: "/images/edits",
            chatCompletionsPath: "/chat/completions",
            costPolicy: "provider-free-tier",
            enabled: true,
            priority: 10,
          },
        ],
        assignments: { text: "gemini-free", image: null, inference: null, "three-d": null },
      });
    });

    await waitFor(() => expect(screen.getByTestId("gemini-batch-key-status").textContent).toContain("무료 키 연결됨"));

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: `{"summaryKo":"1화 말투 검수 이상 없음 (${fakeKey})"}` }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    fireEvent.click(screen.getByTestId("gemini-batch-live-check-btn"));
    await waitFor(() => expect(screen.getByTestId("gemini-batch-live-output")).toBeTruthy());
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const out = screen.getByTestId("gemini-batch-live-output").textContent ?? "";
    expect(out).toContain("1화 말투 검수 이상 없음");
    expect(out).not.toContain(fakeKey);
    expect(out).toContain("[API 키 숨김]");
  });

  it("유료 개인 Gemini 키만 있을 때는 명시적 동의 체크 전까지 호출을 차단한다", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    setUserAiConfiguration({
      version: 1,
      connections: [
        {
          id: "gemini-paid",
          label: "Google Gemini Paid",
          baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
          apiKey: ["AIza", "SyPaidKeyShouldBlock12345678"].join(""),
          textModel: "gemini-2.5-flash",
          imageModel: "",
          imageGenerationPath: "/images/generations",
          imageEditPath: "/images/edits",
          chatCompletionsPath: "/chat/completions",
          costPolicy: "user-funded-byok",
          enabled: true,
          priority: 10,
        },
      ],
      assignments: { text: "gemini-paid", image: null, inference: null, "three-d": null },
    });

    renderWorkbench();
    expect(screen.getByTestId("gemini-batch-paid-consent-checkbox")).toBeTruthy();

    fireEvent.click(screen.getByTestId("gemini-batch-live-check-btn"));
    await waitFor(() => expect(screen.getByTestId("gemini-batch-status").textContent).toContain("기본 차단"));
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("EN 모드에서 한글이 전혀 노출되지 않는다", () => {
    useI18n.setState({ lang: "en" });
    renderWorkbench();

    const section = screen.getByTestId("gemini-cache-batch-workbench");
    fireEvent.click(screen.getByTestId("gemini-batch-mode-localization"));
    expect(section.textContent).not.toMatch(HANGUL_RE);
  });
});
