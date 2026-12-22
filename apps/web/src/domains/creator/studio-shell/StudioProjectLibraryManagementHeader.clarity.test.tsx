// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { useUi } from "@/shared/lib/ui-store";

import { ensureStudioSaveProfile } from "../save-first/studio-save-profile";
import { EXAMPLE_PROJECT_ID } from "../workspace/example-project-content";
import { archiveStudioProject, createStudioProject, STUDIO_PROJECT_LIBRARY_STORAGE_KEY, trashStudioProject } from "../project/project-library-store";
import { SAMPLE_PROJECT_ID } from "../workspace/sample-manuscript-content";
import * as ownerHistory from "./useStudioRecentOwnerWork";
import { StudioProjectLibraryManagementContent } from "./StudioProjectLibraryManagementContent";
import { StudioProjectLibraryManagementHeader } from "./StudioProjectLibraryManagementHeader";
import { useStudioProjectLibraryManagementController } from "./useStudioProjectLibraryManagementController";

function HeaderHarness({ content = false }: { content?: boolean }) {
  const controller = useStudioProjectLibraryManagementController();
  return <><StudioProjectLibraryManagementHeader controller={controller} />{content ? <StudioProjectLibraryManagementContent controller={controller} /> : null}</>;
}

function showHeader(route = "/studio", content = false) {
  return render(<MemoryRouter initialEntries={[route]}><HeaderHarness content={content} /></MemoryRouter>);
}

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  useUi.getState().closeCommandPalette();
});

afterEach(() => {
  cleanup();
  useUi.getState().closeCommandPalette();
  vi.restoreAllMocks();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
});

describe("작업 홈의 첫 행동과 상태 안내", () => {
  it("빈 작업 목록은 장면 하나와 그리기를 보여 주고 파일 열기·샘플은 ⋯에 둔다", () => {
    showHeader("/studio", true);
    const first = screen.getByRole("region", { name: "첫 원고" });
    expect(first.querySelectorAll(".scene-panel")).toHaveLength(1);
    expect(within(first).getByRole("link", { name: "그리기" }).getAttribute("href")).toBe("/create");
    const more = within(first).getByRole("button", { name: "다른 시작" });
    fireEvent.keyDown(more, { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "파일 열기" }).getAttribute("href")).toBe("/studio/import");
    expect(screen.getByRole("menuitem", { name: "샘플 제작 흐름 보기" }).getAttribute("href")).toBe(
      "/production/projects/sample-project/overview",
    );
    expect(screen.queryByRole("navigation", { name: /작품 단계/u })).toBeNull();
  });

  it("최근 기기 작품의 이어하기와 단계별 링크가 서로 다른 화면을 한 번씩 연다", () => {
    createStudioProject(window.localStorage, { id: "local-comic", title: "포구", kind: "webtoon" });
    const { container } = showHeader("/studio", true);
    const stages = screen.getByRole("navigation", { name: "포구 · 작품 단계" });
    expect(stages.closest("a")).toBeNull();
    // 단계 바로가기는 '작품 단계로 이동' 단추 하나로 접혀 있다가 펼치면 보인다.
    const fold = stages.closest("details");
    expect(fold?.open).toBe(false);
    expect(fold?.querySelector("summary")?.textContent).toBe("작품 단계로 이동");
    expect(container.querySelectorAll('[data-studio-library-primary-action="resume"]')).toHaveLength(1);
    expect(within(stages).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/studio/p/local-comic/story?view=script",
      "/studio/p/local-comic/production?view=documents",
      "/studio/p/local-comic/review?view=inbox",
      "/studio/p/local-comic/export?view=preflight",
    ]);
  });

  it("작업이 없어도 통합 검색을 상단에서 열 수 있는 진입점을 제공한다", () => {
    showHeader("/studio", true);
    fireEvent.keyDown(screen.getByRole("button", { name: "다른 시작" }), { key: "Enter" });
    fireEvent.click(screen.getByRole("menuitem", { name: "작품·도구 검색" }));
    expect(useUi.getState().commandPaletteOpen).toBe(true);
  });

  it.each(["archived", "trash"])("%s의 새 작업도 같은 시작 화면으로 이동한다", (view) => {
    showHeader(`/studio?view=${view}`, true);
    expect(screen.getByRole("link", { name: "새 작업" }).getAttribute("href")).toBe("/create");
  });

  it("저장소를 읽지 못해도 새 작업은 시작 화면으로, 파일 복구는 가져오기로 안내한다", () => {
    const read = Storage.prototype.getItem;
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(function (this: Storage, key: string) {
      if (key === STUDIO_PROJECT_LIBRARY_STORAGE_KEY) throw new DOMException("Storage unavailable", "SecurityError");
      return read.call(this, key);
    });
    showHeader();
    const recovery = screen.getByRole("alert");
    expect(within(recovery).getByRole("link", { name: "파일에서 열기" }).getAttribute("href")).toBe("/studio/import");
    expect(within(recovery).getByRole("link", { name: "새 작업 시작" }).getAttribute("href")).toBe("/create");
  });

  it("빈 목록의 쪽 머리는 본문의 장면 하나이고 제목도 하나뿐이다", () => {
    // 첫 방문: 머리의 '새 작업'·'파일 가져오기'·안내 문장은 본문 첫 작품 블록과 겹치므로 그리지 않는다.
    const header = showHeader("/studio", true);
    expect(screen.getAllByRole("heading", { level: 1 }).map((heading) => heading.textContent)).toEqual(["내 작업"]);
    expect(screen.queryByRole("link", { name: "새 작업" })).toBeNull();
    expect(screen.queryByRole("link", { name: "파일 가져오기" })).toBeNull();
    expect(screen.queryByText("새 작업을 시작하거나 원고 파일을 가져오세요.")).toBeNull();
    expect(header.container.querySelector("[data-studio-library-primary-action]")).toBeNull();
    header.unmount();
    const { container } = showHeader("/studio", true);
    const firstWork = screen.getByRole("region", { name: "첫 원고" });
    fireEvent.keyDown(within(firstWork).getByRole("button", { name: "다른 시작" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "시작 방법 모두 보기" }).getAttribute("href")).toBe("/create");
    expect(screen.queryByRole("link", { name: "작업 복구" })).toBeNull();
    expect(container.textContent).not.toMatch(/OPFS|SQLite|1초|오른쪽 규격/u);
  });

  it("빈 작업실은 시작 그림과 그리기 하나를 보여 주고 다른 시작은 ⋯에 접어 둔다", () => {
    const { container } = showHeader("/studio", true);
    expect(container.querySelector('[data-studio-bento-resume="true"]')).toBeNull();
    // 새 기기에서는 장면을 보여 주고, 그리기 링크는 JS 없이도 /create로 이동한다.
    // 형식 카드·'바로 작업 시작하기' 상자·샘플 접이는 그리지 않는다. 같은 시작 방법이 /create와 /studio/new에 있다.
    const firstWork = screen.getByRole("region", { name: "첫 원고" });
    expect(within(firstWork).getByRole("link", { name: "그리기" }).getAttribute("href")).toBe("/create");
    expect(within(firstWork).getAllByRole("link")).toHaveLength(1);
    expect(firstWork.querySelector(".studio-vivid-eyebrow")).toBeNull();
    expect(within(firstWork).getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["첫 원고", "내 작업"]);
    fireEvent.keyDown(within(firstWork).getByRole("button", { name: "다른 시작" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "파일 열기" }).getAttribute("href")).toBe("/studio/import");
    expect(screen.getByRole("menuitem", { name: "시작 방법 모두 보기" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("menuitem", { name: "실습 과정으로 배우기" }).getAttribute("href")).toBe("/learn/studio");
    expect(screen.queryByText("바로 작업 시작하기")).toBeNull();
    expect(screen.queryByRole("region", { name: "빠른 작업 시작" })).toBeNull();
    expect(screen.queryByRole("navigation", { name: "작업 시작 방식" })).toBeNull();
    expect(container.querySelector('[data-studio-dialogue-sample-disclosure="true"]')).toBeNull();
  });

  it("머리의 ⋯는 보관함·휴지통을 두 번 안에 열고, 첫 방문에는 파일 가져오기를 겹쳐 두지 않는다", () => {
    showHeader("/studio", true);
    expect(screen.queryByRole("button", { name: "작업 관리" })).toBeNull();
    fireEvent.keyDown(screen.getByRole("button", { name: "다른 시작" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "보관함" }).getAttribute("href")).toBe("/studio?view=archived");
    expect(screen.getByRole("menuitem", { name: "휴지통" }).getAttribute("href")).toBe("/studio?view=trash");
    expect(screen.queryByRole("menuitem", { name: "파일 가져오기" })).toBeNull();
  });

  it.each([["처음 온 사람", false], ["이어 갈 작품이 있는 사람", true]] as const)("%s에게도 전문 도구는 도구 모음 한 곳에 있다", (_who, returning) => {
    if (returning) createStudioProject(window.localStorage, { id: "returning", title: "이어 갈 작품", kind: "webtoon", createdAt: "2026-11-11T00:00:00.000Z" });
    const { container } = showHeader("/studio", true);
    const toolbox = container.querySelector<HTMLDetailsElement>('[data-studio-specialty-tools="true"]');
    expect(toolbox).not.toBeNull();
    const tools = container.querySelector<HTMLElement>('[data-studio-specialist-tools="true"]');
    expect(tools?.closest("details")).toBe(toolbox);
    // 통합 검색과 더보기에 아직 없는 경로라 여기에서 빠지면 들어갈 길이 없다.
    expect(within(tools!).getByRole("link", { name: "PDF 워크벤치" }).getAttribute("href")).toBe("/studio/pdf-workbench");
    expect(within(tools!).getByRole("link", { name: "공간 웹툰 감상" }).getAttribute("href")).toBe("/read/spatial");
  });

  it("이어 갈 작품이 있으면 새 작업 4종과 샘플 연습을 원고 뒤의 도구 모음에 접어 둔다", () => {
    createStudioProject(window.localStorage, { id: "returning", title: "이어 갈 작품", kind: "webtoon", createdAt: "2026-11-11T00:00:00.000Z" });
    const { container } = showHeader("/studio", true);
    expect(container.querySelector('[data-studio-first-work="true"]')).toBeNull();
    const toolbox = container.querySelector<HTMLDetailsElement>('[data-studio-specialty-tools="true"]');
    expect(toolbox?.open).toBe(false);
    const recent = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
    expect(recent.compareDocumentPosition(toolbox!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // 도구 진입은 "도구 모음" 하나다. 단계별 도구 찾기도 그 안에 들어 있다.
    expect(container.querySelector('[data-studio-library-workflow-drawer="true"]')?.parentElement?.closest("details")).toBe(toolbox);
    expect(screen.queryByText(/^(작업 도구|제작 도구 둘러보기)$/u)).toBeNull();
    fireEvent.click(screen.getByText("도구 모음", { exact: true }));
    const quickStart = screen.getByRole("region", { name: "빠른 작업 시작" });
    expect(within(quickStart).getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["새 작업"]);
    expect(quickStart.querySelector(".studio-vivid-eyebrow")).toBeNull();
    const startRoutes = within(quickStart).getByRole("navigation", { name: "작업 시작 방식" });
    expect(within(startRoutes).getAllByRole("link")).toHaveLength(4);
    expect(within(startRoutes).getByRole("link", { name: /^파일 열기\. /u }).getAttribute("href"))
      .toBe("/studio/import");
    expect(startRoutes.closest("details")).toBe(toolbox);
    const sampleDetails = quickStart.querySelector<HTMLDetailsElement>('[data-studio-dialogue-sample-disclosure="true"]');
    expect(sampleDetails?.open).toBe(false);
    fireEvent.click(within(quickStart).getByText("샘플로 가볍게 연습하기", { exact: true }));
    expect(sampleDetails?.open).toBe(true);
    const sampleAction = within(quickStart).getByRole("button", { name: "샘플 3컷 대사 고치기" });
    expect(sampleAction.closest("details")).toBe(sampleDetails);
    fireEvent.click(within(quickStart).getByText("샘플로 가볍게 연습하기", { exact: true }));
    expect(sampleDetails?.open).toBe(false);
    expect(sampleAction.isConnected).toBe(true);
    fireEvent.click(within(quickStart).getByText("샘플로 가볍게 연습하기", { exact: true }));
    expect(within(quickStart).getByRole("button", { name: "샘플 3컷 대사 고치기" })).toBe(sampleAction);
  });

  it.each([
    ["2026-11-11T00:00:00Z", true],
    ["2026-11-13T00:00:00Z", false],
  ] as const)("기기 원고의 마지막 열기 %s와 서버 원고를 비교해 하나만 이어하기로 둔다", (createdAt, serverFirst) => {
    createStudioProject(window.localStorage, { id: "local-recent", title: "기기 원고", kind: "webtoon", createdAt });
    vi.spyOn(ownerHistory, "useStudioRecentOwnerWork").mockReturnValue({
      workId: "owner-manuscript", openedAt: Date.parse("2026-11-12T00:00:00Z"),
    });
    const { container } = showHeader("/studio", true);
    const primary = container.querySelectorAll('[data-studio-library-primary-action="resume"]');
    expect(primary).toHaveLength(1);
    expect(primary[0]?.getAttribute("href")).toContain(serverFirst ? "/studio/work/owner-manuscript/canvas" : "/studio/p/local-recent/");
    const server = container.querySelector("[data-studio-recent-owner-work]");
    expect(server?.getAttribute("href")).toBe("/studio/work/owner-manuscript/canvas");
    expect(server?.getAttribute("data-studio-library-primary-action")).toBe(serverFirst ? "resume" : null);
    expect(screen.queryByText("작업 중인 개인 원고가 아직 없습니다")).toBeNull();
    expect(screen.queryByRole("navigation", { name: /작품 단계/u }) === null).toBe(serverFirst);
  });

  it.each([false, true])("저장 프로필 유무(%s)로 저장 완료 배지를 만들지 않는다", (configured) => {
    const project = createStudioProject(window.localStorage, {
      id: "clarity-recent",
      title: "이어서 작업할 작품",
      kind: "webtoon",
      createdAt: "2026-11-11T00:00:00.000Z",
    });
    if (configured) {
      ensureStudioSaveProfile(window.localStorage, project.id, { provider: "local-file", now: "2026-11-11T00:00:00.000Z" });
    }
    const { container } = showHeader("/studio", true);
    const recent = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
    const badge = recent.querySelector('[data-studio-recent-save-badge="true"]');
    expect(badge).toBeNull();
    expect(recent.textContent).not.toMatch(/자동저장됨|정식 저장 연결됨|저장 위치 지정됨/u);
    const newWork = screen.getByRole("link", { name: "새 작업" });
    expect(newWork.compareDocumentPosition(recent) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(recent).queryByRole("list", { name: "5단계 제작 공정 흐름" })).toBeNull();
    expect(within(recent).getByRole("link", { name: "이어서 작업: 이어서 작업할 작품" }).getAttribute("href")).toContain(`/studio/p/${project.id}/`);
    fireEvent.click(within(recent).getByText("관리", { exact: true }));
    expect(within(recent).getByRole("link", { name: "작품 단계" }).getAttribute("href")).toBe(`/studio/p/${project.id}/overview`);
    expect(container.querySelector('[data-studio-home-bento="true"]')).toBeTruthy();
    fireEvent.click(screen.getByText("도구 모음", { exact: true }));
    expect(screen.getByRole("navigation", { name: "작업 시작 방식" }).closest("details")?.open).toBe(true);
    // 작품이 적고 보관함·휴지통이 비어 있으면 저장·관리 접이는 아직 두지 않는다.
    expect(container.querySelectorAll("details[data-studio-library-secondary-drawer='true']")).toHaveLength(0);
    expect(within(recent).getByRole("link", { name: "이어서 작업: 이어서 작업할 작품" }).getAttribute("data-studio-library-primary-action")).toBe("resume");
    const quickStart = screen.getByRole("region", { name: "빠른 작업 시작" });
    expect(recent.compareDocumentPosition(quickStart) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(newWork.getAttribute("data-studio-library-primary-action")).toBeNull();
  });

  it("작품이 여섯 개 이상이면 검색은 직접, 일괄 선택은 이름 있는 보조 도구로 제공한다", () => {
    for (const [id, title] of [[EXAMPLE_PROJECT_ID, "기본 예제"], [SAMPLE_PROJECT_ID, "기본 샘플"]]) {
      createStudioProject(window.localStorage, { id, title, kind: "webtoon", createdAt: "2026-11-11T00:00:00.000Z" });
    }
    const few = showHeader("/studio", true);
    // 기본 예제 둘뿐이면 목록 도구 없이 카드의 ⋯ 메뉴로 충분하다.
    expect(screen.queryByRole("textbox", { name: "프로젝트 검색" })).toBeNull();
    expect(screen.queryByText("개인 작업은 아직 없어요. 아래 예제를 열어 체험할 수 있어요.")).toBeNull();
    expect(screen.queryByRole("region", { name: "최근 작업 빠른 이어하기" })).toBeNull();
    few.unmount();
    for (let index = 0; index < 4; index += 1) {
      createStudioProject(window.localStorage, { id: `more-${index}`, title: `기본 원고 ${index + 1}`, kind: "webtoon", createdAt: "2026-11-11T00:00:00.000Z" });
    }
    showHeader("/studio", true);
    const search = screen.getByRole("textbox", { name: "프로젝트 검색" });
    expect(search.closest("details")).toBeNull();
    const summary = screen.getByText("보기", { exact: true }).closest("summary")!;
    const selectionTools = summary.closest("details");
    expect(selectionTools?.open).toBe(false);
    fireEvent.click(summary);
    expect(selectionTools?.open).toBe(true);
    expect(within(selectionTools!).getByRole("navigation", { name: "내 작업 보기" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "전체 선택 (6)" }));
    expect(screen.getByRole("region", { name: "선택 작업" }).textContent).toContain("6개 선택");
    fireEvent.click(screen.getByText("보기", { exact: true }));
    expect(selectionTools?.open).toBe(false);
    expect(screen.getByRole("region", { name: "선택 작업" }).textContent).toContain("6개 선택");
    fireEvent.change(search, { target: { value: "기본 예제" } });
    fireEvent.click(screen.getByText("보기", { exact: true }));
    expect((search as HTMLInputElement).value).toBe("기본 예제");
    expect(screen.getByRole("button", { name: "전체 선택 (1)" })).toBeTruthy();
    fireEvent.keyDown(search, { key: "Escape" });
    expect((search as HTMLInputElement).value).toBe("");
  });

  it.each(["archived", "trash"])("%s에서도 보기 접이를 통해 전체 선택과 복원을 사용할 수 있다", (view) => {
    const project = createStudioProject(window.localStorage, { id: "recover-work", title: "복원할 작품", kind: "webtoon" });
    if (view === "archived") archiveStudioProject(window.localStorage, project.id);
    else trashStudioProject(window.localStorage, project.id);
    // 찾기·정렬·선택 줄은 본문(목록 바로 위)에 있으므로 본문을 함께 그린다.
    showHeader(`/studio?view=${view}`, true);
    const summary = screen.getByText("보기", { exact: true }).closest("summary")!;
    expect(summary.textContent).toContain(view === "archived" ? "보관함" : "휴지통");
    fireEvent.click(summary);
    const selectAll = screen.getByRole("button", { name: "전체 선택 (1)" });
    expect(selectAll.closest("details")?.open).toBe(true);
    fireEvent.click(selectAll);
    expect(screen.getByRole("region", { name: "선택 작업" }).textContent).toContain("1개 선택");
    expect(screen.getByRole("button", { name: "선택 복원" })).toBeTruthy();
  });

  it("보기 접이를 Escape로 닫아도 정렬·선택을 유지하고 검색을 지우면 입력으로 초점을 돌린다", () => {
    for (let index = 0; index < 6; index += 1) {
      createStudioProject(window.localStorage, { id: `focus-${index}`, title: `초점 원고 ${index}`, kind: "webtoon" });
    }
    showHeader("/studio", true);
    const search = screen.getByRole("textbox", { name: "프로젝트 검색" });
    const summary = screen.getByText("보기", { exact: true }).closest("summary")!;
    fireEvent.click(summary);
    const sort = screen.getByRole("combobox", { name: "정렬" });
    fireEvent.change(sort, { target: { value: "name" } });
    expect(summary.textContent).toContain("이름순");
    sort.focus();
    fireEvent.keyDown(sort, { key: "Escape", isComposing: true });
    expect(summary.closest("details")?.open).toBe(true);
    expect(document.activeElement).toBe(sort);
    const selectAll = within(summary.closest("details")!).getByRole("button", { name: /전체 선택/u });
    fireEvent.click(selectAll);
    const selected = screen.getByRole("region", { name: "선택 작업" });
    const selectedCount = selected.textContent;
    sort.focus();
    fireEvent.keyDown(sort, { key: "Escape" });
    expect(summary.closest("details")?.open).toBe(false);
    expect(document.activeElement).toBe(summary);
    expect(selected.textContent).toBe(selectedCount);
    fireEvent.change(search, { target: { value: "초점 원고 1" } });
    expect(screen.getByRole("textbox", { name: "프로젝트 검색" })).toBe(search);
    const clear = screen.getByRole("button", { name: "검색어 지우기" });
    clear.focus();
    fireEvent.click(clear);
    expect(document.activeElement).toBe(search);
    expect((search as HTMLInputElement).value).toBe("");
    fireEvent.click(summary);
    expect(screen.getByRole("combobox", { name: "정렬" })).toBe(sort);
    expect((sort as HTMLSelectElement).value).toBe("name");
  });

  it("보관한 작업이 생겨 나중에 나타난 보기 접이도 Escape와 초점 복귀를 지원한다", () => {
    createStudioProject(window.localStorage, { id: "later-view", title: "나중에 보관할 원고", kind: "webtoon" });
    const { container } = showHeader("/studio", true);
    expect(container.querySelector(".studio-library-list-options")).toBeNull();
    for (let iteration = 0; iteration < 2; iteration += 1) {
      const recent = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
      fireEvent.click(within(recent).getByText("관리", { exact: true }));
      fireEvent.click(within(recent).getByRole("button", { name: "보관" }));
      const summary = screen.getByText("보기", { exact: true }).closest("summary")!;
      fireEvent.click(summary);
      const archive = within(summary.closest("details")!).getByRole("link", { name: /보관함/u });
      archive.focus();
      fireEvent.keyDown(archive, { key: "Escape" });
      expect(summary.closest("details")?.open).toBe(false);
      expect(document.activeElement).toBe(summary);
      fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
      expect(container.querySelector(".studio-library-list-options")).toBeNull();
    }
  });

  it("빠른 시작 4종과 전문 작업실 바로 열기를 보존한 채 개인화 화풍 · LoRA 접이를 펼칠 때만 지연 로드한다", async () => {
    createStudioProject(window.localStorage, { id: "style-work", title: "화풍 연동 작품", kind: "webtoon", createdAt: "2026-11-11T00:00:00.000Z" });
    const { container } = showHeader("/studio", true);

    const toolbox = container.querySelector<HTMLDetailsElement>('[data-studio-specialty-tools="true"]');
    expect(toolbox?.open).toBe(false);
    fireEvent.click(screen.getByText("도구 모음", { exact: true }));
    expect(toolbox?.open).toBe(true);
    expect(container.querySelector('[data-studio-specialty-quick-launch="true"]')).toBeTruthy();
    const fastStart = within(screen.getByRole("region", { name: "빠른 작업 시작" })).getByRole("navigation", { name: "작업 시작 방식" });
    expect(within(fastStart).getAllByRole("link")).toHaveLength(4);

    const styleDrawer = container.querySelector<HTMLDetailsElement>('[data-studio-personal-style-drawer="true"]');
    expect(styleDrawer).toBeTruthy();
    expect(styleDrawer?.open).toBe(false);
    expect(screen.queryByTestId("personal-style-quick-hub")).toBeNull();

    await act(async () => {
      const toggled = new Promise<Event>((resolve) => styleDrawer!.addEventListener("toggle", resolve, { once: true }));
      fireEvent.click(within(styleDrawer!).getByText("나만의 화풍", { exact: true }));
      await toggled;
    });
    expect(styleDrawer?.open).toBe(true);
    const hub = await screen.findByTestId("personal-style-quick-hub", undefined, { timeout: 10_000 });
    expect(hub.textContent).toContain("화풍 연동 작품");
    fireEvent.click(screen.getByText("도구 모음", { exact: true }));
    expect(toolbox?.open).toBe(false);
    fireEvent.click(screen.getByText("도구 모음", { exact: true }));
    expect(screen.getByTestId("personal-style-quick-hub")).toBe(hub);
  });

});
