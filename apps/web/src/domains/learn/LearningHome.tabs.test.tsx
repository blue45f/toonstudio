// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it } from "vitest";

import { LESSONS } from "./learning-content";
import { LearningHome } from "./LearningHome";

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname}{location.search}</output>;
}

// 탭 허브는 /learn 장면 첫 화면의 ⋯ → 학습 설정(/learn?view=today)으로 옮겨졌다.
function renderHome(entry = "/learn?view=today") {
  return render(<MemoryRouter initialEntries={[entry]}><LearningHome /><LocationProbe /></MemoryRouter>);
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("학습 홈 탭 구성", () => {
  it("첫 세 컷 예제에서 간격을 바꿔 실습으로 이어 가고 초기화하면 원래 주소를 쓴다", () => {
    const { container } = renderHome();
    const feature = screen.getByRole("region", { name: LESSONS[0].title });
    const preview = within(feature);
    const start = preview.getByRole("link", { name: "시작하기" }).getAttribute("href");
    const slider = preview.getByRole("slider", { name: "컷 사이 간격" });
    const art = container.querySelector(".learn-pacing-strip img");
    if (!art) throw new Error("첫 수업에 원고 예시가 필요합니다.");
    fireEvent.change(slider, { target: { value: "49" } });
    expect(preview.getByRole("link", { name: "이 설정으로 실습" }).getAttribute("href"))
      .toBe(`${start}&lesson-step=practice&labValue=49&labFrame=100`);
    expect(preview.getByText(`0/${LESSONS.length}`)).toBeTruthy();
    fireEvent.error(art);
    expect(preview.getByRole("img", { name: /컷 사이의 호흡/u })).toBeTruthy();
    expect((slider as HTMLInputElement).value).toBe("49");
    fireEvent.click(preview.getByRole("button", { name: "실습 예제 초기화" }));
    expect(preview.getByRole("link", { name: "시작하기" }).getAttribute("href")).toBe(start);
  });

  it("문장 연습은 펼칠 때 열리고 다시 접어도 작성한 원고를 유지한다", async () => {
    renderHome();
    const entry = screen.getByText(/문장 연습 · 글쓰기/u, { selector: "summary" });
    expect(entry.closest("details")?.open).toBe(false);
    fireEvent.click(entry);
    const draft = await screen.findByRole("textbox", { name: "연습할 글" }, { timeout: 5_000 });
    fireEvent.change(draft, { target: { value: "학교에 도착했다." } });
    fireEvent.click(entry);
    fireEvent.click(entry);
    expect(screen.getByRole("textbox", { name: "연습할 글" })).toHaveProperty("value", "학교에 도착했다.");
  });

  it("첫 화면은 오늘의 학습 탭과 다음 단계(리서치→실습)를 보여 주고, 설정은 접어 둔다", () => {
    renderHome();
    const today = screen.getByRole("tab", { name: "오늘의 학습" });
    expect(today.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByRole("heading", { name: /분 안에 이어갈 학습/u })).toBeTruthy();
    const plan = document.getElementById("learn-plan") as HTMLDetailsElement;
    expect(plan.open).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "학습 설정 바꾸기" }));
    expect(plan.open).toBe(true);

    const nextDisclosure = screen.getByText("배운 것을 자료와 작업으로 잇기", { selector: "summary" }).closest("details");
    expect(nextDisclosure?.open).toBe(false);
    fireEvent.click(screen.getByText("배운 것을 자료와 작업으로 잇기", { selector: "summary" }));
    expect(nextDisclosure?.open).toBe(true);
    const nextSteps = screen.getByRole("list", { name: "학습 다음 단계" });
    const hrefs = within(nextSteps).getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs[0]).toBe("/research");
    expect(hrefs).toContain("/learn/classroom");
    // 예전 자료 카드의 중복(같은 목적지 두 번)이 없다.
    expect(new Set(hrefs).size).toBe(hrefs.length);

    // 1클릭 목표 프리셋으로 학습 목표를 즉시 바꿀 수 있다.
    const goalGroup = screen.getByRole("group", { name: "빠른 학습 목표 선택" });
    fireEvent.click(within(goalGroup).getByRole("button", { name: "툰스튜디오 빠른 적응" }));
    expect(
      within(goalGroup).getByRole("button", { name: "툰스튜디오 빠른 적응" }).getAttribute("aria-pressed"),
    ).toBe("true");

    const visualHeader = screen.getByTestId("learn-visual-progress-header");
    expect(within(visualHeader).getByTestId("learn-progress-svg-ring").querySelector("svg")).toBeTruthy();
    const skillStrip = within(visualHeader).getByTestId("learn-skilltree-visual-strip");
    const thumbs = Array.from(skillStrip.querySelectorAll("img"));
    expect(thumbs).toHaveLength(4);
    expect(thumbs.map((img) => img.getAttribute("src"))).toEqual([
      "/assets/site-experience/site-art-v1/cards/nb-learn-academy-640.webp",
      "/assets/site-experience/site-art-v1/cards/nb-create-canvas-640.webp",
      "/assets/site-experience/site-art-v1/cards/nb-spatial-stage-640.webp",
      "/assets/site-experience/site-art-v1/cards/nb-production-control-640.webp",
    ]);
  });

  it("공유된 섹션 앵커와 강좌 필터 주소는 해당 탭으로 바로 열린다", async () => {
    renderHome("/learn#learning-paths");
    await waitFor(() => expect(screen.getByRole("tab", { name: /학습 경로/u }).getAttribute("aria-selected")).toBe("true"));
    expect(screen.getByRole("heading", { name: "목표까지 길을 잃지 않는 학습 경로" })).toBeTruthy();
    cleanup();

    renderHome("/learn?track=foundation");
    expect(screen.getByRole("tab", { name: /전체 강좌/u }).getAttribute("aria-selected")).toBe("true");
    expect((screen.getByLabelText("학습 과정") as HTMLSelectElement).value).toBe("foundation");
  });

  it("전체 강좌는 처음 6개만 보여 주고 '더 보기'로 늘리며, 필터 초기화는 탭을 유지한다", () => {
    renderHome("/learn?view=library");
    const library = screen.getByRole("heading", { name: "필요한 수업을 바로 찾는 전체 강좌" }).closest("section")!;
    const visibleCards = () => within(library).getAllByRole("article").length;
    expect(visibleCards()).toBe(Math.min(6, LESSONS.length));
    const firstCard = within(library).getAllByRole("article")[0];
    if (!firstCard) throw new Error("강좌 카드가 없습니다.");
    const introduction = within(firstCard).getByText("강좌 소개");
    expect(introduction.closest("details")?.open).toBe(false);
    expect(firstCard.querySelector("[data-artwork-concept]")).toBeTruthy();
    expect(within(firstCard).getByText("완성할 것")).toBeTruthy();
    expect(within(firstCard).queryByRole("progressbar")).toBeNull();
    fireEvent.click(introduction);
    expect(introduction.closest("details")?.open).toBe(true);
    expect(within(firstCard).getByLabelText("관련 역량")).toBeTruthy();
    if (LESSONS.length > 6) {
      fireEvent.click(within(library).getByRole("button", { name: /강좌 더 보기/u }));
      expect(visibleCards()).toBe(Math.min(12, LESSONS.length));
    }

    fireEvent.change(within(library).getByLabelText("난이도"), { target: { value: "starter" } });
    fireEvent.click(within(library).getByRole("button", { name: "필터 초기화" }));
    expect(screen.getByTestId("location").textContent).toBe("/learn?view=library");
    expect(screen.getByRole("tab", { name: /전체 강좌/u }).getAttribute("aria-selected")).toBe("true");
  });
});
