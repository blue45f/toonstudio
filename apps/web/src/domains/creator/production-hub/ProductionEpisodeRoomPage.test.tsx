// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { closeProductionDialog, openProductionFold, openProjectMenuDialog } from "./production-fold-test-utils";
import { ProductionEpisodeRoomPage } from "./ProductionEpisodeRoomPage";
import { sampleLessonForEpisode } from "./sample-episode-lesson";
import { useI18n } from "@/shared/lib/i18n";

function renderEpisodeRoom(number = 12, search = "") {
  return render(
    <MemoryRouter initialEntries={[`/production/projects/sample-project/episodes/episode-${number}${search}`]}>
      <Routes>
        <Route
          path="/production/projects/:projectId/episodes/:episodeId"
          element={<ProductionEpisodeRoomPage />}
        />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  useI18n.getState().setLang("ko");
});

afterEach(() => {
  cleanup();
  useI18n.getState().setLang("ko");
});

describe("ProductionEpisodeRoomPage REA Redline & Handoff Workbench", () => {
  it.each([
    { number: 11, title: "11화" },
    { number: 12, title: "12화 · 돌아온 봉투" },
    { number: 13, title: "13화 · 보낸 적 없는 편지" },
  ])("선택한 $number화의 제목으로 원고를 연다", async ({ number, title }) => {
    renderEpisodeRoom(number);
    expect(await screen.findByRole("heading", { level: 1, name: title })).toBeTruthy();
    // 샘플 안내는 머리의 ⋯ 안에 있고, 지금 연 회차를 가리킨다.
    const tour = await openProjectMenuDialog("샘플 둘러보기");
    expect(within(tour).getByRole("heading", { name: `밤의 우편배달부 · ${number}화` })).toBeTruthy();
    closeProductionDialog(tour);
    await openProductionFold("episode-room-stages");
    expect(screen.getByRole("link", { name: "공개 준비" }).getAttribute("href")).toBe("#production-episode-qc");
    if (number === 12) {
      expect(screen.getByText("예시 원고·코멘트")).toBeTruthy();
      return;
    }
    expect(screen.queryByText("예시 원고·코멘트")).toBeNull();
    expect(screen.queryByTestId("episode-room-rea-redline-bar")).toBeNull();
    const sample = document.querySelector<HTMLElement>(`[data-sample-episode="episode-${number}"]`)!;
    const lesson = within(sample);
    const scene = lesson.getByRole("img", { name: number === 11 ? /우편함/u : /푸른 잉크/u });
    expect(scene.getAttribute("src")).toBe(`/brand/ink-tide/night-mail-${number}.jpg`);
    fireEvent.error(scene);
    expect(lesson.queryByRole("img", { name: /우편함|푸른 잉크/u })).toBeNull();
    expect(lesson.getByRole("link", { name: "12화 검수하기" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-12");
    if (number === 11) {
      expect(lesson.getByText("11화 공개 기록")).toBeTruthy();
      expect(lesson.getAllByText("완료")).toHaveLength(3);
    } else {
      expect(lesson.getByText("봉투 안쪽에서 아직 쓰이지 않은 잉크가 번진다.")).toBeTruthy();
      fireEvent.click(lesson.getByText("이어지는 사건"));
      expect(lesson.getByText(/미래의 자신이 편지를 보냈다는 가설/u).closest("details")?.open).toBe(true);
    }
  });

  it("비교 원화가 없는 예시에서는 직접 12화 비교 링크를 고를 수 있다", async () => {
    renderEpisodeRoom(13, "?roomView=compare");
    const compare = await screen.findByRole("link", { name: "12화 버전 비교" });
    expect(compare.getAttribute("href")).toBe("/production/projects/sample-project/episodes/episode-12?roomView=compare");
    expect(screen.queryByText("예시 원고·코멘트")).toBeNull();
  });

  it("실제 작품의 같은 번호는 실습 화면으로 바꾸지 않는다", () => {
    expect(sampleLessonForEpisode(false, "sample-project", "episode-13")).toBeNull();
    expect(sampleLessonForEpisode(true, "my-project", "episode-11")).toBeNull();
    expect(sampleLessonForEpisode(true, "sample-project", "episode-12")).toBeNull();
  });

  it("keeps practice below the review, then shows each correction and handoff choice", async () => {
    renderEpisodeRoom();

    const bar = await screen.findByTestId("episode-room-rea-redline-bar");
    expect(bar.hasAttribute("open")).toBe(false);
    expect(bar.querySelector("image")).toBeNull();
    expect(bar.getAttribute("aria-label")).toBe("교정과 인계 연습");
    fireEvent.click(within(bar).getByText("교정과 인계 연습"));
    expect(bar.hasAttribute("open")).toBe(true);
    expect(bar.textContent).toContain("실제 원고와 팀의 승인 기준은 바뀌지 않아요.");
    const lesson = bar.querySelector("svg[data-lesson]");
    expect(lesson?.getAttribute("data-lesson")).toBe("anatomical-pose-fix");

    const poseBtn = screen.getByTestId("episode-room-rea-layer-anatomical-pose-fix");
    const balloonBtn = screen.getByTestId("episode-room-rea-layer-balloon-tail-lead");
    const lightingBtn = screen.getByTestId("episode-room-rea-layer-lighting-continuity");

    expect(poseBtn.getAttribute("aria-pressed")).toBe("true");
    expect(balloonBtn.getAttribute("aria-pressed")).toBe("false");
    expect(lightingBtn.getAttribute("aria-pressed")).toBe("false");

    const zeroBtn = screen.getByTestId("episode-room-rea-gate-zero-blocking-threads");
    const dualBtn = screen.getByTestId("episode-room-rea-gate-pd-art-dual-signoff");
    const hotfixBtn = screen.getByTestId("episode-room-rea-gate-emergency-hotfix-lane");

    expect(zeroBtn.getAttribute("aria-pressed")).toBe("true");
    expect(dualBtn.getAttribute("aria-pressed")).toBe("false");
    expect(hotfixBtn.getAttribute("aria-pressed")).toBe("false");

    const status = screen.getByTestId("episode-room-rea-status");
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.textContent).toContain("자세와 동세");
    expect(status.textContent).toContain("수정 후 전달");

    fireEvent.click(balloonBtn);
    expect(balloonBtn.getAttribute("aria-pressed")).toBe("true");
    expect(poseBtn.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("말풍선 꼬리");
    expect(lesson?.getAttribute("data-lesson")).toBe("balloon-tail-lead");
    expect(lesson?.textContent).toContain("내 이름…?");

    fireEvent.click(lightingBtn);
    expect(lightingBtn.getAttribute("aria-pressed")).toBe("true");
    expect(balloonBtn.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("빛과 색");
    expect(lesson?.getAttribute("data-lesson")).toBe("lighting-continuity");

    fireEvent.click(dualBtn);
    expect(dualBtn.getAttribute("aria-pressed")).toBe("true");
    expect(zeroBtn.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("두 사람 승인");

    fireEvent.click(hotfixBtn);
    expect(hotfixBtn.getAttribute("aria-pressed")).toBe("true");
    expect(dualBtn.getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("긴급 수정");
  });

  it("maintains zero Hangul characters inside episode-room-rea-redline-bar when locale is en", async () => {
    useI18n.getState().setLang("en");
    renderEpisodeRoom();

    const bar = await screen.findByTestId("episode-room-rea-redline-bar");
    expect(bar.textContent ?? "").not.toMatch(/[가-힣]/u);

    const withinBar = within(bar);
    expect(bar.getAttribute("aria-label")).toBe("Practice corrections and handoff");
    fireEvent.click(withinBar.getByText("Practice corrections and handoff"));
    expect(bar.textContent).toContain("Practice on a sample cover.");
    fireEvent.click(withinBar.getByTestId("episode-room-rea-layer-lighting-continuity"));
    fireEvent.click(withinBar.getByTestId("episode-room-rea-gate-pd-art-dual-signoff"));

    const status = withinBar.getByTestId("episode-room-rea-status");
    expect(status.textContent).toContain("Light and color");
    expect(status.textContent).toContain("Two approvals");
    expect(bar.textContent ?? "").not.toMatch(/[가-힣]/u);
  });

  it("exposes Episode File Box drawer with category filters cleanly", async () => {
    renderEpisodeRoom();

    const drawer = await screen.findByTestId("episode-file-box-drawer");
    expect(drawer.textContent).toContain("회차 파일함");
    const summary = drawer.querySelector("summary");
    if (!summary) throw new Error("missing summary");
    fireEvent.click(summary);
    expect(within(drawer).getByRole("button", { name: "공정 원고·리비전" })).toBeTruthy();
    expect(within(drawer).getByRole("button", { name: "납품·산출물" })).toBeTruthy();
  });

  it("converts an episode clarification question into a tracked board task", async () => {
    renderEpisodeRoom();

    await openProductionFold("episode-room-questions");
    const buttons = await screen.findAllByTestId(/^convert-clarification-task-/);
    expect(buttons.length).toBeGreaterThan(0);
    const first = buttons[0] as HTMLButtonElement;
    expect(first.disabled).toBe(false);
    expect(first.textContent).toContain("업무 카드로 전환");

    fireEvent.click(first);
    await screen.findByRole("button", { name: /보드 카드로 등록됨/ });
    expect((await screen.findAllByTestId(first.getAttribute("data-testid")!))[0]).toHaveProperty("disabled", true);
  });
});

describe("컷 쪽지와 질문 목록", () => {
  it("쪽지를 누르면 접힌 질문 목록이 펴지고 그 질문에 초점이 간다", async () => {
    renderEpisodeRoom();
    const questions = await screen.findByTestId("episode-room-questions") as HTMLDetailsElement;
    expect(questions.open).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: /진행 막힘.*봉투 뒷면/u }));
    expect(questions.open).toBe(true);
    expect(document.activeElement?.id).toBe("episode-question-clarification-envelope-angle");
    // 다시 접은 뒤 같은 쪽지를 눌러도 또 펴진다.
    fireEvent.click(questions.querySelector("summary")!);
    expect(questions.open).toBe(false);
    fireEvent.click(screen.getByRole("link", { name: /진행 막힘.*봉투 뒷면/u }));
    expect(questions.open).toBe(true);
  });
});

describe("회차 룸 빈 상태의 다음 행동", () => {
  it("열린 질문이 없는 회차에서 인계 화면으로 갈 수 있다", async () => {
    renderEpisodeRoom(13);
    expect(await screen.findByRole("heading", { level: 1, name: "13화 · 보낸 적 없는 편지" })).toBeTruthy();
    await openProductionFold("episode-room-questions");
    expect(screen.getByRole("link", { name: "인계 화면 열기" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/handoff?episode=episode-13");
  });

  it("공개된 회차는 다음 작업을 제시하지 않는다", async () => {
    renderEpisodeRoom(11);
    expect(await screen.findByRole("heading", { level: 1, name: "11화" })).toBeTruthy();
    await openProductionFold("episode-room-stages");
    expect(screen.queryByText(/다음 작업/u)).toBeNull();
    expect(screen.getByText("모든 단계를 마쳤어요")).toBeTruthy();
  });
});
