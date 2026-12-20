// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { FeaturesOverviewPage } from "./FeaturesOverviewPage";
import { FEATURE_OVERVIEW_CATEGORIES } from "./features-overview-data";
import { WORKFLOW_STAGES } from "./public/workflow-stages";

afterEach(() => {
  cleanup();
});

function renderPage() {
  return render(
    <MemoryRouter>
      <FeaturesOverviewPage />
    </MemoryRouter>,
  );
}

/** 접근 이름은 "이름 + 설명 + 사용 조건"이라 이름으로 시작하는 링크만 특정한다. */
function itemLink(container: HTMLElement, name: string): HTMLElement {
  return within(container).getByRole("link", {
    name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}`),
  });
}

describe("FeaturesOverviewPage", () => {
  it("제목과 규모 수치(작품 정보·플랫폼)를 보여 준다", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { level: 1, name: "기능" }),
    ).toBeTruthy();
    expect(screen.getByText("60,234")).toBeTruthy();
    expect(screen.getByText("외부 플랫폼 작품 정보")).toBeTruthy();
    expect(screen.getByText("카탈로그에 담긴 플랫폼")).toBeTruthy();
  });

  it("작품 정보 건수는 수집 스냅샷의 웹툰·웹소설 구성으로, 플랫폼은 정의된 수와 카탈로그에 담긴 수로 나눠 밝힌다", () => {
    renderPage();
    // 플랫폼 칸은 정의된 20곳이 아니라 카탈로그에 실제로 담긴 18곳이다.
    const platformTile = screen.getByText("카탈로그에 담긴 플랫폼").parentElement;
    expect(platformTile).not.toBeNull();
    expect(within(platformTile as HTMLElement).getByText("18")).toBeTruthy();
    expect(screen.queryByText("작품을 모으는 플랫폼")).toBeNull();

    const factsSection = screen.getByRole("region", { name: "서비스 규모" });
    const note = within(factsSection).getByText(/수집 스냅샷 기준/u);
    expect(note.textContent).toContain("2026-06-27");
    expect(note.textContent).toContain("웹툰 11,914건");
    expect(note.textContent).toContain("웹소설 48,320건");
    expect(note.textContent).toContain("정의된 플랫폼은 20곳");
    expect(note.textContent).toContain("18곳");
  });

  it("문서 제목을 기능 지도로 정한다", () => {
    renderPage();
    expect(document.title).toContain("전체 기능 지도");
  });

  it("모든 카테고리 섹션과 항목 링크가 데이터 그대로 렌더된다", () => {
    const { container } = renderPage();
    for (const category of FEATURE_OVERVIEW_CATEGORIES) {
      const section = container.querySelector(`#features-${category.id}`);
      expect(section, category.id).toBeTruthy();
      expect(
        within(section as HTMLElement).getByRole("heading", { name: category.title.ko }),
      ).toBeTruthy();
      for (const item of category.items) {
        const link = itemLink(section as HTMLElement, item.name.ko);
        expect(link.getAttribute("href"), `${category.id} / ${item.href}`).toBe(item.href);
      }
    }
  });

  it("리다이렉트 별칭 대신 정본 경로로 이어지고 같은 화면의 카드가 둘로 나뉘지 않는다", () => {
    const { container } = renderPage();
    for (const alias of ["/shaper", "/brush-lab", "/challenges", "/creator-hub"]) {
      expect(container.querySelector(`a[href="${alias}"]`), alias).toBeNull();
    }
    expect(container.querySelectorAll('a[href="/studio/assets/characters/new"]')).toHaveLength(1);
    expect(container.querySelector('a[href="/studio/assets/brushes/new"]')).not.toBeNull();
    expect(container.querySelector('a[href="/showcase/challenges"]')).not.toBeNull();
  });

  it("실험·베타·데스크톱 권장·로그인 필요를 라우트 메타데이터에서 읽어 카드에 표시한다", () => {
    const { container } = renderPage();
    const badgeTexts = (name: string): string[] =>
      [...itemLink(container, name).querySelectorAll("small")].map((badge) => badge.textContent ?? "");

    expect(badgeTexts("AI 크리에이티브 디렉터")).toEqual(["실험"]);
    expect(badgeTexts("포즈 스튜디오")).toEqual(["베타", "데스크톱 권장"]);
    expect(badgeTexts("2D→3D 리프트")).toEqual(["실험", "데스크톱 권장"]);
    expect(badgeTexts("세계관 랩")).toEqual(["베타"]);
    expect(badgeTexts("API 키 허브")).toEqual(["로그인 필요"]);
    expect(badgeTexts("게시 정보 파일")).toEqual(["로그인 필요"]);
    // 안정 공개 기능에는 배지를 붙이지 않는다.
    expect(badgeTexts("드로잉 캔버스")).toEqual([]);
    expect(badgeTexts("PDF 워크벤치")).toEqual([]);
  });

  it("영역 바로가기 앵커가 모든 카테고리를 가리킨다", () => {
    renderPage();
    const nav = screen.getByRole("navigation", { name: "영역 바로가기" });
    for (const category of FEATURE_OVERVIEW_CATEGORIES) {
      const anchor = within(nav).getByRole("link", { name: category.title.ko });
      expect(anchor.getAttribute("href")).toBe(`#features-${category.id}`);
    }
  });

  it("안내 영역이 제작 과정·기술과 신뢰·제품 원칙·홍보영상으로 이어진다", () => {
    const { container } = renderPage();
    const guide = container.querySelector("#features-guide");
    expect(guide).toBeTruthy();
    for (const href of ["/about", "/product-tour", "/brand-film", "/about/workflow", "/about/technology", "/about/principles"]) {
      expect(guide?.querySelector(`a[href="${href}"]`), href).not.toBeNull();
    }
  });

  it("전체 목록은 사이트맵으로 위임하는 하단 안내가 있다", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { name: "찾는 기능이 여기 없나요?" }),
    ).toBeTruthy();
    const cta = screen.getByRole("link", { name: /사이트맵에서 전체 찾기/u });
    expect(cta.getAttribute("href")).toBe("/sitemap");
  });

  it("제작 5단계를 영역 지도와 같은 원본으로 보여 주고 각 단계 작업공간으로 이어진다", () => {
    const { container } = renderPage();
    expect(
      screen.getByRole("heading", { name: "기획부터 출고·독자 발견까지 다섯 단계" }),
    ).toBeTruthy();
    expect(WORKFLOW_STAGES).toHaveLength(5);
    const toolbar = screen.getByRole("toolbar", { name: "기획부터 출고·독자 발견까지 다섯 단계" });
    expect(within(toolbar).getAllByRole("button")).toHaveLength(5);
    for (const stage of WORKFLOW_STAGES) {
      const tab = within(toolbar).getByRole("button", { name: stage.ko.tab });
      fireEvent.click(tab);
      expect(tab.getAttribute("aria-pressed")).toBe("true");
      expect(container.querySelectorAll("[data-testid^=features-workflow-stage-]")).toHaveLength(1);
      const card = container.querySelector(`[data-testid="features-workflow-stage-${stage.id}"]`);
      expect(card, stage.id).toBeTruthy();
      expect(within(card as HTMLElement).getByRole("heading", { name: stage.ko.title })).toBeTruthy();
      expect((card as HTMLElement).querySelector(`[data-visual-purpose="${stage.art}"]`)).toBeTruthy();
      // 단계 카드는 작업공간 링크를 중복하지 않고, 해당 단계를 여는
      // 제작 과정 딥링크(?stage=)로 이어진다.
      expect(
        within(card as HTMLElement).getByRole("link", { name: "제작 과정에서 보기" }).getAttribute("href"),
      ).toBe(`/about/workflow?stage=${stage.id}`);
      for (const output of stage.ko.outputs) {
        expect((card as HTMLElement).textContent).toContain(output);
      }
    }
    const last = within(toolbar).getByRole("button", { name: "출고·독자 발견" });
    const first = within(toolbar).getByRole("button", { name: "기획·콘티" });
    fireEvent.keyDown(last, { key: "ArrowRight" });
    expect(document.activeElement).toBe(first);
    expect(first.getAttribute("aria-pressed")).toBe("true");
    expect(WORKFLOW_STAGES.find((stage) => stage.id === "review")?.href).toBe("/production/projects/sample-project/review");
    expect(
      screen.getByRole("link", { name: "제작 과정 자세히 보기" }).getAttribute("href"),
    ).toBe("/about/workflow");
  });

  it("3D와 검수에서만 실제 예시 화면을 쓰고, 이미지 오류가 나도 선택한 단계와 링크를 유지한다", () => {
    const { container } = renderPage();
    const toolbar = screen.getByRole("toolbar", { name: "기획부터 출고·독자 발견까지 다섯 단계" });
    expect(container.querySelector("[data-product-preview]")).toBeNull();
    fireEvent.click(within(toolbar).getByRole("button", { name: "3D·소재·리서치" }));
    expect(container.querySelector("[data-product-preview=world] img")?.getAttribute("src")).toMatch(/character-workbench-720/);
    fireEvent.click(within(toolbar).getByRole("button", { name: "검수·연재 협업" }));
    const review = container.querySelector("[data-product-preview=review] img");
    expect(review?.getAttribute("src")).toMatch(/storyboard-compare/);
    expect(screen.getByText("샘플 검수 화면: 선화·명암과 콘티를 나란히 비교")).toBeTruthy();
    expect(review).not.toBeNull();
    fireEvent.error(review as HTMLElement);
    expect(container.querySelector("[data-product-preview]")).toBeNull();
    const card = screen.getByTestId("features-workflow-stage-review");
    expect(card.querySelector("[data-artwork-concept=true]")).not.toBeNull();
    expect(within(card).getByRole("link", { name: "제작 과정에서 보기" }).getAttribute("href")).toBe("/about/workflow?stage=review");
  });

  it("기능 지도 내려받기 구역이 PDF·DOCX·Markdown 버튼을 보여 준다", () => {
    renderPage();
    expect(
      screen.getByRole("heading", { name: "기능 지도를 문서로 내려받기" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "PDF로 내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "DOCX로 내려받기" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Markdown으로 내려받기" })).toBeTruthy();
  });
});
