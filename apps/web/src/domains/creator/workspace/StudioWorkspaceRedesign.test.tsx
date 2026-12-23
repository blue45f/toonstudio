// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createStudioProject } from "../project/project-library-store";
import { workspaceProjectLinks } from "./studio-workspace-model";
import { StudioWorkspaceActivityRail } from "./StudioWorkspaceActivityRail";
import { StudioWorkspaceRecentWorks } from "./StudioWorkspaceRecentWorks";
import { StudioWorkspaceLibraryEmptyState } from "./StudioWorkspaceLibraryEmptyState";
import { StudioWorkspaceWorld } from "./StudioWorkspaceWorld";
import { StudioWorkspaceLibraryShell } from "./StudioWorkspaceLibraryShell";
import { WorkspaceBrand, WorkspaceSidebar } from "@/shared/components/workspace/WorkspaceChrome";

vi.mock("@/shared/lib/i18n-bilingual-copy", () => ({ useBilingual: () => (ko: string) => ko }));
afterEach(cleanup);
function project() {
  const values = new Map<string, string>();
  return createStudioProject({ getItem: (key) => values.get(key) ?? null, setItem: (key, value) => { values.set(key, value); } },
    { id: "work/a b", title: "별을 담은 작업실", kind: "webtoon", createdAt: "2026-09-20T00:00:00.000Z" });
}

describe("studio-first visual redesign retains real actions", () => {
  it("내 작업 머리줄은 로고·경량 ⌘K 검색·배경 음악 자리·계정을 두고 본문 입력을 보존한다", async () => {
    const { container } = render(<MemoryRouter><StudioWorkspaceLibraryShell><textarea aria-label="기존 원고" defaultValue="보존할 입력" /></StudioWorkspaceLibraryShell></MemoryRouter>);
    const search = screen.getByRole("button", { name: "작품·도구·메뉴 검색 ⌘ K" });
    expect(search.closest("header.workspace-topbar")).not.toBeNull();
    expect(search.className).toContain("workspace-search-trigger");
    // 사이트 OST 플레이어가 음표 단추 하나로 붙는 자리(폰에서는 단추를 숨기고 '더보기' 시트가 같은 플레이어를 연다).
    const dock = container.querySelector(".workspace-topbar #workspace-audio-dock");
    expect(dock).not.toBeNull();
    // 음표는 소리가 날 때만 보인다. 평소에는 머리의 ⋯에서 배경 음악을 연다.
    expect(dock?.getAttribute("data-idle")).toBe("hidden");
    fireEvent.keyDown(await screen.findByRole("button", { name: "작업 화면 도구", expanded: false }), { key: "Enter" });
    fireEvent.keyDown(screen.getByRole("menuitem", { name: "배경 음악" }), { key: "Escape" });
    expect(dock?.className).toContain("max-md:[&>aside>button]:hidden");
    expect(screen.getByRole("textbox", { name: "기존 원고" })).toHaveProperty("value", "보존할 입력");
  });

  it("배경 음악 패널이 본문에 덮이지 않게 머리줄은 흐림 없이 본문 위에 쌓인다", () => {
    const { container } = render(<MemoryRouter><StudioWorkspaceLibraryShell><p>본문</p></StudioWorkspaceLibraryShell></MemoryRouter>);
    const topbar = container.querySelector<HTMLElement>("header.workspace-topbar");
    // 흐림(backdrop-filter)은 고정 위치 패널의 기준 상자·쌓임 맥락이 되어 뒤에 오는 본문이 패널을 덮는다.
    expect(topbar?.style.backdropFilter).toBe("none");
    expect(topbar?.className).toMatch(/\brelative\b/u);
    expect(topbar?.className).toMatch(/\bz-30\b/u);
  });

  it("presents actual empty state instead of invented work or live statistics", () => {
    render(<MemoryRouter><StudioWorkspaceActivityRail project={null} links={workspaceProjectLinks(null)} resume={null} resumeLabel={null} /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "내 첫 작품 만들기" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("link", { name: /기존 파일 가져오기/ }).getAttribute("href")).toBe("/studio/import");
    expect(screen.queryByText(/접속 중|명 온라인|완료율/)).toBeNull();
  });
  it("keeps project actions encoded and honors the recovery label", () => {
    const work = project();
    render(<MemoryRouter><StudioWorkspaceActivityRail project={work} links={workspaceProjectLinks(work)} resume={null} resumeLabel="원고 목록 확인" /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "원고 목록 확인" }).getAttribute("data-workspace-resume")).toBe("true");
    expect(screen.getByRole("link", { name: /원고와 파일/ }).getAttribute("href")).toBe("/studio/p/work%2Fa%20b/production?view=documents");
    expect(screen.getByRole("heading", { name: work.title })).toBeTruthy();
  });
  it("selects the exact recent work without opening or modifying a manuscript", () => {
    const work = project(); const onSelect = vi.fn();
    render(<MemoryRouter><StudioWorkspaceRecentWorks projects={[work]} selectedId={work.id} locale="ko" onSelect={onSelect} /></MemoryRouter>);
    const button = screen.getByRole("button", { name: /별을 담은 작업실/ });
    expect(button.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button); expect(onSelect).toHaveBeenCalledWith(work.id);
    expect(screen.getAllByRole("heading", { name: "최근 작품" })).toHaveLength(1);
  });
  it("shows and hides space labels without losing accessible destinations or original art", () => {
    render(<MemoryRouter><StudioWorkspaceWorld project={null} links={workspaceProjectLinks(null)} onFallback={vi.fn()} /></MemoryRouter>);
    expect(screen.getByRole("img").getAttribute("src")).toBe("/assets/virtual-studio/production-v2/master-central-lossless.webp");
    const toggle = screen.getByRole("button", { name: "공간 안내" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("link", { name: "내 책상" })).toBeTruthy();
    fireEvent.click(toggle); expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle); expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });
  it("작업 홈부터 전체 메뉴까지 여섯 곳을 구별하고 원고와 팀 일정을 섞지 않는다", async () => {
    render(<MemoryRouter initialEntries={["/team?project=exact"]}><WorkspaceBrand /><WorkspaceSidebar activeId="community" /></MemoryRouter>);
    const nav = screen.getByRole("navigation", { name: "주 메뉴" });
    expect(within(nav).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/home?project=exact", "/studio", "/production", "/discover", "/community",
    ]);
    expect(within(nav).getByRole("link", { name: "연재 관리" }).getAttribute("href")).toBe("/production");
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
    expect(within(nav).getByRole("link", { name: "커뮤니티" }).getAttribute("aria-current")).toBe("page");
    expect(within(nav).getByRole("link", { name: "작업 홈" }).getAttribute("href")).toBe("/home?project=exact");
    expect(within(nav).getByRole("link", { name: "내 작업" }).getAttribute("href")).toBe("/studio");
    expect(within(nav).getByRole("link", { name: "작품 찾기" }).getAttribute("href")).toBe("/discover");
    const brand = screen.getByRole("link", { name: value => value.replace(/\s/gu, "") === "ToonStudio홈" });
    expect(brand.hasAttribute("aria-label")).toBe(false);
    expect(brand.getAttribute("href")).toBe("/home");
    // 여섯째 자리는 레일 아래 '전체' 단추다. 누르면 모든 기능(/sitemap)으로 닿는다.
    fireEvent.click(screen.getByRole("button", { name: "전체" }));
    expect((await screen.findByRole("link", { name: "모든 기능" }, { timeout: 10_000 })).getAttribute("href")).toBe("/sitemap");
  });
});

it("keeps creation, import and the sample workflow in the compact empty library", () => {
  render(<MemoryRouter><StudioWorkspaceLibraryEmptyState /></MemoryRouter>);
  expect(screen.getByRole("heading", { name: "첫 작품을 위한 자리를 비워 두었어요." })).toBeTruthy();
  expect(screen.getByRole("link", { name: "새 작품 만들기" }).getAttribute("href")).toBe("/create");
  expect(screen.getByRole("link", { name: "파일 가져오기" }).getAttribute("href")).toBe("/studio/import");
  expect(screen.getByRole("link", { name: "샘플 제작 흐름 살펴보기" }).getAttribute("href")).toBe("/production/projects/sample-project/overview");
  expect(screen.queryByRole("img")).toBeNull();
});
