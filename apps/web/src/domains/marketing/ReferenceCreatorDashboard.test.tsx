// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SessionContext, type SessionContextValue } from "@/domains/auth/public/session/auth-session-store";
import type { ProductionProjectSummary } from "@/domains/creator/public/production-projects";
import { useI18n } from "@/shared/lib/i18n";
import { useApp } from "@/shared/lib/store";
import { ReferenceCreatorDashboard } from "./ReferenceCreatorDashboard";

const motion = vi.hoisted(() => ({ allowed: true }));

vi.mock("@/shared/components/site-experience/use-atelier-motion", async () => {
  const { useRef, useState } = await import("react");
  return {
    useAtelierMotion: function useMotionForDashboard() {
      const [paused, setPaused] = useState(false);
      return { hostRef: useRef<HTMLDivElement>(null), running: motion.allowed && !paused, motionAllowed: motion.allowed, paused, setPaused };
    },
  };
});

const quickStart = vi.hoisted(() => ({ ids: [] as string[], onClick: vi.fn((event: { preventDefault: () => void }) => event.preventDefault()) }));

vi.mock("@/domains/creator/public/studio-quick-start", () => ({
  STUDIO_QUICK_START_UNSAVED_HREF: "/studio/canvas",
  useStudioQuickStartLink: (id: string) => {
    quickStart.ids.push(id);
    return { state: "idle", onClick: quickStart.onClick, warm: () => undefined };
  },
}));

const projectsApi = vi.hoisted(() => ({ listProductionProjects: vi.fn() }));
vi.mock("@/domains/creator/public/production-projects", () => ({
  listProductionProjects: projectsApi.listProductionProjects,
}));
const listProjects = projectsApi.listProductionProjects;

function projectSummary(overrides: Partial<ProductionProjectSummary>): ProductionProjectSummary {
  return {
    projectId: "project-1",
    workId: "work-1",
    title: "별빛 항해자",
    coverImageUrl: null,
    collaborationModel: "solo",
    revision: 1,
    updatedAt: "2026-10-06T00:00:00.000Z",
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
    healthScore: 80,
    activeEpisodeCount: 2,
    readyBufferCount: 1,
    criticalRiskCount: 0,
    overdueTaskCount: 0,
    blockedTaskCount: 0,
    unassignedTaskCount: 0,
    reviewTaskCount: 0,
    nextReleaseAt: null,
    forecastFinishAt: null,
    scheduleConfidencePercent: null,
    ...overrides,
  };
}

const initialLanguage = useI18n.getState().lang;
const HERO_NAME = "첫 컷부터 연재까지.";
const signedIn: SessionContextValue = { data: { user: { id: "user-1", name: "연우" } }, ready: true, status: "authenticated", update: async () => null };

beforeEach(() => {
  motion.allowed = true;
  quickStart.ids = [];
  quickStart.onClick.mockClear();
  listProjects.mockReset();
  listProjects.mockRejectedValue(new Error("작품 목록을 불러오지 못했습니다."));
  useApp.setState({ userId: null, sessionToken: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  useI18n.setState({ lang: initialLanguage });
  useApp.setState({ userId: null, sessionToken: null });
});

async function dashboard(language = "ko", session?: SessionContextValue) {
  useI18n.setState({ lang: language });
  const tree = <MemoryRouter><ReferenceCreatorDashboard /></MemoryRouter>;
  await act(async () => {
    render(session ? <SessionContext.Provider value={session}>{tree}</SessionContext.Provider> : tree);
  });
  return document.querySelector<HTMLElement>("[data-reference-dashboard]");
}

function expectBefore(earlier: Element | null, later: Element | null) {
  if (!earlier || !later) throw new Error("순서를 확인할 두 화면 요소가 필요합니다.");
  expect(earlier.compareDocumentPosition(later) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
}

describe("공개 홈 — 한 편의 짧은 웹툰", () => {
  it("첫 컷 아래로 장면 컷·해보기·노을이 이어지고 그 밖의 칸은 없다", async () => {
    const root = await dashboard();
    expect(root?.getAttribute("data-home-editorial")).toBe("webtoon-story");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(HERO_NAME);
    const bands = [...(root?.querySelectorAll("[data-home-band]") ?? [])].map((band) => band.getAttribute("data-home-band"));
    expect(bands).toEqual(["hero", "start", "try", "finale"]);
    expect(root?.querySelectorAll("details")).toHaveLength(0);
    const hero = root?.querySelector('[data-home-band="hero"]');
    expect([...hero?.querySelectorAll("p") ?? []].map((paragraph) => paragraph.textContent?.trim())).toEqual([
      "콘티, 2D 작화, 3D 배경부터 팀 검수와 연재 관리까지 한곳에서.",
      "베타 운영 중 · 지금은 결제 없음 · 1인 개발",
    ]);
    expect(root?.querySelectorAll("p")).toHaveLength(2);
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["해보기", "연재"]);
    // 단편은 직접 선택해야 열리며 별도의 도구막대가 없다.
    expect(screen.queryByRole("toolbar")).toBeNull();
    expect(screen.getByRole("button", { name: /8초 단편 보기/u })).toBeTruthy();
    expect(root?.querySelector('[data-home-band="proof"]')).toBeNull();
  });

  it("채운 단추는 첫 컷의 '그리기'와 노을의 '새 작품' 둘뿐이고, '그리기'는 원탭으로 새 웹툰을 만든다", async () => {
    const root = await dashboard();
    const filled = [...(root?.querySelectorAll('[data-tone="fill"]') ?? [])];
    expect(filled.map((node) => node.textContent?.trim())).toEqual(["그리기", "새 작품"]);
    expect(quickStart.ids).toEqual(["webtoon"]);
    const hero = screen.getByRole("region", { name: HERO_NAME });
    fireEvent.click(within(hero).getByRole("link", { name: "그리기" }));
    expect(quickStart.onClick).toHaveBeenCalledTimes(1);
    const finale = screen.getByRole("region", { name: "연재" });
    expect(within(finale).getByRole("link", { name: "새 작품" }).getAttribute("href")).toBe("/create");
  });

  it("장면 컷은 컷 전체가 누르는 자리 하나이고, 연습장·이야기·예시 검토로 간다", async () => {
    await dashboard();
    const cuts = screen.getByRole("region", { name: "장면" });
    const links = within(cuts).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "#home-try",
      "/create?intent=my-story",
      "/production/projects/sample-project/overview",
    ]);
    expect(links.map((link) => link.querySelector(".home-cut__title")?.textContent)).toEqual(["여기서 그려 보기", "이야기로 시작하기", "팀 작업 둘러보기"]);
    expect(links.map((link) => link.querySelector(".home-cut__detail")?.textContent)).toEqual(["연습장에서 브러시를 직접 써 봐요", "콘티와 대사로 장면을 만들어요", "예시 원고로 검토와 승인을 체험해요"]);
    expect(screen.getByRole("link", { name: "여기서 그려 보기 연습장에서 브러시를 직접 써 봐요" })).toBeTruthy();
    for (const item of cuts.querySelectorAll("li")) expect(item.querySelectorAll("a")).toHaveLength(1);
    // 그림은 장식이라 낭독하지 않는다.
    for (const image of cuts.querySelectorAll("img")) expect(image.getAttribute("alt")).toBe("");
  });

  it("'그리기' 컷은 주소를 바꾸지 않고 해보기 칸으로 내려간다", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await dashboard();
    const cuts = screen.getByRole("region", { name: "장면" });
    const draw = within(cuts).getAllByRole("link")[0];
    if (!draw) throw new Error("그리기 컷이 필요합니다.");
    const notPrevented = fireEvent.click(draw);
    expect(notPrevented).toBe(false);
    expect(scroll).toHaveBeenCalledWith({ behavior: "auto", block: "start" });
    // 키보드로 눌렀을 때 초점이 뒤에 남지 않는다.
    expect(document.getElementById("home-try")?.contains(document.activeElement)).toBe(true);
  });

  it("홈은 원화 장면만 받고 영상은 읽지 않는다", async () => {
    const root = await dashboard();
    expect(root?.querySelectorAll("video, iframe")).toHaveLength(0);
    const cover = root?.querySelector('[data-home-band="hero"] picture');
    const artwork = [...root?.querySelectorAll("img") ?? []];
    expect(artwork.filter((image) => cover?.contains(image))).toHaveLength(1);
    expect(cover?.querySelector("img")?.getAttribute("src")).toMatch(/^data:image\/gif;/u);
    const coverSources = [...cover?.querySelectorAll("source[srcset]") ?? []];
    expect(coverSources).toHaveLength(2);
    for (const source of coverSources) {
      const candidates = source.getAttribute("srcset")?.split(",") ?? [];
      expect(candidates).toHaveLength(3);
      for (const candidate of candidates) expect(candidate.trim()).toMatch(/^\/brand\/.*\.webp \d+w$/u);
    }
    const sceneArtwork = artwork.filter((image) => !cover?.contains(image));
    expect(sceneArtwork.length).toBeGreaterThanOrEqual(4);
    for (const image of sceneArtwork) expect(image.getAttribute("src")).toMatch(/^\/brand\//u);
  });

  it("움직임을 허용하면 장면 컷과 유령 선이 움직이고, 줄이면 멈춘다", async () => {
    let root = await dashboard();
    expect(root?.querySelector('[data-home-band="start"]')?.getAttribute("data-home-motion")).toBe("on");
    expect(root?.querySelector('[data-home-band="try"]')?.getAttribute("data-home-motion")).toBe("on");
    cleanup();
    motion.allowed = false;
    root = await dashboard();
    expect(root?.querySelector('[data-home-band="start"]')?.getAttribute("data-home-motion")).toBe("off");
    expect(root?.querySelector('[data-home-band="try"]')?.getAttribute("data-home-motion")).toBe("off");
  });

  it("영어 선택 시 홈 전체 글자와 접근성 이름에 한글이 없다", async () => {
    const root = await dashboard("en");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("From sketch to series.");
    expect(screen.getByRole("region", { name: "Scenes" })).toBeTruthy();
    expect(root?.textContent).not.toMatch(/[가-힣]/u);
    for (const element of root?.querySelectorAll("[aria-label], [alt]") ?? []) {
      expect(`${element.getAttribute("aria-label") ?? ""}${element.getAttribute("alt") ?? ""}`).not.toMatch(/[가-힣]/u);
    }
  });
});

describe("공개 홈 — 로그인한 사람의 이어서 하기 한 줄", () => {
  it("게스트와 목록을 읽지 못한 로그인 사용자에게는 새 원고와 둘러보기를 그대로 제공한다", async () => {
    await dashboard();
    expect(document.querySelector("[data-now-card]")).toBeNull();
    cleanup();
    useApp.setState({ userId: "user-1", sessionToken: "token" });
    await dashboard("ko", signedIn);
    expect(listProjects).toHaveBeenCalledTimes(1);
    expect(document.querySelector("[data-now-card]")).toBeNull();
    const hero = screen.getByRole("region", { name: HERO_NAME });
    const heroLinks = within(hero).getAllByRole("link");
    expect(heroLinks).toEqual([
      within(hero).getByRole("link", { name: "그리기" }),
      within(hero).getByRole("link", { name: "팀 협업·승인 시작" }),
    ]);
    expect(heroLinks.map((link) => link.getAttribute("href"))).toEqual(["/create", "/production"]);
  });

  it("이어 할 회차가 있으면 첫 화면에서 새 원고보다 먼저 이어 갈 회차를 지목한다", async () => {
    useApp.setState({ userId: "user-1", sessionToken: "token" });
    listProjects.mockResolvedValue({ projects: [projectSummary({})] });
    await dashboard("ko", signedIn);
    const line = await screen.findByRole("link", { name: "이어서 작업" });
    const card = line.closest<HTMLElement>("[data-now-card]");
    expect(card?.getAttribute("data-now-card")).toBe("resume");
    if (!card) throw new Error("이어하기 줄이 필요합니다.");
    expect(within(card).getByText(/별빛 항해자 · 제작 중 2편/u)).toBeTruthy();
    expect(line.getAttribute("href")).toBe("/production/projects/project-1/episodes");
    expect(document.getElementById(line.getAttribute("aria-describedby") ?? "")?.textContent).toMatch(/별빛 항해자/u);
    const hero = screen.getByRole("region", { name: HERO_NAME });
    expect(hero.contains(card)).toBe(true);
    expectBefore(line, within(hero).getByRole("link", { name: "그리기" }));
    expect(listProjects).toHaveBeenCalledTimes(1);
  });

  it("지난 공개일은 다음 화를 가리지 않고, 제목에 맞는 일정표를 연다", async () => {
    useApp.setState({ userId: "user-1", sessionToken: "token" });
    listProjects.mockResolvedValue({ projects: [
      projectSummary({ activeEpisodeCount: 0, nextReleaseAt: "2021-04-04T12:00:00Z" }),
      projectSummary({ projectId: "episode/a", title: "바닷가", activeEpisodeCount: 0,
        nextReleaseAt: new Date(Date.now() + 86_400_000).toISOString() }),
    ] });
    await dashboard("ko", signedIn);
    const link = await screen.findByRole("link", { name: "일정 확인하기" });
    expect(link.getAttribute("href")).toBe("/production/projects/episode%2Fa/schedule");
    expect(link.textContent).toContain("바닷가");
  });

  it("먼저 만든 빈 작품보다 지금 그리는 작품을 다시 연다", async () => {
    useApp.setState({ userId: "user-1", sessionToken: "token" });
    listProjects.mockResolvedValue({ projects: [
      projectSummary({ title: "가", activeEpisodeCount: 0, nextReleaseAt: null }),
      projectSummary({ projectId: "work-2", title: "파도", activeEpisodeCount: 2 }),
    ] });
    await dashboard("ko", signedIn);
    const link = await screen.findByRole("link", { name: "이어서 작업" });
    expect(link.getAttribute("href")).toBe("/production/projects/work-2/episodes");
    expect(link.textContent).toContain("파도");
  });

  it("3일 안의 공개는 알리고, 작품이 없거나 할 일을 마친 상태는 덧붙이지 않는다", async () => {
    useApp.setState({ userId: "user-1", sessionToken: "token" });
    listProjects.mockResolvedValue({ projects: [projectSummary({ activeEpisodeCount: 0, nextReleaseAt: new Date(Date.now() + 86_400_000).toISOString() })] });
    await dashboard("ko", signedIn);
    const deadline = document.querySelector<HTMLElement>("[data-now-card]");
    expect(deadline?.getAttribute("data-now-card")).toBe("deadline");
    if (!deadline) throw new Error("마감 줄이 필요합니다.");
    expect(within(deadline).getByRole("link", { name: /일정 확인하기/u }).getAttribute("href")).toBe("/production/projects/project-1/schedule");
    expect(deadline.textContent).toMatch(/별빛 항해자 · .+ KST 공개 예정/u);

    for (const projects of [[], [projectSummary({ activeEpisodeCount: 0 })]]) {
      cleanup();
      listProjects.mockResolvedValue({ projects });
      await dashboard("ko", signedIn);
      expect(document.querySelector("[data-now-card]")).toBeNull();
    }
  });
});
