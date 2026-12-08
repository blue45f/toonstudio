// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteExperienceContext } from "@/shared/components/site-experience/site-experience-context";
import { useI18n } from "@/shared/lib/i18n";

import { HOME_SCENE_REEL_SCENES } from "./home-scene-reel-content";
import { HomeSceneReelHero } from "./HomeSceneReelHero";

// 작품을 만드는 코드는 누른 뒤에 따로 받는다. 여기서는 그 모듈을 대역으로 바꿔 히어로의 연결만 본다.
const launcher = vi.hoisted(() => ({ startStudioQuickStartInBrowser: vi.fn<(id: string) => string>() }));
vi.mock("@/domains/creator/studio-shell/studio-quick-start-launch", () => launcher);

let reduced = false;
let changeReducedPreference = () => undefined;
let changeVisibility = (_visible: boolean) => undefined;
const initialLanguage = useI18n.getState().lang;

class VisibleHeroObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "0px";
  readonly scrollMargin = "0px";
  readonly thresholds = [0.08];
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element) {
    changeVisibility = (visible: boolean) => {
      const bounds = target.getBoundingClientRect();
      this.callback([{
        target, time: performance.now(), rootBounds: null, boundingClientRect: bounds,
        intersectionRect: bounds, intersectionRatio: visible ? 1 : 0, isIntersecting: visible,
      }], this);
      return undefined;
    };
    changeVisibility(true);
  }
  unobserve() {}
  takeRecords(): IntersectionObserverEntry[] { return []; }
  disconnect() {}
}

beforeEach(() => {
  reduced = false;
  launcher.startStudioQuickStartInBrowser.mockReset();
  useI18n.setState({ lang: "ko" });
  vi.stubGlobal("IntersectionObserver", VisibleHeroObserver);
  vi.stubGlobal("matchMedia", (_query: string) => ({
    get matches() { return reduced; },
    addEventListener: (_type: string, listener: () => undefined) => {
      changeReducedPreference = listener;
    },
    removeEventListener: vi.fn(),
  }));
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: initialLanguage });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function LocationProbe() {
  const location = useLocation();
  return <output aria-label="location">{location.pathname}{location.search}</output>;
}
const mount = () => render(
  <MemoryRouter><HomeSceneReelHero /><LocationProbe /></MemoryRouter>,
);
const startLink = () => screen.getByRole("link", { name: "바로 그리기" });
/** 늦게 받는 생성 코드와 그 뒤의 화면 갱신이 끝날 때까지 기다린다. */
const settleQuickDraw = async () => {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
};
const motionState = () => document.querySelector("[data-hero-motion]")?.getAttribute("data-motion");
const playbackButton = () => screen.getByRole("button", { name: "장면 자동 재생" });
const sceneButton = (label: string) => screen.getByRole("button", { name: label });
/**
 * 진행 막대의 애니메이션이 끝난 것으로 만든다. jsdom에서는 React가 표준 이름 대신 접두사 이름
 * (webkitAnimationEnd)만 듣는 경우가 있어 두 이름을 모두 보낸다. React는 둘 중 하나만 듣는다.
 */
const reel = () => document.querySelector(".home-reel");
const stage = () => document.querySelector(".home-reel__stage");
const activeScenes = () => [...document.querySelectorAll(".home-reel-scene[data-state='active']")];
/** 2~4장면 마크업은 장면 선택이나 재생 뒤 동적 import로 받는다. 그 import가 끝날 때까지 기다린다. */
const settleLateScenes = async () => {
  await act(async () => {
    await vi.dynamicImportSettled();
  });
};
const finishActiveSceneProgress = () => {
  const fill = document.querySelector(".home-reel__scene[data-state='active'] .home-reel__fill");
  if (!fill) throw new Error("active scene fill is missing");
  fireEvent(fill, new Event("animationend", { bubbles: true }));
  fireEvent(fill, new Event("webkitAnimationEnd", { bubbles: true }));
};

describe("홈 장면 릴 히어로", () => {
  it("첫 화면에는 헤드라인 하나, 주 행동 하나, 장면 네 개만 둔다", () => {
    mount();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("웹툰의 첫 컷부터,내보내기까지.");
    expect(screen.getByRole("link", { name: "바로 그리기" }).getAttribute("href")).toBe("/create");
    expect(screen.getByRole("link", { name: "작품 둘러보기" }).getAttribute("href")).toBe("/discover");
    expect(screen.getAllByRole("link")).toHaveLength(2);
    const scenes = screen.getByRole("toolbar", { name: "작업 장면" }).querySelectorAll("button");
    expect([...scenes].map((button) => button.textContent)).toEqual(["그리기", "컷·말풍선", "이야기", "완성"]);
    expect(sceneButton("그리기").getAttribute("aria-current")).toBe("true");
    expect(screen.getByText("새 원고에서 펜과 레이어로 첫 컷을 그려요.")).toBeTruthy();
    // 배경은 직접 그린 원고 무대다. 생성형 AI 영상·표기는 더 이상 없다.
    expect(screen.queryByText(/생성형 AI/u)).toBeNull();
  });

  it("영어 화면에는 한글이 남지 않는다", () => {
    useI18n.setState({ lang: "en" });
    mount();
    const section = document.querySelector(".home-reel");
    const labels = [...(section?.querySelectorAll("[aria-label]") ?? [])].map((node) => node.getAttribute("aria-label")).join(" ");
    expect(`${section?.textContent ?? ""} ${labels}`).not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("link", { name: "Start drawing" })).toBeTruthy();
  });

  it("장면을 누르면 그 장면의 약속 문구로 바뀌고, 진행이 끝나면 다음 장면으로 넘어가 처음으로 돌아온다", () => {
    mount();
    fireEvent.click(sceneButton("이야기"));
    expect(sceneButton("이야기").getAttribute("aria-current")).toBe("true");
    expect(sceneButton("그리기").getAttribute("aria-current")).toBeNull();
    expect(screen.getByText("글 한 줄로 콘티 초안을 잡아요.")).toBeTruthy();
    fireEvent.click(playbackButton());
    finishActiveSceneProgress();
    expect(sceneButton("완성").getAttribute("aria-current")).toBe("true");
    finishActiveSceneProgress();
    expect(sceneButton("그리기").getAttribute("aria-current")).toBe("true");
  });

  it("무대는 인라인 SVG 원고 하나이고 영상·이미지·외부 그림을 쓰지 않는다", async () => {
    mount();
    await settleLateScenes();
    const root = stage();
    if (!root) throw new Error("stage is missing");
    expect(document.querySelectorAll("video")).toHaveLength(0);
    expect(root.querySelectorAll("img, picture, video")).toHaveLength(0);
    // 허용하는 그림은 종이결 data:image/png 타일 하나뿐이다.
    const hrefs = [...root.querySelectorAll("image")].map((node) => node.getAttribute("href") ?? "");
    expect(hrefs).toHaveLength(1);
    expect(hrefs[0]).toMatch(/^data:image\/png;base64,/u);
    expect(root.innerHTML).not.toMatch(/https?:\/\//u);
    expect(root.querySelectorAll(".home-reel-desk")).toHaveLength(1);
  });

  it("무대는 장식이라 낭독하지 않는다", async () => {
    mount();
    fireEvent.click(sceneButton("컷·말풍선"));
    await settleLateScenes();
    expect(stage()?.getAttribute("aria-hidden")).toBe("true");
    const svgs = [...(stage()?.querySelectorAll("svg") ?? [])];
    expect(svgs.length).toBeGreaterThanOrEqual(2);
    for (const svg of svgs) {
      expect(svg.getAttribute("aria-hidden")).toBe("true");
      expect(svg.getAttribute("focusable")).toBe("false");
    }
    // 장면 안 글자("여기야!")는 마크업에 있지만 접근성 트리에는 나오지 않는다.
    expect(stage()?.textContent).toContain("여기야!");
    const spoken = screen.queryAllByText("여기야!").filter((node) => !node.closest('[aria-hidden="true"]'));
    expect(spoken).toHaveLength(0);
    // 낭독되는 이름은 진행 막대 라벨과 약속 줄뿐이다.
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("지금 장면 SVG는 늘 하나이고, 장면이 바뀌면 새로 마운트해 처음부터 그린다", async () => {
    mount();
    await settleLateScenes();
    expect(activeScenes()).toHaveLength(1);
    expect(activeScenes()[0]?.getAttribute("data-scene")).toBe("draw");
    const drawNode = activeScenes()[0];
    fireEvent.click(sceneButton("컷·말풍선"));
    await settleLateScenes();
    expect(activeScenes()).toHaveLength(1);
    expect(activeScenes()[0]?.getAttribute("data-scene")).toBe("panel");
    expect(drawNode?.isConnected).toBe(false);
    fireEvent.click(playbackButton());
    finishActiveSceneProgress();
    expect(activeScenes().map((node) => node.getAttribute("data-scene"))).toEqual(["story"]);
    expect(document.querySelectorAll(".home-reel-scene[data-state='backdrop']")).toHaveLength(0);
    finishActiveSceneProgress();
    // 완성 장면은 컷·말풍선 원고를 끝 그림으로 뒤에 깔고 그 위에 그린다.
    const backdrops = [...document.querySelectorAll(".home-reel-scene[data-state='backdrop']")];
    expect(backdrops.map((node) => node.getAttribute("data-scene"))).toEqual(["panel"]);
    const active = activeScenes()[0];
    expect(active?.getAttribute("data-scene")).toBe("finish");
    expect(backdrops[0]!.compareDocumentPosition(active!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    finishActiveSceneProgress();
    expect(activeScenes()[0]?.getAttribute("data-scene")).toBe("draw");
    expect(activeScenes()[0]).not.toBe(drawNode);
    expect(document.querySelectorAll(".home-reel-scene[data-state='backdrop']")).toHaveLength(0);
  });

  it("첫 장면은 정지 그림이며 재생은 명시적으로 선택해야 시작한다", () => {
    mount();
    expect(reel()?.getAttribute("data-reel-auto")).toBe("false");
    expect(motionState()).toBe("paused");
    expect(playbackButton().getAttribute("aria-pressed")).toBe("false");
    finishActiveSceneProgress();
    expect(sceneButton("그리기").getAttribute("aria-current")).toBe("true");
    fireEvent.click(playbackButton());
    expect(reel()?.getAttribute("data-reel-auto")).toBe("true");
    expect(motionState()).toBe("playing");
    expect(playbackButton().getAttribute("aria-pressed")).toBe("true");
  });

  it("2~4장면을 아직 받지 못했으면 1장면 끝 그림에 머문다", () => {
    mount();
    fireEvent.click(sceneButton("이야기"));
    // 동적 import가 끝나기 전: 활성 장면은 없고 1장면이 멈춘 끝 그림으로 깔린다.
    const still = [...document.querySelectorAll(".home-reel-scene")];
    expect(still.map((node) => [node.getAttribute("data-scene"), node.getAttribute("data-state")])).toEqual([["draw", "backdrop"]]);
  });

  it("모션 감소에서는 무대가 끝 그림으로 서 있고 장면은 막대로만 넘긴다", () => {
    reduced = true;
    mount();
    expect(document.querySelectorAll("video")).toHaveLength(0);
    expect(reel()?.getAttribute("data-reel-auto")).toBe("false");
    expect(screen.queryByRole("button", { name: "장면 자동 재생" })).toBeNull();
    fireEvent.click(sceneButton("컷·말풍선"));
    expect(sceneButton("컷·말풍선").getAttribute("aria-current")).toBe("true");
  });

  it("운영체제 모션 감소 변경을 바로 따르고, 사이트의 차분한 화면 선택도 존중한다", () => {
    const result = mount();
    fireEvent.click(playbackButton());
    expect(motionState()).toBe("playing");
    reduced = true;
    act(() => changeReducedPreference());
    expect(motionState()).toBe("paused");
    expect(reel()?.getAttribute("data-reel-auto")).toBe("false");
    result.unmount();
    reduced = false;
    render(
      <MemoryRouter>
        <SiteExperienceContext.Provider value={{ mode: "calm", setMode: vi.fn() }}>
          <HomeSceneReelHero />
        </SiteExperienceContext.Provider>
      </MemoryRouter>,
    );
    expect(motionState()).toBe("paused");
    expect(reel()?.getAttribute("data-reel-auto")).toBe("false");
  });

  it("고른 적 없는 기본 calm에서는 재생할 수 있고, 방문자가 직접 고른 calm에서는 정지한다", () => {
    const untouched = render(
      <MemoryRouter>
        <SiteExperienceContext.Provider value={{ mode: "calm", setMode: vi.fn(), modeChosen: false }}>
          <HomeSceneReelHero />
        </SiteExperienceContext.Provider>
      </MemoryRouter>,
    );
    expect(motionState()).toBe("paused");
    fireEvent.click(playbackButton());
    expect(motionState()).toBe("playing");
    expect(reel()?.getAttribute("data-reel-auto")).toBe("true");
    expect(reel()?.getAttribute("data-reel-running")).toBe("true");
    untouched.unmount();
    render(
      <MemoryRouter>
        <SiteExperienceContext.Provider value={{ mode: "calm", setMode: vi.fn(), modeChosen: true }}>
          <HomeSceneReelHero />
        </SiteExperienceContext.Provider>
      </MemoryRouter>,
    );
    expect(motionState()).toBe("paused");
    expect(reel()?.getAttribute("data-reel-auto")).toBe("false");
  });

  it("멈춤 버튼으로 세우면 화면 밖에 다녀와도 멈춘 채로 있고, 무대도 그 자리에 선다", () => {
    mount();
    fireEvent.click(playbackButton());
    expect(reel()?.getAttribute("data-reel-running")).toBe("true");
    fireEvent.click(playbackButton());
    expect(motionState()).toBe("paused");
    expect(reel()?.getAttribute("data-reel-running")).toBe("false");
    act(() => changeVisibility(false));
    act(() => changeVisibility(true));
    expect(motionState()).toBe("paused");
    // 전환 버튼의 이름은 바뀌지 않고 눌림 상태만 바뀐다.
    fireEvent.click(screen.getByRole("button", { name: "장면 자동 재생", pressed: false }));
    expect(motionState()).toBe("playing");
    expect(screen.getByRole("button", { name: "장면 자동 재생", pressed: true })).toBeTruthy();
  });

  it("장면 막대는 Tab 정지점 하나이고 방향키로 옮긴 뒤 Enter로 고른다", () => {
    mount();
    const scenes = HOME_SCENE_REEL_SCENES.map((item) => sceneButton(item.label.ko));
    expect(scenes.map((button) => button.tabIndex)).toEqual([0, -1, -1, -1]);

    scenes[0]!.focus();
    fireEvent.keyDown(scenes[0]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(scenes[1]);
    // 방향키는 초점만 옮긴다. 장면은 눌러야 바뀐다.
    expect(scenes[0]!.getAttribute("aria-current")).toBe("true");
    expect(scenes.map((button) => button.tabIndex)).toEqual([-1, 0, -1, -1]);

    fireEvent.keyDown(scenes[1]!, { key: "End" });
    expect(document.activeElement).toBe(scenes[3]);
    fireEvent.keyDown(scenes[3]!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(scenes[0]);
    fireEvent.keyDown(scenes[0]!, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(scenes[3]);

    fireEvent.click(scenes[3]!);
    expect(scenes[3]!.getAttribute("aria-current")).toBe("true");

    // 초점이 막대 밖으로 나가면 지금 장면이 다시 정지점이 된다.
    fireEvent.blur(scenes[3]!, { relatedTarget: startLink() });
    expect(scenes.map((button) => button.tabIndex)).toEqual([-1, -1, -1, 0]);
  });

  it("주 행동은 마법사를 거치지 않고 새 웹툰 원고를 만들어 그 캔버스로 간다", async () => {
    launcher.startStudioQuickStartInBrowser.mockReturnValue("/studio/p/p1/d/d1?workspace=comic&uiMode=basic&startTool=draw");
    mount();
    // 스크립트가 늦게 뜨거나 새 탭으로 열 때는 시작 화면으로 간다.
    expect(startLink().getAttribute("href")).toBe("/create");
    fireEvent.click(startLink());
    await settleQuickDraw();
    expect(launcher.startStudioQuickStartInBrowser).toHaveBeenCalledExactlyOnceWith("webtoon");
    expect(screen.getByLabelText("location").textContent).toBe("/studio/p/p1/d/d1?workspace=comic&uiMode=basic&startTool=draw");
  });

  it("새 탭으로 여는 클릭에서는 작품을 만들지 않는다", async () => {
    mount();
    fireEvent.click(startLink(), { metaKey: true });
    await settleQuickDraw();
    expect(launcher.startStudioQuickStartInBrowser).not.toHaveBeenCalled();
  });

  it("4개 장면 탭에 도메인 안료 식별자(data-scene-tab)를 연결하고 포인터 이동 시 3D 틸트 변수를 갱신한다", () => {
    mount();
    const tabs = [...screen.getByRole("toolbar", { name: "작업 장면" }).querySelectorAll("button")];
    expect(tabs.map((btn) => btn.getAttribute("data-scene-tab"))).toEqual(["draw", "panel", "story", "finish"]);
    expect(startLink().className).toContain("fx-sheen");

    const hero = reel() as HTMLElement | null;
    if (!hero) throw new Error("reel element missing");
    vi.spyOn(hero, "getBoundingClientRect").mockReturnValue({
      x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, toJSON: () => ({}),
    });
    fireEvent.pointerMove(hero, { clientX: 800, clientY: 150, pointerType: "mouse" });
    fireEvent.pointerLeave(hero, { pointerType: "mouse" });
    expect(hero.getAttribute("data-tilt-active")).not.toBe("true");
  });

  it("새 작품을 저장하지 못하면 이유와 저장 없이 그리는 길을 주 행동 곁에 알린다", async () => {
    launcher.startStudioQuickStartInBrowser.mockImplementation(() => {
      throw new DOMException("Blocked test storage", "QuotaExceededError");
    });
    mount();
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(startLink());
    await settleQuickDraw();
    const notice = screen.getByRole("alert");
    expect(notice.textContent).toContain("새 작품을 저장하지 못했어요");
    expect(startLink().getAttribute("aria-describedby")).toBe(notice.id);
    expect(screen.getByRole("link", { name: "저장 없이 그려 보기" }).getAttribute("href")).toBe("/studio/canvas");
    expect(screen.getByLabelText("location").textContent).toBe("/");
  });

  it("최초 진입 시 서비스 정체성 배지를 한국어와 영어 로케일에 맞춰 표시한다", () => {
    mount();
    const pill = screen.getByTestId("home-hero-identity-pill");
    expect(pill.textContent).toContain("툰스튜디오");
    expect(pill.textContent).toContain("3D 배경");

    cleanup();
    useI18n.setState({ lang: "en" });
    mount();
    const enPill = screen.getByTestId("home-hero-identity-pill");
    expect(enPill.textContent).toContain("ToonStudio");
    expect(enPill.textContent).not.toMatch(/[가-힣]/u);
  });
});
