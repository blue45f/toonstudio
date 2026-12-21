// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { MembershipTier } from "../models/membership-model";
import { MembershipTierVisualLadder } from "./MembershipTierVisualLadder";

afterEach(() => {
  cleanup();
});

const SAMPLE_TIERS: readonly MembershipTier[] = [
  {
    id: "tier-1",
    creatorId: "creator-1",
    name: "새벽 잉크",
    description: "작업 일지 공개",
    monthlyPriceKrw: 3_900,
    perks: ["behind-scenes"],
    memberCount: 12,
    isActive: true,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  },
  {
    id: "tier-2",
    creatorId: "creator-1",
    name: "스튜디오 패스",
    description: "선공개 회차 열람",
    monthlyPriceKrw: 9_900,
    perks: ["early-access", "exclusive-download"],
    memberCount: 5,
    isActive: true,
    createdAt: "2026-10-02T00:00:00.000Z",
    updatedAt: "2026-10-02T00:00:00.000Z",
  },
];

describe("MembershipTierVisualLadder", () => {
  it("후원 등급 계단 SVG 바 및 음성 요약 토글을 렌더링한다", () => {
    render(
      <MembershipTierVisualLadder
        tiers={SAMPLE_TIERS}
        monthlyRecurring={96_300}
        isKo={true}
      />,
    );

    const ladder = screen.getByTestId("membership-tier-visual-ladder");
    expect(ladder.textContent).toContain("서포터 17명");
    expect(ladder.querySelectorAll("svg rect")).toHaveLength(2);

    const btn = screen.getByTestId("membership-ladder-voice-btn");
    expect(btn.className).toContain("min-h-11");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영어(en) 모드에서 한글 라벨이 섞이지 않고 빈 배열에서는 렌더링하지 않는다", () => {
    const { rerender, container } = render(
      <MembershipTierVisualLadder
        tiers={[
          { ...SAMPLE_TIERS[0]!, name: "Ink Supporter" },
        ]}
        monthlyRecurring={46_800}
        isKo={false}
      />,
    );

    expect(screen.getByTestId("membership-tier-visual-ladder").textContent).not.toMatch(/[가-힣]/u);

    rerender(
      <MembershipTierVisualLadder
        tiers={[]}
        monthlyRecurring={0}
        isKo={false}
      />,
    );
    expect(container.firstChild).toBeNull();
  });
});
