// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SceneHead } from "./scene/SceneHead";
import { RoutePurposeScene } from "./RoutePurposeScene";
import { SiteRouteExperienceBoundary } from "./SiteRouteExperienceBoundary";

import { resolveSiteRouteExperience } from "@/shared/lib/site-route-experience";
import { resolveSiteRouteVisual } from "@/shared/lib/site-route-visual";
import { useTheme } from "@/shared/lib/theme";

let intersection: (visible: boolean) => void;
let preferenceChanged: () => void;
let reducedMotion = false;
const originalTheme = useTheme.getState().resolvedTheme;

beforeEach(() => {
  reducedMotion = false;
  vi.stubGlobal("IntersectionObserver", class {
    constructor(callback: IntersectionObserverCallback) {
      intersection = (visible) => callback(
        [{ isIntersecting: visible } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver,
      );
    }
    observe() { intersection(true); }
    disconnect() {}
  });
  vi.stubGlobal("matchMedia", () => ({
    get matches() { return reducedMotion; },
    addEventListener: (_event: string, callback: () => void) => { preferenceChanged = callback; },
    removeEventListener: vi.fn(),
  }));
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useTheme.setState({ resolvedTheme: originalTheme });
  for (const key of ["routeVisualKind", "routeVisualMotion", "routePurposeScene"]) {
    delete document.documentElement.dataset[key];
  }
});

it("그림 머리가 있는 화면에서는 귀퉁이 단추 안으로 들어가 띠가 따로 보이지 않는다", async () => {
  render(
    <MemoryRouter>
      <SceneHead scene="chase" size="strip" title="장바구니" />
      <RoutePurposeScene
        title="장바구니"
        locale="ko"
        experience={resolveSiteRouteExperience("/market/cart")}
        profile={resolveSiteRouteVisual("/market/cart")}
      />
    </MemoryRouter>,
  );
  const corner = screen.getByRole("button", { name: /소개/u });
  expect(corner.getAttribute("aria-expanded")).toBe("false");
  const card = document.querySelector('[data-slot="route-introduction"]');
  const panel = card?.closest(".scene-head .page-extras__panel");
  expect(panel?.getAttribute("data-open")).toBe("false");
  fireEvent.click(corner);
  expect(panel?.getAttribute("data-open")).toBe("true");
  // 단추 안에서는 상자를 또 펼치지 않고 쓰임 한 줄과 세 걸음만 바로 보인다.
  expect(card?.querySelector("details, video, img")).toBeNull();
  expect(card?.querySelectorAll("li")).toHaveLength(resolveSiteRouteVisual("/market/cart").layers.length);
  corner.focus();
  fireEvent.keyDown(corner, { key: "Escape" });
  expect(panel?.getAttribute("data-open")).toBe("false");
  expect(document.activeElement).toBe(corner);
});

/** 그림 머리가 없는 화면의 접힌 띠. 안쪽을 보는 시험은 사용자처럼 먼저 펼친다. */
function scene(pathname: string, open = true) {
  const view = render(
    <RoutePurposeScene
      title="페이지 제목"
      locale="ko"
      experience={resolveSiteRouteExperience(pathname)}
      profile={resolveSiteRouteVisual(pathname)}
    />,
  );
  const strip = view.container.querySelector<HTMLDetailsElement>("details.route-purpose-scene-disclosure");
  if (open && strip) {
    strip.open = true;
    fireEvent(strip, new Event("toggle"));
  }
  return view;
}

describe("route purpose scene", () => {
  it("starlight 안내 아트가 실패하면 가로 16:9 미리보기 프로필로 복구한다", () => {
    useTheme.setState({ resolvedTheme: "starlight" });
    const path = "/studio/manual/getting-started";
    const result = scene(path);
    const artwork = result.container.querySelector("figure img");
    expect(artwork?.getAttribute("src")).toBe("/brand/manuscript-cards/sketch-to-ink-wide.svg");
    if (!artwork) throw new Error("페이지 안내 아트가 없습니다.");
    fireEvent.error(artwork);
    const profile = resolveSiteRouteVisual(path);
    expect(artwork.getAttribute("src")).toBe(profile.previewImage);
    expect(result.container.querySelector('[data-route-visual-kind="learn"]')).not.toBeNull();
  });

  it.each(["aurora", "blossom", "dark", "light", "graphite", "midnight", "sepia", "contrast"] as const)("%s 안내 아트는 가로 16:9 미리보기 에셋을 따른다", (theme) => {
    useTheme.setState({ resolvedTheme: theme });
    const result = scene("/discover");
    const profile = resolveSiteRouteVisual("/discover");
    expect(profile.previewImage).toMatch(/^\/brand\/atelier-editorial\/.+\.webp$/u);
    expect(result.container.querySelector("figure img")?.getAttribute("src")).toBe(profile.previewImage);
  });

  it("가로 미리보기 이미지가 실패하면 기본 프로필 이미지로 복구하고 모두 실패하면 깨진 img를 숨긴다", () => {
    useTheme.setState({ resolvedTheme: "light" });
    const profile = resolveSiteRouteVisual("/discover");
    const result = scene("/discover");
    const firstImg = result.container.querySelector("figure img");
    expect(firstImg?.getAttribute("src")).toBe(profile.previewImage);
    if (!firstImg) throw new Error("안내 이미지가 없습니다.");
    fireEvent.error(firstImg);
    expect(result.container.querySelector("figure img")?.getAttribute("src")).toBe(profile.image);
    fireEvent.error(result.container.querySelector("figure img")!);
    expect(result.container.querySelector("figure img")).toBeNull();
  });

  it("explains a page through its purpose and three-step visual story", () => {
    const result = scene("/discover");
    const region = screen.getByRole("region", { name: "페이지 제목 화면 안내" });
    expect(region.getAttribute("data-route-visual-kind")).toBe("discover");
    expect(screen.getByText("작품·정보 탐색")).not.toBeNull();
    expect(screen.getByText("작품과 소재, 정보를 찾아 다음 작업에 써요.")).not.toBeNull();
    expect(screen.getByTestId("route-purpose-quick-flow").textContent).toContain("1.");
    expect(result.container.querySelector("summary [data-visual-purpose]")?.getAttribute("data-visual-purpose")).toBe("community");
    expect(result.container.querySelector("summary")?.textContent).not.toMatch(/STAGE/u);
    expect(screen.getByTestId("route-purpose-kinetic-vector")).not.toBeNull();
    expect(result.container.querySelectorAll(".route-purpose-scene__card")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "페이지 모션 일시정지" })).not.toBeNull();
  });

  it("오프라인 연결 안내는 창작 단계 배지를 생략하고 다른 페이지의 기본 배지는 유지한다", () => {
    const offline = scene("/offline");
    expect(screen.getByText("연결·기기 보관")).not.toBeNull();
    expect(offline.container.querySelector(".nb-site-purpose-pill")).toBeNull();
    expect(screen.getByTestId("route-purpose-quick-flow").textContent).toContain("기기 보관");
    expect(offline.container.querySelector("figure img")).not.toBeNull();
    expect(offline.container.querySelector("video")).toBeNull();
    expect(resolveSiteRouteVisual("/offline").video).toBeUndefined();
    offline.unmount();
    const discover = scene("/discover");
    expect(discover.container.querySelector(".nb-site-purpose-pill")?.textContent).toBe("STAGE 01 · 작품 발견");
  });

  it("pauses offscreen and through the visible motion control", () => {
    const result = scene("/story-lab");
    const region = result.container.querySelector<HTMLElement>("[data-route-visual-kind]")!;
    expect(region.dataset.routeVisualRunning).toBe("true");
    act(() => intersection(false));
    expect(region.dataset.routeVisualRunning).toBe("false");
    act(() => intersection(true));
    fireEvent.click(screen.getByRole("button", { name: "페이지 모션 일시정지" }));
    expect(region.dataset.routeVisualRunning).toBe("false");
    expect(screen.getByRole("button", { name: "페이지 모션 재생" })).not.toBeNull();
  });

  it("keeps the poster visible until motion video can play", () => {
    const result = scene("/studio/new");
    const video = result.container.querySelector<HTMLVideoElement>("video")!;
    expect(video.dataset.ready).toBe("false");
    fireEvent.canPlay(video);
    expect(video.dataset.ready).toBe("true");
  });

  it("loops only the route-specific film chapter", () => {
    const result = scene("/studio/new");
    const profile = resolveSiteRouteVisual("/studio/new");
    const video = result.container.querySelector<HTMLVideoElement>("video")!;
    video.currentTime = profile.video!.endSeconds;
    fireEvent.timeUpdate(video);
    expect(video.currentTime).toBe(profile.video!.startSeconds);
  });

  it("removes video and controls when reduced motion becomes active", () => {
    const result = scene("/studio/new");
    expect(result.container.querySelector("video")).not.toBeNull();
    reducedMotion = true;
    act(() => preferenceChanged());
    expect(result.container.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: /페이지 모션/u })).toBeNull();
    expect(result.container.querySelector("figure img")).not.toBeNull();
  });
});

describe("route visual boundary", () => {
  it("공개 마켓의 메타데이터는 유지하고 자체 표제 앞에 공통 안내를 쌓지 않는다", async () => {
    const result = render(
      <MemoryRouter initialEntries={["/market/browse"]}>
        <SiteRouteExperienceBoundary routeTitle="소재 마켓">
          <main>시장 내용</main>
        </SiteRouteExperienceBoundary>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.documentElement.dataset.routeVisualKind).toBe("assets");
    });
    expect(document.documentElement.dataset.routeVisualKind).toBe("assets");
    expect(document.documentElement.dataset.routeVisualMotion).toBe("stack");
    expect(document.documentElement.dataset.routePurposeScene).toBe("false");
    expect(result.container.querySelector('[data-route-visual-kind="assets"]')).toBeNull();
    expect(screen.getByText("시장 내용")).not.toBeNull();
  });

  it("lets the visual creator home own the first-screen story without a duplicate guide card", () => {
    const result = render(
      <MemoryRouter initialEntries={["/"]}>
        <SiteRouteExperienceBoundary routeTitle="툰스튜디오">
          <main>홈 히어로</main>
        </SiteRouteExperienceBoundary>
      </MemoryRouter>,
    );
    expect(result.container.querySelector("[data-route-visual-kind]")).toBeNull();
    expect(document.documentElement.dataset.routePurposeScene).toBe("false");
    expect(screen.getByText("홈 히어로")).not.toBeNull();
  });

  it.each(["/studio/canvas", "/studio/bg3d", "/studio/p/demo/d/page-1", "/admin", "/brush-lab"])("does not cover the editor shell at %s", (path) => {
    const result = render(
      <MemoryRouter initialEntries={[path]}>
        <SiteRouteExperienceBoundary routeTitle="편집기">
          <main>편집기 내용</main>
        </SiteRouteExperienceBoundary>
      </MemoryRouter>,
    );
    expect(result.container.querySelector("[data-route-visual-kind]")).toBeNull();
    expect(document.documentElement.dataset.routePurposeScene).toBe("false");
    expect(screen.getByText("편집기 내용")).not.toBeNull();
  });

  it.each([
    ["/studio/new", "create", false],
    ["/studio/p/demo/production", "production", false],
    ["/studio/manual/getting-started", "learn", true],
  ] as const)("keeps metadata and respects compact task ownership at %s", async (path, kind, guided) => {
    const result = render(
      <MemoryRouter initialEntries={[path]}>
        <SiteRouteExperienceBoundary routeTitle="스튜디오 안내">
          <main>스튜디오 내용</main>
        </SiteRouteExperienceBoundary>
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(document.documentElement.dataset.routeVisualKind).toBe(kind);
      expect(document.documentElement.dataset.routePurposeScene).toBe(String(guided));
      expect(Boolean(result.container.querySelector(`[data-route-visual-kind="${kind}"]`))).toBe(guided);
      if (guided) {
        const disclosure = result.container.querySelector<HTMLDetailsElement>(".route-purpose-scene-disclosure");
        expect(disclosure).not.toBeNull();
        expect(disclosure?.open).toBe(false);
      }
      expect(screen.getByText("스튜디오 내용")).not.toBeNull();
    });
  });
});
