// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";

import { clearProductionHandoffContext } from "./studio-production-handoff";
import { StudioStageHandoffBar } from "./StudioStageHandoffBar";

const barSource = readFileSync(
  resolve(process.cwd(), "apps/web/src/domains/creator/studio-shell/StudioStageHandoffBar.tsx"),
  "utf8",
);

beforeEach(() => {
  window.sessionStorage.clear();
  clearProductionHandoffContext();
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  clearProductionHandoffContext();
  useI18n.setState({ lang: "ko" });
});

describe("StudioStageHandoffBar", () => {
  it("작화 다음에 검수를 열고 선택 도구는 일곱 단계와 구분한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioStageHandoffBar currentStageId="main-studio" projectId="p1" projectTitle="별빛 컷툰" cutCount={8} />
      </MemoryRouter>,
    );

    const nav = screen.getByRole("navigation", { name: "웹툰 제작과 연재 관리" });
    const list = within(nav).getByRole("list", { name: "제작 순서" });
    expect(list.querySelectorAll("[data-handoff-stage]")).toHaveLength(7);

    expect(nav.querySelector('[data-handoff-next-link]')?.getAttribute("href")).toBe("/studio/p/p1/review?view=inbox");
    expect(nav.querySelectorAll('[aria-current="step"]')).toHaveLength(1);
    expect(nav.querySelector('[aria-current="step"]')?.textContent).toContain("작화");
    expect(list.querySelector("[data-handoff-optional]")).toBeNull();
    expect(container.querySelector('[data-handoff-stage-link="plan-conti"]')?.getAttribute("href")).toBe("/story-lab");
    expect(container.querySelector('[data-handoff-stage-secondary="plan-conti"]')?.getAttribute("href")).toBe("/create?intent=my-story");
    expect(container.querySelector('[data-handoff-stage-secondary="easy-stage-3d"]')?.getAttribute("href")).toContain("/studio/easy-comic");
    expect(container.querySelector('[data-handoff-stage-secondary="bg3d"]')?.getAttribute("href")).toContain("/studio/bg3d");
    expect(container.querySelector('[data-handoff-stage-link="main-studio"]')?.getAttribute("href")).toContain("/studio");
    expect(container.querySelector('[data-handoff-stage-link="easy-stage-3d"]')?.getAttribute("href")).toContain("/studio/comic");
    expect(container.querySelector('[data-handoff-optional="motion-dubbing"]')?.getAttribute("href")).toContain("/studio/motion-webtoon");
    expect(container.querySelector('[data-handoff-optional="promo-cards"]')?.getAttribute("href")).toContain("/showcase/promo");
    expect(container.querySelector('[data-handoff-stage-link="publish-release"]')?.getAttribute("href")).toBe("/studio/p/p1/export?view=preflight");
  });

  it("records session context on click and offers a 1-click return action on the destination stage", () => {
    const first = render(
      <MemoryRouter initialEntries={["/create?intent=my-story"]}>
        <StudioStageHandoffBar currentStageId="plan-conti" ideaSummary="비 오는 헌책방" cutCount={6} />
      </MemoryRouter>,
    );
    fireEvent.click(first.container.querySelector('[data-handoff-stage-link="easy-stage-3d"]')!);
    first.unmount();

    const second = render(
      <MemoryRouter initialEntries={["/studio/easy-comic"]}>
        <StudioStageHandoffBar currentStageId="easy-stage-3d" />
      </MemoryRouter>,
    );
    const returnLink = second.container.querySelector('[data-handoff-return-link="true"]');
    expect(returnLink).not.toBeNull();
    expect(returnLink?.getAttribute("href")).toBe("/create?intent=my-story");
    expect(returnLink?.textContent).toContain("기획 돌아가기");
  });

  it("다른 원고를 여는 동안 예전 원고로 돌아가는 링크를 보여주지 않는다", () => {
    const start = render(
      <MemoryRouter initialEntries={["/studio/p/book1/review"]}>
        <StudioStageHandoffBar currentStageId="team-review" projectId="book1" projectTitle="첫 번째 작품" />
      </MemoryRouter>,
    );
    fireEvent.click(start.container.querySelector('[data-handoff-stage-link="main-studio"]')!);
    start.unmount();
    const library = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioStageHandoffBar currentStageId="main-studio" />
      </MemoryRouter>,
    );
    expect(library.container.querySelector("[data-handoff-return-link]")).toBeNull();
    expect(library.container.textContent).not.toContain("첫 번째 작품");
  });

  it("renders clean English copy with zero stray Korean characters and preserves Calm Atelier tokens", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioStageHandoffBar currentStageId="main-studio" />
      </MemoryRouter>,
    );
    expect(container.textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(barSource).toContain("min-h-11");
    expect(barSource).toContain("[word-break:keep-all]");
    expect(barSource).toContain("tabular-nums");
    expect(barSource).not.toContain("Sparkles");
    expect(barSource).not.toContain("transition-all");
  });
});
