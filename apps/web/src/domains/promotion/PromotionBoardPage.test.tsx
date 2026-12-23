// @vitest-environment jsdom
import { PROMOTION_KINDS, PROMOTION_STAGES } from "@toonstudio/contracts/promotion";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PromotionBoardPage } from "./PromotionBoardPage";

import { useI18n } from "@/shared/lib/i18n";

vi.mock("./use-promotion-feed", () => ({
  usePromotionFeed: () => ({
    page: { items: [], hasMore: false, canModerate: false },
    loading: false,
    moreLoading: false,
    error: null,
    refresh: vi.fn(),
    loadMore: vi.fn(),
  }),
}));

describe("PromotionBoardPage REA launch trailer & conversion funnel simulator", () => {
  beforeEach(() => {
    act(() => {
      useI18n.getState().setLang("ko");
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("renders the launch funnel bar and switches promo channels and hook windows in ko and en", () => {
    render(
      <MemoryRouter initialEntries={["/community/promote"]}>
        <PromotionBoardPage />
      </MemoryRouter>,
    );

    const bar = screen.getByTestId("promotion-rea-launch-funnel-bar");
    expect(bar).toBeTruthy();

    expect(screen.getByTestId("promotion-rea-channel-canvas-first-ep-hook").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("promotion-rea-hook-3sec-thumb-stop").getAttribute("aria-pressed")).toBe("true");

    const status = screen.getByTestId("promotion-rea-launch-funnel-status");
    expect(status.textContent).toContain("첫 화 직행 표지 카드");
    expect(status.textContent).toContain("3초 시선 멈춤 컷");
    expect(status.textContent).toContain("연재 홍보 참고 기준");

    fireEvent.click(screen.getByTestId("promotion-rea-channel-pixiv-comic-pv-reel"));
    expect(screen.getByTestId("promotion-rea-channel-pixiv-comic-pv-reel").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("promotion-rea-channel-canvas-first-ep-hook").getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("성우·모션 예고 숏폼");

    fireEvent.click(screen.getByTestId("promotion-rea-hook-15sec-cliffhanger"));
    expect(screen.getByTestId("promotion-rea-hook-15sec-cliffhanger").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("promotion-rea-hook-3sec-thumb-stop").getAttribute("aria-pressed")).toBe("false");
    expect(status.textContent).toContain("15초 핵심 대사·반전");

    act(() => {
      useI18n.getState().setLang("en");
    });

    expect(status.textContent).toContain("Voice & Motion Teaser Reel");
    expect(status.textContent).toContain("15s Key Line & Twist");
    expect(bar.textContent).not.toMatch(/[\uAC00-\uD7A3]/u);
  });

  it("maintains contrast (text-on-accent), group semantics (role=group), and 44px target (min-h-11 / data-own-control-size)", () => {
    const { container } = render(
      <MemoryRouter initialEntries={["/community/promote?channel=canvas-first-ep-hook&kind=trailer"]}>
        <PromotionBoardPage />
      </MemoryRouter>,
    );

    const shell = container.querySelector(".pc-shell");
    expect(shell?.hasAttribute("data-own-control-size")).toBe(true);

    const bar = screen.getByTestId("promotion-rea-launch-funnel-bar");
    expect(bar.hasAttribute("data-own-control-size")).toBe(true);

    expect(screen.getByRole("group", { name: "런칭 홍보 채널" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "예고편 핵심 구간" })).toBeTruthy();
    // 활동 단계와 소개 종류는 이름표 하나의 그림판에서 고르고, 고른 것이 이름표에 적힌다.
    const pick = screen.getByRole("button", { name: /소개 종류$/u });
    fireEvent.keyDown(pick, { key: "Enter" });
    const choices = screen.getAllByRole("menuitemcheckbox");
    expect(choices).toHaveLength(1 + Object.keys(PROMOTION_STAGES).length + Object.keys(PROMOTION_KINDS).length);
    expect(choices.filter((item) => item.getAttribute("aria-checked") === "true").map((item) => item.textContent)).toEqual([PROMOTION_KINDS.trailer]);
    expect(pick.textContent).toBe(PROMOTION_KINDS.trailer);
    fireEvent.click(screen.getByRole("menuitemcheckbox", { name: PROMOTION_STAGES.amateur }));
    expect(screen.getByRole("button", { name: /소개 종류$/u }).textContent).toBe(`${PROMOTION_STAGES.amateur} · ${PROMOTION_KINDS.trailer}`);

    fireEvent.click(screen.getByRole("button", { name: "거르기" }));
    expect(screen.getByRole("group", { name: "탐색 상세 필터" })).toBeTruthy();

    const activeChannelBtn = screen.getByTestId("promotion-rea-channel-canvas-first-ep-hook");
    expect(activeChannelBtn.className).toContain("text-on-accent");
    expect(activeChannelBtn.className).not.toContain("text-white");
    expect(activeChannelBtn.className).toContain("min-h-11");

    const activeHookBtn = screen.getByTestId("promotion-rea-hook-3sec-thumb-stop");
    expect(activeHookBtn.className).toContain("text-on-accent");
    expect(activeHookBtn.className).not.toContain("text-white");
    expect(activeHookBtn.className).toContain("min-h-11");
  });
});
