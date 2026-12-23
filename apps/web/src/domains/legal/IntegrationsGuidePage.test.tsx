// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

const typeGroup = () => screen.getByRole("group", { name: /연동 안내 카테고리|Integration guide categories/u });
function openTypes(): HTMLElement[] {
  fireEvent.keyDown(within(typeGroup()).getByRole("button"), { key: "Enter" });
  return screen.getAllByRole("menuitemcheckbox");
}
function chooseType(name: string): void {
  openTypes();
  fireEvent.click(screen.getByRole("menuitemcheckbox", { name }));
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
    expect(screen.getByRole("menuitem", { name: "Google 무료 범위" }).getAttribute("href"))
      .toBe("/settings/integrations?view=guide");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    // 짧아진 이름이 가리키는 두 서비스는 소개 판에 적혀 있다.
    expect(screen.getByText("Google Flow · AI Studio")).toBeTruthy();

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
    chooseType("스킬 · 유저 CLI");
    expect(within(typeGroup()).getByRole("button").textContent).toBe("스킬 · 유저 CLI");
    expect(screen.getByRole("region", { name: "스킬 · 유저 CLI" })).toBeTruthy();
    expect(screen.getByTestId("copy-snippet-toonstudio-agent-skill")).toBeTruthy();
    expect(screen.getByTestId("copy-snippet-cli-quickstart")).toBeTruthy();

    // Tab 3: 내 PC 유휴 GPU · Ollama 로컬 AI · /devices · /watch
    chooseType("내 PC GPU · 로컬 AI");
    expect(within(typeGroup()).getByRole("button").textContent).toBe("내 PC GPU · 로컬 AI");
    expect(screen.getByRole("region", { name: "내 PC GPU · 로컬 AI" })).toBeTruthy();
    expect(screen.getByTestId("copy-snippet-ollama-local-ai")).toBeTruthy();
    const watchLinks = screen.getAllByRole("link", { name: /스마트워치/u });
    expect(watchLinks.length).toBeGreaterThanOrEqual(1);
    expect(watchLinks.every((link) => link.getAttribute("href") === "/watch")).toBe(true);

    // Tab 4: 플러그인 · 파일 왕복
    chooseType("플러그인 · 파일 왕복");
    expect(within(typeGroup()).getByRole("button").textContent).toBe("플러그인 · 파일 왕복");
    expect(screen.getByRole("region", { name: "플러그인 · 파일 왕복" })).toBeTruthy();
    expect(screen.getByText("PSD (Photoshop)")).toBeTruthy();
    expect(screen.getByText("VRM 1.0")).toBeTruthy();
    expect(screen.getByTestId("copy-snippet-rights-bom-sample")).toBeTruthy();
  });

  it("설정 카드는 클라이언트 고르기 다음에 바로 복사가 오고, 설명은 카드 밖 소개에 있다", () => {
    renderGuide();
    const card = screen.getByRole("heading", { name: "설정 붙여넣기" }).closest("article");
    if (!card) throw new Error("설정 카드가 없습니다.");
    const names = within(card).getAllByRole("button").map((button) => button.textContent);
    expect(names).toEqual(["Claude Desktop", "복사"]);
    expect(within(card).queryByText("설명")).toBeNull();
    const note = screen.getByText(/원고 원본\(OPFS\)을 건드리지 않는/u);
    expect(note.closest(".page-extras__panel")).not.toBeNull();
    expect(within(card).getByText("현재 지원")).toBeTruthy();
  });

  it("영어 로케일에서 모든 탭에 한글 누출 없이 현재 지원/베타 구분을 유지한다", () => {
    useI18n.getState().setLang("en");
    const { container } = renderGuide();
    const names = openTypes().map((item) => item.textContent ?? "");
    expect(names).toHaveLength(4);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    for (const name of names) {
      chooseType(name);
      expect(within(typeGroup()).getByRole("button").textContent).toBe(name);
      expect(container.textContent).not.toMatch(/[가-힣]/u);
    }
    expect(screen.getAllByText(/Live now|Beta target/u).length).toBeGreaterThan(0);
  });

  it("라우트 공개 셸·SEO 색인 계약을 만족한다", () => {
    expect(isPublicCreativeRoute("/integrations")).toBe(true);
    expect(resolveSeoRoutePolicy("/integrations").indexable).toBe(true);
  });
});
