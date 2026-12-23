// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { ProductionProjectNav } from "./ProductionProjectNav";
import type { EpisodeStageId, ProductionProjectSurface } from "./production-project-surfaces";

afterEach(cleanup);

const STAGE_GROUP_LABELS = ["기획", "콘티", "작화", "식자·연출", "검수", "게시", "운영"] as const;
const ALL_GROUP_LABELS = ["한눈에", ...STAGE_GROUP_LABELS, "관리"] as const;

function renderNav(
  props: { readonly surface: ProductionProjectSurface | null; readonly currentStageId?: EpisodeStageId | null; readonly projectId?: string },
): HTMLElement {
  render(
    <MemoryRouter>
      <ProductionProjectNav projectId={props.projectId ?? "p-1"} surface={props.surface} currentStageId={props.currentStageId} />
    </MemoryRouter>,
  );
  const nav = screen.getByRole("navigation", { name: "프로젝트 메뉴" });
  // 닫힌 동안에는 지금 화면 이름 하나뿐이고 링크를 늘어놓지 않는다.
  expect(within(nav).queryByRole("link")).toBeNull();
  fireEvent.click(within(nav).getByRole("button", { name: /화면 고르기$/u }));
  return screen.getByRole("dialog", { name: "화면 고르기" });
}

function group(nav: HTMLElement, label: string): HTMLElement {
  return within(nav).getByRole("group", { name: label });
}

describe("ProductionProjectNav (화면 고르기 판)", () => {
  it("이름표에 지금 화면 이름이 보인다", () => {
    renderNav({ surface: "schedule" });
    cleanup();
    render(<MemoryRouter><ProductionProjectNav projectId="p-1" surface="schedule" /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "일정, 화면 고르기" }).textContent).toContain("일정");
  });

  it("개요를 맨 앞에 두고 일곱 단계와 관리를 흐름 순서로 모두 펼쳐 보인다", () => {
    const nav = renderNav({ surface: "overview" });
    expect(within(nav).getAllByRole("group").map((element) => element.getAttribute("aria-label"))).toEqual([...ALL_GROUP_LABELS]);
    const overview = within(nav).getAllByRole("link")[0];
    expect(overview?.getAttribute("href")).toBe("/production/projects/p-1/overview");
    expect(overview?.closest('[role="group"]')).toBe(group(nav, "한눈에"));
    // 어느 묶음도 한 번 더 펼 필요가 없다.
    expect(nav.querySelector("details")).toBeNull();
    for (const label of ALL_GROUP_LABELS) expect(within(group(nav, label)).getAllByRole("link").length).toBeGreaterThan(0);
  });

  it("지금 단계를 하나만 표시한다", () => {
    const nav = renderNav({ surface: "overview", currentStageId: "review" });
    const marked = within(nav).getAllByText("지금 단계");
    expect(marked).toHaveLength(1);
    expect(marked[0]?.closest('[role="group"]')).toBe(group(nav, "검수"));
  });

  it("관리 화면에서도 현재 화면 링크가 관리 묶음에 표시된다", () => {
    const nav = renderNav({ surface: "rights", currentStageId: "art" });
    const rights = within(group(nav, "관리")).getByRole("link", { name: /계약·정산/u });
    expect(rights.getAttribute("aria-current")).toBe("page");
  });

  it("aria-current는 현재 화면 링크에만 붙고, 전용 화면이 없는 단계의 바로가기에는 붙지 않는다", () => {
    const nav = renderNav({ surface: "manuscripts" });
    const current = within(nav).getAllByRole("link").filter((link) => link.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]?.closest('[role="group"]')).toBe(group(nav, "작화"));
    // 식자·연출의 바로가기도 원고 화면으로 가지만 현재 위치 표시는 작화의 전용 링크가 맡는다.
    const lettering = within(group(nav, "식자·연출")).getByRole("link");
    expect(lettering.getAttribute("href")).toBe("/production/projects/p-1/manuscripts");
    expect(lettering.getAttribute("aria-current")).toBeNull();
  });

  it("전용 화면이 없는 단계는 단계 정의의 첫 행동으로 이어지는 링크 하나를 둔다", () => {
    const nav = renderNav({ surface: "overview" });
    const lettering = within(group(nav, "식자·연출")).getAllByRole("link");
    expect(lettering).toHaveLength(1);
    expect(lettering[0]?.textContent).toContain("원고 확인하기");
    const publish = within(group(nav, "게시")).getAllByRole("link");
    expect(publish).toHaveLength(1);
    expect(publish[0]?.textContent).toContain("회차 게시 설정");
    // 프로젝트 밖 경로는 그대로 쓴다.
    expect(publish[0]?.getAttribute("href")).toBe("/studio/publish");
  });

  it("프로젝트 id는 경로에 안전하게 인코딩된다", () => {
    const nav = renderNav({ surface: "overview", projectId: "작품 1/ep" });
    const planning = within(group(nav, "기획")).getByRole("link");
    expect(planning.getAttribute("href")).toBe(`/production/projects/${encodeURIComponent("작품 1/ep")}/planning`);
  });

  it("화면을 고르면 판이 닫힌다", () => {
    const nav = renderNav({ surface: "overview" });
    fireEvent.click(within(group(nav, "기획")).getByRole("link"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
