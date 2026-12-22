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

describe("webtoon production collaboration UI", () => {
  it("첫 화면은 예시라고 적힌 한 주짜리 원고 벽과 단추 하나다", async () => {
    await renderProduction(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("연재 관리");
    const wall = screen.getByRole("region", { name: "이번 주 원고 벽" });
    expect(within(wall).getAllByRole("listitem").filter((item) => item.hasAttribute("data-wall-day"))).toHaveLength(7);
    expect(wall.textContent).toContain("예시");
    // 데이터가 사라지는 일은 한 줄로 남긴다.
    expect(wall.textContent).toContain("예시 일정이에요. 원고를 끌어 요일을 옮겨 보세요. 새로고침하면 처음으로 돌아가요.");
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
    expect(screen.getByRole("button", { name: "로그인하고 내 작품 연결하기" })).toBeTruthy();
    expect(screen.queryByText(/회차마다 담당자와 마감을 정해요/u)).toBeNull();
    expect(screen.queryByText("100%")).toBeNull();
    // 설문은 쪽 안에 펼치지 않고 맨 아래 한 줄 링크로 간다. 쪽을 열 때 초점이 옮겨 가지 않는다.
    expect(screen.queryByRole("heading", { name: "우리 팀의 협업 경험 알려주기" })).toBeNull();
    expect(screen.getByRole("link", { name: "팀 설문" }).getAttribute("href")).toBe("/community/participate#community-team-pilot-demand");
    expect(screen.getByRole("link", { name: "AI 비교" }).getAttribute("href")).toBe("/compare/studio#ai-collab-compare");
    expect(document.activeElement).toBe(document.body);
  });

  it("예시 작품·새 작품·팀 프로젝트는 더보기에서 두 번 안에 닿는다", async () => {
    await renderProduction(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "예시 작품" }).getAttribute("href")).toBe("/production/projects/sample-project/overview");
    expect(screen.getByRole("menuitem", { name: "새 작품 시작" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("menuitem", { name: "팀 프로젝트 찾기" }).getAttribute("href")).toBe("/production/projects");
  });

  it("맨 아래 한 줄에서 제작 흐름·검수·핀 검수 체험을 펼친다", async () => {
    await renderProduction(<MemoryRouter><ProductionLandingPage /></MemoryRouter>);
    const extras = screen.getByRole("navigation", { name: "더 보기" });
    const flowButton = within(extras).getByRole("button", { name: "제작 흐름" });
    expect(flowButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(flowButton);
    expect(flowButton.getAttribute("aria-expanded")).toBe("true");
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
    fireEvent.click(within(extras).getByRole("button", { name: "핀 검수" }));
    await settleProductionSurfaces();
    expect(screen.getByTestId("grand-atelier-collab-hub")).toBeTruthy();
    expect(flowButton.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(within(extras).getByRole("button", { name: "검수" }));
    expect(screen.getAllByText("예시").length).toBeGreaterThan(0);
  });

  it("핀 검수 주소로 들어오면 체험을 바로 펼친다", async () => {
    await renderProduction(<MemoryRouter initialEntries={["/production?cut=cut-3"]}><ProductionLandingPage /></MemoryRouter>);
    expect(screen.getByTestId("grand-atelier-collab-hub")).toBeTruthy();
    expect(screen.getByRole("button", { name: "핀 검수" }).getAttribute("aria-expanded")).toBe("true");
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
      expect(screen.getByRole("button", { name: "Sign in to connect my work" })).toBeTruthy();
      expect(screen.getByRole("navigation", { name: "More" }).textContent).not.toMatch(/\p{Script=Hangul}/u);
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
    expect(await screen.findByRole("heading", { name: "전체 진행률" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "마감 임박 회차" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "내 할 일" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "최근 피드백" })).toBeTruthy();
    const planningGuide = screen.getByRole("group", { name: "제작 계획·검수 안내" });
    expect((planningGuide as HTMLDetailsElement).open).toBe(false);
    expect(screen.getByRole("heading", { name: "내 할 일" }).compareDocumentPosition(planningGuide)
      & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector('[data-testid="production-rea-dag-workload-bar"]')).toBeNull();
    // 막힌 질문이 있으면 "지금 할 일"이 그 회차 룸으로 곧장 안내한다.
    expect(screen.getByText("막힌 질문에 먼저 답해 주세요")).toBeTruthy();
    expect(screen.getByRole("link", { name: /회차 룸에서 답하기/u }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-12");
    expect(screen.getByRole("link", { name: /12화 · 돌아온 봉투/u }).getAttribute("href"))
      .toBe("/production/projects/sample-project/episodes/episode-12");
    // 샘플 안내와 탭 설명·다음 단계가 함께 보인다.
    expect(screen.getAllByText("샘플 프로젝트").length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /다음 단계:.*제작 보드 열기/u }).getAttribute("href"))
      .toBe("/production/projects/sample-project/production");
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
      await screen.findByRole("heading", { name: "전체 진행률" });
      const nav = screen.getByRole("navigation", { name: "프로젝트 메뉴" });
      const menu = nav.querySelector<HTMLDetailsElement>("[data-production-task-menu]");
      expect(menu?.open).toBe(false);
      const summary = menu?.querySelector("summary");
      if (!summary) throw new Error("화면 전환 메뉴가 필요합니다.");
      fireEvent.click(summary);
      expect(menu?.open).toBe(true);
      // 내비 그룹은 회차 단계 7개 + 관리다. 개요는 그룹 밖 최상단 고정 링크다.
      for (const groupLabel of ["기획", "콘티", "작화", "식자·연출", "검수", "게시", "운영", "관리"]) {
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
      // 시작 상태에서는 그룹 하나(현재 단계 그룹)만 펼쳐진다. 관리는 아래에 접혀 있다.
      const groups = Array.from(nav.querySelectorAll("details[aria-label]"));
      expect(groups).toHaveLength(8);
      expect(groups.filter((group) => (group as HTMLDetailsElement).open)).toHaveLength(1);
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
    fireEvent.change(screen.getByRole("combobox", { name: /내 역할/u }), { target: { value: "story" } });
    expect(await screen.findByText("작품 개요")).toBeTruthy();
    expect(screen.getByText("작품 공통 설정")).toBeTruthy();
    expect(screen.getByText("창작 합의")).toBeTruthy();
    expect(screen.getByText("창작 결정권 매트릭스")).toBeTruthy();
    expect(screen.getAllByText("돌아온 봉투").length).toBeGreaterThan(0);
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
    // 같은 의견이 컷 줄 쪽지와 질문·결정 목록에 함께 보인다. 쪽지는 목록의 그 자리로 이어진다.
    const question = document.getElementById(episodeQuestionAnchor("clarification-envelope-angle"));
    if (!question) throw new Error("질문·결정 목록에 의견 자리가 없어요");
    expect(within(question).getByText("마지막 컷 전에도 봉투 뒷면의 문양은 보여도 되나요?")).toBeTruthy();
    expect(screen.getByRole("link", { name: /진행 막힘.*봉투 뒷면/u }).getAttribute("href")).toBe(`#${question.id}`);
    const decision = screen.getByRole("button", { name: "결정 기록" });
    expect((decision as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByRole("combobox", { name: /내 역할/u }), { target: { value: "story" } });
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
    expect(await screen.findByRole("heading", { name: "툰스튜디오에 통합된 제작 기능" })).toBeTruthy();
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
    expect(await screen.findByText("문라이트 배경 스튜디오")).toBeTruthy();
    expect(screen.getByText("계약·마일스톤")).toBeTruthy();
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
    expect(await screen.findByText("Visual Planning Workspace")).toBeTruthy();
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
    expect(await screen.findByRole("heading", { name: "일정·용량 작업실" })).toBeTruthy();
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
    const editor = await screen.findByRole("textbox", { name: "회차 제목" });
    fireEvent.keyDown(editor, { key: "k", metaKey: true });
    expect(screen.queryByRole("dialog", { name: "연재 관리 빠른 이동" })).toBeNull();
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
    fireEvent.click(await screen.findByRole("button", { name: "역할별 작업" }));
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
    fireEvent.click(await screen.findByRole("button", { name: "역할별 작업" }));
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
    expect(await screen.findByRole("heading", { name: "연재·회차 운영실" })).toBeTruthy();
    expect(screen.getByText("준비 버퍼")).toBeTruthy();
    expect(screen.getByText("오늘의 운영 판단")).toBeTruthy();

    const episode12 = screen.getByRole("article", { name: "12화 연재 운영" });
    expect(within(episode12).getByRole("link", { name: "회차 음악" }).getAttribute("href"))
      .toBe("/studio/assets/audio?workId=sample-work&episodeId=episode-12");

    const episode13 = screen.getByRole("article", { name: "13화 연재 운영" });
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
    const nav = () => {
      const header = screen.getByRole("heading", { name: "연재·회차 운영실" }).closest("header");
      if (!header) throw new Error("회차 선택 영역이 없습니다.");
      return within(header);
    };
    fireEvent.change(screen.getByRole("combobox", { name: /내 역할/u }), { target: { value: "producer" } });
    const deadline = "2026-10-02T18:00";
    fireEvent.change(screen.getByLabelText("13화 게시 마감"), { target: { value: deadline } });
    fireEvent.click(nav().getByRole("button", { name: /내 역할 기준/u }));
    expect(screen.queryByLabelText("13화 게시 마감")).toBeNull();
    fireEvent.click(nav().getByRole("button", { name: /전체/u }));
    expect((screen.getByLabelText("13화 게시 마감") as HTMLInputElement).value).toBe(deadline);
    fireEvent.change(nav().getByRole("combobox", { name: "회차 선택" }), { target: { value: "episode-13" } });
    expect(nav().getByRole("link", { name: "원고" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/manuscripts?episode=episode-13");
    expect(nav().getByRole("link", { name: "검수" }).getAttribute("href"))
      .toBe("/production/projects/sample-project/review?episode=episode-13");
    fireEvent.click(nav().getByRole("button", { name: "운영 상세" }));
    expect(document.activeElement).toBe(screen.getByRole("article", { name: "13화 연재 운영" }));
    fireEvent.click(nav().getByRole("link", { name: "회차 룸" }));
    await settleProductionSurfaces();
    const back = await screen.findByRole("link", { name: "회차 목록" });
    expect(back.getAttribute("href")).toBe("/production/projects/sample-project/episodes?episodeFocus=episode-13&episodeView=all");
    fireEvent.click(back);
    await settleProductionSurfaces();
    expect((nav().getByRole("combobox", { name: "회차 선택" }) as HTMLSelectElement).value).toBe("episode-13");
    expect(nav().getByRole("button", { name: /전체/u }).getAttribute("aria-pressed")).toBe("true");
  });

  it("hides experimental division and plaza disclosures on overview and scopes them with sample badges to production/handoff", async () => {
    await renderProduction(
      <MemoryRouter initialEntries={["/production/projects/sample-project/overview"]}>
        <Routes>
          <Route path="/production/projects/:projectId/overview" element={<ProductionProjectPage surface="overview" />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByRole("heading", { name: "전체 진행률" });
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
    const division = await screen.findByTestId("studio-division-os-disclosure");
    const plaza = await screen.findByTestId("studio-global-plaza-disclosure");
    expect(division.textContent).toContain("분업 역할·외주 정산 작업대");
    expect(division.textContent).toContain("예시 데이터");
    expect(plaza.textContent).toContain("해외 번역·협업 인력 광장 (실험용)");
    expect(plaza.textContent).toContain("예시 데이터");
  });

});
