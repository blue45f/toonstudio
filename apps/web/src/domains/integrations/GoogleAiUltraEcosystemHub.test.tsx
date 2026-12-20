// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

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
  it("renders all 6 separate wallets with plan-only guardrails, zero network calls, zero localStorage writes, and strict link/a11y hygiene", () => {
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
    expect(within(walletGrid).getAllByRole("listitem")).toHaveLength(6);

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

    expect(hub.textContent).not.toMatch(
      /극대화|압도적|혁신적|차세대|초격차|독보적|패러다임|원활한\s+워크플로우|하는 것을 가능하게|직관적인 경험을 제공|Veo 3\.1 Fast|Whisk|gflow/u,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(setItemSpy).not.toHaveBeenCalled();
  });

  it("supports 1-click Colab .ipynb/.py downloads, NotebookLM pack, Deep Research copy, and Flow Music 16-mood + FFmpeg copy", async () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:ultra-download");
    const revokeObjectUrlSpy = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    renderHub();

    // 1. Colab .ipynb & .py download
    fireEvent.click(screen.getByTestId("ultra-colab-ipynb-onnx-int8"));
    fireEvent.click(screen.getByTestId("ultra-colab-py-glb-lod-baker"));
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(2);
    expect(clickSpy).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("ultra-hub-status").textContent).toContain("toonstudio_3d_glb_lod_baker.py");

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

    createObjectUrlSpy.mockRestore();
    revokeObjectUrlSpy.mockRestore();
    clickSpy.mockRestore();
  });

  it("renders Hangul-free English UI across all 4 generator tabs", () => {
    useI18n.setState({ lang: "en" });
    renderHub();
    const hub = screen.getByTestId("google-ultra-ecosystem-hub");
    for (const tab of ["colab", "notebooklm", "research", "flow-music"] as const) {
      fireEvent.click(screen.getByTestId(`ultra-hub-tab-${tab}`));
      expect(hub.textContent).not.toMatch(/[가-힣]/u);
    }
  });
});
