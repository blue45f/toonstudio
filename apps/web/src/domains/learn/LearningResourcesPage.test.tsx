// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { openMoreItem } from "./learn-scene-head.test-support";
import { LearningResourcesPage } from "./LearningResourcesPage";
import { CURATED_LEARNING_RESOURCES } from "./learning-resources";
import { useI18n } from "@/shared/lib/i18n";

afterEach(() => {
  cleanup();
});

function LibraryHistory() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="library-location">{location.search}{location.hash}</output>
      <button type="button" onClick={() => navigate(-1)}>뒤로 복귀</button>
    </>
  );
}

describe("강좌·자료 라이브러리 접근성 및 스킬트리 토글", () => {
  it.each([
    ["storyboard-pacing", "story", "storyboard"],
    ["anatomy-croquis", "artist", "drawing"],
    ["bg3d-perspective", "artist", "background"],
    ["color-lighting", "artist", "color"],
  ])("%s 분야는 실제 직군과 제작 단계로 검색한다", (track, role, step) => {
    const { container } = render(<MemoryRouter initialEntries={["/learn/resources"]}><LearningResourcesPage /></MemoryRouter>);
    fireEvent.click(screen.getByTestId(`learn-resources-rea-track-${track}`));
    expect(screen.getByLabelText<HTMLSelectElement>("직군").value).toBe(role);
    expect(screen.getByLabelText<HTMLSelectElement>("제작 단계").value).toBe(step);
    const titles = Array.from(container.querySelectorAll(".academy-resource-card h2"), (heading) => heading.textContent);
    const matches = CURATED_LEARNING_RESOURCES.filter((item) =>
      item.roles.some((itemRole) => itemRole === role) && item.steps.some((itemStep) => itemStep === step));
    expect(matches.length).toBeGreaterThan(0);
    expect(titles.sort()).toEqual(matches.map((item) => item.title).sort());
  });

  it("기존 분야 주소·뒤로 가기·필터 초기화에서 현재 선택과 복귀 정보를 유지한다", () => {
    render(
      <MemoryRouter initialEntries={["/learn/resources?from=studio&track=color-lighting&role=color&step=coloring#back"]}>
        <LearningResourcesPage />
        <LibraryHistory />
      </MemoryRouter>,
    );
    const track = screen.getByTestId("learn-resources-rea-track-color-lighting");
    expect(screen.getByLabelText<HTMLSelectElement>("제작 단계").value).toBe("color");
    fireEvent.change(screen.getByLabelText("제작 단계"), { target: { value: "drawing" } });
    expect(track.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(screen.getByRole("button", { name: "뒤로 복귀" }));
    expect(track.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "필터 초기화" }));
    expect(screen.getByTestId("library-location").textContent).toBe("?from=studio#back");
    fireEvent.click(screen.getByRole("checkbox", { name: "바로 실습할 수 있는 자료만" }));
    const expected = CURATED_LEARNING_RESOURCES.filter((item) => item.practicePath);
    const links = screen.getAllByRole("link", { name: /바로 실습/u });
    expect(document.querySelectorAll(".academy-resource-card")).toHaveLength(expected.length);
    expect(links.map((link) => link.getAttribute("href")).sort()).toEqual(expected.map((item) => item.practicePath).sort());
    expect(links.every((link) => link.getAttribute("target") === "_blank")).toBe(true);
  });

  it("해당 분야에 실습 링크가 없으면 분야를 유지한 채 실습 조건만 해제한다", () => {
    render(
      <MemoryRouter initialEntries={["/learn/resources?track=color-lighting&practice=1"]}>
        <LearningResourcesPage />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /이 조건의 자료 \d+개 보기/u }));
    expect(screen.getByLabelText<HTMLSelectElement>("제작 단계").value).toBe("color");
    expect(screen.getByLabelText<HTMLInputElement>("바로 실습할 수 있는 자료만").checked).toBe(false);
    expect(document.querySelector(".academy-resource-card")).toBeTruthy();
  });

  it("영어에서도 새 목적 이름으로 분야를 선택하고 자료 필터 상태를 알 수 있다", () => {
    const originalLanguage = useI18n.getState().lang;
    useI18n.setState({ lang: "en" });
    try {
      render(<MemoryRouter initialEntries={["/learn/resources"]}><LearningResourcesPage /></MemoryRouter>);
      const area = screen.getByRole("group", { name: "Find lessons for your work" });
      expect(within(area).getByRole("group", { name: "Practice area" })).toBeTruthy();
      fireEvent.click(within(area).getByRole("button", { name: "Color and lighting" }));
      expect(screen.getByTestId("learn-resources-rea-skilltree-status").textContent).toContain("Showing resources for working with color and light");
      expect(area.textContent).not.toContain("REA");
    } finally { cleanup(); useI18n.setState({ lang: originalLanguage }); }
  });

  it("스킬트리 그룹 시맨틱(role=group), aria-pressed, min-h-11/data-own-control-size, 포커스 링 및 대비 클래스를 검증한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/learn/resources"]}>
        <LearningResourcesPage />
      </MemoryRouter>,
    );

    const root = container.querySelector(".academy-resources-page");
    expect(root?.hasAttribute("data-own-control-size")).toBe(true);

    const skilltreeBar = screen.getByTestId("learn-resources-rea-skilltree-bar");
    expect(skilltreeBar.getAttribute("role")).toBe("group");
    expect(skilltreeBar.hasAttribute("data-own-control-size")).toBe(true);

    // role 없는 div에 aria-label만 부여된 요소가 없어야 한다 (aria-prohibited-attr 방지)
    const labeledDivsWithoutRole = container.querySelectorAll("div[aria-label]:not([role])");
    expect(labeledDivsWithoutRole).toHaveLength(0);

    const trackGroup = within(skilltreeBar).getByRole("group", { name: "연습 분야" });
    const trackButtons = within(trackGroup).getAllByRole("button");
    expect(trackButtons).toHaveLength(4);
    for (const btn of trackButtons) {
      expect(btn.className).toContain("min-h-11");
      expect(btn.className).toContain("focus-visible:outline-2");
      expect(btn.className).not.toContain("text-white");
    }
    expect(trackButtons[0]?.getAttribute("aria-pressed")).toBe("true");
    // 고른 단추는 CSS의 aria-pressed 규칙이 옅은 강조 바탕과 본문 글자색으로 구분한다.
    const rowCss = readFileSync(resolve(process.cwd(), "apps/web/src/domains/learn/learn-filter-row.css"), "utf8");
    expect(rowCss).toMatch(/> button\[aria-pressed="true"\] \{[^}]*background: var\(--color-accent-soft\);[^}]*color: var\(--color-fg\);/u);

    fireEvent.click(screen.getByTestId("learn-resources-rea-track-anatomy-croquis"));
    expect(screen.getByTestId("learn-resources-rea-track-anatomy-croquis").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("learn-resources-rea-track-storyboard-pacing").getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByTestId("learn-resources-rea-skilltree-status").textContent).toContain("인체의 움직임과 선 그리기");

    fireEvent.click(screen.getByTestId("learn-resources-rea-track-storyboard-pacing"));
    expect((screen.getByLabelText("직군") as HTMLSelectElement).value).toBe("story");
    expect((screen.getByLabelText("제작 단계") as HTMLSelectElement).value).toBe("storyboard");

    const resetButton = screen.getByRole("button", { name: "필터 초기화" });
    expect(resetButton.className).toContain("min-h-11");
    expect(resetButton.className).toContain("focus-visible:outline-2");

    expect(openMoreItem("수업으로 묶기").getAttribute("href")).toBe("/learn/classroom");
  });
});
