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

describe("공개 홈 — 히어로 아래 네 밴드", () => {
  it("히어로 하나 아래에 시작·체험·증거·마지막 밴드 넷만 이 순서로 둔다", async () => {
    const root = await dashboard();
    expect(root?.getAttribute("data-home-editorial")).toBe("cinema-bands");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(HERO_NAME);
    const bands = [...(root?.querySelectorAll("[data-home-band]") ?? [])].map((band) => band.getAttribute("data-home-band"));
    expect(bands).toEqual(["hero", "start", "try", "proof", "finale"]);
    // 예전 홈의 접힌 도움·도구 둘러보기·쇼케이스는 남지 않는다.
    expect(root?.querySelectorAll("details")).toHaveLength(0);
    expect(document.querySelector(".home-wow-showcase, .rd-clarity-helpers, .home-playground")).toBeNull();
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual([
      "어떻게 시작할까요?",
      "10초만 그려 보세요.",
      "웹툰은 이렇게 완성돼요",
      "첫 컷에 무얼 담을까요?",
    ]);
  });

  it("시작 밴드는 팀 협업·승인을 주인공으로 바로 그리기·이야기 세 갈래를 44px 이상 링크로 연다", async () => {
    await dashboard();
    const band = screen.getByRole("region", { name: "어떻게 시작할까요?" });
    const links = within(band).getAllByRole("link");
    expect(links.slice(0, 3).map((link) => link.getAttribute("href"))).toEqual(["/production", "/create", "/create?intent=my-story"]);
    expect(links.slice(0, 3).map((link) => link.querySelector(".hb-start-destination")?.textContent)).toEqual(["검토·승인 인박스", "새 캔버스", "콘티·대사"]);
    expect(links.slice(0, 3).map((link) => link.querySelector("strong")?.textContent)).toEqual(["팀 협업·승인", "바로 그리기", "이야기부터 만들기"]);
    for (const link of links) expect(link.className).toContain("min-h-11");
    expect(band.querySelector('[data-start-path="together"]')?.getAttribute("data-lead")).toBe("true");
  });

  it("시작 밴드와 마지막 밴드의 바로 그리기는 히어로와 같은 원탭 시작(새 웹툰)을 쓴다", async () => {
    await dashboard();
    // 히어로·시작 밴드·마지막 밴드가 모두 새 웹툰 원탭 시작을 쓴다.
    expect(new Set(quickStart.ids)).toEqual(new Set(["webtoon"]));
    const start = within(screen.getByRole("region", { name: "어떻게 시작할까요?" })).getByRole("link", { name: /바로 그리기/u });
    fireEvent.click(start);
    expect(quickStart.onClick).toHaveBeenCalledTimes(1);
    const finale = screen.getByRole("region", { name: "첫 컷에 무얼 담을까요?" });
    fireEvent.click(within(finale).getByRole("link", { name: /바로 그리기/u }));
    expect(quickStart.onClick).toHaveBeenCalledTimes(2);
    expect(within(finale).getByRole("link", { name: "처음이라면 서비스 소개부터" }).getAttribute("href")).toBe("/about");
  });

  it("증거 밴드는 실제 화면과 코드로 확인한 사실 세 줄을 구분한다", async () => {
    const root = await dashboard();
    const proof = screen.getByRole("region", { name: "웹툰은 이렇게 완성돼요" });
    const examples = screen.getByRole("list", { name: "웹툰은 이렇게 완성돼요" });
    expect(examples.hasAttribute("tabindex")).toBe(false);
    const caption = document.getElementById(examples.getAttribute("aria-describedby") ?? "");
    expect(caption?.textContent).toContain("예제 원고를 편집하는 모습이에요.");
    const scenes = within(examples).getAllByRole("button", { name: /^\d+초 .+ 시연$/u });
    expect(scenes).toHaveLength(3);
    for (const scene of scenes) expect(scene.tabIndex).toBe(0);
    const [draw, review, done] = scenes;
    expect(within(examples).getByRole("button", { name: /^\d+초 원고 그리기 시연$/u })).toBe(draw);
    expect(within(examples).getByRole("button", { name: /^\d+초 팀과 검수하기 시연$/u })).toBe(review);
    expect(within(examples).getByRole("button", { name: /^\d+초 완성본 내보내기 시연$/u })).toBe(done);
    draw!.focus();
    fireEvent.keyDown(draw!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(review);
    fireEvent.keyDown(review!, { key: "ArrowLeft", altKey: true });
    expect(document.activeElement).toBe(review);
    fireEvent.keyDown(review!, { key: "End" });
    expect(document.activeElement).toBe(done);
    fireEvent.keyDown(done!, { key: "Home" });
    expect(document.activeElement).toBe(draw);
    expect([...proof.querySelectorAll("[data-proof] strong")].map((item) => item.textContent)).toEqual([
      "설치 없이 브라우저에서",
      "이 브라우저에 먼저 저장",
      "PSD 레이어째 불러오기",
    ]);
    expect(root?.textContent).not.toMatch(/수수료|0%|MCP|LLM|경쟁|\d+종|비교표/u);
  });

  it("홈은 현재 원화 한 컷과 원고 카드, 실제 편집 화면만 받고 영상은 요청할 때까지 읽지 않는다", async () => {
    const root = await dashboard();
    const images = [...(root?.querySelectorAll("img") ?? [])];
    const cover = images.filter((image) => image.closest(".home-reel__stage"));
    expect(cover.map((image) => image.getAttribute("src"))).toEqual(["/brand/ink-tide/courier.jpg"]);
    expect(cover[0]?.getAttribute("srcset")).toContain("courier-small.jpg 768w");
    expect(cover[0]?.getAttribute("width")).toBe("1536");
    expect(cover[0]?.getAttribute("height")).toBe("1024");
    const tourImages = images.filter((image) => image.closest("[data-home-product-steps]"));
    // 증거 밴드는 편집기 실제 화면을 크게 잘라 낸 조각(폰 폭에서도 글자가 읽힌다)이다.
    expect(tourImages.map((image) => image.getAttribute("src"))).toEqual([
      "/brand/home/proof-draw.webp",
      "/brand/home/proof-review.webp",
      "/brand/home/proof-export.webp",
    ]);
    const finaleImages = images.filter((image) => image.closest(".hb-finale-art"));
    // 마무리 밴드는 리마스터 2x WebP(1600×900 / 모바일 900×1200)를 쓴다.
    expect(finaleImages.map((image) => image.getAttribute("src"))).toEqual(["/brand/home/finale-wide.webp"]);
    expect(finaleImages[0]?.getAttribute("width")).toBe("1600");
    expect(finaleImages[0]?.getAttribute("height")).toBe("900");
    for (const image of images.filter((item) => !cover.includes(item) && !tourImages.includes(item) && !finaleImages.includes(item))) {
      expect(image.getAttribute("src")).toMatch(/^\/brand\/manuscript-cards\/(?:start|story|together)-wide\.svg$/u);
    }
    expect(images).toHaveLength(8);
    for (const image of images) expect(image.getAttribute("alt")).toBe("");
    const small = root?.querySelectorAll(".home-reel__stage picture > source");
    expect(small).toHaveLength(1);
    expect(small?.[0]?.getAttribute("media")).toBe("(max-width: 480px)");
    expect(small?.[0]?.getAttribute("srcset")).toBe("/brand/ink-tide/courier-small.jpg");
    for (const source of root?.querySelectorAll("source") ?? []) {
      if (source === small?.[0]) continue;
      expect(source.getAttribute("srcset")).toMatch(
        /^\/brand\/(?:manuscript-cards\/(?:start|story|together)-tall\.svg|home\/finale-tall\.webp)$/u,
      );
    }
    // 영상과 포스터는 시연을 열기 전까지 불러오지 않는다.
    expect(root?.querySelectorAll("video")).toHaveLength(0);
    expect(root?.innerHTML).not.toContain("/brand/home-scene-reel/");
    expect(root?.textContent).not.toMatch(/생성형 AI|AI-generated/u);
  });

  it("움직임을 허용하면 밴드가 화면에 들어올 때 한 번만 등장하고, 줄이면 끝 상태로 그린다", async () => {
    const observers: { callback: IntersectionObserverCallback; targets: Element[] }[] = [];
    vi.stubGlobal("IntersectionObserver", class {
      readonly targets: Element[] = [];
      constructor(readonly callback: IntersectionObserverCallback) { observers.push(this); }
      observe(target: Element) { this.targets.push(target); }
      disconnect() { this.targets.length = 0; }
      unobserve() { return undefined; }
      takeRecords() { return []; }
    });
    await dashboard();
    const start = document.querySelector<HTMLElement>('[data-home-band="start"]');
    expect(start?.getAttribute("data-reveal")).toBe("pending");
    const observer = observers.find((item) => start && item.targets.includes(start));
    if (!observer || !start) throw new Error("시작 밴드를 지켜보는 관찰자가 필요합니다.");
    await act(async () => {
      observer.callback([{ isIntersecting: true, target: start } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    });
    expect(start.getAttribute("data-reveal")).toBe("shown");
    expect(observer.targets).toHaveLength(0);

    cleanup();
    motion.allowed = false;
    const root = await dashboard();
    for (const band of root?.querySelectorAll("[data-reveal]") ?? []) {
      expect(band.getAttribute("data-reveal")).toBe("static");
    }
  });

  it("영어 선택 시 홈 전체 글자와 접근성 이름에 한글이 없다", async () => {
    const root = await dashboard("en");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("From sketch to series.");
    expect(screen.getByRole("region", { name: "How do you want to start?" })).toBeTruthy();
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
    expect(within(hero).getByRole("link", { name: "바로 그리기" }).getAttribute("href")).toBe("/create");
    expect(within(hero).getByRole("link", { name: "팀 협업·승인 보기" }).getAttribute("href")).toBe("/production");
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
    expectBefore(line, within(hero).getByRole("link", { name: "바로 그리기" }));
    expect(within(hero).getByRole("link", { name: "팀 협업·승인 보기" }).getAttribute("href")).toBe("/production");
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
