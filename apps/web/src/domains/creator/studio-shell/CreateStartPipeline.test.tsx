// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { STORY_TO_WEBTOON_PIPELINE_MODES } from "@/shared/navigation/webtoon-platform-router-ux-model";
import { CreateStartLearningTools } from "./CreateStartLearningTools";
import { CreateStartPipeline } from "./CreateStartPipeline";
import { clearProductionHandoffContext, readProductionHandoffContext } from "./studio-production-handoff";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}{location.hash}</output>;
}
function toggle(id: string) {
  const element = screen.getByTestId(id);
  if (!(element instanceof HTMLDetailsElement)) throw new Error(`펼침 요소가 없습니다: ${id}`);
  const summary = element.querySelector(":scope > summary");
  if (!summary) throw new Error(`펼침 제목이 없습니다: ${id}`);
  fireEvent.click(summary);
  fireEvent(element, new Event("toggle"));
  return element;
}

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  window.sessionStorage.clear();
  clearProductionHandoffContext();
});
afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  clearProductionHandoffContext();
});

describe("CreateStart의 그림 제작 동선", () => {
  it("일곱 단계에 기존 작업 네 가지를 담고 내보내기 범위를 알려 준다", () => {
    render(<MemoryRouter initialEntries={["/create?section=pipeline"]}><CreateStartPipeline /><LocationProbe /></MemoryRouter>);
    const list = screen.getByRole("list", { name: "제작 순서" });
    const links = within(list).getAllByRole("link");
    const paths = links.map((link) => link.getAttribute("href"));
    expect(paths).toEqual([
      "/story-lab", "/studio/assets/characters/new", "/studio/comic", "/studio/new",
      "/home", "/studio/publish", "/production",
    ]);
    expect(paths).toEqual(expect.arrayContaining(STORY_TO_WEBTOON_PIPELINE_MODES.map((mode) => mode.targetHref)));
    expect(links.map((link) => link.querySelector("strong")?.textContent)).toEqual([
      "기획", "캐릭터·세계", "대본·콘티", "작화", "검수·협업", "저장·내보내기", "연재 관리",
    ]);
    expect(list.querySelectorAll('[data-artwork-concept="true"]')).toHaveLength(7);
    const publish = within(list).getByRole("link", { name: /저장·내보내기.*검수·내보내기 열기/ });
    const note = document.getElementById(publish.getAttribute("aria-describedby") ?? "");
    expect(note?.textContent).toContain("파일 준비만으로 외부에 게시되지 않아요");
    expect(note?.textContent).toContain("업로드·예약은 해당 채널에서 해요");
    toggle("create-production-stages-disclosure");
    expect(screen.getByRole("link", { name: "AI 창작 도우미" }).getAttribute("href")).toBe("/studio/ai-lab");
    const planning = within(list).getByRole("link", { name: /기획.*기획 워크시트 열기/ });
    planning.focus();
    expect(document.activeElement).toBe(planning);
    const artwork = planning.querySelector('[data-artwork-concept="true"]');
    if (!artwork) throw new Error("기획 바로가기의 목적 그림이 없습니다.");
    fireEvent.click(artwork);
    expect(screen.getByTestId("location").textContent).toBe("/story-lab");
  });

  it("영상 도구를 접었다 펴도 원래 작업으로 돌아갈 수 있다", () => {
    render(<MemoryRouter initialEntries={["/create?from=library#steps"]}>
      <CreateStartLearningTools locale="ko"><CreateStartPipeline /></CreateStartLearningTools>
    </MemoryRouter>);
    toggle("create-workflow-disclosure");
    const stageDetails = screen.getByTestId("create-production-stages-disclosure");
    if (!(stageDetails instanceof HTMLDetailsElement)) throw new Error("작업 단계 펼침이 없습니다.");
    expect(stageDetails.open).toBe(false);
    // 닫힌 native details도 자식 DOM은 유지한다. JSDOM의 역할 조회를 화면 가시성으로 해석하지 않는다.
    const mountedNavigation = stageDetails.closest('nav[data-studio-stage-handoff-bar="true"]');
    expect(mountedNavigation).not.toBeNull();
    expect(mountedNavigation?.closest("details")).toBe(screen.getByTestId("create-workflow-disclosure"));
    toggle("create-production-stages-disclosure");
    expect(stageDetails.open).toBe(true);
    const navigation = screen.getByRole("navigation", { name: "웹툰 제작과 연재 관리" });
    expect(navigation).toBe(mountedNavigation);
    expect(navigation.querySelectorAll("[data-handoff-stage-link]")).toHaveLength(7);
    const workflowDetails = toggle("create-workflow-disclosure");
    expect(workflowDetails.open).toBe(false);
    expect(navigation.closest("details:not([open])")).toBe(workflowDetails);
    toggle("create-workflow-disclosure");
    expect(stageDetails.open).toBe(true);
    expect(screen.getByRole("navigation", { name: "웹툰 제작과 연재 관리" })).toBe(navigation);
    const motion = navigation.querySelector('[data-handoff-optional="motion-dubbing"]');
    if (!motion) throw new Error("모션 작업실 이동이 없습니다.");
    // JSDOM의 문서 이동만 막고 실제 인계 클릭 핸들러는 실행한다.
    document.addEventListener("click", (event) => event.preventDefault(), { once: true });
    fireEvent.click(motion);
    expect(readProductionHandoffContext()).toMatchObject({
      activeStageId: "motion-dubbing", previousStageId: "plan-conti", returnHref: "/create?from=library#steps",
    });
  });

  it("영어 설명에서도 게시 범위를 숨기지 않는다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<MemoryRouter><CreateStartPipeline /></MemoryRouter>);
    expect(container.textContent).not.toMatch(/[가-힣]/u);
    const publish = screen.getByRole("link", { name: /Save & export.*Open review and export/ });
    expect(document.getElementById(publish.getAttribute("aria-describedby") ?? "")?.textContent)
      .toContain("Preparing files does not publish them externally");
  });
});
