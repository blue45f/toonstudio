// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { isPublicCreativeRoute } from "@/shared/components/site-public-routes";
import { useI18n } from "@/shared/lib/i18n";
import { resolveSeoRoutePolicy } from "@/shared/lib/seo-route-policy";

import { IntegrationsGuidePage } from "./IntegrationsGuidePage";

vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: vi.fn(),
  useMetaDescription: vi.fn(),
}));

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

function renderGuide() {
  return render(
    <MemoryRouter initialEntries={["/integrations"]}>
      <IntegrationsGuidePage />
    </MemoryRouter>,
  );
}

describe("IntegrationsGuidePage (/integrations)", () => {
  it("MCP · 스킬/CLI · 내 PC GPU/로컬 AI · 플러그인 4개 탭과 1-클릭 복사 피드백을 제공한다", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    renderGuide();
    expect(screen.getByRole("heading", { level: 1, name: "연동" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /Google Flow · AI Studio/u }).getAttribute("href"))
      .toBe("/settings/integrations?view=guide");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

    // Tab 1: MCP 클라이언트 스니펫 전환 + 복사
    fireEvent.keyDown(screen.getByRole("button", { name: /MCP 클라이언트 선택$/u }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitemcheckbox", { name: "Cursor IDE" }));
    expect(screen.getByTestId("copy-snippet-mcp-cursor")).toBeTruthy();

    fireEvent.click(screen.getByTestId("copy-snippet-mcp-cursor"));
    expect(writeText).toHaveBeenCalledTimes(1);
    // 복사가 실제로 끝난 뒤에만 "복사됨"을 알린다.
    await waitFor(() => expect(screen.getByTestId("copy-snippet-mcp-cursor").getAttribute("data-copied")).toBe("true"));
    expect(screen.getByRole("status").textContent).toContain("복사");

    // Tab 2: 공식 스킬(toonstudio-creator) + 유저 CLI
    const cliTab = screen.getByRole("tab", { name: /스킬 · 유저 CLI/u });
    fireEvent.click(cliTab);
    expect(cliTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("copy-snippet-toonstudio-agent-skill")).toBeTruthy();
    expect(screen.getByTestId("copy-snippet-cli-quickstart")).toBeTruthy();

    // Tab 3: 내 PC 유휴 GPU · Ollama 로컬 AI · /devices · /watch
    const gpuTab = screen.getByRole("tab", { name: /내 PC GPU · 로컬 AI/u });
    fireEvent.click(gpuTab);
    expect(gpuTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("copy-snippet-ollama-local-ai")).toBeTruthy();
    const watchLinks = screen.getAllByRole("link", { name: /스마트워치/u });
    expect(watchLinks.length).toBeGreaterThanOrEqual(1);
    expect(watchLinks.every((link) => link.getAttribute("href") === "/watch")).toBe(true);

    // Tab 4: 플러그인 · 파일 왕복
    const pluginsTab = screen.getByRole("tab", { name: /플러그인 · 파일 왕복/u });
    fireEvent.click(pluginsTab);
    expect(pluginsTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("PSD (Photoshop)")).toBeTruthy();
    expect(screen.getByText("VRM 1.0")).toBeTruthy();
    expect(screen.getByTestId("copy-snippet-rights-bom-sample")).toBeTruthy();
  });

  it("영어 로케일에서 모든 탭에 한글 누출 없이 현재 지원/베타 구분을 유지한다", () => {
    useI18n.getState().setLang("en");
    const { container } = renderGuide();
    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(4);
    for (const tab of tabs) {
      fireEvent.click(tab);
      expect(container.textContent).not.toMatch(/[가-힣]/u);
    }
    expect(screen.getAllByText(/Live now|Beta target/u).length).toBeGreaterThan(0);
  });

  it("라우트 공개 셸·SEO 색인 계약을 만족한다", () => {
    expect(isPublicCreativeRoute("/integrations")).toBe(true);
    expect(resolveSeoRoutePolicy("/integrations").indexable).toBe(true);
  });
});
