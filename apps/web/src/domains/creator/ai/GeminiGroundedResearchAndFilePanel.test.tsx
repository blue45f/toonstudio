// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { resetFreeAiRuntimeBudget } from "@/shared/ai/free-ai-runtime-budget";
import { lockUserAi, setUserAiConfiguration } from "@/shared/ai/user-ai-store";
import { useI18n } from "@/shared/lib/i18n";

import GeminiGroundedResearchAndFilePanelDefault, { GeminiGroundedResearchAndFilePanel } from "./GeminiGroundedResearchAndFilePanel";

const FREE_KEY = ["AIza", "SyPanelFreeKey000011"].join("");
const BYOK_KEY = ["AIza", "SyPanelByokKey000022"].join("");
const BANNED_HYPE_RE = new RegExp(
  [
    ["극대", "화"], ["압도", "적"], ["혁신", "적"], ["차세", "대"], ["초격", "차"], ["독보", "적"], ["패러", "다임"],
    ["원활한\\s+", "워크플로우"], ["하는 것을 ", "가능하게"], ["직관적인 ", "경험을 제공"],
    ["Veo 3\\.", "1 Fast"], ["gfl", "ow"],
  ].map((parts) => parts.join("")).join("|"),
  "u",
);
const HANGUL_RE = /[\uAC00-\uD7A3\u1100-\u11FF\u3130-\u318F]/u;

function renderPanel() {
  return render(
    <MemoryRouter initialEntries={["/studio/ai-lab#gemini-grounding-files"]}>
      <GeminiGroundedResearchAndFilePanel />
    </MemoryRouter>,
  );
}

function setGeminiKey(costPolicy: "provider-free-tier" | "user-funded-byok", apiKey: string) {
  act(() => {
    setUserAiConfiguration({
      version: 1,
      connections: [{
        id: `gemini-${costPolicy}`,
        label: "Google Gemini",
        baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
        apiKey,
        textModel: "gemini-2.5-flash",
        imageModel: "",
        imageGenerationPath: "/images/generations",
        imageEditPath: "/images/edits",
        chatCompletionsPath: "/chat/completions",
        costPolicy,
        enabled: true,
        priority: 10,
      }],
      assignments: { text: `gemini-${costPolicy}`, image: null, inference: null, "three-d": null },
    });
  });
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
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

describe("GeminiGroundedResearchAndFilePanel", () => {
  it("마운트 시 네트워크·저장소 쓰기 0건·배너·접이식·접근성(min-h-11, keep-all)·금지어 0건을 보장한다", () => {
    expect(GeminiGroundedResearchAndFilePanelDefault).toBe(GeminiGroundedResearchAndFilePanel);
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const storageSpy = vi.spyOn(Storage.prototype, "setItem");

    renderPanel();

    const section = screen.getByTestId("gemini-grounding-files-panel");
    expect(section.getAttribute("id")).toBe("gemini-grounding-files");
    expect(section.className).toContain("[word-break:keep-all]");
    expect(section.textContent).not.toMatch(BANNED_HYPE_RE);

    const banner = screen.getByTestId("gemini-grounding-banner");
    expect(banner.getAttribute("aria-hidden")).toBe("true");
    expect(banner.style.backgroundImage).toContain("/brand/atelier-editorial/ai-grounded-archive-desk.webp");

    const checklistDetails = screen.getByTestId("gemini-grounding-checklist-details") as HTMLDetailsElement;
    const advDetails = screen.getByTestId("gemini-grounding-advanced-details") as HTMLDetailsElement;
    expect(checklistDetails.open).toBe(false);
    expect(advDetails.open).toBe(false);
    expect(within(screen.getByTestId("gemini-grounding-offline-checklist")).getAllByRole("listitem")).toHaveLength(5);

    for (const btn of within(section).getAllByRole("button")) expect(btn.className).toContain("min-h-11");
    for (const link of within(section).getAllByRole("link")) expect(link.className).toContain("min-h-11");
    for (const summary of section.querySelectorAll("summary")) expect(summary.className).toContain("min-h-11");

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(storageSpy).not.toHaveBeenCalled();
  });

  it("고증 탭에서 URL 차단 경고·드라이런 미리보기·실시간 그라운딩 출처 링크(noopener/no-referrer)·키 마스킹이 동작한다", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{
            content: { parts: [{ text: `법정 절차 고증 요약입니다 (${FREE_KEY})` }] },
            groundingMetadata: {
              webSearchQueries: ["형사재판 좌석 배치"],
              groundingChunks: [
                { web: { uri: "https://www.law.go.kr/lsInfoP.do", title: "국가법령정보센터" } },
                { web: { uri: "http://unsafe.example.org/drop", title: "차단 대상" } },
              ],
            },
          }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderPanel();
    fireEvent.click(screen.getByTestId("gemini-era-legal-medical-accuracy"));
    const advDetails = screen.getByTestId("gemini-grounding-advanced-details") as HTMLDetailsElement;
    advDetails.open = true;

    fireEvent.change(screen.getByTestId("gemini-grounding-url-1"), { target: { value: "http://127.0.0.1/internal" } });
    expect(screen.getByTestId("gemini-grounding-url-warnings").textContent).toContain("차단됨");
    expect(screen.getByTestId("gemini-grounding-dryrun-preview").textContent).toContain("google_search");

    setGeminiKey("provider-free-tier", FREE_KEY);
    fireEvent.click(screen.getByTestId("gemini-grounding-run-btn"));

    await waitFor(() => expect(screen.getByTestId("gemini-grounding-live-result")).toBeTruthy());
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const liveText = screen.getByTestId("gemini-grounding-live-result").textContent ?? "";
    expect(liveText).toContain("법정 절차 고증 요약");
    expect(liveText).not.toContain(FREE_KEY);

    const links = screen.getAllByTestId("gemini-grounding-citation-link");
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("href")).toBe("https://www.law.go.kr/lsInfoP.do");
    expect(links[0]?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(links[0]?.getAttribute("referrerpolicy")).toBe("no-referrer");
  });

  it("유료 BYOK 키는 가역적 동의 체크박스를 표시하고 미동의 시 차단·동의 후 허용·재해제 시 다시 차단한다", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "유료 BYOK 고증 응답" }] } }] }), { status: 200 }),
    );
    setGeminiKey("user-funded-byok", BYOK_KEY);
    renderPanel();

    const checkbox = screen.getByTestId("gemini-grounding-paid-consent-checkbox") as HTMLInputElement;
    expect(checkbox.checked).toBe(false);
    fireEvent.click(screen.getByTestId("gemini-grounding-run-btn"));
    await waitFor(() => expect(screen.getByTestId("gemini-grounding-status").textContent).toContain("차단"));
    expect(fetchSpy).not.toHaveBeenCalled();

    fireEvent.click(checkbox);
    expect(checkbox.checked).toBe(true);
    expect(screen.getByTestId("gemini-grounding-key-status").textContent).toContain("동의 확인됨");

    fireEvent.click(screen.getByTestId("gemini-grounding-run-btn"));
    await waitFor(() => expect(screen.getByTestId("gemini-grounding-live-result")).toBeTruthy());
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(checkbox);
    expect(screen.getByTestId("gemini-grounding-key-status").textContent).toContain("동의 전 차단");
  });

  it("파일 검수 탭에서 드라이런 미리보기·Resumable 업로드 검수·원격 임시 파일 삭제 완료 배지가 동작한다", async () => {
    let callIdx = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
      callIdx += 1;
      if (callIdx === 1) return new Response("", { status: 200, headers: { "x-goog-upload-url": "https://generativelanguage.googleapis.com/upload/v1beta/files?upload_id=ui_test" } });
      if (callIdx === 2) return new Response(JSON.stringify({ file: { name: "files/tmp_ui_pdf", uri: "https://generativelanguage.googleapis.com/v1beta/files/tmp_ui_pdf", mimeType: "application/pdf" } }), { status: 200 });
      if (callIdx === 3) {
        return new Response(
          JSON.stringify({
            candidates: [{
              content: {
                parts: [{
                  text: JSON.stringify({
                    summaryKo: "1화 도입 연출이 선명해요.",
                    hookStrengthScore: 91,
                    pacingNotesKo: ["첫 컷 시선 유도 자연스러움"],
                    balloonOrSubtitleIssuesKo: ["4컷 말풍선 여백 조정 권장"],
                    recommendedFixesKo: ["대사 두 줄로 줄바꿈"],
                  }),
                }],
              },
            }],
          }),
          { status: 200 },
        );
      }
      return new Response("{}", { status: 200 });
    });

    setGeminiKey("provider-free-tier", FREE_KEY);
    renderPanel();

    fireEvent.click(screen.getByTestId("gemini-tab-files"));
    const filesAdv = screen.getByTestId("gemini-files-advanced-details") as HTMLDetailsElement;
    filesAdv.open = true;
    expect(screen.getByTestId("gemini-files-dryrun-preview").textContent).toContain("DELETE");

    const pdf = new File([new Uint8Array([37, 80, 68, 70])], "episode-01.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByTestId("gemini-files-input"), { target: { files: [pdf] } });
    expect(screen.getByTestId("gemini-files-selected-meta").textContent).toContain("episode-01.pdf");

    fireEvent.click(screen.getByTestId("gemini-files-run-btn"));
    await waitFor(() => expect(screen.getByTestId("gemini-files-deleted-badge")).toBeTruthy());
    expect(screen.getByTestId("gemini-files-deleted-badge").textContent).toContain("원격 임시 파일 삭제 완료");
    expect(screen.getByTestId("gemini-files-audit-result").textContent).toContain("91 / 100");
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("EN 모드에서 두 탭 모두 한글이 전혀 노출되지 않는다", () => {
    useI18n.setState({ lang: "en" });
    renderPanel();

    const section = screen.getByTestId("gemini-grounding-files-panel");
    expect(section.textContent).not.toMatch(HANGUL_RE);

    fireEvent.click(screen.getByTestId("gemini-tab-files"));
    expect(section.textContent).not.toMatch(HANGUL_RE);
  });
});
