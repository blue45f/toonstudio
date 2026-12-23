// @vitest-environment jsdom
import { useEffect, useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WorkspaceTaskFrame } from "./WorkspaceTaskFrame";
import { WorkspaceBrand } from "./WorkspaceChrome";
import { workspaceTaskRoute } from "./workspace-task-route";
import { useI18n } from "@/shared/lib/i18n";

vi.mock("@/shared/components/open-search-button", () => ({ OpenSearchButton: ({ children, ...props }: { children: React.ReactNode; "aria-label"?: string; className?: string }) => <button type="button" {...props}>{children}</button> }));
vi.mock("@/domains/auth/public/session/auth-session-store", () => ({ useSession: () => ({ data: null, ready: true }) }));
beforeEach(() => useI18n.getState().setLang("ko"));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
// 실제 CSS의 줄바꿈이 없는 jsdom에서는 공백만 정규화하고 이름의 전체 문자·순서·목적은 같게 검증한다.
describe("common task frame", () => {
  it("본문 위에 안내 줄·바로가기 줄을 쌓지 않고, 프로젝트 맥락은 머리의 홈 링크에 남는다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/studio/assets?project=alpha"]}>
      <WorkspaceTaskFrame route={workspaceTaskRoute("/studio/assets")}><div>Assets</div></WorkspaceTaskFrame>
    </MemoryRouter>);
    expect(container.querySelector(".workspace-task-guide")).toBeNull();
    expect(container.querySelector("[data-role-journey-bar]")).toBeNull();
    expect(container.querySelector(".campus-toolbar")).toBeNull();
    expect(screen.queryByText("작업실 바로가기")).toBeNull();
    expect(screen.getByRole("link", { name: value => value.replace(/\s/gu, "") === "ToonStudio홈" }).getAttribute("href")).toBe("/home?project=alpha");
  });

  it.each([
    ["ko", false, "/home", "홈"],
    ["en", false, "/home", "home"],
    ["ko", false, "/studio?project=kept#work", "내 작업"],
    ["en", false, "/studio?project=kept#work", "My work"],
    ["ko", true, "/home", "홈"],
    ["en", true, "/home", "home"],
    ["ko", true, "/studio", "내 작업"],
    ["en", true, "/studio", "My work"],
  ] as const)("%s compact=%s 브랜드가 %s의 전체 표시와 목적을 native 이름으로 읽는다", (locale, compact, href, destination) => {
    useI18n.getState().setLang(locale);
    render(<MemoryRouter><WorkspaceBrand href={href} compact={compact} /></MemoryRouter>);
    const caption = `ToonStudio ${destination}`;
    const brand = screen.getByRole("link", { name: value => value.replace(/\s/gu, "") === caption.replace(/\s/gu, "") });
    expect(brand.hasAttribute("aria-label")).toBe(false);
    expect(brand.hasAttribute("aria-labelledby")).toBe(false);
    expect(brand.getAttribute("href")).toBe(href);
    expect(brand.textContent?.replace(/\s/gu, "")).toBe(caption.replace(/\s/gu, ""));
    expect(brand.querySelector("small")).toBeNull();
    expect(within(brand).getByText(destination).className).toContain("sr-only");
  });

  it.each([
    ["ko", "검색", "홈", "작업 화면 도구"],
    ["en", "Search", "home", "Workspace tools"],
  ])("%s 머리는 한 줄: 브랜드·BETA, 아이콘 검색(⌘K는 이름 풍선), ⋯", (locale, searchName, destination, moreName) => {
    useI18n.getState().setLang(locale);
    render(<MemoryRouter initialEntries={["/studio/assets"]}><WorkspaceTaskFrame route={workspaceTaskRoute("/studio/assets")}><input aria-label="kept draft" /></WorkspaceTaskFrame></MemoryRouter>);
    const brand = screen.getByRole("link", { name: value => value.replace(/\s/gu, "") === `ToonStudio${destination.replace(/\s/gu, "")}` });
    expect(brand.hasAttribute("aria-label")).toBe(false);
    expect(brand.textContent).not.toContain("STORY COMES TO LIFE");
    const search = screen.getByRole("button", { name: searchName });
    expect(search.textContent).toBe("");
    expect(search.getAttribute("data-tooltip")).toBe(`${searchName} · ⌘K`);
    expect(screen.getByRole("button", { name: moreName })).toBeTruthy();
    const beta = document.querySelector("[data-site-brand-beta]");
    expect(beta?.textContent).toBe("BETA");
    expect(beta?.closest("a, button")).toBeNull();
  });

  it.each([
    ["/settings", false],
    ["/studio/assets", true],
  ])("넓은 화면 %s의 ⋯에는 음악을 열 수 있을 때만 배경 음악이 있다", async (path, shown) => {
    render(<MemoryRouter initialEntries={[path]}><WorkspaceTaskFrame route={workspaceTaskRoute("/studio/assets")}><div /></WorkspaceTaskFrame></MemoryRouter>);
    const more = screen.getByRole("button", { name: "작업 화면 도구" });
    fireEvent.click(more);
    expect(await screen.findByRole("menuitem", { name: "소재 검색" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "베타 안내" })).toBeTruthy();
    expect(screen.queryAllByRole("menuitem", { name: "배경 음악" }).length > 0).toBe(shown);
    expect(document.getElementById("workspace-audio-dock")?.dataset.idle).toBe("hidden");
  });

  it.each([
    ["/studio/assets", undefined, false],
    ["/studio/assets", "focus", true],
    ["/studio/new", undefined, true],
  ] as const)("폰의 %s(보기 %s)는 아래 탭이 없을 때만 머리에 ⋯를 둔다", (path, campusMode, shown) => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("max-width"), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
    const { container } = render(<MemoryRouter initialEntries={[path]}><WorkspaceTaskFrame route={workspaceTaskRoute(path)} campusMode={campusMode}><div /></WorkspaceTaskFrame></MemoryRouter>);
    expect(container.querySelectorAll(".workspace-more-trigger")).toHaveLength(shown ? 1 : 0);
    expect(document.querySelector("[data-site-brand-beta]")).toBeNull();
  });

  it("does not remount or lose the router child when chrome changes", () => {
    const mount = vi.fn();
    function Document() { const [value, setValue] = useState("draft"); useEffect(() => { mount(); }, []);
      return <input aria-label="local document" value={value} onChange={(event) => setValue(event.target.value)} />; }
    const view = (enabled: boolean) => <MemoryRouter><WorkspaceTaskFrame route={enabled ? workspaceTaskRoute("/studio/new") : null}><Document /></WorkspaceTaskFrame></MemoryRouter>;
    const result = render(view(false));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "unsaved stroke" } });
    result.rerender(view(true));
    expect(screen.getByRole("textbox")).toHaveProperty("value", "unsaved stroke");
    expect(mount).toHaveBeenCalledTimes(1);
    expect(result.container.querySelector('[data-workspace-surface="focused"]')).toBeTruthy();
    expect(result.container.querySelector(".workspace-focused-topbar")).toBeTruthy();
    expect(screen.getByRole("link", { name: value => value.replace(/\s/gu, "") === "ToonStudio내작업" }).getAttribute("href")).toBe("/studio");
    const focusedContent = result.container.querySelector(".workspace-focused-main");
    expect(focusedContent?.getAttribute("tabindex")).toBe("0");
    expect(focusedContent?.getAttribute("aria-label")).toBe("작업 내용");
    expect(screen.queryByRole("navigation", { name: "주 메뉴" })).toBeNull();
    result.rerender(view(false));
    expect(result.container.querySelector(".workspace-focused-topbar")).toBeNull();
    expect(screen.getByRole("textbox")).toHaveProperty("value", "unsaved stroke");
    expect(mount).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["ko", "/studio/new", "/create", "시작 방법", "시작 방법으로 돌아가기"],
    ["en", "/studio/new", "/create", "Start options", "Start options — Back to start options"],
    ["ko", "/studio/import", "/studio", "프로젝트", "프로젝트 목록으로 돌아가기"],
    ["en", "/studio/import", "/studio", "Projects", "Projects — Back to projects"],
  ] as const)("%s %s 집중 머리 ‹는 %s로 가고, 이름 풍선의 이름으로 시작하는 음성 이름을 쓴다", (locale, path, href, visible, name) => {
    useI18n.getState().setLang(locale);
    render(<MemoryRouter initialEntries={[path]}><WorkspaceTaskFrame route={workspaceTaskRoute(path)}><div /></WorkspaceTaskFrame></MemoryRouter>);
    const back = screen.getByRole("link", { name });
    expect(back.getAttribute("href")).toBe(href);
    expect(back.textContent).toBe("");
    expect(back.getAttribute("data-tooltip")).toBe(visible);
    expect(name.startsWith(visible)).toBe(true);
  });

  it("keeps the full workspace navigation for library-style task pages", () => {
    const result = render(
      <MemoryRouter initialEntries={["/studio/assets"]}>
        <WorkspaceTaskFrame route={workspaceTaskRoute("/studio/assets")}>
          <div>Assets</div>
        </WorkspaceTaskFrame>
      </MemoryRouter>,
    );

    expect(result.container.querySelector('[data-workspace-surface="task"]')).toBeTruthy();
    expect(screen.getByRole("link", { name: value => value.replace(/\s/gu, "") === "ToonStudio홈" }).getAttribute("href")).toMatch(/^\/home(?:\?|$)/u);
    expect(screen.getAllByRole("navigation", { name: "주 메뉴" })).toHaveLength(1);
  });

  it("위치 줄은 화면 읽기 전용으로 남고(현재 쪽 표시), 본문 위에 공간 도구 줄을 그리지 않는다", () => {
    const { container } = render(<MemoryRouter initialEntries={["/studio/assets"]}>
      <WorkspaceTaskFrame route={workspaceTaskRoute("/studio/assets")}><div>Assets</div></WorkspaceTaskFrame>
    </MemoryRouter>);
    const location = container.querySelector('nav[data-slot="breadcrumb"]') as HTMLElement;
    expect(location.className).toContain("sr-only");
    expect(location.querySelector('[aria-current="page"]')?.textContent).toBeTruthy();
    expect(container.querySelector(".campus-toolbar")).toBeNull();
  });
});

describe("task scroll ownership", () => {
  it("resets only its task scroller on a different path and preserves query-only filtering", () => {
    function Harness() {
      const navigate = useNavigate(), location = useLocation();
      return <WorkspaceTaskFrame route={workspaceTaskRoute(location.pathname, location.search)}>
        <button type="button" onClick={() => navigate('/studio/assets?view=library')}>Filter</button>
        <button type="button" onClick={() => navigate('/studio/new')}>New task</button>
      </WorkspaceTaskFrame>;
    }
    const result = render(<MemoryRouter initialEntries={['/studio/assets']}><Harness /></MemoryRouter>);
    const pane = result.container.querySelector('.workspace-task-content') as HTMLDivElement;
    pane.scrollTop = 420; pane.scrollLeft = 25;
    fireEvent.click(screen.getByRole('button', {name: 'Filter'}));
    expect(pane.scrollTop).toBe(420);
    fireEvent.click(screen.getByRole('button', {name: 'New task'}));
    expect(pane.scrollTop).toBe(0);
    expect(pane.scrollLeft).toBe(0);
    expect(result.container.querySelector('.workspace-task-content')).toBe(pane);
  });
});

describe("task history restoration", () => {
  it("restores the nested desktop scroller on browser back without remounting the route child", () => {
    function Harness() {
      const navigate = useNavigate(), location = useLocation();
      return <WorkspaceTaskFrame route={workspaceTaskRoute(location.pathname, location.search)}>
        <output data-testid="path">{location.pathname}</output>
        <button type="button" onClick={() => navigate("/production")}>Production</button>
        <button type="button" onClick={() => navigate(-1)}>Back</button>
      </WorkspaceTaskFrame>;
    }
    const result = render(<MemoryRouter initialEntries={["/studio/assets"]}><Harness /></MemoryRouter>);
    const pane = result.container.querySelector(".workspace-task-content") as HTMLDivElement;
    Object.defineProperty(pane, "scrollHeight", { configurable: true, value: 1600 });
    Object.defineProperty(pane, "clientHeight", { configurable: true, value: 500 });
    pane.scrollTop = 430;
    fireEvent.scroll(pane);
    fireEvent.click(screen.getByRole("button", { name: "Production" }));
    expect(screen.getByTestId("path").textContent).toBe("/production");
    expect(pane.scrollTop).toBe(0);
    pane.scrollTop = 90;
    fireEvent.scroll(pane);
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByTestId("path").textContent).toBe("/studio/assets");
    expect(pane.scrollTop).toBe(430);
  });
});

describe("task shell lifetime restoration", () => {
  it("restores the nested scroller after an unframed route unmounts the whole task shell", async () => {
    let resize: (() => void) | undefined;
    vi.stubGlobal("ResizeObserver", class {
      constructor(callback: () => void) { resize = callback; }
      observe() {}
      disconnect() {}
    });
    function Harness() {
      const navigate = useNavigate(), location = useLocation();
      if (location.pathname === "/hub") {
        return <button type="button" onClick={() => navigate(-1)}>Back to task</button>;
      }
      return <WorkspaceTaskFrame route={workspaceTaskRoute(location.pathname, location.search)}>
        <button type="button" onClick={() => navigate("/hub")}>Leave task shell</button>
      </WorkspaceTaskFrame>;
    }
    const result = render(
      <MemoryRouter initialEntries={[{ pathname: "/studio/assets", key: "shell-lifetime" }]}>
        <Harness />
      </MemoryRouter>,
    );
    const pane = result.container.querySelector(".workspace-task-content") as HTMLDivElement;
    Object.defineProperty(pane, "scrollHeight", { configurable: true, value: 1800 });
    Object.defineProperty(pane, "clientHeight", { configurable: true, value: 500 });
    pane.scrollTop = 520;
    fireEvent.scroll(pane);
    // Simulate the browser clamping a collapsing route subtree before React cleanup.
    pane.scrollTop = 0;
    fireEvent.click(screen.getByRole("button", { name: "Leave task shell" }));
    expect(result.container.querySelector(".workspace-task-content")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Back to task" }));
    const restored = result.container.querySelector(".workspace-task-content") as HTMLDivElement;
    Object.defineProperty(restored, "scrollHeight", { configurable: true, value: 1800 });
    Object.defineProperty(restored, "clientHeight", { configurable: true, value: 500 });
    act(() => resize?.());

    await waitFor(() => expect(restored.scrollTop).toBe(520));
  });
});
