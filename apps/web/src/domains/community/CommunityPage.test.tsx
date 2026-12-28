// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";

import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import { CommunityPage, CommunityScopePage } from "./CommunityPage";

vi.mock("./components/fan-cafe-panel", () => ({
  FanCafePanel: (props: { targetLabel?: string }) => (
    <div data-testid="fan-cafe-panel">{props.targetLabel}</div>
  ),
}));
vi.mock("@/shared/seo/use-document-title", () => ({
  useDocumentTitle: () => undefined,
}));
vi.mock("./components/community-scope-directory", () => ({
  CommunityScopeDirectory: (props: { scope: string }) => (
    <div data-testid="scope-directory">{props.scope}</div>
  ),
}));

beforeEach(() => {
  localStorage.clear();
  setStudioUiExperienceLevel("simple");
});

afterEach(cleanup);

function renderScope(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/community/:scope" element={<CommunityScopePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("CommunityPage", () => {
  it("범위 탭과 통합 피드를 상단에 두고 보조 갈래·지원 도구는 개수 배지 접기 영역에 정리한다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/community?view=all"]}>
        <CommunityPage />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { level: 1, name: "커뮤니티" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "글쓰기" }).getAttribute("href")).toBe("/community/cafes");
    expect(screen.getByTestId("community-scope-tabs")).toBeTruthy();
    expect(screen.getByTestId("fan-cafe-panel").textContent).toBe("통합 커뮤니티 피드");
    expect(screen.getByRole("region", { name: "통합 커뮤니티 피드" })).toBeTruthy();

    // 보조 갈래 접기 영역: simple 모드 기본 닫힘 + tabular-nums 개수 배지 + 중첩 details 0건.
    const auxDisclosure = screen.getByTestId("community-auxiliary-disclosure") as HTMLDetailsElement;
    expect(auxDisclosure.open).toBe(false);
    expect(screen.getByTestId("community-auxiliary-disclosure-count").textContent).toBe("3");
    expect(screen.getByTestId("community-auxiliary-disclosure-count").className).toContain("tabular-nums");

    const doors = within(screen.getByRole("group", { name: "커뮤니티 갈래" })).getAllByRole("link");
    expect(doors.map((door) => [door.textContent, door.getAttribute("href")])).toEqual([
      ["대화", "/community/cafes"], ["홍보", "/community/promote/new"], ["구인", "/collaborate"],
    ]);

    // 홍보 공간은 그림 타일 문법으로 이어진다.
    expect(screen.getByRole("link", { name: /트레일러 상영관/ }).getAttribute("href")).toBe("/community/promote?kind=trailer");
    expect(screen.getByRole("heading", { name: "승격 리그 · 활동" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "작품 홍보 · 예고편" })).toBeTruthy();
    const supportBar = screen.getByTestId("community-rea-creator-showcase-bar");
    const supportSummary = supportBar.closest("details")?.querySelector("summary");
    expect(supportSummary?.textContent).toContain("창작 활동 지원 도구");
    expect(screen.getByTestId("community-rea-support-disclosure-count").textContent).toBe("5");
    expect(screen.getByTestId("community-rea-support-disclosure-count").className).toContain("tabular-nums");
    expect(supportBar.textContent).not.toMatch(/CARA|PIXIV|ARTSTATION|Skeb|VGen/iu);
    expect(within(supportBar).getByRole("link", { name: "스튜디오 어시스턴트 구인 매칭" }).getAttribute("href")).toBe("/team/recruiting");
    expect(within(supportBar).getByRole("link", { name: "창작자 멤버십·선공개 후원" }).getAttribute("href")).toBe("/creator/membership");
    expect(screen.queryByTestId("community-rea-interactive-workbench")).toBeNull();
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    // 범주 카드와 참여 길은 더보기 안에서 같은 목적지로 간다.
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "팬카페" }).getAttribute("href")).toBe("/community/pencafe");
    expect(screen.getByRole("menuitem", { name: "회원 카페" }).getAttribute("href")).toBe("/community/cafes");
    expect(screen.getByRole("menuitem", { name: "창작자 갤러리" }).getAttribute("href")).toBe("/showcase");
    expect(document.body.textContent).not.toMatch(/[📚🖋☕🫧]/u);
  });

  it("표시 밀도 simple/expert 전환 시 보조 접기 영역이 기본 닫힘/열림으로 동기화되고 중첩 details는 0건이다", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/community"]}>
        <CommunityPage />
      </MemoryRouter>,
    );

    const domainRoot = container.querySelector('[data-spectrum-domain="collab"]');
    const auxDisclosure = screen.getByTestId("community-auxiliary-disclosure") as HTMLDetailsElement;
    expect(domainRoot?.getAttribute("data-ui-experience")).toBe("simple");
    expect(auxDisclosure.open).toBe(false);
    expect(screen.getByTestId("community-auxiliary-disclosure-count").textContent).toBe("7");
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(domainRoot?.getAttribute("data-ui-experience")).toBe("expert");
    expect(auxDisclosure.open).toBe(true);
    expect(container.querySelectorAll("details details")).toHaveLength(0);

    act(() => {
      setStudioUiExperienceLevel("simple");
    });
    expect(auxDisclosure.open).toBe(false);
  });

  it("히어로 미디어는 중첩 테두리 카드 없이 평면 44px 알약 트리거로 자막 포함 플레이어를 펼친다", () => {
    render(
      <MemoryRouter initialEntries={["/community"]}>
        <CommunityPage />
      </MemoryRouter>,
    );

    const hero = screen.getByTestId("community-lounge-visual-hero");
    expect(hero.querySelectorAll("article")).toHaveLength(0);

    const bgmPill = screen.getByTestId("community-hero-media-pill-bgm");
    const guidePill = screen.getByTestId("community-hero-media-pill-guide");
    const reelPill = screen.getByTestId("community-hero-media-pill-reel");
    for (const pill of [bgmPill, guidePill, reelPill]) {
      expect(pill.className).toContain("min-h-11");
      expect(pill.className).toContain("rounded-full");
      expect(pill.getAttribute("aria-pressed")).toBe("false");
    }

    fireEvent.click(bgmPill);
    expect(bgmPill.getAttribute("aria-pressed")).toBe("true");
    const bgmPlayer = screen.getByTestId("community-hero-media-player-bgm");
    expect(bgmPlayer.className).not.toContain("bg-card");
    expect(bgmPlayer.querySelector('audio track[kind="captions"]')).toBeTruthy();

    fireEvent.click(guidePill);
    expect(bgmPill.getAttribute("aria-pressed")).toBe("false");
    expect(guidePill.getAttribute("aria-pressed")).toBe("true");
    const guidePlayer = screen.getByTestId("community-hero-media-player-guide");
    expect(guidePlayer.querySelector('audio track[kind="captions"]')).toBeTruthy();

    fireEvent.click(reelPill);
    expect(reelPill.getAttribute("aria-pressed")).toBe("true");
    const reelPlayer = screen.getByTestId("community-hero-media-player-reel");
    expect(reelPlayer.querySelector('video track[kind="captions"]')).toBeTruthy();

    fireEvent.click(reelPill);
    expect(reelPill.getAttribute("aria-pressed")).toBe("false");
    expect(screen.queryByTestId("community-hero-media-player-reel")).toBeNull();
  });
});

describe("CommunityScopePage", () => {
  it("renders a bilingual scope header for a valid scope", () => {
    renderScope("/community/pencafe");

    expect(screen.getByRole("heading", { level: 1, name: "팬카페 커뮤니티" })).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("button", { name: "더보기" }), { key: "Enter" });
    expect(screen.getByRole("menuitem", { name: "통합 커뮤니티로 이동" }).getAttribute("href")).toBe("/community");
    expect(screen.getByText("번역·편집·연재 운영 노하우를 함께 정리해요.")).toBeTruthy();
    expect(screen.getByTestId("scope-directory").textContent).toBe("pencafe");
  });

  it("renders a bilingual not-found state for an unknown scope", () => {
    renderScope("/community/unknown");

    expect(screen.getByRole("heading", { name: "없는 커뮤니티예요" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "통합 커뮤니티로 이동" }).getAttribute("href")).toBe("/community");
  });
});
