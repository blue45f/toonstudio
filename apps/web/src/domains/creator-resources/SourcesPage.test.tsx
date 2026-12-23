// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { SourcesPage } from "./SourcesPage";
import { isIntroShown, moreItem, openIntro, openLibrary, pickMore } from "./scene-test-helpers";
import { RESOURCE_SOURCES } from "./sources";

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/insights/resources"]}>
      <SourcesPage />
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe("resource source cost visibility", () => {
  it("shows explicit free labels on cards", () => {
    renderPage();
    const google = screen.getByRole("heading", { name: "Google Books" }).closest("article");
    const commons = screen.getByRole("heading", { name: "Wikidata·Wikimedia" }).closest("article");
    const kmas = screen.getByRole("heading", { name: "만화규장각 KMAS" }).closest("article");
    expect(google).not.toBeNull();
    expect(commons).not.toBeNull();
    expect(kmas).not.toBeNull();
    expect(within(google!).getByText("무료 · 키/신청 필요")).toBeTruthy();
    expect(within(commons!).getByText("무료 · 키 없음")).toBeTruthy();
    // 상업 이용 판정과 비용은 펼치지 않아도 접기 줄에 글자로 보인다.
    const summary = google!.querySelector("details > summary");
    expect(summary?.textContent).toContain(RESOURCE_SOURCES.find((source) => source.name === google!.querySelector("h2")?.textContent)?.commercial);
    expect(summary?.textContent).toContain("무료 · 키/신청 필요");
    expect(within(kmas!).getByText("무료 · 키/신청 필요")).toBeTruthy();
  });

  it("binds source identity by product route, not by name", () => {
    const { container } = renderPage();
    expect(container.querySelectorAll("article")).toHaveLength(38); // 초기 24개 제공처 + 하단 API 활용 기능 지도 14개
    fireEvent.click(screen.getByRole("button", { name: "전체 펼치기" }));
    expect(container.querySelectorAll("article")).toHaveLength(RESOURCE_SOURCES.length + 14);
    // 기능 경로 바인딩이 있는 17개 행만 소스 정체성(스코프·마크)을 단다.
    expect(container.querySelectorAll("article.research-source")).toHaveLength(17);
    // 경로를 가진 행은 그 경로의 제공처로 확정된다 — 이름이 비슷한
    // "Wikidata·Wikimedia" 행이 아니라 "Wikimedia Analytics" 행이다.
    const wikimedia = screen.getByRole("heading", { name: "Wikimedia Analytics" }).closest("article");
    expect(wikimedia?.classList.contains("research-source--wikimedia")).toBe(true);
    // 위키미디어는 장면 표지를 마크로 쓴다(디자인 웨이브 8-A).
    expect(wikimedia?.querySelector("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/wikimedia.webp");
    const ambient = container.querySelector("article.research-source--ambientcg");
    expect(ambient?.querySelector("img")?.getAttribute("src")).toBe("/brand/research-sources-20261008/ambientcg.webp");
    // 경로가 없는 Google Books는 제공처가 실재해도 정체성을 추정해 붙이지 않는다.
    const google = screen.getByRole("heading", { name: "Google Books" }).closest("article");
    expect(google?.classList.contains("research-source")).toBe(false);
  });

  it("filters free providers separately from keyless providers", () => {
    renderPage();
    fireEvent.click(screen.getByRole("checkbox", { name: "무료 제공처만 보기" }));
    expect(screen.getByRole("heading", { name: "Google Books" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "만화규장각 KMAS" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "TMDB" })).toBeNull();

    fireEvent.click(screen.getByRole("checkbox", { name: "가입·키 없는 제공처만 보기" }));
    expect(screen.queryByRole("heading", { name: "Google Books" })).toBeNull();
    expect(screen.getByRole("heading", { name: "Wikidata·Wikimedia" })).toBeTruthy();
  });

  it("finds sources by the free cost label", () => {    renderPage();
    fireEvent.change(screen.getByRole("searchbox", { name: "제공처·분야·비용·상업 준비 상태 필터" }), {
      target: { value: "무료 · 키/신청 필요" },
    });
    expect(screen.getByRole("heading", { name: "Google Books" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "The Met" })).toBeNull();
  });

  it("두 경로 모두 그림 한 장과 제목 하나로 시작하고 소개는 닫혀 있다", () => {
    for (const path of ["/about/data", "/insights/resources"]) {
      const { container } = render(<MemoryRouter initialEntries={[path]}><SourcesPage /></MemoryRouter>);
      expect(container.querySelectorAll(".scene-head")).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("자료 출처");
      expect(isIntroShown(container.querySelector("[data-sources-overview]"))).toBe(false);
      cleanup();
    }
  });

  it("소개를 열면 제공처 규모와 수집-판정-활용 흐름을 읽을 수 있다", async () => {
    const { container } = renderPage();
    const overview = container.querySelector<HTMLElement>("[data-sources-overview]");
    expect(overview).not.toBeNull();
    await openIntro();
    expect(isIntroShown(overview)).toBe(true);
    const scoped = within(overview as HTMLElement);
    expect(scoped.getByText(new RegExp(`제공처 ${RESOURCE_SOURCES.length}곳`))).toBeTruthy();
    expect(scoped.getByRole("heading", { name: "모으기" })).toBeTruthy();
    expect(scoped.getByRole("heading", { name: "판정하기" })).toBeTruthy();
    expect(scoped.getByRole("heading", { name: "쓰기" })).toBeTruthy();
    expect(moreItem("수집 정책").getAttribute("href")).toBe("/about/crawler");
  });

  it("/about/data에서는 권리 판정 분포와 검토 기준을 담은 투명성 소개와 분포 막대가 있다", () => {
    render(
      <MemoryRouter initialEntries={["/about/data"]}>
        <SourcesPage />
      </MemoryRouter>,
    );
    const band = screen.getByRole("heading", { name: "데이터 출처와 권리 판정을 그대로 공개해요" }).closest("section");
    expect(band).not.toBeNull();
    const scoped = within(band as HTMLElement);
    const coreCount = RESOURCE_SOURCES.filter((source) => source.commercial === "상업 핵심 후보").length;
    // 분포는 글이 아니라 막대 하나로 보이고, 숫자는 막대의 이름에 남는다.
    const chart = screen.getByRole("img", { name: /상업 이용 판정 분포/u });
    expect(chart.getAttribute("aria-label")).toContain(`상업 핵심 후보 ${coreCount}곳`);
    const reviewed = RESOURCE_SOURCES.filter((source) => source.termsReviewedAt);
    const latest = reviewed.map((source) => source.termsReviewedAt!).sort().at(-1);
    expect(scoped.getByText(new RegExp(`약관·기술 검토를 마친 제공처 ${reviewed.length}곳 · 가장 최근 검토일 ${latest}`))).toBeTruthy();
    expect(isIntroShown(band)).toBe(false);
    expect(moreItem("저작권 안내").getAttribute("href")).toBe("/copyright");
    expect(moreItem("서비스 소개").getAttribute("href")).toBe("/about");
  });

  it("/about/data에서는 자료실이 더보기 안에 있고, 닫으면 더보기로 초점이 돌아온다", async () => {
    render(
      <MemoryRouter initialEntries={["/about/data"]}>
        <SourcesPage />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button", { name: "자료실, 다른 화면으로" })).toBeNull();
    pickMore("자료실");
    const library = await screen.findByRole("dialog", { name: "자료실" });
    expect(within(library).getByRole("link", { name: "리서치 데스크" }).getAttribute("href")).toBe("/research");
    fireEvent.keyDown(library, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "자료실" })).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "더보기" })));
  });

  it("/insights/resources에서는 자료실 이름표가 그림 귀퉁이에 그대로 있다", () => {
    renderPage();
    expect(openLibrary().panel).toBeTruthy();
  });

  it("/insights/resources에서는 소개용 투명성 밴드를 보여 주지 않는다", () => {
    renderPage();
    expect(screen.queryByRole("heading", { name: "데이터 출처와 권리 판정을 그대로 공개해요" })).toBeNull();
  });

  it("리서치 데스크 변형의 소개에는 연결된 제공처의 표지 여섯 장이 있다", () => {
    const { container } = renderPage();
    const gridSrcs = [...container.querySelectorAll("[data-sources-overview] img")].map((img) => img.getAttribute("src"));
    expect(gridSrcs).toContain("/brand/research-sources-20261008/nasa.webp");
    expect(gridSrcs).toContain("/brand/research-sources-20261008/ambientcg.webp");
    expect(gridSrcs).not.toContain("/brand/illustrated-20260928/storyboard.webp");
    expect(gridSrcs.length).toBe(6);
  });

  it("/about/data 소개에는 제공처 표지를 싣지 않는다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/about/data"]}>
        <SourcesPage />
      </MemoryRouter>,
    );
    expect(container.querySelector("[data-sources-overview]")).not.toBeNull();
    expect(container.querySelectorAll("[data-sources-overview] img")).toHaveLength(0);
  });

  it("바인딩된 디렉터리 카드는 키트 커버 밴드를 달고, 미연결 행은 달지 않는다 (디자인 웨이브 13)", () => {
    renderPage();
    const nasa = screen.getByRole("heading", { name: "NASA Images" }).closest("article");
    const cover = nasa?.querySelector("img");
    expect(cover?.getAttribute("src")).toBe("/brand/research-sources-20261008/nasa.webp");
    expect(cover?.className).toContain("h-32");
    // 경로가 없는 Google Books는 표지를 추정해 붙이지 않는다.
    const google = screen.getByRole("heading", { name: "Google Books" }).closest("article");
    expect(google?.querySelector("img")).toBeNull();
  });

  it("소재 도감 단추는 도감으로, ambientCG 단추는 ambientCG 검색으로 간다", () => {
    renderPage();
    const link = (name: string) => screen.getByRole("link", { name, hidden: true }).getAttribute("href");
    expect(link("무료 배경·소품 소재 도감 열기")).toBe("/research/materials");
    expect(link("ambientCG 소재")).toBe("/research/material-assets");
  });

  it("필터와 결과 목록이 설명 섹션보다 먼저 나온다", () => {
    renderPage();
    const filter = screen.getByRole("searchbox", { name: "제공처·분야·비용·상업 준비 상태 필터" });
    const featureMap = screen.getByRole("heading", { name: "추가 콘텐츠가 실제 제작 흐름으로 이어지는 위치" });
    expect(filter.compareDocumentPosition(featureMap) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const firstCard = screen.getByRole("heading", { name: "Google Books" });
    expect(firstCard.compareDocumentPosition(featureMap) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
