// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { STUDIO_PROJECT_LIBRARY_STORAGE_KEY, type StudioProjectLibraryEntry } from "../project/project-library-reader";
import { createStudioProject } from "../project/project-library-store";
import { createStudioProjectDocument, trashStudioProjectDocument } from "../project/project-document-store";
import { writeStudioExactResumeContext } from "./exact-resume-context";
import { StudioWorkspacePage } from "./StudioWorkspacePage";

const state = vi.hoisted(() => ({
  projects: [] as StudioProjectLibraryEntry[],
  loaded: true,
  error: null as string | null,
  mode: "classic" as "classic" | "virtual-studio",
  reload: vi.fn(),
  setMode: vi.fn(),
}));
vi.mock("./StudioWorkspaceLiveHome", () => ({ StudioWorkspaceLiveHome: ({ projectId, header }: { projectId: string | null; header: ReactNode }) => <div data-testid="actual-live-home" data-project={projectId ?? "personal"}>{header}</div> }));
vi.mock("../studio-shell/useStudioProjectLibrary", () => ({ useStudioProjectLibrary: () => ({
  projects: state.projects, state: state.loaded ? { schemaVersion: 1, projects: state.projects } : null,
  error: state.error, reload: state.reload,
}) }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ data: null }) }));
vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
vi.mock("@/shared/lib/creator-experience-mode", () => ({
  useCreatorExperienceMode: (selector: (value: typeof state) => unknown) => selector(state),
}));
vi.mock("@/shared/components/CreatorExperienceModeSwitch", () => ({ CreatorExperienceModeSwitch: () => null }));
vi.mock("@/shared/components/open-search-button", () => ({ OpenSearchButton: () => <button type="button">검색</button> }));
vi.mock("@/shared/components/workspace/WorkspaceContextPanel", () => ({
  WorkspaceContextPanel: ({ open, children }: { open: boolean; children: ReactNode }) => open ? <aside>{children}</aside> : null,
}));
function makeProject(id: string, createdAt: string) {
  const values = new Map<string, string>();
  return createStudioProject({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } },
    { id, title: `작품 ${id}`, kind: "webtoon", createdAt });
}
function LocationProbe() {
  const location = useLocation(); const navigate = useNavigate();
  return <><output data-testid="location">{location.pathname + location.search}</output><button type="button" onClick={() => navigate(-1)}>뒤로</button></>;
}
function App({ entries = ["/home"] }: { entries?: string[] }) {
  return <MemoryRouter initialEntries={entries}><LocationProbe /><Routes>
    <Route path="/home" element={<StudioWorkspacePage />} />
    <Route path="/team" element={<StudioWorkspacePage surface="team" />} />
    <Route path="/hub" element={<StudioWorkspacePage surface="hub" />} />
    <Route path="/studio/p/:projectId/story" element={<div>대본 편집 화면</div>} />
  </Routes></MemoryRouter>;
}
function nav(name: string) { return within(screen.getByRole("navigation", { name: "주 메뉴" })).getByRole("link", { name }); }
beforeEach(() => {
  window.localStorage.clear();
  state.projects = [makeProject("older", "2026-09-19T00:00:00.000Z"), makeProject("newer", "2026-09-20T00:00:00.000Z")];
  state.loaded = true; state.error = null; state.mode = "classic";
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("studio workspace continuity and safe recovery", () => {
  const draftEntry = "/home?scope=personal&panel=episode-script";
  const pick = () => fireEvent.click(screen.getByRole("button", { name: /작품 older\s*작품 ID: older/u }));
  const writeProjects = (projects: StudioProjectLibraryEntry[]) => {
    const value = JSON.stringify({ schemaVersion: 1, projects });
    localStorage.setItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY, value);
    return value;
  };
  it("집필 검색 결과에서는 최근 작품을 열지 않고 고른 작품의 내 대본으로만 이동한다", () => {
    const before = writeProjects(state.projects);
    render(<App entries={[draftEntry]} />);
    expect(screen.getByTestId("location").textContent).toBe(draftEntry);
    expect(screen.getByText(/작품을 고르면 ‘내 대본’이 열려요/u)).toBeTruthy();
    expect(screen.queryByText(/선택해도 원고가 열리거나/u)).toBeNull();
    pick();
    expect(screen.getByTestId("location").textContent).toBe("/studio/p/older/story?uiMode=focus&view=script");
    expect(localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)).toBe(before);
    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
    expect(screen.getByTestId("location").textContent).toBe(draftEntry);
    fireEvent.click(screen.getByRole("button", { name: /개인 작업실.*작품을 선택하지 않고/u }));
    expect(screen.getByTestId("location").textContent).toBe("/home?scope=personal");
  });
  it.each(["archive", "delete", "rename", "storage"])("작품을 고르기 전에 목록이 바뀌면(%s) 다른 작품으로 넘어가지 않는다", change => {
    writeProjects(state.projects);
    render(<App entries={[draftEntry]} />);
    if (change === "storage") {
      vi.spyOn(Storage.prototype, "getItem").mockImplementationOnce(() => { throw new DOMException("읽기 실패"); });
    } else if (change === "delete") {
      writeProjects(state.projects.filter(item => item.id !== "older"));
    } else {
      writeProjects(state.projects.map(item => item.id !== "older" ? item : change === "archive"
        ? { ...item, status: "archived" } : { ...item, title: "다른 탭에서 바꾼 제목" }));
    }
    try {
      pick();
      expect(screen.getByTestId("location").textContent).toBe(draftEntry);
      expect(state.reload).toHaveBeenCalledOnce();
      expect(screen.getByRole("alert").textContent).toContain("작품 목록");
    } finally { vi.restoreAllMocks(); }
  });
  it.each([`${draftEntry}&project=older`, "/team?scope=personal&panel=episode-script", "/hub?scope=personal&panel=episode-script"])(
    "개인 작업실의 집필 검색과 다른 주소에서는 작품 선택 창이나 대본을 열지 않는다 (%s)", entry => {
      const before = writeProjects(state.projects);
      render(<App entries={[entry]} />);
      expect(screen.queryByText(/작품을 고르면 ‘내 대본’이 열려요/u)).toBeNull();
      expect(screen.getByTestId("location").textContent).toBe(entry);
      expect(localStorage.getItem(STUDIO_PROJECT_LIBRARY_STORAGE_KEY)).toBe(before);
    },
  );
  it("집필할 작품이 없으면 새 작품과 회차 안내로 이어진다", () => {
    state.projects = [];
    render(<App entries={[draftEntry]} />);
    expect(screen.getByRole("link", { name: "회차 기획 방법 보기" }).getAttribute("href")).toBe("/studio/manual/episode-flow#episode-sequence");
    expect(screen.getByTestId("location").textContent).toBe(draftEntry);
  });

  it("keeps the selected work on the unified home destination without leaking it into public routes", () => {
    render(<App entries={["/home?project=older"]} />);
    expect(nav("작업 홈").getAttribute("href")).toBe("/home?project=older");
    expect(nav("내 작업").getAttribute("href")).toBe("/studio");
    expect(nav("연재 관리").getAttribute("href")).toBe("/production");
    expect(nav("작품 찾기").getAttribute("href")).toBe("/discover");
    expect(nav("커뮤니티").getAttribute("href")).toBe("/community");
    expect(screen.getByRole("combobox").getAttribute("disabled")).toBeNull();
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("older");
    expect(screen.getByTestId("location").textContent).toBe("/home?project=older");
  });
  it("선택한 작품에서 회차, 제작 보드, 검수, 내보내기를 바로 열고 팀 목록에는 기기 작품 번호를 넘기지 않는다", () => {
    render(<App entries={["/home?project=older"]} />);
    const actions = screen.getByRole("navigation", { name: "빠른 작업" });
    expect(within(actions).getAllByRole("link").map((item) => item.getAttribute("href"))).toEqual([
      "/studio/p/older/story?view=episodes", "/studio/p/older/production?view=board",
      "/studio/p/older/review?view=inbox", "/studio/p/older/export?view=preflight", "/production",
    ]);
    const virtual = screen.getByRole("link", { name: /캐릭터 선택/u });
    expect(actions.compareDocumentPosition(virtual) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(document.querySelector("[data-testid=workspace-home-milestones]")).toBeNull();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "newer" } });
    expect(within(actions).getByRole("link", { name: /내보내기/u }).getAttribute("href"))
      .toBe("/studio/p/newer/export?view=preflight");
  });

  it("keeps personal scope only on the unified home destination", () => {
    render(<App entries={["/home?scope=personal"]} />);
    expect(nav("작업 홈").getAttribute("href")).toBe("/home?scope=personal");
    expect(nav("내 작업").getAttribute("href")).toBe("/studio");
    expect(nav("연재 관리").getAttribute("href")).toBe("/production");
    expect(nav("작품 찾기").getAttribute("href")).toBe("/discover");
    expect(nav("커뮤니티").getAttribute("href")).toBe("/community");
    expect(screen.getByTestId("location").textContent).toBe("/home?scope=personal");
    const quick = within(screen.getByRole("navigation", { name: "빠른 작업" }));
    expect(quick.getAllByRole("link").map((item) => item.getAttribute("href"))).toEqual([
      "/create?intent=my-story", "/studio/import", "/hub", "/production",
    ]);
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("");
  });
  it("pins an implicit default using replace so Back still returns to the previous destination", async () => {
    render(<App entries={["/hub?scope=personal", "/home"]} />);
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/home?project=newer"));
    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
    expect(screen.getByTestId("location").textContent).toBe("/hub?scope=personal");
  });
  it("does not switch work after another project becomes more recent", async () => {
    const view = render(<App />);
    await waitFor(() => expect(screen.getByTestId("location").textContent).toBe("/home?project=newer"));
    state.projects = state.projects.map((project) => project.id === "older" ? { ...project, lastOpenedAt: "2026-09-21T00:00:00.000Z" } : project);
    view.rerender(<App />);
    expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("newer");
  });
  it.each(["classic", "virtual-studio"] as const)("offers recovery rather than creation or stale actions for a missing project in %s", (mode) => {
    state.mode = mode;
    render(<App entries={["/home?project=missing&panel=work"]} />);
    expect(document.querySelector('[data-workspace-state="missing"]')).toBeTruthy();
    expect(document.querySelector('.workspace-world')).toBeNull();
    expect(document.querySelector('a[href="/studio/new"]')).toBeNull();
    expect(document.querySelector('a[href^="/studio/p/"]')).toBeNull();
    expect(nav("작업 홈").getAttribute("href")).toBe("/home?project=missing");
    expect(nav("커뮤니티").getAttribute("href")).toBe("/community");
    fireEvent.click(screen.getByRole("button", { name: "작품 선택 해제" }));
    expect(screen.getByTestId("location").textContent).toBe("/home?scope=personal");
  });
  it("does not expose any artwork action while the library is loading", () => {
    state.loaded = false;
    render(<App entries={["/home?project=older&panel=work"]} />);
    expect(screen.queryByRole("navigation", { name: "빠른 작업" })).toBeNull();
    expect(document.querySelector('[data-workspace-state="loading"]')?.getAttribute("aria-busy")).toBe("true");
    expect(document.querySelector('a[href^="/studio/p/"]')).toBeNull();
    expect(document.querySelector('a[href="/studio/new"]')).toBeNull();
  });
  it("blocks stale work actions after a library error, including the work inspector", () => {
    const view = render(<App entries={["/home?project=older&panel=work"]} />);
    state.error = "저장 공간 오류"; view.rerender(<App entries={["/home?project=older&panel=work"]} />);
    expect(document.querySelector('[data-workspace-state="error"]')).toBeTruthy();
    expect(document.querySelector('a[href^="/studio/p/"]')).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "다시 확인" })); expect(state.reload).toHaveBeenCalledOnce();
  });
  it("keeps public exploration usable during a device library failure", () => {
    state.error = "저장 공간 오류";
    render(<App entries={["/hub?project=older"]} />);
    expect(screen.getByRole("link", { name: /창작 작품 전시/ }).getAttribute("href")).toBe("/showcase");
    expect(nav("작업 홈").getAttribute("href")).toBe("/home?project=older");
  });
});

describe("협업 영역 메뉴의 단일 소유권", () => {
  it.each(["members", "recruit", "sessions"])("%s 업무에서도 메뉴를 한 번만 렌더링한다", (tab) => {
    render(<App entries={[`/team?project=older&tab=${tab}`]} />);
    const navigation = screen.getByRole("navigation", { name: "협업 영역" });
    expect(screen.getAllByRole("navigation", { name: "협업 영역" })).toHaveLength(1);
    // 이름표 하나로 접혀 있고, 열면 세 화면이 나오며 현재 화면(협업 홈)에만 aria-current가 붙는다.
    fireEvent.keyDown(within(navigation).getByRole("button", { name: "협업 홈, 협업 영역" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /협업 홈/u }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("menuitem", { name: /사람·권한/u }).getAttribute("href")).toBe("/team/people");
    expect(screen.getByRole("menuitem", { name: /인재·지원/u }).getAttribute("href")).toBe("/team/recruiting");
  });

  it.each(["loading", "error", "missing"] as const)("%s 상태에서도 협업 메뉴를 유지한다", (status) => {
    state.loaded = status !== "loading";
    state.error = status === "error" ? "저장 공간 오류" : null;
    const projectId = status === "missing" ? "missing" : "older";
    render(<App entries={[`/team?project=${projectId}`]} />);
    expect(document.querySelector(`[data-workspace-state="${status}"]`)).toBeTruthy();
    const navigation = screen.getByRole("navigation", { name: "협업 영역" });
    expect(screen.getAllByRole("navigation", { name: "협업 영역" })).toHaveLength(1);
    fireEvent.keyDown(within(navigation).getByRole("button"), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: /사람·권한/u }).getAttribute("href")).toBe("/team/people");
  });
});

describe("workspace search switching integration", () => {
  it("switches exact work in the same team category and Back returns without reopening the picker", async () => {
    render(<App entries={["/team?project=older&tab=recruit"]} />);
    fireEvent.click(screen.getByRole("button", { name: "작품 찾아 전환" }));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "newer" } });
    fireEvent.click(screen.getByRole("button", { name: /작품 newer\s*작품 ID: newer/ }));
    expect(screen.getByTestId("location").textContent).toBe("/team?project=newer&tab=recruit");
    // The panel now plays its spring exit before unmounting instead of vanishing.
    await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "뒤로" }));
    expect(screen.getByTestId("location").textContent).toBe("/team?project=older&tab=recruit");
    await waitFor(() => expect(screen.queryByRole("searchbox")).toBeNull());
  });
  it("removes a deleted result while the picker is open instead of opening another work", () => {
    const view = render(<App entries={["/home?project=older&panel=projects"]} />);
    state.projects = state.projects.filter((project) => project.id !== "older"); view.rerender(<App />);
    expect(document.querySelector('button[data-workspace-project="older"]')).toBeNull();
    expect(document.querySelector('.workspace-statusbar strong')?.textContent).toBe("선택 작품 확인 필요");
    expect(document.querySelector('.workspace-statusbar .workspace-primary')).toBeNull();
    expect(screen.getByTestId("location").textContent).toBe("/home?project=older&panel=projects");
    fireEvent.click(screen.getByRole("button", { name: /작품 newer\s*작품 ID: newer/ }));
    expect(screen.getByTestId("location").textContent).toBe("/home?project=newer");
  });
  it("clears artwork identity only after explicitly selecting the personal workspace", () => {
    render(<App entries={["/hub?project=older&tab=materials&panel=projects"]} />);
    fireEvent.click(screen.getByRole("button", { name: /개인 작업실\s*작품을 선택하지 않고/ }));
    expect(screen.getByTestId("location").textContent).toBe("/hub?tab=materials&scope=personal");
    expect(nav("작업 홈").getAttribute("href")).toBe("/home?scope=personal");
  });
  it("does not mislabel a library failure as a personal workspace", () => {
    state.error = "저장 공간 오류";
    render(<App entries={["/home?project=older&panel=projects"]} />);
    expect(document.querySelector('.workspace-statusbar strong')?.textContent).toBe("저장 공간 확인 필요");
    expect(document.querySelectorAll('button[data-workspace-project]')).toHaveLength(0);
    expect(screen.getByRole("searchbox").hasAttribute("disabled")).toBe(true);
    expect(screen.getByTestId("location").textContent).toBe("/home?project=older&panel=projects");
  });
});

describe("workspace live resume integration", () => {
  it("updates the footer without replacing the selected project and never opens a neighbouring document", async () => {
    state.projects = [{ ...state.projects[0]!, lastOpenedDocumentId: "last" }];
    createStudioProjectDocument(localStorage, "older", { id: "last", title: "최근 원고", kind: "webtoon" });
    createStudioProjectDocument(localStorage, "older", { id: "other", title: "다른 원고", kind: "webtoon" });
    render(<App entries={["/home?project=older"]} />);
    await act(async () => { writeStudioExactResumeContext(localStorage, { projectId: "older", documentId: "last", workspace: "draw", zoom: 3, selectedElementIds: ["panel-1"] }, window); });
    expect(document.querySelector(".workspace-statusbar small")?.textContent).toBe("최근 원고 · 선택 1개");
    act(() => { trashStudioProjectDocument(localStorage, "older", "last", { target: window }); });
    expect(document.querySelector('[data-workspace-resume-notice="unavailable"]')).toBeTruthy();
    expect(document.querySelector('.workspace-statusbar .workspace-primary')?.getAttribute("href")).toBe("/studio/p/older/production?view=documents");
    expect(document.querySelector('a[href*="/d/other"]')).toBeNull();
    expect(screen.getByTestId("location").textContent).toBe("/home?project=older");
  });
  it("revalidates on activation even when another tab has not delivered its event yet", () => {
    state.projects = [{ ...state.projects[0]!, lastOpenedDocumentId: "last" }];
    createStudioProjectDocument(localStorage, "older", { id: "last", title: "최근 원고", kind: "webtoon" });
    render(<App entries={["/home?project=older"]} />);
    trashStudioProjectDocument(localStorage, "older", "last");
    fireEvent.click(document.querySelector('.workspace-statusbar .workspace-primary')!);
    expect(screen.getByTestId("location").textContent).toBe("/home?project=older");
    expect(document.querySelector('[data-workspace-resume-notice="unavailable"]')).toBeTruthy();
  });
});

it("keeps home task-first and makes every virtual-space entry explicit", () => {
  state.mode = "virtual-studio";
  render(<App entries={["/home?project=older"]} />);
  expect(screen.queryByTestId("actual-live-home")).toBeNull();
  expect(screen.getByRole("heading", { name: "작업 홈" })).toBeTruthy();
  expect(screen.getByRole("link", { name: /캐릭터 선택/ }).getAttribute("href"))
    .toBe("/onboarding/character?next=%2Fstudio%2Fspace");
  expect(screen.getByRole("link", { name: /작품 협업 공간/ }).getAttribute("href"))
    .toBe("/studio/p/older/space");
  expect(document.querySelector(".workspace-main .workspace-recent")).toBeTruthy();
  expect(document.querySelector(".workspace-world")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "작업 바로가기 열기" }));
  expect(document.querySelector(".workspace-activity")).toBeTruthy();
  expect(screen.getByTestId("location").textContent).toBe("/home?project=older&panel=work");
});
