// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { ProductionSampleJourneyGuide } from "./ProductionSampleJourneyGuide";
import type { ProductionSampleLocation } from "./production-sample-journey";

afterEach(() => cleanup());

function renderGuide(location: ProductionSampleLocation) {
  return render(
    <MemoryRouter>
      <ProductionSampleJourneyGuide location={location} />
    </MemoryRouter>,
  );
}

describe("ProductionSampleJourneyGuide", () => {
  it("labels the sample as example data that stays in this browser", () => {
    renderGuide("overview");
    expect(screen.getByRole("heading", { name: "밤의 우편배달부 · 함께 만드는 순서" })).toBeTruthy();
    expect(screen.getByText("샘플 프로젝트")).toBeTruthy();
    expect(screen.getByText(/사람, 일정, 원고는 모두 예시예요/u)).toBeTruthy();
    expect(screen.getByText(/새로고침하면 처음 상태로 돌아가요/u)).toBeTruthy();
    expect(screen.getByText("예시 데이터 · 새로고침하면 초기화")).toBeTruthy();
    expect(screen.getByText(/바꾼 내용은 이 탭에서만 남고/u)).toBeTruthy();
  });

  it("follows the production flow and marks the current step from the address", () => {
    renderGuide("production");
    // 개요가 아닌 화면에서는 체험 순서가 접혀 있어 세로 공간을 아낀다.
    fireEvent.click(screen.getByText("체험 순서 보기"));
    const steps = within(screen.getByRole("list", { name: "체험 순서" })).getAllByRole("link");
    expect(steps.map((link) => link.getAttribute("href"))).toEqual([
      "/production/projects/sample-project/overview",
      "/production/projects/sample-project/production",
      "/production/projects/sample-project/episodes/episode-12",
      "/production/projects/sample-project/manuscripts",
      "/production/projects/sample-project/review",
      "/production/projects/sample-project/handoff?episode=episode-12",
      "/production/projects/sample-project/settings",
    ]);
    expect(steps[1]?.getAttribute("aria-current")).toBe("step");
    expect(screen.getByRole("link", { name: /다음 · 12화 검수/u }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-12");
  });

  it.each([11, 12, 13])("예시 %i화의 안내와 현재 위치 링크는 같은 회차를 가리킨다", (number) => {
    render(<MemoryRouter>
      <ProductionSampleJourneyGuide location="episode-room" episodeId={`episode-${number}`} />
    </MemoryRouter>);
    expect(screen.getByRole("heading", { name: `밤의 우편배달부 · ${number}화` })).toBeTruthy();
    fireEvent.click(screen.getByText("체험 순서 보기"));
    const current = screen.getByRole("list", { name: "체험 순서" }).querySelector('[aria-current="step"]');
    expect(current?.getAttribute("href")).toBe(`/production/projects/sample-project/episodes/episode-${number}`);
    expect(current?.textContent).toContain(`${number}화`);
  });

  it("검수 다음에는 같은 샘플 회차의 인계·수락 흐름을 연다", () => {
    const view = renderGuide("review");
    expect(screen.getByRole("link", { name: /다음 · 인계·수락/u }).getAttribute("href"))
      .toBe("/production/projects/sample-project/handoff?episode=episode-12");
    view.unmount();
    renderGuide("handoff");
    fireEvent.click(screen.getByText("체험 순서 보기"));
    const current = screen.getByRole("list", { name: "체험 순서" }).querySelector('[aria-current="step"]');
    expect(current?.getAttribute("href")).toBe("/production/projects/sample-project/handoff?episode=episode-12");
    expect(current?.textContent).toContain("인계·수락");
    expect(screen.getByText("6/7")).toBeTruthy();
  });

  it("안내 마지막 단계는 협업 완료로 표시하지 않고 내 프로젝트로 이어간다", () => {
    const view = renderGuide("planning");
    expect(screen.getByRole("link", { name: /체험 시작 · 개요/u }).getAttribute("href"))
      .toBe("/production/projects/sample-project/overview");
    view.unmount();
    renderGuide("settings");
    expect(screen.getByRole("link", { name: "내 프로젝트로 이어가기" }).getAttribute("href")).toBe("/production");
    expect(screen.queryByText(/체험 끝/u)).toBeNull();
  });
});
