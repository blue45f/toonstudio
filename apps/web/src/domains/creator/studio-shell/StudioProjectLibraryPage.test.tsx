// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";

import type { PersonalCloudConnectionStatus } from "../save-first/personal-cloud-client";
import { serializeStudioAutosave, studioAutosaveKey } from "../studio-autosave";
import { EXAMPLE_PROJECT_ID, EXAMPLE_PROJECT_TITLE } from "../studio-example-project-content";
import {
  readStudioExactResumeContext,
  studioExactResumeStorageKey,
  writeStudioExactResumeContext,
} from "../studio-exact-resume-context";
import {
  ensureInitialStudioProjectDocument,
  studioProjectDocumentStorageKey,
} from "../studio-project-document-store";
import {
  createStudioProject,
  markStudioProjectOpened,
  readStudioProjectLibrary,
  trashStudioProject,
  updateStudioProjectThumbnailUrl,
} from "../studio-project-library-store";
import {
  createDefaultStudioSaveProfile,
  ensureStudioSaveProfile,
  readStudioSaveProfiles,
} from "../save-first/studio-save-profile";
import { SAMPLE_PROJECT_ID, SAMPLE_PROJECT_TITLE } from "../studio-sample-manuscript-content";
import { StudioProjectLibraryCompactCard } from "./StudioProjectLibraryCompactCard";
import { StudioProjectLibraryPage } from "./StudioProjectLibraryPage";

const personalCloudClientMocks = vi.hoisted(() => ({
  listPersonalCloudConnections: vi.fn(),
  startPersonalCloudConnection: vi.fn(),
  getPersonalCloudAccessToken: vi.fn(),
  disconnectPersonalCloud: vi.fn(),
}));

vi.mock("../save-first/personal-cloud-client", () => ({
  PERSONAL_CLOUD_PROVIDER_IDS: ["google-drive", "dropbox", "onedrive"] as const,
  listPersonalCloudConnections: personalCloudClientMocks.listPersonalCloudConnections,
  startPersonalCloudConnection: personalCloudClientMocks.startPersonalCloudConnection,
  getPersonalCloudAccessToken: personalCloudClientMocks.getPersonalCloudAccessToken,
  disconnectPersonalCloud: personalCloudClientMocks.disconnectPersonalCloud,
}));

function workCard(title: string): HTMLElement {
  const card = screen.getByRole("heading", { name: title }).closest("article");
  if (!card) throw new Error("작업 카드가 없습니다.");
  return card;
}

function CurrentLocation() {
  const location = useLocation();
  return <output data-testid="library-navigation-location">{location.pathname}{location.search}</output>;
}

beforeEach(() => {
  window.localStorage.clear();
  personalCloudClientMocks.listPersonalCloudConnections.mockReset();
  personalCloudClientMocks.listPersonalCloudConnections.mockResolvedValue([]);
  personalCloudClientMocks.startPersonalCloudConnection.mockReset();
  personalCloudClientMocks.getPersonalCloudAccessToken.mockReset();
  personalCloudClientMocks.disconnectPersonalCloud.mockReset();
  personalCloudClientMocks.disconnectPersonalCloud.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});
describe("StudioProjectLibraryPage", () => {
  it("첫 방문의 시작은 본문 블록이 맡고, 작품이 모이면 부가 관리 도구를 목록 뒤에 접어 둔다", () => {
    const first = render(<MemoryRouter initialEntries={["/studio"]}><StudioProjectLibraryPage /></MemoryRouter>);
    const firstWork = screen.getByRole("region", { name: /첫 원고를 펼쳐요|Your first manuscript/u });
    expect(within(firstWork).getByRole("link", { name: /^바로 그리기|^Start drawing/u })).toBeTruthy();
    fireEvent.click(within(firstWork).getByText(/^다른 시작$|^More ways to start$/u));
    expect(within(firstWork).getByRole("link", { name: /^다른 방법으로 시작$|^Other ways to start$/u }).getAttribute("href")).toBe("/create");
    expect(screen.queryByRole("link", { name: /^새 작업$|^New work$/u })).toBeNull();
    expect(screen.queryByText(/^저장·관리$|^Storage & management$/u)).toBeNull();
    first.unmount();

    for (let index = 0; index < 6; index += 1) {
      createStudioProject(window.localStorage, { id: `gathered-${index}`, title: `모인 작품 ${index + 1}`, kind: "webtoon", createdAt: "2026-09-12T00:00:00.000Z" });
    }
    render(<MemoryRouter initialEntries={["/studio"]}><StudioProjectLibraryPage /></MemoryRouter>);
    const title = screen.getByRole("heading", { level: 1, name: /내 작업|My work/u });
    const toolbar = title.closest("section");
    if (!toolbar) throw new Error("내 작업 도구 영역이 없습니다.");
    const tools = within(toolbar);
    expect(tools.getByRole("link", { name: /^새 작업$|^New work$/u }).closest("details")).toBeNull();
    const label = screen.getByText(/^저장·관리$|^Storage & management$/u);
    const summary = label.closest("summary");
    if (!summary) throw new Error("부가 관리 도구의 공개 접기 제목이 없습니다.");
    expect(summary.closest('[data-studio-library-toolbar="true"]')).toBeNull();
    const projects = document.querySelector('[data-studio-project-sections="true"]');
    if (!projects) throw new Error("관리 도구 앞의 작품 목록이 없습니다.");
    expect(projects.compareDocumentPosition(summary) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const details = summary.closest("details");
    if (!details) throw new Error("부가 관리 도구 접기 영역이 없습니다.");
    expect(details.open).toBe(false);
    fireEvent.click(summary);
    expect(details.open).toBe(true);
    expect(within(details).getByRole("link", { name: /저장·백업|Save & backup/u }).getAttribute("href")).toBe("/studio?view=storage");
    fireEvent.click(screen.getByText(/^보기$|^View$/u));
    const workViews = screen.getByRole("navigation", { name: /내 작업 보기|My work views/u });
    expect(within(workViews).getByRole("link", { name: /보관함|Archive/u }).getAttribute("href")).toBe("/studio?view=archived");
    expect(workViews.closest("details")?.open).toBe(true);
    expect(within(details).getByRole("link", { name: /^내보내기$|^Export$/u }).getAttribute("href")).toBe("/studio?view=exports");
    expect(within(details).getByRole("link", { name: /^게시$|^Publishing$/u }).getAttribute("href")).toBe("/studio?view=publications");
    expect(within(details).getByRole("link", { name: /^제작 관리$|^Production management$/u }).getAttribute("href")).toBe("/production");
    expect(within(details).getByRole("link", { name: /^작업 복구$|^Recover work$/u }).getAttribute("href")).toBe("/studio/recovery");
    fireEvent.click(summary);
    expect(details.open).toBe(false);
    // 찾기 줄은 접지 않고, 가장 최근 작품 다음(목록 바로 위)에 둔다.
    const search = screen.getByRole("textbox", { name: /프로젝트 검색|Search projects/u });
    expect(search.closest("details")).toBeNull();
    expect(search.closest('[data-studio-project-sections="true"]')).not.toBeNull();
    const recent = screen.getByRole("region", { name: /최근 작업 빠른 이어하기|Quick resume recent work/u });
    expect(recent.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it("예제 시딩은 유지하면서 두 연습 안내보다 실제 작업을 먼저 보여 준다", async () => {
    createStudioProject(window.localStorage, {
      id: "work-before-guides",
      title: "안내보다 먼저 볼 작업",
      kind: "webtoon",
      createdAt: "2026-09-12T00:00:00.000Z",
    });

    const { rerender } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );
    const work = await screen.findByRole("heading", { name: "안내보다 먼저 볼 작업" });
    const example = await screen.findByRole("heading", { name: /예제 프로젝트로 한 컷을 완주해 보세요|Finish one panel with the example project/u });
    const sample = await screen.findByRole("heading", { name: /완성 원고를 뜯어보고, 따라 그려 보세요|Take a finished manuscript apart, then trace it/u });
    expect(work.compareDocumentPosition(example) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(work.compareDocumentPosition(sample) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    rerender(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("heading", { name: "안내보다 먼저 볼 작업" })).toBe(work);
    expect(screen.getByRole("heading", { name: /예제 프로젝트로 한 컷을 완주해 보세요|Finish one panel with the example project/u })).toBe(example);
    expect(screen.getByRole("heading", { name: /완성 원고를 뜯어보고, 따라 그려 보세요|Take a finished manuscript apart, then trace it/u })).toBe(sample);
  });
  it("시작 안내는 접이 패널 대신 첫 작품 블록의 실습 과정 링크 하나로 둔다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    const title = screen.getByRole("heading", { level: 1, name: /내 작업|My work/u });
    expect(screen.queryByText(/시작 가이드와 추천 도구|Getting started and recommended tools/u)).toBeNull();
    expect(screen.queryByText(/작업 방식과 시작 가이드 설정|Work preferences and getting started/u)).toBeNull();
    expect(container.querySelector("[data-studio-creator-lobby]")).toBeNull();
    const firstWork = screen.getByRole("region", { name: /첫 원고를 펼쳐요|Your first manuscript/u });
    expect(title.compareDocumentPosition(firstWork) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(firstWork).getByText(/^다른 시작$|^More ways to start$/u));
    const practice = within(firstWork).getByRole("link", { name: /실습 과정으로 배우기|Learn with practice lessons/u });
    expect(practice.getAttribute("href")).toBe("/learn/studio");
    // 강조 채움은 '바로 그리기' 하나다.
    expect(container.querySelectorAll("[data-studio-library-quick-draw]")).toHaveLength(1);
  });

  it("separates temporary autosaves and opens destination choice on the first explicit save", async () => {
    createStudioProject(window.localStorage, {
      id: "series-alpha",
      title: "작품 A",
      kind: "webtoon",
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    ensureStudioSaveProfile(window.localStorage, "series-alpha", {
      provider: "browser",
      now: "2026-09-12T00:00:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "작품 A" })).toBeTruthy();
    expect(within(workCard("작품 A")).getByText(/임시 작업|Temporary work/u)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^정식 저장$|^Save$/u }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/어디에 정식 저장할까요|Where should this be formally saved/u)).toBeTruthy();
    expect(within(dialog).getByText(/파일·동기화 폴더|File or synced folder/u)).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: /개인 드라이브|Personal drive/u })).toBeTruthy();
  });

  it("renders the latest autosaved page as the My work thumbnail", async () => {
    const project = createStudioProject(window.localStorage, {
      id: "series-preview",
      title: "썸네일 작품",
      kind: "webtoon",
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    const document = ensureInitialStudioProjectDocument(window.localStorage, {
      projectId: project.id,
      projectTitle: project.title,
      projectKind: project.kind,
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    markStudioProjectOpened(window.localStorage, project.id, document.id, {
      at: "2026-09-12T00:01:00.000Z",
    });
    window.localStorage.setItem(
      studioAutosaveKey({ workId: document.id }),
      serializeStudioAutosave({
        version: 2,
        savedAt: "2026-09-12T00:02:00.000Z",
        currentPageId: "page-1",
        pagesList: [{
          id: "page-1",
          canvasH: 1080,
          elements: [{
            id: "panel-1",
            type: "frame",
            x: 80,
            y: 90,
            width: 560,
            height: 720,
            bgColor: "#ffffff",
            stroke: "#111111",
          }],
        }],
      }),
    );

    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    const card = workCard("썸네일 작품");
    const preview = card.querySelector('[data-studio-project-thumbnail="cover"]');
    expect(preview?.getAttribute("aria-hidden")).toBe("true");
    await waitFor(() => {
      expect(preview?.getAttribute("data-project-preview-state")).toBe("autosave");
      expect(preview?.querySelector('svg rect[x="80"][y="90"][width="560"][height="720"]')).toBeTruthy();
    });
    // 표지는 장식으로 두되 실제 저장된 컷을 그린다. 카드의 링크는 '이어서 작업' 하나이고 이름에 작품 제목이 들어간다
    // (목록의 카드 링크가 모두 같은 이름이면 화면 읽기 프로그램의 링크 목록에서 구별되지 않는다).
    const links = within(card).getAllByRole("link").filter((link) => !link.closest(".studio-library-card-menu-panel"));
    expect(links).toHaveLength(1);
    expect(links[0]?.getAttribute("aria-label")).toBe(`이어서 작업: ${project.title}`);
  });

  it("continues from the exact document page, selection and viewport context", async () => {
    const project = createStudioProject(window.localStorage, {
      id: "series-resume",
      title: "이어보기 작품",
      kind: "webtoon",
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    const document = ensureInitialStudioProjectDocument(window.localStorage, {
      projectId: project.id,
      projectTitle: project.title,
      projectKind: project.kind,
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    markStudioProjectOpened(window.localStorage, project.id, document.id, {
      at: "2026-09-17T09:00:00.000Z",
    });
    const exactContext = writeStudioExactResumeContext(window.localStorage, {
      projectId: project.id,
      documentId: document.id,
      workspace: "comic",
      pageId: "page-8",
      selectedElementIds: ["bubble-4"],
      zoom: 1.4,
      scrollLeft: 220,
      scrollTop: 1_620,
      tool: "select",
      drawMode: "pen",
      focus: "cut:44",
      language: "ko-KR",
      sourceVersion: "approved-9",
      updatedAt: "2026-09-17T09:01:00.000Z",
    });

    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
        <CurrentLocation />
      </MemoryRouter>,
    );

    // 일반적인 기억됨 문구 대신 같은 카드의 실제 위치 요약과 이동 결과를 확인한다.
    const card = (await screen.findByRole("heading", { name: "이어보기 작품" })).closest("article");
    if (!card) throw new Error("이어보기 작품 카드가 없습니다.");
    const context = within(card).getByText("최근 페이지 · 확대 140% · 선택 1개");
    expect(context.closest("details")).toBeNull();
    const continueWork = within(card).getByRole("link", { name: "이어서 작업: 이어보기 작품" });
    const destination = `/studio/p/${project.id}/d/${document.id}?focus=cut%3A44&language=ko-KR&resume=latest&version=approved-9&workspace=comic`;
    expect(continueWork.getAttribute("href")).toBe(destination);
    expect(continueWork.closest("details")).toBeNull();
    fireEvent.click(continueWork);
    await waitFor(() => expect(screen.getByTestId("library-navigation-location").textContent).toBe(destination));
    expect(readStudioExactResumeContext(window.localStorage, project.id, document.id)).toEqual(exactContext);
    expect(readStudioExactResumeContext(window.localStorage, project.id, document.id)).toMatchObject({
      pageId: "page-8", selectedElementIds: ["bubble-4"], zoom: 1.4, scrollLeft: 220, scrollTop: 1_620,
      tool: "select", drawMode: "pen", workspace: "comic", focus: "cut:44", language: "ko-KR", sourceVersion: "approved-9",
    });
    expect(readStudioProjectLibrary(window.localStorage).projects.find((entry) => entry.id === project.id)?.lastOpenedDocumentId)
      .toBe(document.id);
  });

  it("seeds the example project and the sample manuscript on first entry and lists them as work cards", async () => {
    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    // 빈 기기의 첫 진입: 예제 프로젝트와 샘플 원고가 한 번씩 심긴다(안내 패널은 그리지 않고 시딩만 한다).
    await waitFor(() => {
      expect(readStudioProjectLibrary(window.localStorage).projects.map((project) => project.id).sort())
        .toEqual([EXAMPLE_PROJECT_ID, SAMPLE_PROJECT_ID].sort());
    });
    // 심긴 두 원고는 '모든 작업' 목록에 카드로 오른다. 카드마다 '이어서 작업' 링크가 그 원고를 연다.
    await waitFor(() => {
      const descriptions = [...document.querySelectorAll('[data-studio-project-grid="active"] [data-studio-card-continue]')]
        .map((link) => link.getAttribute("aria-label") ?? "");
      expect(descriptions.some((label) => label.includes(EXAMPLE_PROJECT_TITLE))).toBe(true);
      expect(descriptions.some((label) => label.includes(SAMPLE_PROJECT_TITLE))).toBe(true);
    });
  });

  it("restores every project from Trash in one action", async () => {
    for (const [id, title] of [["series-alpha", "복원할 작품 A"], ["series-beta", "복원할 작품 B"]] as const) {
      createStudioProject(window.localStorage, {
        id,
        title,
        kind: "illustration",
        createdAt: "2026-09-12T00:00:00.000Z",
      });
      trashStudioProject(window.localStorage, id, { at: "2026-09-12T00:01:00.000Z" });
    }

    render(
      <MemoryRouter initialEntries={["/studio?view=trash"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(await screen.findByRole("button", { name: /^전체 복원$|^Restore all$/u }));
    await waitFor(() => {
      expect(readStudioProjectLibrary(window.localStorage).projects.every((project) => project.status === "active"))
        .toBe(true);
    });
  });

  it("selects multiple Trash projects and permanently deletes their related metadata after confirmation", async () => {
    const resumeKeys: string[] = [];
    for (const [id, title] of [["series-alpha", "삭제할 작품 A"], ["series-beta", "삭제할 작품 B"]] as const) {
      const project = createStudioProject(window.localStorage, {
        id,
        title,
        kind: "webtoon",
        createdAt: "2026-09-12T00:00:00.000Z",
      });
      const document = ensureInitialStudioProjectDocument(window.localStorage, {
        projectId: project.id,
        projectTitle: project.title,
        projectKind: project.kind,
        createdAt: "2026-09-12T00:00:00.000Z",
      });
      writeStudioExactResumeContext(window.localStorage, {
        projectId: project.id,
        documentId: document.id,
        workspace: document.defaultWorkspace,
        pageId: "page-1",
        updatedAt: "2026-09-12T00:00:30.000Z",
      });
      resumeKeys.push(studioExactResumeStorageKey(project.id, document.id));
      trashStudioProject(window.localStorage, id, { at: "2026-09-12T00:01:00.000Z" });
      ensureStudioSaveProfile(window.localStorage, id, { provider: "browser" });
    }

    render(
      <MemoryRouter initialEntries={["/studio?view=trash"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByText(/^보기$|^View$/u));
    fireEvent.click(await screen.findByRole("button", { name: /전체 선택 \(2\)|Select all \(2\)/u }));
    fireEvent.click(screen.getByRole("button", { name: /선택 완전 삭제|Delete selected/u }));
    const dialog = await screen.findByRole("alertdialog");
    fireEvent.click(within(dialog).getByRole("button", { name: /^완전 삭제$|^Delete permanently$/u }));

    await waitFor(() => {
      expect(readStudioProjectLibrary(window.localStorage).projects).toHaveLength(0);
    });
    expect(Object.keys(readStudioSaveProfiles(window.localStorage).profiles)).toHaveLength(0);
    expect(window.localStorage.getItem(studioProjectDocumentStorageKey("series-alpha"))).toBeNull();
    expect(window.localStorage.getItem(studioProjectDocumentStorageKey("series-beta"))).toBeNull();
    expect(resumeKeys.every((key) => window.localStorage.getItem(key) === null)).toBe(true);
  });

  it("recovers from an empty search filter in one click and exposes start and reopen links", async () => {
    createStudioProject(window.localStorage, {
      id: "series-alpha",
      title: "검색 대상 작품",
      kind: "webtoon",
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    // 목록 찾기 칸은 작품이 여섯 개 이상일 때 보인다(기본 예제 둘 포함).
    for (let index = 0; index < 3; index += 1) {
      createStudioProject(window.localStorage, { id: `search-filler-${index}`, title: `채움 작품 ${index}`, kind: "webtoon", createdAt: "2026-09-11T00:00:00.000Z" });
    }

    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: "검색 대상 작품" })).toBeTruthy();

    const searchInput = await screen.findByRole("textbox", { name: /프로젝트 검색|Search projects/u });
    fireEvent.change(searchInput, { target: { value: "일치하지않는검색어" } });

    expect(await screen.findByRole("heading", { name: /검색 결과가 없어요|No matching projects/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /새 작업 시작|Start new work/u }).getAttribute("href")).toBe("/create");
    expect(screen.getAllByRole("link", { name: /\.toonstudio 파일 열기|Open \.toonstudio file/u }).length).toBeGreaterThan(0);

    const clearButtons = screen.getAllByRole("button", { name: /검색어 지우기|Clear search/u });
    expect(clearButtons.length).toBeGreaterThan(0);
    fireEvent.click(clearButtons[0]!);

    expect(await screen.findByRole("heading", { name: "검색 대상 작품" })).toBeTruthy();
  });

  it("provides clear next actions when Archive or Trash is empty", async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={["/studio?view=archived"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: /보관함이 비어 있어요|Archive is empty/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /내 작업으로 돌아가기|Back to My work/u }).getAttribute("href")).toBe("/studio");
    expect(screen.getByRole("link", { name: /새 작업 시작|Start new work/u }).getAttribute("href")).toBe("/create");
    unmount();

    render(
      <MemoryRouter initialEntries={["/studio?view=trash"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    expect(await screen.findByRole("heading", { name: /휴지통이 비어 있어요|Trash is empty/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /내 작업으로 돌아가기|Back to My work/u }).getAttribute("href")).toBe("/studio");
    expect(screen.getByRole("link", { name: /백업 파일 열기|Open backup file/u }).getAttribute("href")).toBe("/studio/import");
  });

  it("preserves temporary autosaves and offers a retry action when saving a .toonstudio package fails", async () => {
    createStudioProject(window.localStorage, {
      id: "series-save-fail",
      title: "저장 실패 복구 작품",
      kind: "webtoon",
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    ensureStudioSaveProfile(window.localStorage, "series-save-fail", {
      provider: "browser",
      now: "2026-09-12T00:00:00.000Z",
    });

    const targetWindow = window as Window & { showSaveFilePicker?: () => Promise<unknown> };
    const originalPicker = targetWindow.showSaveFilePicker;
    targetWindow.showSaveFilePicker = () => Promise.reject(new Error("Disk write failed"));

    try {
      render(
        <MemoryRouter initialEntries={["/studio"]}>
          <StudioProjectLibraryPage />
        </MemoryRouter>,
      );

      const card = (await screen.findByRole("heading", { name: "저장 실패 복구 작품" })).closest("article");
      expect(card).not.toBeNull();
      fireEvent.click(within(card as HTMLElement).getByRole("button", { name: /^정식 저장$|^Save$/u }));

      const dialog = await screen.findByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: /파일·동기화 폴더|File or synced folder/u }));

      const status = await screen.findByRole("status");
      expect(within(status).getByText(/프로젝트 파일을 저장하지 못했어요|The project file could not be saved/u)).toBeTruthy();
      expect(within(status).getByRole("button", { name: /다시 시도|Try again/u })).toBeTruthy();
      expect(within(workCard("저장 실패 복구 작품")).getByText("저장 실패 복구 작품")).toBeTruthy();
    } finally {
      if (originalPicker) targetWindow.showSaveFilePicker = originalPicker;
      else delete targetWindow.showSaveFilePicker;
    }
  });

  it("shows empty-state guidance and next actions across storage, exports, and publications views", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    for (const view of ["storage", "exports", "publications"] as const) {
      const { unmount } = render(
        <MemoryRouter initialEntries={[`/studio?view=${view}`]}>
          <StudioProjectLibraryPage />
        </MemoryRouter>,
      );

      // 보조 화면의 실제 지연 청크를 준비한 뒤 빈 상태의 다음 행동을 검증한다.
      await act(async () => {
        await vi.dynamicImportSettled();
      });

      expect((await screen.findAllByRole("link", { name: /새 작품 만들기|Create new work/u })).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: /파일 가져오기|\.toonstudio 파일 열기|Import files|Open \.toonstudio file/u }).length).toBeGreaterThan(0);
      expect(screen.getAllByRole("link", { name: /내 작업으로 이동|Go to My work/u }).length).toBeGreaterThan(0);
      unmount();
    }
    expect(personalCloudClientMocks.listPersonalCloudConnections).toHaveBeenCalledTimes(3);
    const leakedPersonalCloudFetch = fetchSpy.mock.calls.some(([input]) => {
      const url = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
      return url.includes("/personal-cloud");
    });
    expect(leakedPersonalCloudFetch).toBe(false);
  });

  it("ignores delayed personal cloud status settlement after storage view unmounts and window tears down", async () => {
    const scheduleMacrotask = globalThis.setTimeout;
    for (const outcome of ["resolve", "reject"] as const) {
      let resolveConnections!: (value: readonly PersonalCloudConnectionStatus[]) => void;
      let rejectConnections!: (reason?: unknown) => void;
      const delayed = new Promise<readonly PersonalCloudConnectionStatus[]>((resolve, reject) => {
        resolveConnections = resolve;
        rejectConnections = reject;
      });
      personalCloudClientMocks.listPersonalCloudConnections.mockReturnValueOnce(delayed);

      const { unmount } = render(
        <MemoryRouter initialEntries={["/studio?view=storage"]}>
          <StudioProjectLibraryPage />
        </MemoryRouter>,
      );

      expect(await screen.findByRole("heading", { level: 1, name: /저장·백업|Save and backup/u })).toBeTruthy();
      unmount();

      const unhandledRejections: unknown[] = [];
      const onUnhandledRejection = (reason: unknown) => {
        unhandledRejections.push(reason);
      };
      const windowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
      process.on("unhandledRejection", onUnhandledRejection);
      try {
        Reflect.deleteProperty(globalThis, "window");
        if (outcome === "resolve") {
          resolveConnections([]);
        } else {
          rejectConnections(new Error("late storage status failure"));
        }
        await delayed.catch(() => undefined);
        for (let turn = 0; turn < 3; turn += 1) {
          await Promise.resolve();
          await new Promise<void>((resolve) => {
            scheduleMacrotask(resolve, 0);
          });
        }
      } finally {
        if (windowDescriptor) {
          Object.defineProperty(globalThis, "window", windowDescriptor);
        }
        process.off("unhandledRejection", onUnhandledRejection);
      }
      expect(unhandledRejections).toEqual([]);
    }
  });

  it("exposes a top-level recent work quick-resume bar, highlights the newest card, clamps long titles, and falls back when cover image fails", async () => {
    const longTitle =
      "아주 긴 웹툰 연재 프로젝트 제목 — 시즌 1 제12화 비 오는 날의 네온사인 골목길과 끝없는 이야기 테스트 0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    createStudioProject(window.localStorage, {
      id: "series-older",
      title: "이전 작업 작품",
      kind: "illustration",
      createdAt: "2026-09-10T00:00:00.000Z",
    });
    createStudioProject(window.localStorage, {
      id: "series-recent",
      title: longTitle,
      kind: "webtoon",
      createdAt: "2026-09-15T00:00:00.000Z",
    });
    updateStudioProjectThumbnailUrl(
      window.localStorage,
      "series-recent",
      "data:image/png;base64,broken-thumbnail-payload",
    );

    render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    const recentBar = await screen.findByRole("region", { name: /최근 작업 빠른 이어하기|Quick resume recent work/u });
    expect(recentBar.getAttribute("data-studio-recent-work-bar")).toBe("true");
    expect(within(recentBar).getByText(longTitle).getAttribute("title")).toBe(longTitle);
    const openRecentLink = within(recentBar).getByRole("link", { name: `이어서 작업: ${longTitle}` });
    expect(openRecentLink.getAttribute("href")).toContain("/studio/p/series-recent/");
    expect(within(recentBar).queryByRole("link", { name: /\.toonstudio 파일 열기|Open \.toonstudio file/u })).toBeNull();

    const recentHeading = await screen.findByRole("heading", { name: longTitle });
    expect(recentHeading.getAttribute("data-studio-project-title")).toBe("true");
    expect(recentHeading.getAttribute("title")).toBe(longTitle);
    expect(recentHeading.className).toContain("line-clamp-2");
    expect(recentHeading.className).toContain("break-words");
    // 제목은 글자이고, 카드 면 전체를 여는 링크는 '이어서 작업: {제목}' 하나다.
    expect(within(recentHeading).queryByRole("link")).toBeNull();
    expect(openRecentLink.textContent).toBe("이어서 작업");

    const recentCard = recentHeading.closest("article") as HTMLElement | null;
    expect(recentCard).not.toBeNull();
    expect(recentCard?.getAttribute("data-recent-primary")).toBe("true");
    // 맨 위 큰 카드라는 자리와 영역 이름이 '최근 작업'을 말한다. 표지 위에 같은 말의 표지를 또 붙이지 않는다.
    expect(recentCard?.querySelector('[data-studio-recent-badge="true"]')).toBeNull();

    const coverImg = recentCard?.querySelector('img[src^="data:image/png"]') as HTMLImageElement | null;
    expect(coverImg).not.toBeNull();
    fireEvent.error(coverImg!);

    await waitFor(() => {
      const fallback = recentCard?.querySelector('[data-thumbnail-fallback="true"]');
      expect(fallback).not.toBeNull();
      expect(fallback?.getAttribute("data-project-preview-state")).toBe("fallback");
    });
  });

  it("handles 200 synthetic projects with windowed initial render, Korean IME search, 0-result focus recovery, and keyboard selection", async () => {
    const baseMs = Date.parse("2026-11-07T12:00:00.000Z");
    const projects = [];
    const profiles: Record<string, unknown> = {};

    for (let i = 0; i < 200; i += 1) {
      const id = `proj-scale-${String(i + 1).padStart(3, "0")}`;
      const isTemporary = i % 2 === 0;
      const isLongKorean = i % 3 === 0;
      const updatedIso = new Date(baseMs - i * 60_000).toISOString();
      const createdIso = new Date(baseMs - (i + 500) * 60_000).toISOString();
      const title = isLongKorean
        ? `[합성${i + 1}] 초장문 한국어 웹툰 프로젝트 제목 — 왕립 마법학교 옥상에서 마주친 회귀자들과 계절학기 마감 직전의 야간 콘티 검수 기록 제${i + 1}화`
        : `합성${i + 1} 에피소드 작업본 (${isTemporary ? "임시" : "보관"})`;

      projects.push({
        id,
        title,
        kind: i % 5 === 0 ? "illustration" : "webtoon",
        status: "active",
        statusBeforeTrash: null,
        templateId: null,
        description: `합성픽스처 그룹${(i % 10) + 1}`,
        primaryLocale: "ko-KR",
        createdAt: createdIso,
        updatedAt: updatedIso,
        lastOpenedAt: updatedIso,
        lastOpenedDocumentId: null,
        thumbnailUrl: i % 4 === 0 ? "data:image/svg+xml;utf8,<svg broken" : null,
      });

      if (!isTemporary) {
        profiles[id] = {
          schemaVersion: 1,
          projectId: id,
          accessMode: "owner-only",
          storageMode: "hybrid",
          distributionState: "none",
          autoSave: true,
          createVersions: true,
          revision: 1,
          bindings: [
            {
              id: `bind-browser-${i + 1}`,
              provider: "browser",
              role: "working-copy",
              label: "브라우저 작업본",
              syncState: "synced",
              lastSyncedAt: updatedIso,
            },
            {
              id: `bind-file-${i + 1}`,
              provider: "local-file",
              role: "canonical",
              label: `synthetic-${i + 1}.toonstudio`,
              remotePath: `synthetic-${i + 1}.toonstudio`,
              syncState: "synced",
              lastSyncedAt: updatedIso,
            },
          ],
          lastManualSaveAt: updatedIso,
          lastExportAt: null,
          lastSubmissionAt: null,
          lastPublicationAt: null,
          updatedAt: updatedIso,
        };
      }
    }

    window.localStorage.setItem(
      "toonspectrum:studio-project-library:v1",
      JSON.stringify({
        schemaVersion: 1,
        projects,
        updatedAt: new Date(baseMs).toISOString(),
      }),
    );
    window.localStorage.setItem(
      "toonstudio.save-profiles.v1",
      JSON.stringify({
        schemaVersion: 1,
        profiles,
        updatedAt: new Date(baseMs).toISOString(),
      }),
    );

    const { container } = render(
      <MemoryRouter initialEntries={["/studio"]}>
        <StudioProjectLibraryPage />
      </MemoryRouter>,
    );

    const initialCards = container.querySelectorAll('[data-studio-project-card="true"]');
    expect(initialCards.length).toBe(24);

    const loadMore = container.querySelector<HTMLButtonElement>('[data-studio-load-more="active"]');
    expect(loadMore).not.toBeNull();
    fireEvent.click(loadMore!);
    expect(container.querySelectorAll('[data-studio-project-card="true"]').length).toBe(48);

    // 선택 모드에서 최근 원고도 같은 키보드 선택 흐름에 포함한다.
    fireEvent.click(screen.getByRole("button", { name: /작품 선택|Select work/u }));
    const checkboxes = container.querySelectorAll<HTMLButtonElement>('[data-studio-selection-checkbox="true"]');
    expect(checkboxes.length).toBe(48);
    checkboxes[0]!.focus();
    fireEvent.keyDown(checkboxes[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(checkboxes[1]);
    fireEvent.click(checkboxes[1]!);
    expect(checkboxes[1]!.getAttribute("aria-checked")).toBe("true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(checkboxes[1]!.getAttribute("aria-checked")).toBe("false");

    // Korean IME search composition and 0-result focus recovery
    const searchInput = screen.getByRole("textbox", { name: /프로젝트 검색|Search projects/u }) as HTMLInputElement;
    fireEvent.compositionStart(searchInput, { data: "합성199" });
    fireEvent.change(searchInput, { target: { value: "합성199" } });
    fireEvent.compositionEnd(searchInput, { data: "합성199" });

    expect(container.querySelector('[data-studio-recent-work-bar="true"]')).toBeNull();
    expect(container.querySelectorAll('[data-studio-project-card="true"]').length).toBe(1);
    expect(screen.getByRole("heading", { name: /합성199/u })).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: "존재하지않는작품999" } });
    const emptySearchSection = container.querySelector('[data-studio-empty-state="search"]');
    expect(emptySearchSection).not.toBeNull();

    const clearButton = within(emptySearchSection as HTMLElement).getByRole("button", {
      name: /검색어 지우기|Clear search/u,
    });
    fireEvent.click(clearButton);
    expect(searchInput.value).toBe("");
    expect(document.activeElement).toBe(searchInput);
    expect(container.querySelectorAll('[data-studio-project-card="true"]').length).toBe(24);
  });

  it("일반 저장 카드 메뉴에서는 동일 저장소 경로(storageHref) 링크를 중복 렌더링하지 않는다", () => {
    const project = createStudioProject(window.localStorage, {
      id: "dedup-card-project",
      title: "중복 링크 제거 확인",
      kind: "webtoon",
      createdAt: "2026-09-12T00:00:00.000Z",
    });
    const profile = createDefaultStudioSaveProfile(project.id, { provider: "google-drive", now: "2026-09-12T00:00:00.000Z" });
    const storageHref = `/studio?view=storage&project=${project.id}`;
    const noop = () => {};

    const normal = render(
      <MemoryRouter>
        <StudioProjectLibraryCompactCard
          project={project}
          profile={profile}
          locale="ko"
          authUserId={null}
          checked={false}
          temporary={false}
          localFileSaved={false}
          busy={false}
          continueHref={`/studio/p/${project.id}/d/doc-1`}
          resumeSummary={null}
          resumeExact={false}
          overviewHref={`/production/projects/${project.id}/overview`}
          storageHref={storageHref}
          onToggle={noop}
          onTouch={noop}
          onOpenSave={noop}
          onSavePackage={noop}
          onDuplicate={noop}
          onArchive={noop}
          onTrash={noop}
        />
      </MemoryRouter>,
    );
    const cardDetails = normal.container.querySelector("details")!;
    const storageLinks = [...cardDetails.querySelectorAll("a")].filter((link) => link.getAttribute("href") === storageHref);
    expect(storageLinks).toHaveLength(1);
    expect(storageLinks[0]?.textContent).toBe("저장·백업");
    expect(within(cardDetails).queryByRole("link", { name: "저장 상태 확인" })).toBeNull();
    normal.unmount();

    const temp = render(
      <MemoryRouter>
        <StudioProjectLibraryCompactCard
          project={project}
          profile={profile}
          locale="ko"
          authUserId={null}
          checked={false}
          temporary
          localFileSaved={false}
          busy={false}
          continueHref={`/studio/p/${project.id}/d/doc-1`}
          resumeSummary={null}
          resumeExact={false}
          overviewHref={`/production/projects/${project.id}/overview`}
          storageHref={storageHref}
          onToggle={noop}
          onTouch={noop}
          onOpenSave={noop}
          onSavePackage={noop}
          onDuplicate={noop}
          onArchive={noop}
          onTrash={noop}
        />
      </MemoryRouter>,
    );
    const tempDetails = temp.container.querySelector("details")!;
    expect(within(tempDetails).getByRole("button", { name: "정식 저장" })).toBeTruthy();
    expect(within(tempDetails).getByRole("link", { name: "저장 상태 확인" }).getAttribute("href")).toBe(storageHref);
  });
});
