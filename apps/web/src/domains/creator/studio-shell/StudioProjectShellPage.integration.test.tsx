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
  it("실제 원고 한 편에 가짜 최신화를 더하지 않고 현재 작업을 추천보다 먼저 연다", () => {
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
    const choices = container.querySelectorAll<HTMLOptionElement>("[data-studio-episode-switcher] option");
    expect(Array.from(choices, (option) => option.value)).toEqual(["one-doc"]);
    expect(container.querySelector("[data-studio-episode-canvas-link]")?.getAttribute("href")).toContain("episode=one-doc");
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
    expect(screen.getByRole("navigation", { name: /프로젝트 주요 단계|Main project stages/u }).closest("details")?.open).toBe(false);
    fireEvent.click(screen.getByText(/프로젝트 메뉴|Project menu/u));
    expect(screen.getByRole("link", { name: /전체 기획 도구 보기|Show all planning tools/u }).getAttribute("href"))
      .toBe("/studio/p/project-1/story?view=script&uiMode=full");
    const navigation = screen.getByRole("navigation", { name: /프로젝트 주요 단계|Main project stages/u });
    fireEvent.click(within(navigation).getByRole("link", { name: /제작|Production/u }));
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
    fireEvent.click(screen.getByText(/프로젝트 메뉴|Project menu/u));
    const script = screen.getByRole("link", { name: /대본 열기|Open script/u });
    expect(script.getAttribute("href")).toContain("/studio/p/project-1/story?");
    expect(script.getAttribute("href")).toContain("view=script");
    expect(script.getAttribute("href")).toContain("uiMode=focus");
    fireEvent.click(screen.getByRole("link", { name: /전체 기획 도구 보기|Show all planning tools/u }));
    await waitFor(() => expect(view.container.querySelector('[data-studio-project-view="references"]')).toBeTruthy());
    expect(view.container.querySelector('[data-studio-project-shell="focused-board"]')).toBeNull();
  });

  it("renders a selected project view and links to its real version owner", () => {
    const view = renderReview("/studio/p/project-1/review?view=versions");
    expect(view.container.querySelector("[data-studio-project-view=versions]")).toBeTruthy();

    fireEvent.click(screen.getByText(/다른 작업 3개|3 more actions/u));
    const target = screen.getByRole("link", { name: /버전 비교|Version comparison/u });
    expect(target.getAttribute("href")).toBe("/studio/work/project-1/versions");
  });

  it("keeps the default hierarchy focused on five stages and one next action", () => {
    const view = renderReview("/studio/p/project-1/review?view=inbox");
    const primarySections = view.container.querySelectorAll(
      "[data-studio-project-primary-section]",
    );

    expect(primarySections).toHaveLength(5);
    expect(Array.from(primarySections, (item) => item.textContent)).toEqual([
      "홈",
      "기획",
      "제작",
      "검토",
      "배포",
    ]);
    expect(view.container.querySelectorAll("[data-studio-project-primary-action]")).toHaveLength(1);
    expect((view.container.querySelector(
      "[data-studio-project-secondary-navigation]",
    ) as HTMLDetailsElement).open).toBe(false);
    expect((view.container.querySelector(
      "[data-studio-project-view-picker]",
    ) as HTMLDetailsElement).open).toBe(false);
    expect((view.container.querySelector(
      "[data-studio-project-more-actions]",
    ) as HTMLDetailsElement).open).toBe(false);
    expect((view.container.querySelector(
      "[data-studio-project-health]",
    ) as HTMLDetailsElement).open).toBe(false);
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

  it("shows the project title in the breadcrumb between My work and the section", () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    renderReview("/studio/p/project-1/review?view=inbox");

    const breadcrumb = screen.getByRole("navigation", { name: "현재 위치" });
    expect(breadcrumb.textContent).toContain("내 작업");
    const titleLink = within(breadcrumb).getByRole("link", { name: "나의 웹툰" });
    expect(titleLink.getAttribute("href")).toBe("/studio/p/project-1/overview");
    expect(within(breadcrumb).getByText("검토").getAttribute("aria-current")).toBe("page");
  });

  it("offers a two-click switch to another recent project in the same section", () => {
    createStudioProject(window.localStorage, { id: "project-1", title: "나의 웹툰", kind: "webtoon" });
    createStudioProject(window.localStorage, { id: "project-2", title: "다음 회차", kind: "webtoon" });
    renderReview("/studio/p/project-1/review?view=inbox");

    const switcher = document.querySelector('[data-studio-project-switcher="true"]');
    expect(switcher).toBeTruthy();
    fireEvent.click(within(switcher as HTMLElement).getByText("프로젝트 전환"));
    const target = within(switcher as HTMLElement).getByRole("link", { name: "다음 회차" });
    expect(target.getAttribute("href")).toBe("/studio/p/project-2/review");
  });

  it("hides the project switcher when there is no other active project", () => {
    renderReview("/studio/p/project-1/review?view=inbox");
    expect(document.querySelector('[data-studio-project-switcher="true"]')).toBeNull();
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
    const chip = view.container.querySelector("[data-studio-project-status-chip]");
    expect(chip?.getAttribute("data-studio-project-status-chip")).toBe("active");
    expect(chip?.textContent).toBe("작업 중");

    const metrics = view.container.querySelector("[data-studio-project-header-metrics]");
    expect(metrics?.textContent).toContain("원고 1개");
    expect(metrics?.textContent).toContain("최근 저장");
    // 종료된(승인) 세션의 open 스레드는 세지 않고, 검토 중 세션의 open 2건만 센다.
    expect(metrics?.textContent).toContain("검토 대기 2건");

    const continueLink = screen.getByRole("link", { name: /이어서 그리기|Continue drawing/u });
    expect(continueLink.getAttribute("href")).toContain("/studio/p/project-1/d/doc-1");
    expect(continueLink.getAttribute("href")).toContain("resume=latest");
    // 헤더 1차 액션이 생겨도 기존 "다음 작업" 1차 액션 계약은 그대로다.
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

    const switcher = view.container.querySelector('[data-studio-episode-switcher="true"]') as HTMLSelectElement;
    expect(switcher).toBeTruthy();
    expect(view.container.querySelector('[data-episode-stage-compare-panel="true"]')).toBeNull();

    fireEvent.change(switcher, { target: { value: "project-1-ep-1" } });
    const canvasLink = view.container.querySelector('[data-studio-episode-canvas-link="true"]');
    expect(canvasLink?.getAttribute("href")).toContain("/studio/canvas?episode=project-1-ep-1");

    fireEvent.click(screen.getByRole("button", { name: /다단계 병렬 비교 · 핀 검수/u }));
    const panel = await screen.findByRole("region", { name: /회차별 다단계 병렬 비교/u });
    expect(panel).toBeTruthy();
    expect((within(panel).getByLabelText("비교할 회차 선택") as HTMLSelectElement).value).toBe("project-1-ep-1");
  });

  it("auto-mounts lazy StudioEpisodeStageComparePanel on review?view=compare", async () => {
    renderReview("/studio/p/project-1/review?view=compare");
    expect(await screen.findByRole("region", { name: /회차별 다단계 병렬 비교/u })).toBeTruthy();
  });
});
