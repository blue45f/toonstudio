// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { GOOGLE_ULTRA_WALLETS } from "./google-ultra-ecosystem-hub";
import { GoogleAiUltraEcosystemHub } from "./GoogleAiUltraEcosystemHub";

const copyTextMock = vi.hoisted(() => vi.fn(async (_text: string) => true));

vi.mock("@/shared/lib/copy-text", () => ({
  copyText: copyTextMock,
}));

const initialLang = useI18n.getState().lang;

function renderHub() {
  return render(
    <MemoryRouter initialEntries={["/settings/integrations?view=guide&q=secret-draft"]}>
      <GoogleAiUltraEcosystemHub />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  copyTextMock.mockReset();
  copyTextMock.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLang });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("GoogleAiUltraEcosystemHub", () => {
  it("renders all 8 separate wallets with plan-only guardrails, zero network calls, zero localStorage writes, and strict link/a11y hygiene", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = renderHub();
    const hub = screen.getByTestId("google-ultra-ecosystem-hub");

    expect(hub.getAttribute("data-execution-mode")).toBe("plan-only");
    expect(hub.getAttribute("data-account-verified")).toBe("false");
    expect(hub.getAttribute("data-billing-guard-enforced")).toBe("false");
    expect(hub.className).toContain("[word-break:keep-all]");
    expect(container.querySelector("input[type=password], iframe, img")).toBeNull();

    const walletGrid = screen.getByTestId("ultra-hub-wallet-grid");
    expect(within(walletGrid).getAllByRole("listitem")).toHaveLength(8);
    const walletVisuals = [...walletGrid.querySelectorAll<HTMLElement>("[data-wallet-visual]")];
    expect(walletVisuals).toHaveLength(8);
    expect(walletVisuals.map((el) => el.getAttribute("data-wallet-visual"))).toEqual(
      GOOGLE_ULTRA_WALLETS.map((wallet) => wallet.visualPath),
    );
    for (const visual of walletVisuals) {
      expect(visual.tagName).toBe("SPAN");
      expect(visual.getAttribute("aria-hidden")).toBe("true");
      expect(visual.style.backgroundImage).toContain(visual.getAttribute("data-wallet-visual") ?? "");
    }
    for (const summary of [...hub.querySelectorAll<HTMLElement>("summary")]) {
      expect(summary.className).toContain("min-h-11");
    }
    expect(screen.getByTestId("ultra-wallet-gdp-cloud-credits")).toBeTruthy();
    expect(screen.getByTestId("ultra-wallet-gemini-cli-agy-mcp")).toBeTruthy();
    expect(screen.getByTestId("ultra-wallet-ondevice-nano-notebooklm")).toBeTruthy();

    for (const link of [...container.querySelectorAll<HTMLAnchorElement>("a[target=_blank]")]) {
      expect(link.rel).toContain("noopener");
      expect(link.rel).toContain("noreferrer");
      expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
      expect(link.href).not.toContain("secret-draft");
      expect(link.className).toContain("min-h-11");
    }
    for (const button of within(hub).getAllByRole("button")) {
      expect(button.className).toContain("min-h-11");
    }

    const bannedPattern = new RegExp(
      [
        ["극대", "화"],
        ["압도", "적"],
        ["혁신", "적"],
        ["차세", "대"],
        ["초격", "차"],
        ["독보", "적"],
        ["패러", "다임"],
        ["원활한", "\\s+워크플로우"],
        ["하는 것을 ", "가능하게"],
        ["직관적인 ", "경험을 제공"],
        ["Veo 3\\.1 ", "Fast"],
        ["gf", "low"],
      ]
        .map((parts) => parts.join(""))
        .join("|"),
      "u",
    );
    expect(hub.textContent).not.toMatch(bannedPattern);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("supports 4 Colab .ipynb/.py downloads, NotebookLM pack, Deep Research copy, Flow Music 16-mood + FFmpeg, and Gemini CLI · GDP tab", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:ultra-download");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderHub();

    // 1. All 4 Colab .ipynb & .py downloads including ocr-balloon-translator
    expect(screen.getByTestId("ultra-colab-card-ocr-balloon-translator")).toBeTruthy();
    fireEvent.click(screen.getByTestId("ultra-colab-ipynb-onnx-int8"));
    fireEvent.click(screen.getByTestId("ultra-colab-py-ocr-balloon-translator"));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);
    expect(clickSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("ultra-hub-status").textContent).toContain("toonstudio_webtoon_ocr_balloon_translator.py");

    // 2. NotebookLM Story Bible .md + Audio Overview prompt
    fireEvent.click(screen.getByTestId("ultra-hub-tab-notebooklm"));
    fireEvent.change(screen.getByLabelText("작품 제목 (선택)"), { target: { value: "은하수 레시피" } });
    fireEvent.click(screen.getByTestId("ultra-notebooklm-download-md"));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(3);
    fireEvent.click(screen.getByTestId("ultra-notebooklm-copy-audio-prompt"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(1));
    expect(String(copyTextMock.mock.calls[0]?.[0] ?? "")).toContain("은하수 레시피");

    // 3. Deep Research /compare/studio prompt
    fireEvent.click(screen.getByTestId("ultra-hub-tab-research"));
    fireEvent.click(screen.getByTestId("ultra-deep-research-copy"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(2));
    expect(String(copyTextMock.mock.calls[1]?.[0] ?? "")).toContain("/compare/studio");

    // 4. Flow Music 16-mood selector + -14 LUFS FFmpeg command
    fireEvent.click(screen.getByTestId("ultra-hub-tab-flow-music"));
    const moodSelect = screen.getByTestId("ultra-flow-music-mood-select") as HTMLSelectElement;
    expect(within(moodSelect).getAllByRole("option")).toHaveLength(16);
    fireEvent.change(moodSelect, { target: { value: "boss-climax" } });
    fireEvent.click(screen.getByTestId("ultra-flow-music-copy-ffmpeg"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(3));
    expect(String(copyTextMock.mock.calls[2]?.[0] ?? "")).toContain("loudnorm=I=-14");

    // 5. Gemini CLI + ToonStudio MCP settings.json & GDP credit checklist tab
    fireEvent.click(screen.getByTestId("ultra-hub-tab-cli-gdp"));
    const cliPanel = screen.getByTestId("ultra-hub-panel-cli-gdp");
    expect(screen.getByTestId("ultra-cli-mcp-json").textContent).toContain("${WORKSPACE_ROOT}/tools/toonstudio-mcp/server.mjs");
    expect(cliPanel.textContent).not.toMatch(/\/Users\//u);
    fireEvent.click(screen.getByTestId("ultra-cli-mcp-copy"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(4));
    expect(String(copyTextMock.mock.calls[3]?.[0] ?? "")).toContain("tools/toonstudio-mcp/server.mjs");
    fireEvent.click(screen.getByTestId("ultra-cli-mcp-download"));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByTestId("ultra-gdp-checklist-copy"));
    await waitFor(() => expect(copyTextMock).toHaveBeenCalledTimes(5));
    expect(String(copyTextMock.mock.calls[4]?.[0] ?? "")).toContain("GDP");

    for (const link of [...cliPanel.querySelectorAll<HTMLAnchorElement>("a[target=_blank]")]) {
      expect(link.rel).toContain("noopener");
      expect(link.rel).toContain("noreferrer");
      expect(link.getAttribute("referrerpolicy")).toBe("no-referrer");
      expect(link.className).toContain("min-h-11");
    }

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("renders Hangul-free English UI across all 8 wallets and all 5 generator tabs", () => {
    useI18n.setState({ lang: "en" });
    renderHub();
    const hub = screen.getByTestId("google-ultra-ecosystem-hub");
    expect(within(screen.getByTestId("ultra-hub-wallet-grid")).getAllByRole("listitem")).toHaveLength(8);
    for (const tab of ["colab", "notebooklm", "research", "flow-music", "cli-gdp"] as const) {
      fireEvent.click(screen.getByTestId(`ultra-hub-tab-${tab}`));
      if (tab === "flow-music") {
        fireEvent.click(screen.getByTestId("ultra-flow-music-preview-toggle"));
      }
      expect(hub.textContent).not.toMatch(/[가-힣]/u);
    }
  });

  it("lazily mounts the Flow Music -14 LUFS audio preview only on explicit click without initial fetch or img tags", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = renderHub();
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("ultra-hub-tab-flow-music"));
    expect(container.querySelector("audio")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    const previewToggle = screen.getByTestId("ultra-flow-music-preview-toggle");
    expect(previewToggle.className).toContain("min-h-11");
    expect(previewToggle.textContent).toContain("내장 -14 LUFS 트랙 미리듣기");

    fireEvent.click(previewToggle);
    const audio = container.querySelector("audio");
    expect(audio).not.toBeNull();
    expect(audio?.getAttribute("src")).toBe("/audio/flow-cues/atelier-focus.mp3");
    expect(audio?.getAttribute("preload")).toBe("none");
    expect(audio?.hasAttribute("controls")).toBe(true);
    expect(screen.getByTestId("ultra-flow-music-preview-meta").textContent).toBe("Lyria 4 · -14 LUFS · 78-86 BPM");

    const downloadLink = screen.getByTestId("ultra-flow-music-download-mp3") as HTMLAnchorElement;
    expect(downloadLink.getAttribute("href")).toBe("/audio/flow-cues/atelier-focus.mp3");
    expect(downloadLink.getAttribute("download")).toBe("atelier-focus.mp3");
    expect(downloadLink.className).toContain("min-h-11");

    const moodSelect = screen.getByTestId("ultra-flow-music-mood-select") as HTMLSelectElement;
    fireEvent.change(moodSelect, { target: { value: "boss-climax" } });
    const updatedAudio = container.querySelector("audio");
    expect(updatedAudio?.getAttribute("src")).toBe("/audio/flow-cues/boss-climax.mp3");
    expect(screen.getByTestId("ultra-flow-music-preview-meta").textContent).toBe("Lyria 4 · -14 LUFS · 136-152 BPM");
    expect(screen.getByTestId("ultra-flow-music-download-mp3").getAttribute("download")).toBe("boss-climax.mp3");

    fireEvent.click(previewToggle);
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("input[type=password], iframe, img")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("auditions all 6 NotebookLM audio guides via click-only audio with real .vtt captions and deep-link pills without img/iframe/storage writes", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");

    const { container } = renderHub();
    fireEvent.click(screen.getByTestId("ultra-hub-tab-flow-music"));
    expect(container.querySelector("audio")).toBeNull();

    const hooksLink = screen.getByTestId("ultra-flow-suite-link-hooks");
    const guidesLink = screen.getByTestId("ultra-flow-suite-link-guides");
    const screentonesLink = screen.getByTestId("ultra-flow-suite-link-screentones");
    expect(hooksLink.getAttribute("href")).toBe("/showcase/promo");
    expect(guidesLink.getAttribute("href")).toBe("/learn?view=today#learn-audio-guides");
    expect(screentonesLink.getAttribute("href")).toBe("/research/materials");
    for (const link of [hooksLink, guidesLink, screentonesLink]) {
      expect(link.className).toContain("min-h-11");
    }

    const guidesTab = screen.getByTestId("ultra-flow-suite-pill-guides");
    expect(guidesTab.textContent).toContain("오디오 가이드");
    expect(guidesTab.textContent).toContain("6");
    fireEvent.click(guidesTab);
    expect(guidesTab.getAttribute("aria-pressed")).toBe("true");

    const guideButtons = within(screen.getByTestId("ultra-flow-suite-items-guides")).getAllByRole("button");
    expect(guideButtons).toHaveLength(6);
    for (const btn of guideButtons) {
      expect(btn.className).toContain("min-h-11");
    }
    expect(container.querySelector("audio")).toBeNull();

    fireEvent.click(screen.getByTestId("ultra-flow-suite-item-guide-platform-preflight"));
    const audio = screen.getByTestId("ultra-flow-suite-audio");
    expect(audio.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-platform-preflight.mp3");
    expect(audio.getAttribute("preload")).toBe("none");
    expect(audio.hasAttribute("controls")).toBe(true);
    const track = audio.querySelector("track");
    expect(track?.getAttribute("kind")).toBe("captions");
    expect(track?.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-platform-preflight.vtt");
    expect(track?.getAttribute("srclang")).toBe("ko");

    const player = screen.getByTestId("ultra-flow-suite-player");
    for (const summary of [...player.querySelectorAll<HTMLElement>("summary")]) {
      expect(summary.className).toContain("min-h-11");
    }
    expect(screen.getByTestId("ultra-flow-suite-download").getAttribute("download")).toBe("guide-platform-preflight.mp3");

    fireEvent.click(screen.getByTestId("ultra-flow-suite-close"));
    expect(container.querySelector("audio")).toBeNull();
    expect(container.querySelector("input[type=password], iframe, img")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("renders the NotebookLM audio guides tab and deep-link pills without Hangul in English mode", () => {
    useI18n.setState({ lang: "en" });
    const { container } = renderHub();
    const hub = screen.getByTestId("google-ultra-ecosystem-hub");

    fireEvent.click(screen.getByTestId("ultra-hub-tab-flow-music"));
    expect(screen.getByTestId("ultra-flow-suite-link-hooks").textContent).toBe("10 Vertical Hooks");
    expect(screen.getByTestId("ultra-flow-suite-link-guides").textContent).toBe("6 Audio Guides");
    expect(screen.getByTestId("ultra-flow-suite-link-screentones").textContent).toBe("8 Screentones");

    fireEvent.click(screen.getByTestId("ultra-flow-suite-pill-guides"));
    fireEvent.click(screen.getByTestId("ultra-flow-suite-item-guide-live-ink-pipeline"));
    const track = screen.getByTestId("ultra-flow-suite-audio").querySelector("track");
    expect(track?.getAttribute("src")).toBe("/audio/notebooklm-guides/guide-live-ink-pipeline.vtt");
    expect(track?.getAttribute("srclang")).toBe("ko");
    expect(track?.getAttribute("label")).toBe("Korean captions");
    expect(hub.textContent).not.toMatch(/[가-힣]/u);
    expect(container.querySelector("input[type=password], iframe, img")).toBeNull();
  });
});
