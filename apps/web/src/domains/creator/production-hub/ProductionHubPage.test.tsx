// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ReactNode } from "react";

import { ProductionLandingPage } from "./ProductionLandingPage";
import {
  ProductionEpisodeRoomPage,
  ProductionProjectPage,
} from "./ProductionHubPage";
import { chooseRoleLens, closeProductionDialog, openProductionFold, productionFold } from "./production-fold-test-utils";
import { resetProductionDemoSession } from "./production-demo-adapter";
import { episodeQuestionAnchor } from "./episode-cut-strip-model";
import { useI18n } from "@/shared/lib/i18n";

async function settleProductionSurfaces() {
  do {
    await act(async () => { await vi.dynamicImportSettled(); });
  } while (document.querySelector('[data-route-pending="production-project"]'));
}

async function renderProduction(ui: ReactNode) {
  render(ui);
  await settleProductionSurfaces();
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  // 샘플 변경은 같은 탭의 페이지 사이에서 유지되므로 테스트마다 처음 상태로 되돌린다.
  resetProductionDemoSession();
});

/** 머리 그림 아래 목록에서 한 줄을 눌러 그 판을 연다. */
async function openDeskPanel(name: string): Promise<HTMLElement> {
  const row = [...document.querySelectorAll<HTMLButtonElement>(".production-desk__row")]
    .find((entry) => within(entry).queryByText(name));
  if (!row) throw new Error(`"${name}" 줄이 없어요`);
  fireEvent.click(row);
  const dialog = await screen.findByRole("dialog");
  await settleProductionSurfaces();
  return dialog;
}

/** 판 안을 확인한 뒤 닫는다. */
function closeProductionDialogAfter(dialog: HTMLElement, check: () => void) {
  check();
  fireEvent.click(within(dialog).getByRole("button", { name: "닫기" }));
}

/** 맨 아래 "제작 도구" 이름표를 연다. 펼친 묶음이 있으면 그 이름이 앞에 붙는다. */
const openTools = () => fireEvent.keyDown(screen.getByRole("button", { name: /제작 도구$/u }), { key: "Enter" });

describe("webtoon production collaboration UI", () => {
  it("첫 화면은 예시라고 적힌 한 주짜리 원고 벽과 단추 하나다", async () => {
    await renderProduction(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("연재 관리");
    const wall = screen.getByRole("region", { name: "이번 주 원고 벽" });
    expect(within(wall).getAllByRole("listitem").filter((item) => item.hasAttribute("data-wall-day"))).toHaveLength(7);
    expect(screen.getByRole("heading", { level: 1 }).closest("header")?.textContent).toContain("예시");
    expect(wall.getAttribute("data-example")).toBe("true");
    // 데이터가 사라지는 일은 소개 단추 안에 한 줄로 남긴다. 벽 위에는 띠가 없다.
    expect(wall.textContent).not.toContain("예시 일정이에요.");
    expect(document.querySelector("[data-page-extras-panel]")?.textContent).toContain("예시 일정이에요. 원고를 끌어 요일을 옮겨 보세요. 새로고침하면 처음으로 돌아가요.");
    const pages = within(wall).getAllByRole("link");
    expect(pages.map((page) => page.getAttribute("href"))).toEqual([
      "/production/projects/sample-project/episodes/episode-11",
      "/production/projects/sample-project/episodes/episode-12",
      "/production/projects/sample-project/episodes/episode-13",
    ]);
    // 막힌 12화는 마감이 지나 칸 밖으로 삐져나와 있다. 11화는 도장이 찍혀 있다.
    expect(pages[1]?.getAttribute("data-late")).toBe("true");
    expect(pages[1]?.getAttribute("aria-label")).toContain("마감 지남");
    expect(pages[0]?.getAttribute("data-stage")).toBe("stamp");
    expect(pages[2]?.getAttribute("data-stage")).toBe("blank");
    // 채운 단추는 하나, 설명문과 절차 목록은 첫 화면에 없다.
    expect(document.querySelectorAll(".scene-action[data-tone='fill']")).toHaveLength(1);
    // 로그인은 화면 머리에만 있다. 본문의 할 일은 로그인 없이 되는 새 작품이다.
    expect(screen.getByRole("link", { name: "새 작품 시작" }).getAttribute("href")).toBe("/create");
    expect(screen.queryByRole("button", { name: "로그인" })).toBeNull();
    expect(screen.queryByText(/회차마다 담당자와 마감을 정해요/u)).toBeNull();
    expect(screen.queryByText("100%")).toBeNull();
    // 설문은 쪽 안에 펼치지 않고 맨 아래 한 줄 링크로 간다. 쪽을 열 때 초점이 옮겨 가지 않는다.
    expect(screen.queryByRole("heading", { name: "우리 팀의 협업 경험 알려주기" })).toBeNull();
    expect(document.activeElement).toBe(document.body);
    openTools();
    expect(screen.getByRole("menuitem", { name: "팀 설문" }).getAttribute("href")).toBe("/community/participate#community-team-pilot-demand");
    expect(screen.getByRole("menuitem", { name: "AI 비교" }).getAttribute("href")).toBe("/compare/studio#ai-collab-compare");
  });

  it("새 작품은 바로, 예시 작품·팀 프로젝트는 더보기에서 두 번 안에 닿는다", async () => {
    await renderProduction(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "새 작품 시작" }).getAttribute("href")).toBe("/create");
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "예시 작품" }).getAttribute("href")).toBe("/production/projects/sample-project/overview");
    expect(screen.queryByRole("menuitem", { name: "새 작품 시작" })).toBeNull();
    expect(screen.getByRole("menuitem", { name: "팀 프로젝트 찾기" }).getAttribute("href")).toBe("/production/projects");
  });

  it("맨 아래 한 줄에서 제작 흐름·검수·핀 검수 체험을 펼친다", async () => {
    await renderProduction(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
    const extras = screen.getByRole("navigation", { name: "제작 도구" });
    expect(within(extras).getByRole("button").textContent).toBe("제작 도구");
    openTools();
    const flowItem = screen.getByRole("menuitemcheckbox", { name: "제작 흐름" });
    expect(flowItem.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(flowItem);
    expect(within(extras).getByRole("button").textContent).toBe("제작 흐름");
    const flow = screen.getByRole("heading", { name: "어떤 작업을 해 볼까요?" }).closest("section");
    expect(within(flow as HTMLElement).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/production/projects/sample-project/production?boardLayout=process",
      "/production/projects/sample-project/episodes/episode-12",
      "/production/projects/sample-project/review",
    ]);
    const tools = screen.getByRole("group", { name: "제작 도구 더 보기" }) as HTMLDetailsElement;
    fireEvent.click(within(tools).getByText("제작 도구 더 보기"));
    const people = within(tools).getByRole("link", { name: /사람·권한/u });
    expect(people.getAttribute("href")).toBe("/team/people");
    people.focus();
    fireEvent.keyDown(people, { key: "Escape" });
    expect(tools.open).toBe(false);

    // 무거운 핀 검수 체험은 펼칠 때만 그린다.
    expect(screen.queryByTestId("grand-atelier-collab-hub")).toBeNull();
    openTools();
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "핀 검수" }));
    await settleProductionSurfaces();
    expect(screen.getByTestId("grand-atelier-collab-hub")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "제작 흐름" })).toBeNull();
    openTools();
    expect(screen.getByRole("menuitemcheckbox", { name: "제작 흐름" }).getAttribute("aria-checked")).toBe("false");
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "검수" }));
    expect(screen.getByRole("region", { name: "검수" })).toBeTruthy();
    expect(screen.getAllByText("예시").length).toBeGreaterThan(0);
  });

  it("핀 검수 주소로 들어오면 체험을 바로 펼친다", async () => {
    await renderProduction(<MemoryRouter initialEntries={["/production?cut=cut-3"]}><ProductionLandingPage /></MemoryRouter>);
    expect(screen.getByTestId("grand-atelier-collab-hub")).toBeTruthy();
    expect(screen.getByRole("button", { name: "핀 검수, 제작 도구" })).toBeTruthy();
    openTools();
    expect(screen.getByRole("menuitemcheckbox", { name: "핀 검수" }).getAttribute("aria-checked")).toBe("true");
  });

  it("provides the same wall and links in English without Korean", async () => {
    const previousLanguage = useI18n.getState().lang;
    try {
      act(() => useI18n.setState({ lang: "en" }));
      await renderProduction(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Series");
      const wall = screen.getByRole("region", { name: "This week's manuscript wall" });
      expect(wall.textContent).not.toMatch(/\p{Script=Hangul}/u);
      expect(wall.textContent).toContain("Ep 12");
      expect(screen.getByRole("link", { name: "New work" }).getAttribute("href")).toBe("/create");
      fireEvent.keyDown(within(screen.getByRole("navigation", { name: "Production tools" })).getByRole("button"), { key: "Enter" });
      expect(screen.getByRole("menu").textContent).toContain("Team survey");
      expect(screen.getByRole("menu").textContent).not.toMatch(/\p{Script=Hangul}/u);
    } finally {
      act(() => useI18n.setState({ lang: previousLanguage }));
    }
  });

  it("opens the project on a four-part dashboard and keeps operations detail one click away", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/overview"]}>
        <Routes>
          <Route path="/production/projects/:projectId/overview" element={<ProductionProjectPage surface="overview" />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("밤의 우편배달부");
    expect(await screen.findByRole("heading", { name: "마감 임박 회차" })).toBeTruthy();
    // 전체 진행률은 머리의 회차 길이 맡고, 나머지 묶음은 이름표로 접혀 있다.
    expect(screen.getByRole("button", { name: /지금 상황: .*완료/u })).toBeTruthy();
    expect((screen.getByTestId("production-dashboard-todos") as HTMLDetailsElement).open).toBe(false);
    await openProductionFold("production-dashboard-more");
    expect(productionFold("최근 피드백")).toBeTruthy();
    const tools = await openProductionFold("production-tools");
    expect(productionFold("제작 계획·검수 안내", tools).open).toBe(false);
    expect(document.querySelector('[data-testid="production-rea-dag-workload-bar"]')).toBeNull();
    // 막힌 질문이 있으면 머리의 다음 할 일이 그 회차 룸으로 곧장 안내한다.
    expect(screen.getByRole("link", { name: "막힌 질문에 답하기" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-12");
    const episodes = screen.getByRole("region", { name: "마감 임박 회차" });
    expect(within(episodes).getByRole("link", { name: /돌아온 봉투/u }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-12");
    expect(screen.getByText("샘플")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "작품 메뉴" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "제작 보드 열기" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/production");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    // 운영 상세는 접혀 있다가 열 때 그린다.
    expect(screen.queryByRole("heading", { name: "프로젝트 상태 요약" })).toBeNull();
    const details = screen.getByText("운영 자세히 보기").closest("details");
    expect(details).not.toBeNull();
    await act(async () => {
      (details as HTMLDetailsElement).open = true;
      fireEvent(details as HTMLDetailsElement, new Event("toggle"));
    });
    await settleProductionSurfaces();
    expect(await screen.findByRole("heading", { name: "프로젝트 상태 요약" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "오늘의 운영 판단" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "회차 공정 매트릭스" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "팀 작업량" })).toBeTruthy();
  });

  it("shows the project nav as seven stage groups plus a management group", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    }));
    try {
      await renderProduction(
        <MemoryRouter initialEntries={["/production/projects/sample-project/overview"]}>
          <Routes>
            <Route path="/production/projects/:projectId/overview" element={<ProductionProjectPage surface="overview" />} />
          </Routes>
        </MemoryRouter>,
      );
      fireEvent.click(await screen.findByRole("button", { name: "개요, 화면 고르기" }));
      const nav = screen.getByRole("dialog", { name: "화면 고르기" });
      // 화면 고르기 판은 한눈에 → 회차 단계 7개 → 관리 순서의 길이다.
      for (const groupLabel of ["한눈에", "기획", "콘티", "작화", "식자·연출", "검수", "게시", "운영", "관리"]) {
        expect(within(nav).getByRole("group", { name: groupLabel })).toBeTruthy();
      }
      expect(within(nav).queryByText("더보기")).toBeNull();
      // 링크 순서는 단계 여정을 따른다. 식자·게시는 전용 표면이 없어 주 행동 링크로 닿는다
      // (식자 → 원고 표면, 게시 → 게시 명령 센터). 원고 href가 두 번 나오는 것이 그 증거다.
      expect(within(nav).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
        "/production/projects/sample-project/overview",
        "/production/projects/sample-project/planning",
        "/production/projects/sample-project/production",
        "/production/projects/sample-project/manuscripts",
        "/production/projects/sample-project/manuscripts",
        "/production/projects/sample-project/review",
        "/production/projects/sample-project/handoff",
        "/studio/publish",
        "/production/projects/sample-project/episodes",
        "/production/projects/sample-project/control",
        "/production/projects/sample-project/activity",
        "/production/projects/sample-project/schedule",
        "/production/projects/sample-project/procurement",
        "/production/projects/sample-project/rights",
        "/production/projects/sample-project/settings",
      ]);
      // 두 링크의 라벨은 단계 정의(EPISODE_STAGES)의 primaryAction 라벨이 정본이다.
      expect(within(nav).getByRole("link", { name: /원고 확인하기/u })).toBeTruthy();
      expect(within(nav).getByRole("link", { name: /회차 게시 설정/u })).toBeTruthy();
      expect(within(nav).getAllByRole("group")).toHaveLength(9);
      const overviewLink = within(nav).getAllByRole("link")[0];
      expect(overviewLink?.getAttribute("aria-current")).toBe("page");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("keeps role perspective and canonical production data separate", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/planning"]}>
        <Routes>
          <Route path="/production/projects/:projectId/planning" element={<ProductionProjectPage surface="planning" />} />
        </Routes>
      </MemoryRouter>,
    );
    await chooseRoleLens("story");
    expect(await screen.findByText("작품 개요")).toBeTruthy();
    expect(screen.getByText("작품 공통 설정")).toBeTruthy();
    expect(screen.getByText("창작 합의")).toBeTruthy();
    closeProductionDialogAfter(await openDeskPanel("회차"), () => expect(screen.getAllByText("돌아온 봉투").length).toBeGreaterThan(0));
    await openDeskPanel("창작 합의");
    expect(screen.getByText("창작 결정권 매트릭스")).toBeTruthy();
    expect(screen.getAllByText("강민서").length).toBeGreaterThan(0);
    expect(screen.getAllByText("윤하림").length).toBeGreaterThan(0);
  });

  it("resolves a blocking handoff question without silently approving the handoff", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/episodes/episode-12"]}>
        <Routes>
          <Route path="/production/projects/:projectId/episodes/:episodeId" element={<ProductionEpisodeRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { level: 1, name: "12화 · 돌아온 봉투" })).toBeTruthy();
    await openProductionFold("episode-room-questions");
    // 같은 의견이 컷 줄 쪽지와 질문·결정 목록에 함께 보인다. 쪽지는 목록의 그 자리로 이어진다.
    const question = document.getElementById(episodeQuestionAnchor("clarification-envelope-angle"));
    if (!question) throw new Error("질문·결정 목록에 의견 자리가 없어요");
    expect(within(question).getByText("마지막 컷 전에도 봉투 뒷면의 문양은 보여도 되나요?")).toBeTruthy();
    expect(screen.getByRole("link", { name: /진행 막힘.*봉투 뒷면/u }).getAttribute("href")).toBe(`#${question.id}`);
    const decision = screen.getByRole("button", { name: "결정 기록" });
    expect((decision as HTMLButtonElement).disabled).toBe(true);
    await chooseRoleLens("story");
    expect((decision as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(decision);
    await waitFor(() => expect(screen.queryByRole("button", { name: "결정 기록" })).toBeNull());
    expect(screen.getByText(/문양은 보여도 되지만/u)).toBeTruthy();
    // 질문에 답해도 인계나 검수 승인이 자동으로 바뀌지 않는다.
    expect(screen.getByText("이 브라우저에 반영됨")).toBeTruthy();
    expect(screen.getAllByText("대기").length).toBeGreaterThan(0);
  });

  it("locks an approval while a required-fix pin is open and records it after the pin is resolved", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/episodes/episode-12"]}>
        <Routes>
          <Route path="/production/projects/:projectId/episodes/:episodeId" element={<ProductionEpisodeRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByRole("heading", { name: "원고 검수" })).toBeTruthy();
    expect(screen.getAllByText("예시 원고·코멘트").length).toBeGreaterThan(0);
    const approve = screen.getByRole("button", { name: "시각 연출 승인" });
    expect((approve as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("필수 수정 핀 1개를 먼저 해결해야 승인할 수 있어요.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /핀 \d, 긴급/u }));
    fireEvent.click(screen.getByRole("button", { name: "해결하기" }));
    await waitFor(() => expect((screen.getByRole("button", { name: "시각 연출 승인" }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "시각 연출 승인" }));
    await waitFor(() => expect(screen.getByText("내 역할의 승인이 이미 기록됐어요.")).toBeTruthy());
  });

  it("opens the version compare tab from the room link", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/episodes/episode-12?roomView=compare"]}>
        <Routes>
          <Route path="/production/projects/:projectId/episodes/:episodeId" element={<ProductionEpisodeRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect((await screen.findByRole("tab", { name: /버전 비교/u })).getAttribute("aria-selected")).toBe("true");
    expect(screen.getByTestId("pcv-root")).toBeTruthy();
    expect(screen.getByRole("button", { name: /비포·애프터/u })).toBeTruthy();
  });

  it("exposes the integrated manuscript, version, feedback, sharing and AI workspace", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/manuscripts"]}>
        <Routes>
          <Route path="/production/projects/:projectId/manuscripts" element={<ProductionProjectPage surface="manuscripts" />} />
        </Routes>
      </MemoryRouter>,
    );
    // 첫 화면은 회차마다 원고가 어디까지 왔는지 보여 주는 그림이고, 기능 설명은 이름표를 펴야 나온다.
    expect(await screen.findByRole("button", { name: /12화.*돌아온 봉투/u })).toBeTruthy();
    await openProductionFold("manuscript-capabilities");
    expect(screen.getByText("이미지·텍스트 공정")).toBeTruthy();
    expect(screen.getByText("불변 버전·최종본")).toBeTruthy();
    expect(screen.getByText("페이지·컷 피드백")).toBeTruthy();
    expect(screen.getByText("보호 공유·모바일 검수")).toBeTruthy();
    expect(screen.getByText("다중 형식 내보내기")).toBeTruthy();
    expect(screen.getByText("AI 제작 보조")).toBeTruthy();
  });

  it("shows procurement, agreement, delivery and unverified external payment as separate states", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/procurement"]}>
        <Routes>
          <Route path="/production/projects/:projectId/procurement" element={<ProductionProjectPage surface="procurement" />} />
        </Routes>
      </MemoryRouter>,
    );
    closeProductionDialogAfter(await openDeskPanel("받은 제안"), () => expect(screen.getByText("문라이트 배경 스튜디오")).toBeTruthy());
    closeProductionDialogAfter(await openDeskPanel("계약"), () => expect(screen.getByText("계약·마일스톤")).toBeTruthy());
    await openDeskPanel("청구·지급");
    expect(screen.getByText("납품, 청구, 지급 증빙")).toBeTruthy();
    expect(screen.getByText("지급 기록 · 검증 대기")).toBeTruthy();
    expect(screen.queryByText("지급 검증 완료")).toBeNull();
  });

  it("edits a locked episode through a new visual planning revision", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/planning"]}>
        <Routes>
          <Route path="/production/projects/:projectId/planning" element={<ProductionProjectPage surface="planning" />} />
        </Routes>
      </MemoryRouter>,
    );
    await openDeskPanel("장면·컷");
    expect(await screen.findByRole("heading", { level: 2, name: "12화 · 돌아온 봉투" })).toBeTruthy();
    const title = screen.getByRole("textbox", { name: "회차 제목" }) as HTMLInputElement;
    expect(title.value).toBe("돌아온 봉투");
    fireEvent.change(title, { target: { value: "돌아온 봉투 · 수정안" } });
    fireEvent.blur(title);
    await waitFor(() => expect((screen.getByRole("textbox", { name: "회차 제목" }) as HTMLInputElement).value).toBe("돌아온 봉투 · 수정안"));
    // 제목 입력은 즉시 보이지만 새 초안(4차)은 저장 대기열을 거친 뒤 표시된다.
    expect((await screen.findAllByText("초안 · 4차")).length).toBeGreaterThan(0);
  });

  it("reorders locked cuts through queued draft revisions", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/planning"]}>
        <Routes>
          <Route path="/production/projects/:projectId/planning" element={<ProductionProjectPage surface="planning" />} />
        </Routes>
      </MemoryRouter>,
    );
    await openDeskPanel("장면·컷");
    expect((await screen.findByRole("group", { name: "컷 순서 이동" })).textContent).toContain("1/2");
    fireEvent.click(screen.getByRole("button", { name: "다음 컷으로 이동" }));
    await waitFor(() => expect(screen.getByRole("group", { name: "컷 순서 이동" }).textContent).toContain("2/2"));
    expect(screen.getByText("이 브라우저에 반영됨")).toBeTruthy();
  });

  it("edits production task status from the schedule surface", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/schedule"]}>
        <Routes>
          <Route path="/production/projects/:projectId/schedule" element={<ProductionProjectPage surface="schedule" />} />
        </Routes>
      </MemoryRouter>,
    );
    // 시간 줄에서 작업을 누르면 옆 판에서 상태를 바꾼다.
    fireEvent.click(await screen.findByRole("button", { name: /12화 콘티와 세로 리듬/u }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByRole("combobox", { name: "상태 이동" })).toBeTruthy();
    closeProductionDialog(sheet);
    // 캘린더·목록 같은 자세한 화면은 접힌 작업실에 그대로 있다.
    await openProductionFold("schedule-workspace");
    expect(await screen.findByRole("heading", { name: "일정·용량 작업실" })).toBeTruthy();
    const quick = document.querySelector<HTMLElement>('summary[aria-label="12화 콘티와 세로 리듬 상태·마감 고치기"]');
    expect(quick).toBeTruthy();
    fireEvent.click(quick!);
    const status = screen.getByRole("combobox", { name: "12화 콘티와 세로 리듬 상태" }) as HTMLSelectElement;
    fireEvent.change(status, { target: { value: "blocked" } });
    await waitFor(() => expect((screen.getByRole("combobox", { name: "12화 콘티와 세로 리듬 상태" }) as HTMLSelectElement).value).toBe("blocked"));
    expect(screen.getByText("이 브라우저에 반영됨")).toBeTruthy();
  });

  it("opens the production command palette without hijacking ordinary typing", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/planning"]}>
        <Routes>
          <Route path="/production/projects/:projectId/planning" element={<ProductionProjectPage surface="planning" />} />
        </Routes>
      </MemoryRouter>,
    );
    const panel = await openDeskPanel("장면·컷");
    const editor = await screen.findByRole("textbox", { name: "회차 제목" });
    fireEvent.keyDown(editor, { key: "k", metaKey: true });
    expect(screen.queryByRole("dialog", { name: "연재 관리 빠른 이동" })).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "닫기" }));
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.getByRole("dialog", { name: "연재 관리 빠른 이동" })).toBeTruthy();
    const search = screen.getByRole("textbox", { name: "연재 관리 메뉴, 회차, 작업 검색" });
    fireEvent.change(search, { target: { value: "일정" } });
    expect(screen.getByRole("option", { name: /일정/u })).toBeTruthy();
    fireEvent.keyDown(search, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "연재 관리 빠른 이동" })).toBeNull();
  });

  it("renders visual review controls and records an eligible production-lane decision", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/review"]}>
        <Routes>
          <Route path="/production/projects/:projectId/review" element={<ProductionProjectPage surface="review" />} />
        </Routes>
      </MemoryRouter>,
    );
    await openDeskPanel("원고 비교·주석");
    expect(await screen.findByRole("heading", { name: "원고 비교, 주석, 승인" })).toBeTruthy();
    const approve = screen.getByRole("button", { name: "승인" });
    fireEvent.click(approve);
    await waitFor(() => expect(screen.getByText("이 브라우저에 반영됨")).toBeTruthy());
  });

  it("제출본 없는 검수 요청을 막고 검수 중 작업을 정식 제출본 검수로 연결한다", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/production"]}>
        <Routes>
          <Route path="/production/projects/:projectId/production" element={<ProductionProjectPage surface="production" />} />
        </Routes>
      </MemoryRouter>,
    );
    // 칸마다 쌓인 작업 그림에서 칸을 고르면 그 칸의 작업이 나온다.
    fireEvent.click(await screen.findByRole("button", { name: /^제작 중 \d+개$/u }));
    expect(within(screen.getByRole("region", { name: "제작 중 작업" })).getAllByRole("button").length).toBeGreaterThan(1);
    fireEvent.keyDown(screen.getByRole("button", { name: "한눈에, 제작 작업 공간 선택" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "역할별 작업" }));
    await settleProductionSurfaces();
    expect(await screen.findByRole("heading", { name: "직군별 제작 셀과 인수인계를 한 화면에서" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "팀 구성" }));
    expect(screen.getByRole("heading", { name: "담당 역할별 팀 커버리지" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "직군 보드" }));
    fireEvent.click(screen.getByRole("button", { name: /12화 소재, AI, 크레딧 권리 검수/u }));
    const review = await screen.findByRole("button", { name: "검수 요청" });
    expect(review.hasAttribute("disabled")).toBe(true);
    fireEvent.click(within(screen.getByRole("navigation", { name: "직군 작업 셀" })).getByRole("button", { name: /전체 직군/u }));
    fireEvent.click(screen.getByRole("button", { name: /12화 콘티와 세로 리듬/u }));
    await waitFor(() => expect(screen.getByRole("link", { name: "고정 제출본 검수" })).toBeTruthy());
    expect(screen.queryByRole("button", { name: "승인 처리" })).toBeNull();
  });

  it("shows the webtoon pipeline and parallel art handoffs", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/production"]}>
        <Routes>
          <Route path="/production/projects/:projectId/production" element={<ProductionProjectPage surface="production" />} />
        </Routes>
      </MemoryRouter>,
    );
    // 칸마다 쌓인 작업 그림에서 칸을 고르면 그 칸의 작업이 나온다.
    fireEvent.click(await screen.findByRole("button", { name: /^제작 중 \d+개$/u }));
    expect(within(screen.getByRole("region", { name: "제작 중 작업" })).getAllByRole("button").length).toBeGreaterThan(1);
    fireEvent.keyDown(screen.getByRole("button", { name: "한눈에, 제작 작업 공간 선택" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: "역할별 작업" }));
    await settleProductionSurfaces();
    fireEvent.click(await screen.findByRole("button", { name: "공정 흐름" }));
    expect(screen.getByRole("heading", { name: "웹툰 표준 공정" })).toBeTruthy();
    expect(screen.getByText("캐릭터·선화")).toBeTruthy();
    expect(screen.getAllByText("배경·3D").length).toBeGreaterThan(0);
    expect(screen.getByText("입력: 선화 + 배경")).toBeTruthy();
  });

  it("operates episode deadlines, standard stages and episode-scoped music from one surface", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/episodes"]}>
        <Routes>
          <Route path="/production/projects/:projectId/episodes" element={<ProductionProjectPage surface="episodes" />} />
        </Routes>
      </MemoryRouter>,
    );
    const open = (episode: RegExp) => fireEvent.click(screen.getByRole("button", { name: episode }));
    await openProductionFold("episode-operations-status");
    expect(screen.getByText("준비 버퍼")).toBeTruthy();
    expect(screen.getByText(/오늘의 운영 판단/u)).toBeTruthy();

    // 회차 그림을 누르면 그 회차를 고치는 판이 열린다.
    open(/^12화, 돌아온 봉투/u);
    const episode12 = await screen.findByRole("article", { name: "12화 연재 운영" });
    expect(within(episode12).getByRole("link", { name: "회차 음악" }).getAttribute("href"))
      .toBe("/studio/assets/audio?workId=sample-work&episodeId=episode-12");
    closeProductionDialog(screen.getByRole("dialog"));

    open(/^13화, /u);
    const episode13 = await screen.findByRole("article", { name: "13화 연재 운영" });
    const deadline = within(episode13).getByLabelText("13화 게시 마감") as HTMLInputElement;
    expect(deadline.value).toBe("");
    expect(within(episode13).getByText("표준 공정 8개 미등록")).toBeTruthy();
    fireEvent.change(deadline, { target: { value: "2026-10-02T18:00" } });
    fireEvent.click(within(episode13).getByRole("button", { name: "표준 공정 구성" }));
    await waitFor(() => expect(screen.getByText("이 브라우저에 반영됨")).toBeTruthy());
    await waitFor(() => expect(within(screen.getByRole("article", { name: "13화 연재 운영" })).queryByText("표준 공정 8개 미등록")).toBeNull());
  });

  it("keeps unsaved deadlines when filtering and returns to the same episode from its room", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/episodes?episodeView=all&episodeFocus=episode-12"]}>
        <Routes>
          <Route path="/production/projects/:projectId/episodes" element={<ProductionProjectPage surface="episodes" />} />
          <Route path="/production/projects/:projectId/episodes/:episodeId" element={<ProductionEpisodeRoomPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await chooseRoleLens("producer");
    const showEpisodes = (label: RegExp) => {
      fireEvent.keyDown(screen.getByRole("button", { name: /회차 표시 범위$/u }), { key: "Enter" });
      fireEvent.click(screen.getByRole("menuitemcheckbox", { name: label }));
    };
    const openEpisode = async (episode: RegExp) => {
      fireEvent.click(screen.getByRole("button", { name: episode }));
      return within(await screen.findByRole("dialog"));
    };
    const deadline = "2026-10-02T18:00";
    let sheet = await openEpisode(/^13화, /u);
    fireEvent.change(sheet.getByLabelText("13화 게시 마감"), { target: { value: deadline } });
    closeProductionDialog(screen.getByRole("dialog"));
    showEpisodes(/^내 역할 기준/u);
    expect(screen.queryByRole("button", { name: /^13화, /u })).toBeNull();
    showEpisodes(/^전체/u);
    sheet = await openEpisode(/^12화, /u);
    // 판 안에서 회차를 바꿔도 적어 둔 마감이 남아 있다.
    fireEvent.change(sheet.getByRole("combobox", { name: "회차 선택" }), { target: { value: "episode-13" } });
    sheet = within(screen.getByRole("dialog"));
    expect((sheet.getByLabelText("13화 게시 마감") as HTMLInputElement).value).toBe(deadline);
    expect(sheet.getByRole("link", { name: "원고" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/manuscripts?episode=episode-13");
    expect(sheet.getByRole("link", { name: "검수" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/review?episode=episode-13");
    fireEvent.click(sheet.getByRole("button", { name: "운영 상세" }));
    expect(document.activeElement).toBe(sheet.getByRole("article", { name: "13화 연재 운영" }));
    fireEvent.click(sheet.getByRole("link", { name: "회차 룸" }));
    await settleProductionSurfaces();
    const back = await screen.findByRole("link", { name: "회차 목록" });
    expect(back.getAttribute("href")).toBe("/production/projects/sample-project/episodes?episodeFocus=episode-13&episodeView=all");
    fireEvent.click(back);
    await settleProductionSurfaces();
    expect(screen.getByRole("button", { name: "전체, 회차 표시 범위" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^13화, /u })).toBeTruthy();
  });

  it("hides experimental division and plaza disclosures on overview and scopes them with sample badges to production/handoff", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/overview"]}>
        <Routes>
          <Route path="/production/projects/:projectId/overview" element={<ProductionProjectPage surface="overview" />} />
        </Routes>
      </MemoryRouter>,
    );
    await openProductionFold("production-tools");
    expect(screen.queryByTestId("studio-division-os-disclosure")).toBeNull();
    expect(screen.queryByTestId("studio-global-plaza-disclosure")).toBeNull();
    cleanup();

    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/handoff"]}>
        <Routes>
          <Route path="/production/projects/:projectId/handoff" element={<ProductionProjectPage surface="handoff" />} />
        </Routes>
      </MemoryRouter>,
    );
    await openProductionFold("production-tools");
    const division = await screen.findByTestId("studio-division-os-disclosure");
    const plaza = await screen.findByTestId("studio-global-plaza-disclosure");
    expect(division.textContent).toContain("분업 역할·외주 정산 작업대");
    expect(division.textContent).toContain("예시 데이터");
    expect(plaza.textContent).toContain("해외 번역·협업 인력 광장 (실험용)");
    expect(plaza.textContent).toContain("예시 데이터");
  });

});
