// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { CreatorEcosystemPage } from "./CreatorEcosystemPage";
import { SAMPLE_ILLUSTRATIONS } from "./creator-ecosystem-model";

function renderPage() {
  return render(
    <MemoryRouter>
      <CreatorEcosystemPage />
    </MemoryRouter>,
  );
}

/** 구역 줄은 접혀 있다. 단추를 눌러 펼친 뒤 읽는다. */
function sectionTabs() {
  const picker = screen.getByRole("button", { name: /^구역 고르기/u });
  if (picker.getAttribute("aria-expanded") === "false") fireEvent.click(picker);
  return within(screen.getByRole("tablist", { name: "작업대 바로가기" }));
}
const tabs = () => sectionTabs().getAllByRole("tab");
const openSection = (name: string) => fireEvent.click(sectionTabs().getByRole("tab", { name }));

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});

afterEach(cleanup);

describe("CreatorEcosystemPage", () => {
  it("열한 구역을 탭으로 나눠 처음에는 샘플 작품 구역 하나만 보여 준다", () => {
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "창작 생태계" })).toBeTruthy();
    expect(screen.queryByRole("tablist")).toBeNull();

    expect(tabs()).toHaveLength(11);
    expect(tabs()[0]?.getAttribute("aria-selected")).toBe("true");
    // 보이는 패널은 하나이고, 탭과 이름으로 연결된다.
    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe("ecosystem-samples");
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs()[0]?.id);
    expect(screen.getAllByRole("tabpanel")).toHaveLength(1);
    // 나머지 구역은 사라지지 않고 숨겨져만 있다(입력 초안 보존).
    expect(document.getElementById("ecosystem-preflight")?.hasAttribute("hidden")).toBe(true);
    expect(document.querySelectorAll("section[role='tabpanel']")).toHaveLength(11);
  });

  it("탭을 누르면 그 구역만 보이고, 구역을 오가도 쓰던 입력은 남는다", () => {
    renderPage();
    openSection("원고 검수");
    expect(screen.getByRole("tabpanel").id).toBe("ecosystem-preflight");
    // 고르면 줄이 접히고 초점은 고르는 단추로 돌아온다.
    expect(screen.queryByRole("tablist")).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^구역 고르기, 지금 원고 검수 \d+\/\d+$/u }));
    expect(window.location.hash).toBe("#ecosystem-preflight");

    const source = within(screen.getByRole("tabpanel")).getByRole("textbox");
    fireEvent.change(source, { target: { value: "{\"draft\":true}" } });

    openSection("베타 독자");
    expect(screen.getByRole("tabpanel").id).toBe("ecosystem-beta");
    openSection("원고 검수");
    expect(within(screen.getByRole("tabpanel")).getByRole("textbox")).toHaveProperty("value", "{\"draft\":true}");
  });

  it("샘플마다 마켓이 읽는 검색어로 선택한 배경을 전달한다", () => {
    window.history.replaceState(null, "", "/#ecosystem-illustrations");
    renderPage();
    const links = within(screen.getByRole("tabpanel")).getAllByRole("link", { name: /마켓에서 배경으로 사용$/u });
    expect(links).toHaveLength(8);
    const destinations = links.map((link) => new URL(link.getAttribute("href") ?? "", window.location.origin));
    for (const destination of destinations) {
      expect(destination.pathname).toBe("/market/browse");
      expect(destination.searchParams.get("kind")).toBe("asset");
      expect(destination.searchParams.has("search")).toBe(false);
    }
    expect(destinations.map((destination) => destination.searchParams.get("q")))
      .toEqual(SAMPLE_ILLUSTRATIONS.map((sample) => sample.marketSearch));
  });

  it("다른 화면의 해시 링크로 들어오면 그 구역을 연다", () => {
    window.history.replaceState(null, "", "/#ecosystem-beta");
    renderPage();
    expect(sectionTabs().getByRole("tab", { selected: true }).textContent).toContain("베타 독자");
    expect(screen.getByRole("tabpanel").id).toBe("ecosystem-beta");
  });

  it("베타 독자 구역에서 기존 응답 가져오기와 함께 회차별 독자 피드백 요약을 쓸 수 있다", () => {
    window.history.replaceState(null, "", "/#ecosystem-beta");
    renderPage();
    const panel = screen.getByRole("tabpanel");
    expect(panel.id).toBe("ecosystem-beta");
    expect(within(panel).getByText("응답 가져오기")).toBeTruthy();
    expect(within(panel).getByRole("heading", { level: 3, name: "회차별 독자 피드백 요약" })).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: /예시 응답으로 체험하기/u }));
    expect(within(panel).getByRole("article")).toBeTruthy();
    // 다른 구역으로 갔다 와도 가져온 응답은 남는다(구역은 숨겨질 뿐 사라지지 않는다).
    openSection("원고 검수");
    openSection("베타 독자");
    expect(within(screen.getByRole("tabpanel")).getByRole("article")).toBeTruthy();
  });

  it("샘플 그림을 누르면 필요한 장면 팩이 작업대에 들어가고 고른 표시가 남는다", () => {
    renderPage();
    const sample = screen.getByRole("button", { name: /^사라진 마지막 빵/u });
    expect(sample.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(sample);
    expect(sample.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("status").some((node) => node.textContent?.includes("장면 팩을 작업대에 추가했어요"))).toBe(true);
    openSection("장면 팩");
    expect(within(screen.getByRole("tabpanel")).getByRole("button", { name: /^골목 추격.*추가됨$/u }).getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("tabpanel")).getByRole("button", { name: /^카페 2인 대화/u }).getAttribute("aria-pressed")).toBe("false");
  });

  it("마지막 구역에는 이전 이동만, 첫 구역에는 다음 이동만 둔다", () => {
    renderPage();
    const footer = () => screen.getByRole("navigation", { name: "이전·다음 구역" });
    expect(within(footer()).queryByRole("button", { name: /^이전/u })).toBeNull();
    fireEvent.click(within(footer()).getByRole("button", { name: "다음 · 샘플 그림" }));
    expect(screen.getByRole("tabpanel").id).toBe("ecosystem-illustrations");
    fireEvent.keyDown(sectionTabs().getByRole("tab", { selected: true }), { key: "End" });
    expect(screen.getByRole("tabpanel").id).toBe("ecosystem-read-create");
    expect(within(footer()).queryByRole("button", { name: /^다음/u })).toBeNull();
  });
});
