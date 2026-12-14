// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { RANK_AXES } from "@/shared/lib/ranking";

import { RankingPage } from "./RankingPage";

vi.mock("@/shared/components/ranking-board", () => ({
  RankingBoard: ({
    initialAxis,
    initialPeriod,
    initialPlatform,
    onQuerySync,
  }: {
    initialAxis: string;
    initialPeriod?: string;
    initialPlatform: string;
    onQuerySync?: (patch: { axis?: string; period?: string; platform?: string }) => void;
  }) => (
    <div
      data-testid="ranking-board"
      data-axis={initialAxis}
      data-period={initialPeriod ?? "weekly"}
      data-platform={initialPlatform}
    >
      <button
        type="button"
        data-testid="mock-sync-rating-monthly"
        onClick={() => onQuerySync?.({ axis: "rating", period: "monthly" })}
      >
        동기화
      </button>
    </div>
  ),
}));
vi.mock("@/shared/components/ranking-method", () => ({ RankingMethod: () => <p>산식 본문</p> }));
vi.mock("@/shared/components/share-page-button", () => ({ SharePageButton: () => <button type="button">랭킹 공유</button> }));

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: "ko" });
});

function renderPage(entry = "/ranking") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <RankingPage />
    </MemoryRouter>,
  );
}

describe("통합 랭킹 페이지", () => {
  it("순위 보드 다음에 탐색·비교·커뮤니티로 이어지는 행동을 보여 준다", () => {
    renderPage();
    const next = screen.getByRole("navigation", { name: /랭킹 다음 행동/u });
    const hrefs = within(next).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs).toEqual(["/explore", "/compare", "/community"]);
    const board = screen.getByTestId("ranking-board");
    expect(board.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("보드 뒤의 보조 도구에서 44px 창작 시작 정본 브리지(/create)를 제공한다", () => {
    renderPage();
    const createBridge = screen.getByTestId("ranking-create-bridge");
    const tools = createBridge.closest("details");
    expect(tools?.open).toBe(false);
    const summary = tools?.querySelector("summary");
    if (!summary) throw new Error("카탈로그 보조 메뉴 누락");
    fireEvent.click(summary);
    expect(tools?.open).toBe(true);
    expect(createBridge.getAttribute("href")).toBe("/create");
    fireEvent.click(summary);
    expect(tools?.open).toBe(false);
    expect(createBridge.className).toContain("min-h-11");
  });

  it("산식 설명은 접어 두고, 접힌 줄에 관점 수를 알려 준다", () => {
    const { container } = renderPage();
    const details = container.querySelector<HTMLDetailsElement>("details[data-site-disclosure]");
    expect(details).not.toBeNull();
    expect(details?.open).toBe(false);
    expect(within(details as HTMLElement).getByText(new RegExp(`${RANK_AXES.length}가지 관점`, "u"))).toBeTruthy();
    expect(within(details as HTMLElement).getByText("산식 본문")).toBeTruthy();
  });

  it("주소의 기준을 보드에 전달하고 짧은 제목과 설명을 목록 앞에 둔다", () => {
    renderPage("/ranking?axis=rating");
    const label = RANK_AXES.find((axis) => axis.key === "rating")?.label ?? "";
    expect(label).not.toBe("");
    const board = screen.getByTestId("ranking-board");
    expect(board.getAttribute("data-axis")).toBe("rating");
    const heading = screen.getByRole("heading", { level: 1, name: "통합 랭킹" });
    expect(heading.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("여덟 가지 관점으로 작품을 찾아보세요.")).toBeTruthy();
    expect(screen.queryByText("현재 축:")).toBeNull();
    // 순위를 바꾸지 않는 가짜 조작(집계 기준 시뮬레이터)과 보드 탭을 되풀이하는 바로가기는 두지 않는다.
    expect(screen.queryByTestId("ranking-rea-formula-simulator-bar")).toBeNull();
    expect(screen.queryByTestId("ranking-rea-stream-modes")).toBeNull();
    expect(screen.queryByTestId("ranking-quick-axes")).toBeNull();
    // 장식 엠블럼은 두지 않고 컴팩트 차트 모션 가이드를 보드 뒤에 배치한다.
    expect(screen.queryByTestId("ranking-hero-emblem-strip")).toBeNull();
    const guide = screen.getByTestId("ranking-visual-guide");
    expect(board.compareDocumentPosition(guide) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const video = guide.querySelector("video");
    expect(video?.getAttribute("src")).toBe("/brand/page-guides/ranking-charts.mp4");
    expect(video?.getAttribute("preload")).toBe("metadata");
    expect(document.getElementById("ranking-board")?.getAttribute("data-spectrum-domain")).toBe("market");
    expect(document.body.textContent).not.toMatch(/4초|4s Ranking/u);
  });

  it("영어 로케일(en)에서 보조 메뉴와 시각 가이드에 한글이 누수되지 않고 44px 최소 높이를 지킨다", () => {
    useI18n.setState({ lang: "en" });
    renderPage();

    const createBridge = screen.getByTestId("ranking-create-bridge");
    expect(createBridge.textContent).not.toMatch(/[가-힣]/u);
    expect(createBridge.className).toContain("min-h-11");
    expect(screen.getByTestId("ranking-visual-guide").textContent).not.toMatch(/[가-힣]/u);
    const disclosures = Array.from(document.querySelectorAll<HTMLDetailsElement>("details[data-site-disclosure]"));
    for (const disclosure of disclosures) {
      expect(disclosure.querySelector("summary")?.textContent ?? "").not.toMatch(/[가-힣]/u);
    }
  });
});


it("보드 뒤의 보조 메뉴는 접어 두고, 채운 강조색 단추를 더하지 않는다", () => {
  renderPage();
  const board = screen.getByTestId("ranking-board");
  const createBridge = screen.getByTestId("ranking-create-bridge");
  const disclosure = createBridge.closest("details");
  expect(disclosure?.open).toBe(false);
  expect(board.compareDocumentPosition(createBridge) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // 상태 접두사(hover:·active:) 없는 바탕 채움만 본다.
  expect(createBridge.className.split(/\s+/u)).not.toContain("bg-accent");
});

it("다음 행동은 카드 대신 간결한 링크로 제공하고 상세 설명을 접근성 이름에 보존한다", () => {
  renderPage();
  const next = screen.getByRole("navigation", { name: /랭킹 다음 행동/u });
  expect(next.classList.contains("ranking-page-next-actions")).toBe(true);
  expect(next.querySelector("[data-site-link-card]")).toBeNull();
  const links = within(next).getAllByRole("link");
  expect(links).toHaveLength(3);
  for (const link of links) {
    expect(link.classList.contains("ranking-page-next-link")).toBe(true);
    expect(link.querySelector(".sr-only")?.textContent).toBeTruthy();
  }
  expect(within(next).getByRole("link", { name: /조건으로 탐색.*장르·태그·상태/u })).toBeTruthy();
});

it("상위 3편 스포트라이트 카드가 비대칭 1위 포디움(1.32fr:1fr:1fr)·54px 썸네일·단일 토글·URL 동기화를 유지한다", () => {
  const pageSource = readFileSync(resolve(process.cwd(), "apps/web/src/domains/catalog/RankingPage.tsx"), "utf8");
  const densityCss = readFileSync(resolve(process.cwd(), "apps/web/src/domains/catalog/ranking-page-density.css"), "utf8");
  const rankRowSource = readFileSync(resolve(process.cwd(), "apps/web/src/shared/components/rank-row.tsx"), "utf8");

  expect(densityCss).toMatch(/\.ranking-top3-card\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/u);
  expect(densityCss).toMatch(/\.ranking-top3-main\s*\{[^}]*display:\s*grid;[^}]*grid-template-columns:\s*5\.5rem minmax\(0, 1fr\);/u);
  expect(densityCss).toMatch(/\.ranking-top3-card--lead\s+\.ranking-top3-main\s*\{[^}]*grid-template-columns:\s*7\.75rem minmax\(0, 1fr\);/u);
  expect(pageSource).toContain('className="ranking-top3-main"');
  expect(pageSource).toContain('as="div"');
  expect(pageSource).toContain('titleAs="div"');
  expect(pageSource).toContain("hideOverlayText");
  expect(pageSource).toContain("interactiveTilt");
  expect(pageSource).not.toContain("priority={idx === 0}");
  expect(rankRowSource).toContain("grid-cols-[3rem_3.375rem_minmax(0,1fr)_auto]");
  expect(rankRowSource).toContain("sm:grid-cols-[3.5rem_3.375rem_minmax(0,1fr)_auto]");
  expect(rankRowSource).toContain("data-rank-row-badge={rank}");
  expect(rankRowSource).toContain("priority={entryIndex !== undefined && entryIndex < 6}");

  // 전 뷰포트(375px~1920px) 정렬, 데스크톱 1.32fr:1fr:1fr 비대칭 1위 포디움 및 폴백 표지 3:4 비율 일관성 계약
  expect(densityCss).toMatch(/\.ranking-top3-grid\s*\{[^}]*width:\s*100%;[^}]*align-items:\s*stretch;/u);
  expect(densityCss).toMatch(/\.ranking-top3-card\s*\{[^}]*width:\s*100%;[^}]*height:\s*100%;[^}]*padding:\s*1rem;/u);
  expect(densityCss).toMatch(/\.ranking-top3-cover\s+\.cover-card-poster\s*\{[^}]*aspect-ratio:\s*3\s*\/\s*4;[^}]*width:\s*100%;/u);
  expect(densityCss).toMatch(/@media\s*\(min-width:\s*768px\)\s*and\s*\(max-width:\s*1023px\)\s*\{[\s\S]*\.ranking-top3-main\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\);/u);
  expect(densityCss).toMatch(/@media\s*\(min-width:\s*1024px\)\s*\{[\s\S]*\.ranking-top3-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1\.32fr\) minmax\(0, 1fr\) minmax\(0, 1fr\);/u);
  expect(densityCss).not.toContain("1.35fr");
  expect(pageSource).toContain('className="ranking-top3-grid ink-cascade mb-5 w-full"');

  renderPage("/ranking");
  const board = screen.getByTestId("ranking-board");
  expect(board.getAttribute("data-axis")).toBe("popular");
  expect(board.getAttribute("data-period")).toBe("weekly");
  fireEvent.click(screen.getByTestId("mock-sync-rating-monthly"));
  expect(board.getAttribute("data-axis")).toBe("rating");
  expect(board.getAttribute("data-period")).toBe("monthly");
});

it("산식 설명은 중첩 없는 단일 SiteDisclosure에 둔다", () => {
  const { container } = renderPage();
  const disclosures = Array.from(container.querySelectorAll<HTMLDetailsElement>("details[data-site-disclosure]"));
  expect(disclosures).toHaveLength(2);
  const formulaDisclosure = disclosures[0];
  expect(formulaDisclosure?.querySelector("details")).toBeNull();
  expect(within(formulaDisclosure as HTMLElement).getByText("산식 본문")).toBeTruthy();
});

it("영어 화면에서는 제목·숨은 보드 제목을 영어로 보여 준다", () => {
  useI18n.setState({ lang: "en" });
  renderPage();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Rankings");
  expect(screen.getByRole("heading", { level: 2, name: "Ranking board" })).toBeTruthy();
  expect(screen.queryByText("통합 랭킹")).toBeNull();
});
