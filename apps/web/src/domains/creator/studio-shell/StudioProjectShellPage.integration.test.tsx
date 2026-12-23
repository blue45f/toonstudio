// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CampusObjectPublisherContext, type CampusObjectPublisher } from "@/shared/components/spatial-campus/campus-object-context";
import { archiveStudioProject, createStudioProject } from "../project/project-library-store";
import { createStudioProjectDocument } from "../project/project-document-store";
import { StudioProjectShellPage } from "./StudioProjectShellPage";

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{`${location.pathname}${location.search}`}</output>;
}

function openMore() {
  fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
}

/** 지금 갈래 이름이 적힌 이름표를 연다. */
function openStages() {
  const stages = screen.getByRole("navigation", { name: "프로젝트 주요 단계" });
  fireEvent.keyDown(within(stages).getByRole("button"), { key: "Enter" });
}

async function openEpisodes() {
  openMore();
  fireEvent.click(screen.getByRole("menuitem", { name: "회차 고르기" }));
  return await screen.findByRole("dialog", { name: "회차" });
}

function renderReview(entry: string, publish: CampusObjectPublisher | null = null) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <CampusObjectPublisherContext.Provider value={publish}>
        <LocationProbe />
        <Routes>
          <Route
            path="/studio/p/:projectId/review"
            element={<StudioProjectShellPage section="review" />}
          />
        </Routes>
      </CampusObjectPublisherContext.Provider>
    </MemoryRouter>,
  );
}

function renderStory(entry: string) {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <CampusObjectPublisherContext.Provider value={null}>
        <LocationProbe />
        <Routes>
          <Route path="/studio/p/:projectId/story" element={<StudioProjectShellPage section="story" />} />
          <Route path="/studio/p/:projectId/production" element={<StudioProjectShellPage section="production" />} />
        </Routes>
      </CampusObjectPublisherContext.Provider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

describe("StudioProjectShellPage integration", () => {
  it("실제 원고 한 편에 가짜 최신화를 더하지 않고 현재 작업을 추천보다 먼저 연다", async () => {
    createStudioProject(window.localStorage, { id: "one-project", title: "단편", kind: "webtoon" });
    createStudioProjectDocument(window.localStorage, "one-project", {
      id: "one-doc", title: "마지막 배", kind: "webtoon",
    });
    const { container } = render(
      <MemoryRouter initialEntries={["/studio/p/one-project/review?view=inbox"]}>
        <CampusObjectPublisherContext.Provider value={null}>
          <Routes>
            <Route path="/studio/p/:projectId/review" element={
              <StudioProjectShellPage section="review" primaryWorkflow={<button type="button">검토 의견 쓰기</button>} />
            } />
          </Routes>
        </CampusObjectPublisherContext.Provider>
      </MemoryRouter>,
    );
    const task = screen.getByRole("button", { name: "검토 의견 쓰기" });
    const next = container.querySelector("[data-studio-project-primary-action]");
    if (!next) throw new Error("다음 작업을 찾지 못했어요.");
    expect(task.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const sheet = await openEpisodes();
    const choices = sheet.querySelectorAll<HTMLOptionElement>("[data-studio-episode-switcher] option");
    expect(Array.from(choices, (option) => option.value)).toEqual(["one-doc"]);
    expect(sheet.querySelector("[data-studio-episode-canvas-link]")?.getAttribute("href")).toContain("episode=one-doc");
  });

  it("질문형 시작에서 선택한 집중 화면을 대본·제작·원고 이동까지 유지한다", async () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "내 이야기", kind: "webtoon" });
    createStudioProjectDocument(window.localStorage, "project-1", {
      id: "doc-1",
      title: "1화",
      kind: "webtoon",
    });
    const view = renderStory("/studio/p/project-1/story?view=script&uiMode=simple");

    const continueLink = screen.getByRole("link", { name: /이어서 그리기|Continue drawing/u });
    expect(continueLink.getAttribute("href")).toContain("/studio/p/project-1/d/doc-1");
    expect(continueLink.getAttribute("href")).toContain("resume=latest");
    expect(continueLink.getAttribute("href")).toContain("uiMode=simple");

    expect(view.container.querySelector('[data-studio-project-shell="focused-script"]')).toBeTruthy();
    expect(continueLink.getAttribute("href")).toContain("startTool=draw");
    expect(screen.queryByRole("menuitem", { name: "제작" })).toBeNull();
    openMore();
    expect(screen.getByRole("menuitem", { name: "전체 기획 도구 보기" }).getAttribute("href"))
      .toBe("/studio/p/project-1/story?view=script&uiMode=full");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    openStages();
    fireEvent.click(screen.getByRole("menuitem", { name: "제작" }));
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toBe(
        "/studio/p/project-1/production?uiMode=simple&view=board",
      );
    });
    expect(view.container.querySelector("[data-studio-project-primary-action]")?.getAttribute("href"))
      .toBe("/studio/work/project-1/canvas?uiMode=simple");
  });

  it("아이디어 보드에 직접 들어가면 같은 작품의 대본과 전체 기획 도구를 메뉴에서 연다", async () => {
    const view = renderStory("/studio/p/project-1/story?view=references&uiMode=focus");
    expect(view.container.querySelector('[data-studio-project-shell="focused-board"]')).toBeTruthy();
    expect(view.container.querySelector('[data-studio-project-view="references"]')).toBeNull();
    openMore();
    const script = screen.getByRole("menuitem", { name: "대본 열기" });
    expect(script.getAttribute("href")).toContain("/studio/p/project-1/story?");
    expect(script.getAttribute("href")).toContain("view=script");
    expect(script.getAttribute("href")).toContain("uiMode=focus");
    fireEvent.click(screen.getByRole("menuitem", { name: "전체 기획 도구 보기" }));
    await waitFor(() => expect(view.container.querySelector('[data-studio-project-view="references"]')).toBeTruthy());
    expect(view.container.querySelector('[data-studio-project-shell="focused-board"]')).toBeNull();
  });

  it("renders a selected project view and links to its real version owner", () => {
    const view = renderReview("/studio/p/project-1/review?view=versions");
    expect(view.container.querySelector("[data-studio-project-view=versions]")).toBeTruthy();

    fireEvent.click(screen.getByText("도구 더 보기"));
    const target = screen.getByRole("link", { name: /버전 비교|Version comparison/u });
    expect(target.getAttribute("href")).toBe("/studio/work/project-1/versions");
  });

  it("갈래에서는 이름표 하나로 일곱 갈래를 고르고 나머지 도구는 접어 둔다", () => {
    const view = renderReview("/studio/p/project-1/review?view=inbox");
    openStages();
    const stages = screen.getAllByRole("menuitem");
    expect(stages.map((item) => [item.textContent, item.getAttribute("href")])).toEqual([
      ["홈", "/studio/p/project-1/overview"],
      ["기획", "/studio/p/project-1/story"],
      ["제작", "/studio/p/project-1/production"],
      ["검토", "/studio/p/project-1/review"],
      ["배포", "/studio/p/project-1/export"],
      ["소재", "/studio/p/project-1/assets"],
      ["설정", "/studio/p/project-1/settings"],
    ]);
    expect(view.container.querySelectorAll(".scene-action[data-tone=fill]")).toHaveLength(1);
    expect(view.container.querySelectorAll("[data-studio-project-primary-action]")).toHaveLength(1);
    for (const inside of ["[data-studio-project-more-actions]", "[data-studio-project-health]"]) {
      expect(view.container.querySelector(inside)?.closest("details")?.open).toBe(false);
    }
  });

  it("작품의 집은 여섯 방을 그림 칸으로 보이고 나머지 화면은 더보기에서 연다", () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    render(
      <MemoryRouter initialEntries={["/studio/p/project-1/overview?view=summary"]}>
        <CampusObjectPublisherContext.Provider value={null}>
          <Routes>
            <Route path="/studio/p/:projectId/overview" element={<StudioProjectShellPage section="overview" />} />
          </Routes>
        </CampusObjectPublisherContext.Provider>
      </MemoryRouter>,
    );
    expect(document.querySelector('[data-studio-project-thumbnail="cover"]')).toBeTruthy();
    const rooms = screen.getByRole("navigation", { name: "프로젝트 주요 단계" });
    expect(within(rooms).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
      ["기획", "/studio/p/project-1/story"],
      ["제작", "/studio/p/project-1/production"],
      ["검토", "/studio/p/project-1/review"],
      ["배포", "/studio/p/project-1/export"],
      ["소재", "/studio/p/project-1/assets"],
      ["설정", "/studio/p/project-1/settings"],
    ]);
    openMore();
    expect(screen.getByRole("menuitem", { name: "완성 준비" }).getAttribute("href"))
      .toBe("/studio/p/project-1/overview?view=readiness");
    expect(screen.getByRole("menuitem", { name: "팀 공간" }).getAttribute("href")).toBe("/studio/p/project-1/space");
  });

  it("canonicalizes missing view state instead of leaving an inert query", async () => {
    renderReview("/studio/p/project-1/review?view=missing&focus=comment-1");
    await waitFor(() => {
      expect(screen.getByLabelText("location").textContent).toBe(
        "/studio/p/project-1/review?focus=comment-1&view=inbox",
      );
    });
    expect(document.querySelector("[data-studio-project-view=inbox]")).toBeTruthy();
  });

  it("publishes only current private project and review references to the atelier boundary", async () => {
    const publish = vi.fn<CampusObjectPublisher>(() => () => undefined);
    renderReview("/studio/p/project-1/review?view=inbox", publish);
    await waitFor(() => expect(publish).toHaveBeenCalled());
    expect(publish.mock.calls[0]?.[1]).toEqual([
      {
        id: "project-1",
        title: "project-1",
        href: "/studio/p/project-1/overview",
        kind: "project",
        exposure: "private",
      },
      {
        id: "project-1.review",
        title: "project-1 · Review",
        href: "/studio/p/project-1/review",
        kind: "review",
        exposure: "private",
      },
    ]);
  });

  it("작품 이름이 제목이고, 내 작업과 작품의 집으로 돌아갈 수 있다", () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    renderReview("/studio/p/project-1/review?view=inbox");

    expect(screen.getByRole("heading", { level: 1, name: "나의 웹툰" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "검토, 프로젝트 주요 단계" })).toBeTruthy();
    openStages();
    expect(screen.getByRole("menuitem", { name: "홈" }).getAttribute("href")).toBe("/studio/p/project-1/overview");
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    openMore();
    expect(screen.getByRole("menuitem", { name: "내 작업" }).getAttribute("href")).toBe("/studio");
  });

  it("최근 작품으로 바꾸면 같은 갈래가 열린다", async () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    createStudioProject(window.localStorage, { id: "project-2", title: "다음 회차", kind: "webtoon" });
    renderReview("/studio/p/project-1/review?view=inbox");

    openMore();
    fireEvent.click(screen.getByRole("menuitem", { name: "작품 바꾸기" }));
    const switcher = await screen.findByRole("dialog", { name: "작품 바꾸기" });
    expect(within(switcher).getByRole("link", { name: "다음 회차" }).getAttribute("href")).toBe("/studio/p/project-2/review");
    expect(within(switcher).getByRole("link", { name: "모든 작업 보기" }).getAttribute("href")).toBe("/studio");
  });

  it("hides the project switcher when there is no other active project", () => {
    renderReview("/studio/p/project-1/review?view=inbox");
    openMore();
    expect(screen.getByRole("menuitem", { name: "내 작업" })).toBeTruthy();
    expect(screen.queryByRole("menuitem", { name: "작품 바꾸기" })).toBeNull();
  });

  it("shows the header band with the real status, metrics and a continue-drawing action", () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    createStudioProjectDocument(window.localStorage, "project-1", {
      id: "doc-1",
      title: "1화",
      kind: "webtoon",
    });
    window.localStorage.setItem("toonstudio:review-history:v1:project-1", JSON.stringify({
      schemaVersion: 1,
      projectId: "project-1",
      updatedAt: "2026-10-05T00:00:00.000Z",
      sessions: [
        {
          documentId: "doc-1",
          versionId: "v1",
          basedOnVersionId: null,
          status: "in-review",
          requiredReviewerIds: [],
          decisions: [],
          submittedAt: "2026-10-05T00:00:00.000Z",
          approvedAt: null,
          updatedAt: "2026-10-05T00:00:00.000Z",
          threads: [
            { id: "t1", status: "open" },
            { id: "t2", status: "open" },
            { id: "t3", status: "resolved" },
          ],
        },
        {
          documentId: "doc-1",
          versionId: "v0",
          basedOnVersionId: null,
          status: "approved",
          requiredReviewerIds: [],
          decisions: [],
          submittedAt: "2026-10-04T00:00:00.000Z",
          approvedAt: "2026-10-04T01:00:00.000Z",
          updatedAt: "2026-10-04T01:00:00.000Z",
          threads: [{ id: "t0", status: "open" }],
        },
      ],
    }));
    const view = renderReview("/studio/p/project-1/review?view=inbox");

    const band = view.container.querySelector("[data-studio-project-header-band]");
    expect(band).toBeTruthy();
    // 작업 중은 평소 상태라 적지 않고, 기다리는 검토만 접힌 줄에 드러낸다.
    expect(view.container.querySelector("[data-studio-project-status-chip]")).toBeNull();
    expect(screen.getByText("검토 2")).toBeTruthy();

    const metrics = view.container.querySelector("[data-studio-project-header-metrics]");
    expect(metrics?.textContent).toContain("원고 1개");
    expect(metrics?.textContent).toContain("최근 저장");
    // 종료된(승인) 세션의 open 스레드는 세지 않고, 검토 중 세션의 open 2건만 센다.
    expect(metrics?.textContent).toContain("검토 대기 2건");

    const continueLink = screen.getByRole("link", { name: /이어서 그리기|Continue drawing/u });
    expect(continueLink.getAttribute("href")).toContain("/studio/p/project-1/d/doc-1");
    expect(continueLink.getAttribute("href")).toContain("resume=latest");
    expect(view.container.querySelectorAll("[data-studio-project-primary-action]")).toHaveLength(1);
  });

  it("falls back to opening the manuscript when the project has no document yet", () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    const view = renderReview("/studio/p/project-1/review?view=inbox");

    const metrics = view.container.querySelector("[data-studio-project-header-metrics]");
    expect(metrics?.textContent).toContain("원고 0개");
    expect(metrics?.textContent).toContain("검토 대기 0건");
    const openLink = within(view.container.querySelector("[data-studio-project-header-band]") as HTMLElement)
      .getByRole("link", { name: /원고 열기|Open manuscript/u });
    expect(openLink.getAttribute("href")).toBe("/studio/work/project-1/canvas");
  });

  it("shows the archived status chip for an archived project", () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    archiveStudioProject(window.localStorage, "project-1");
    const view = renderReview("/studio/p/project-1/review?view=inbox");

    const chip = view.container.querySelector("[data-studio-project-status-chip]");
    expect(chip?.getAttribute("data-studio-project-status-chip")).toBe("archived");
    expect(chip?.textContent).toBe("보관됨");
  });

  it("keeps the band minimal for a project missing from the local library", () => {
    const view = renderReview("/studio/p/project-1/review?view=inbox");

    expect(view.container.querySelector("[data-studio-project-header-band]")).toBeTruthy();
    expect(view.container.querySelector("[data-studio-project-status-chip]")).toBeNull();
    expect(view.container.querySelector("[data-studio-project-header-metrics]")).toBeNull();
    const openLink = screen.getByRole("link", { name: /원고 열기|Open manuscript/u });
    expect(openLink.getAttribute("href")).toBe("/studio/work/project-1/canvas");
  });

  it("switches episodes in the shell bar, updates the canvas deep link, and lazy-mounts StudioEpisodeStageComparePanel", async () => {
    const view = renderReview("/studio/p/project-1/review?view=inbox");

    const sheet = await openEpisodes();
    const switcher = sheet.querySelector('[data-studio-episode-switcher="true"]') as HTMLSelectElement;
    expect(switcher).toBeTruthy();
    expect(view.container.querySelector('[data-episode-stage-compare-panel="true"]')).toBeNull();

    fireEvent.change(switcher, { target: { value: "project-1-ep-1" } });
    const canvasLink = sheet.querySelector('[data-studio-episode-canvas-link="true"]');
    expect(canvasLink?.getAttribute("href")).toContain("/studio/canvas?episode=project-1-ep-1");

    fireEvent.click(screen.getByRole("button", { name: "단계 나란히 보기" }));
    const panel = await screen.findByRole("region", { name: /회차별 다단계 병렬 비교/u });
    expect(panel).toBeTruthy();
    expect((within(panel).getByLabelText("비교할 회차 선택") as HTMLSelectElement).value).toBe("project-1-ep-1");
  });

  it("비교판이 없는 집중 화면에서는 단계 나란히 보기를 내놓지 않는다", async () => {
    renderStory("/studio/p/project-1/story?view=script&uiMode=simple");
    const sheet = await openEpisodes();
    expect(sheet.querySelector('[data-studio-episode-canvas-link="true"]')).toBeTruthy();
    expect(screen.queryByRole("button", { name: "단계 나란히 보기" })).toBeNull();
  });

  it.each(["foreshadow", "concordance"])("이야기 탭의 %s 보기는 접힌 도구가 아니라 바로 아래에 원장을 연다", (view) => {
    const { container } = renderStory(`/studio/p/project-1/story?view=${view}`);
    expect(container.querySelector("[data-studio-story-planning-surface], [data-studio-project-planning]")?.closest("details") ?? null).toBeNull();
    expect(container.querySelector(`[data-studio-project-view="${view}"]`)?.childElementCount).toBeGreaterThan(0);
  });

  it("auto-mounts lazy StudioEpisodeStageComparePanel on review?view=compare", async () => {
    renderReview("/studio/p/project-1/review?view=compare");
    expect(await screen.findByRole("region", { name: /회차별 다단계 병렬 비교/u })).toBeTruthy();
  });
});
