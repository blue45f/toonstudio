// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import { useI18n } from "@/shared/lib/i18n";

import * as projectCopy from "../save-first/studio-project-local-copy";
import { ensureStudioSaveProfile } from "../save-first/studio-save-profile";
import { EXAMPLE_PROJECT_ID } from "../workspace/example-project-content";
import { writeStudioExactResumeContext } from "../workspace/exact-resume-context";
import { ensureInitialStudioProjectDocument } from "../project/project-document-store";
import { archiveStudioProject, createStudioProject, markStudioProjectOpened, readStudioProjectLibrary } from "../project/project-library-store";
import { resolveStudioProjectResumeTarget } from "../project/project-resume-target";
import { SAMPLE_PROJECT_ID } from "../workspace/sample-manuscript-content";
import { studioLibraryRecentWork } from "./studio-library-recent-work";
import { StudioProjectLibraryManagementContent } from "./StudioProjectLibraryManagementContent";
import { StudioProjectLibraryManagementHeader } from "./StudioProjectLibraryManagementHeader";
import { useStudioProjectLibraryManagementController } from "./useStudioProjectLibraryManagementController";

const AT = "2026-11-11T00:00:00.000Z";

function seedProject(id: string, title: string, at = AT) {
  const project = createStudioProject(window.localStorage, { id, title, kind: "webtoon", createdAt: AT });
  const document = ensureInitialStudioProjectDocument(window.localStorage, {
    projectId: project.id, projectTitle: project.title, projectKind: project.kind, createdAt: AT,
  });
  markStudioProjectOpened(window.localStorage, id, document.id, { at });
  return { project, document };
}

/** 목록 도구(찾기·정렬·선택·보관함)는 작품이 여섯 개 이상일 때 보인다. 그 기준을 채우는 보조 작품. */
function seedFillerWorks(count: number) {
  for (let index = 0; index < count; index += 1) seedProject(`filler-${index}`, `채움 작품 ${index + 1}`, "2026-11-01T00:00:00.000Z");
}

function seedExamples() {
  return [seedProject(EXAMPLE_PROJECT_ID, "기본 예제 원고"), seedProject(SAMPLE_PROJECT_ID, "기본 샘플 원고")];
}

function Harness({ content = false }: { content?: boolean }) {
  const controller = useStudioProjectLibraryManagementController();
  return <><StudioProjectLibraryManagementHeader controller={controller} />{content ? <StudioProjectLibraryManagementContent controller={controller} /> : null}</>;
}

function show(content = true, route = "/studio") {
  return render(<MemoryRouter initialEntries={[route]}><Harness content={content} /></MemoryRouter>);
}

beforeEach(() => { window.localStorage.clear(); useI18n.setState({ lang: "ko" }); });
afterEach(() => { cleanup(); window.localStorage.clear(); useI18n.setState({ lang: "ko" }); vi.restoreAllMocks(); });

describe("개인 활동에 따른 작업 홈", () => {
  it("로그인 상태 확인 중에는 복제를 시도해도 기기에 새 기록을 쓰지 않는다", () => {
    const { project } = seedProject("auth-pending-copy", "상태 확인 중 원고");
    const pending: SessionContextValue = { status: "unauthenticated", ready: false, data: null, update: async () => null };
    render(<SessionContext.Provider value={pending}><MemoryRouter initialEntries={["/studio"]}><Harness content /></MemoryRouter></SessionContext.Provider>);
    const card = screen.getByRole("heading", { name: project.title }).closest("article");
    if (!card) throw new Error("원본 프로젝트 카드가 없습니다.");
    fireEvent.click(within(card).getByText("관리", { exact: true }));
    const beforeClick = Object.entries(window.localStorage).sort();
    const beforeIds = readStudioProjectLibrary(window.localStorage).projects.map(({ id }) => id);
    fireEvent.click(within(card).getByRole("button", { name: project.title + " 복제" }));
    expect(screen.getByText("로그인 상태를 확인 중이에요. 잠시 후 다시 시도하세요.")).toBeTruthy();
    expect(beforeIds).toContain(project.id);
    expect(readStudioProjectLibrary(window.localStorage).projects.map(({ id }) => id)).toEqual(beforeIds);
    expect(Object.entries(window.localStorage).sort()).toEqual(beforeClick);
  });

  it("복제 재시도는 저장한 이전 콜백 대신 현재 로그인 준비 상태를 검사한다", async () => {
    const { project } = seedProject("auth-retry-copy", "재시도 원고");
    const copy = vi.spyOn(projectCopy, "copyStudioProjectWithLocalWorkspace").mockRejectedValueOnce(new Error("기기 저장소 일시 실패"));
    const guest: SessionContextValue = { status: "unauthenticated", ready: true, data: null, update: async () => null };
    const showSession = (session: SessionContextValue) => <SessionContext.Provider value={session}>
      <MemoryRouter initialEntries={["/studio"]}><Harness content /></MemoryRouter>
    </SessionContext.Provider>;
    const { rerender } = render(showSession(guest));
    const card = screen.getByRole("heading", { name: project.title }).closest("article");
    if (!card) throw new Error("원본 프로젝트 카드가 없습니다.");
    fireEvent.click(within(card).getByText("관리", { exact: true }));
    fireEvent.click(within(card).getByRole("button", { name: project.title + " 복제" }));
    // 기기 저장 실패를 주입해 실행 환경의 OPFS/SQLite 유무와 상관없이 재시도 경로를 검증한다.
    await screen.findByRole("button", { name: "다시 시도" });
    rerender(showSession({ ...guest, ready: false }));
    const beforeRetry = Object.entries(window.localStorage).sort();
    fireEvent.click(screen.getByRole("button", { name: "다시 시도" }));
    expect(screen.getByText("로그인 상태를 확인 중이에요. 잠시 후 다시 시도하세요.")).toBeTruthy();
    expect(Object.entries(window.localStorage).sort()).toEqual(beforeRetry);
    expect(copy).toHaveBeenCalledTimes(1);
  });

  it("시딩된 예제만 있으면 '그리기' 하나를 주 행동으로 두고 개인 최근 작업으로 오인시키지 않는다", () => {
    seedExamples();
    const { container } = show(true);
    expect(screen.queryByRole("region", { name: "최근 작업 빠른 이어하기" })).toBeNull();
    // 첫 방문: 머리의 '새 작업'·'파일 가져오기'는 본문 '그리기' 장면과 겹치므로 그리지 않는다.
    expect(document.querySelectorAll("[data-studio-library-primary-action]")).toHaveLength(0);
    expect(screen.queryByRole("link", { name: "새 작업" })).toBeNull();
    expect(screen.queryByText("개인 작업은 아직 없어요. 아래 예제를 열어 체험할 수 있어요.")).toBeNull();
    // 맨 위는 그리기 하나이고, 파일 열기·다른 시작·실습은 ⋯ 안에 둔다.
    // 예제 원고는 목록의 예제 카드가 연다. 같은 곳으로 가는 '예제로 해 보기' 링크를 맨 위에 또 두지 않는다.
    const firstWork = screen.getByRole("region", { name: "첫 원고" });
    expect(within(firstWork).getByRole("link", { name: "그리기" }).getAttribute("data-studio-library-quick-draw")).toBe("true");
    expect(Array.from(firstWork.querySelectorAll("a"), (link) => link.textContent)).toEqual(["그리기"]);
    fireEvent.keyDown(within(firstWork).getByRole("button", { name: "다른 시작" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "파일 열기" }).getAttribute("href")).toBe("/studio/import");
    expect(screen.getByRole("menuitem", { name: "실습 과정으로 배우기" }).getAttribute("href")).toBe("/learn/studio");
    expect(Array.from(document.querySelectorAll<HTMLAnchorElement>("a[href]"), (link) => link.getAttribute("href")).some((href) => href?.includes(`/studio/p/${EXAMPLE_PROJECT_ID}/`))).toBe(true);
    expect(firstWork.closest('[data-studio-home-bento="true"]')).not.toBeNull();
    // 형식 카드 넷과 '샘플로 가볍게 연습하기'는 예제 링크와 겹치므로 이 상태에서는 두지 않는다.
    expect(screen.queryByRole("navigation", { name: "작업 시작 방식" })).toBeNull();
    expect(screen.queryByText("샘플로 가볍게 연습하기")).toBeNull();
    // 예제 안내 패널은 시딩만 하고 그리지 않는다. 예제는 링크와 카드로만 말한다.
    expect(container.querySelector('[data-studio-onboarding-presentation="seed-only"]')).not.toBeNull();
    expect(container.querySelector("[data-example-project-banner], [data-studio-library-learning]")).toBeNull();
    // 작품이 둘뿐이면 찾기·선택·보관함 같은 목록 도구는 아직 두지 않는다.
    expect(container.querySelector('[data-studio-project-search-row="true"]')).toBeNull();
    expect(container.querySelector('[data-studio-library-secondary-drawer="true"]')).toBeNull();
    expect(screen.queryByRole("button", { name: "작품 선택" })).toBeNull();
  });

  it("카드마다 누를 것은 원고를 여는 링크 하나와 ⋯(작업 관리) 하나뿐이다", () => {
    seedExamples();
    const { container } = show(true);
    const cards = [...container.querySelectorAll<HTMLElement>('[data-studio-project-grid="active"] [data-studio-project-card="true"]')];
    expect(cards).toHaveLength(2);
    for (const card of cards) {
      const outsideMenu = [...card.querySelectorAll("a, button, summary")].filter((element) => !element.closest(".studio-library-card-menu-panel"));
      expect(outsideMenu.map((element) => element.tagName)).toEqual(["A", "SUMMARY"]);
      const title = card.querySelector("[data-studio-project-title]")?.textContent ?? "";
      expect(outsideMenu[0]?.getAttribute("aria-label")).toBe(`이어서 작업: ${title}`);
      expect(outsideMenu[1]?.getAttribute("aria-label")).toBe(`${title} 작업 관리`);
      // 이름 바꾸기는 ⋯ 메뉴의 첫 줄이다.
      const menuItems = card.querySelectorAll(".studio-library-card-menu-panel > :is(a, button)");
      expect(menuItems[0]?.getAttribute("aria-label")).toBe(`${title} 이름 바꾸기`);
      expect([...menuItems].map((item) => item.textContent)).toEqual(expect.arrayContaining(["보관", "휴지통"]));
    }
  });

  it("⋯ 메뉴의 이름 바꾸기는 카드 제목 자리에 입력을 열고, 저장·취소 뒤 초점을 ⋯로 돌린다", () => {
    seedExamples();
    show(true);
    const card = screen.getByRole("heading", { name: "기본 예제 원고" }).closest("article");
    if (!card) throw new Error("예제 카드가 없습니다.");
    const menu = card.querySelector<HTMLDetailsElement>("[data-studio-card-menu]");
    const trigger = within(card).getByLabelText("기본 예제 원고 작업 관리");
    menu!.open = true;
    fireEvent.click(within(card).getByRole("button", { name: "기본 예제 원고 이름 바꾸기" }));
    expect(menu!.open).toBe(false);
    const input = within(card).getByRole<HTMLInputElement>("textbox", { name: "작품 이름" });
    expect(document.activeElement).toBe(input);
    fireEvent.keyDown(input, { key: "Escape" });
    expect(within(card).queryByRole("textbox", { name: "작품 이름" })).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fireEvent.click(within(card).getByRole("button", { name: "기본 예제 원고 이름 바꾸기" }));
    const again = within(card).getByRole("textbox", { name: "작품 이름" });
    fireEvent.change(again, { target: { value: "내 첫 예제" } });
    fireEvent.submit(again.closest("form")!);
    expect(readStudioProjectLibrary(window.localStorage).projects.find(({ id }) => id === EXAMPLE_PROJECT_ID)?.title).toBe("내 첫 예제");
    expect(within(card).getByRole("heading", { name: "내 첫 예제" })).toBeTruthy();
    expect(document.activeElement).toBe(within(card).getByLabelText("내 첫 예제 작업 관리"));
  });

  it("이어서 카드의 ⋯ 메뉴 이름 바꾸기는 그 자리 입력으로 저장하고 빈 이름은 받지 않는다", () => {
    const examples = seedExamples();
    const opened = examples.find((entry) => entry.project.id === EXAMPLE_PROJECT_ID);
    if (!opened) throw new Error("기본 원고가 없습니다.");
    writeStudioExactResumeContext(window.localStorage, {
      projectId: EXAMPLE_PROJECT_ID, documentId: opened.document.id, workspace: "comic", pageId: "page-actual", updatedAt: AT,
    });
    show();
    const recent = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
    fireEvent.click(within(recent).getByRole("button", { name: `${opened.project.title} 이름 바꾸기` }));
    const input = within(recent).getByRole("textbox", { name: "작품 이름" });
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.submit(input.closest("form")!);
    expect(within(recent).getByRole("alert").textContent).toBe("이름을 비워 둘 수 없어요.");
    expect(readStudioProjectLibrary(window.localStorage).projects.find(({ id }) => id === EXAMPLE_PROJECT_ID)?.title).toBe(opened.project.title);
    fireEvent.change(input, { target: { value: "  비 오는 날  첫 컷 " } });
    fireEvent.submit(input.closest("form")!);
    expect(readStudioProjectLibrary(window.localStorage).projects.find(({ id }) => id === EXAMPLE_PROJECT_ID)?.title).toBe("비 오는 날 첫 컷");
    expect(within(screen.getByRole("region", { name: "최근 작업 빠른 이어하기" })).getByText("비 오는 날 첫 컷")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: "작품 이름" })).toBeNull();
    expect(document.activeElement).toBe(within(recent).getByLabelText("비 오는 날 첫 컷 작업 관리"));
  });

  it.each([EXAMPLE_PROJECT_ID, SAMPLE_PROJECT_ID])("실제 편집기 사용 맥락이 있는 %s 원본은 같은 ID로 이어한다", (id) => {
    const examples = seedExamples();
    const opened = examples.find((entry) => entry.project.id === id);
    if (!opened) throw new Error("기본 원고가 없습니다.");
    writeStudioExactResumeContext(window.localStorage, {
      projectId: id, documentId: opened.document.id, workspace: "comic", pageId: "page-actual", updatedAt: AT,
    });
    show();
    const recent = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
    expect(within(recent).getByText(opened.project.title)).toBeTruthy();
    const resume = within(recent).getByRole("link", { name: `이어서 작업: ${opened.project.title}` });
    expect(resume.getAttribute("href")).toContain(`/studio/p/${id}/d/${opened.document.id}`);
    expect(resume.getAttribute("data-studio-library-primary-action")).toBe("resume");
    expect(screen.getByRole("link", { name: "새 작업" }).hasAttribute("data-studio-library-primary-action")).toBe(false);
  });

  it("제목에 샘플이 들어가도 사용자가 만든 작업을 우선하고 빠른 시작 4종은 도구에서 고른다", () => {
    seedExamples();
    seedProject("user-named-sample", "샘플이라는 이름의 나의 작품");
    show(true);
    expect(screen.getByRole("region", { name: "최근 작업 빠른 이어하기" }).textContent).toContain("샘플이라는 이름의 나의 작품");
    const toolbox = screen.getByText("도구 모음", { exact: true }).closest("details");
    expect(toolbox?.open).toBe(false);
    fireEvent.click(within(toolbox!).getByText("도구 모음", { exact: true }));
    const starts = screen.getByRole("navigation", { name: "작업 시작 방식" });
    expect(starts.closest("details")).toBe(toolbox);
    expect(within(starts).getAllByRole("link")).toHaveLength(4);
    expect(within(starts).getByRole("link", { name: /^3D 장면\. /u }).getAttribute("href")).toBe("/studio/bg3d");
  });

  it("최근 작업을 한 번만 표시하고 목록의 예제와 사용자 작업을 모두 보존한다", () => {
    seedExamples();
    seedProject("user-work", "직접 만든 개인 작품");
    const { container } = show(true);
    expect(container.querySelectorAll("[data-recent-primary='true']")).toHaveLength(1);
    expect(container.querySelectorAll("[data-studio-project-card='true']")).toHaveLength(3);
    expect(container.querySelector("[data-recent-primary='true']")?.textContent).toContain("직접 만든 개인 작품");
    expect(screen.getByRole("heading", { name: "기본 예제 원고" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "기본 샘플 원고" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "직접 만든 개인 작품" })).toBeTruthy();
    expect(screen.queryByText("복구 가능", { exact: true })).toBeNull();
    expect(container.textContent).not.toContain("이 기기에 자동저장된 작업입니다.");
    expect(container.textContent).not.toContain("파일 또는 개인 저장소와 연결한 정식 프로젝트입니다.");
  });

  it("작품이 모이면 최근 원고를 맨 위에 한 번만 두고 그 아래 찾기 줄을 두며 같은 원고를 선택·보관·실행 취소한다", () => {
    seedFillerWorks(5);
    seedProject("hero-actions", "최근 원고 관리", "2026-11-12T00:00:00.000Z");
    const { container } = show(true);
    const search = screen.getByRole("textbox", { name: "프로젝트 검색" });
    const recent = screen.getByRole("region", { name: "최근 작업 빠른 이어하기" });
    // 폰 재방문의 맨 위는 이어서 할 작품이다. 찾기는 나머지 목록의 도구라 그 아래에 둔다.
    expect(recent.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.querySelectorAll('[data-studio-selection-checkbox]')).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "작품 선택" }));
    const checkbox = within(recent).getByRole("checkbox", { name: "최근 원고 관리 선택" });
    fireEvent.click(checkbox);
    expect(checkbox.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("region", { name: "선택 작업" }).textContent).toContain("1개 선택");
    fireEvent.click(screen.getByRole("button", { name: "선택 마치기" }));
    expect(screen.queryByRole("region", { name: "선택 작업" })).toBeNull();
    fireEvent.click(within(recent).getByText("관리", { exact: true }));
    const archive = within(recent).getByRole("button", { name: "보관" });
    archive.focus();
    fireEvent.click(archive);
    expect(screen.queryByRole("heading", { name: "최근 원고 관리" })).toBeNull();
    const notice = container.querySelector('[data-studio-library-notice="true"]');
    expect(document.activeElement).toBe(notice);
    fireEvent.click(screen.getByRole("button", { name: "실행 취소" }));
    expect(screen.getByRole("heading", { name: "최근 원고 관리" })).toBeTruthy();
    expect(container.querySelectorAll('[data-recent-primary="true"]')).toHaveLength(1);
  });

  it("작품이 다섯 개 이하면 찾기·선택·보관함 도구를 두지 않고, 보관함에 작품이 생기면 보관함 접이를 다시 둔다", () => {
    // 화면이 기본 예제·샘플 둘을 심으므로 개인 작품 셋이면 모두 다섯이다.
    seedFillerWorks(3);
    const { container, unmount } = show(true);
    expect(container.querySelectorAll('[data-studio-project-card="true"]')).toHaveLength(5);
    expect(container.querySelector('[data-studio-project-search-row="true"]')).toBeNull();
    expect(screen.queryByRole("button", { name: "작품 선택" })).toBeNull();
    expect(container.querySelector('[data-studio-library-secondary-drawer="true"]')).toBeNull();
    unmount();
    archiveStudioProject(window.localStorage, "filler-0", { at: AT });
    const again = show(true);
    expect(again.container.querySelector('[data-studio-library-secondary-drawer="true"]')).not.toBeNull();
  });

  it("프로필의 수동 저장 메타데이터만으로 최근 저장 완료를 표시하지 않는다", () => {
    seedFillerWorks(5);
    seedProject("profile-only", "저장 설정만 있는 작품", "2026-11-12T00:00:00.000Z");
    ensureStudioSaveProfile(window.localStorage, "profile-only", { provider: "local-file", now: AT });
    const { container } = show(true);
    expect(container.querySelector("[data-studio-recent-save-badge]")).toBeNull();
    const explanation = screen.getByText("저장 설정이 있는 프로젝트예요. 실제 저장 위치와 완료 시각은 원고에서 확인하세요.");
    const details = explanation.closest("details");
    expect(details?.open).toBe(false);
    fireEvent.click(screen.getByText("저장·관리", { exact: true }));
    expect(details?.open).toBe(true);
    expect(explanation.closest('[data-studio-project-sections="true"]')).toBeNull();
  });

  it("보관된 작업을 숨기지 않고 보관함에서도 개인 이어하기 주 행동으로 승격하지 않는다", () => {
    const { project } = seedProject("archived-user", "보관한 개인 작품");
    archiveStudioProject(window.localStorage, project.id, { at: AT });
    show(true, "/studio?view=archived");
    expect(screen.queryByRole("region", { name: "최근 작업 빠른 이어하기" })).toBeNull();
    expect(screen.getByText("보관한 개인 작품", { exact: true })).toBeTruthy();
  });
});

describe("최근 작업 자격의 단일 판정", () => {
  it("이어하기 맥락이 없는 고정 예제는 개인 최근 후보가 아니지만 일반 작업은 제목과 무관하다", () => {
    const examples = seedExamples();
    const user = seedProject("actual-user", "기본 샘플 원고");
    const entries = [...examples, user].map((entry) => entry.project);
    const resolve = (project: (typeof entries)[number]) => resolveStudioProjectResumeTarget(window.localStorage, project, "ko");
    expect(studioLibraryRecentWork(entries, resolve, 5).map((project) => project.id)).toEqual([user.project.id]);
  });
});
