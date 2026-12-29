// @vitest-environment jsdom

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

import type { MembershipTier } from "../models/membership-model";
import { CreatorMembershipPage } from "./CreatorMembershipPage";

const tierBase = {
  creatorId: "creator-1",
  description: "",
  perks: ["early-access"] as const,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

const TIERS: readonly MembershipTier[] = [
  { ...tierBase, id: "tier-1", name: "후원 티어", monthlyPriceKrw: 4900, memberCount: 3, isActive: true },
  { ...tierBase, id: "tier-2", name: "준비 중 티어", monthlyPriceKrw: 9900, memberCount: 0, isActive: false },
];

vi.mock("@/domains/auth/public/session/auth-session-store", () => ({
  useSession: () => ({
    data: { user: { id: "creator-1", name: "작가" } },
    ready: true,
    status: "authenticated",
  }),
}));

vi.mock("../models/membership-store", () => ({
  listTiersByCreator: () => TIERS,
  subscribeMembershipStore: () => () => undefined,
}));

const initial = useI18n.getState();

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
});

afterEach(() => {
  cleanup();
  setStudioUiExperienceLevel("simple");
  useI18n.setState(initial);
});

describe("CreatorMembershipPage", () => {
  it("첫 화면에 독자에게 공개 중인 티어 수와 미리보기 앵커를 보여 준다", () => {
    const { container } = render(<CreatorMembershipPage />);
    // 전체 티어 2개 중 활성은 1개 — 통계 카드의 전체 수와 다른 '공개 중' 상태가 첫 화면의 주인공이다.
    expect(screen.getByText(/후원 등급 1개가 공개 중이에요/)).toBeTruthy();
    const anchor = screen.getByRole("link", { name: "독자 뷰 전체 미리보기" });
    expect(anchor.getAttribute("href")).toBe("#creator-membership-preview");
    expect(container.querySelector("#creator-membership-preview")).not.toBeNull();
  });

  it("내부 REA 용어나 경쟁사 상표 없이 실제 티어와 수익화 메뉴만 렌더링한다", () => {
    const { container } = render(<CreatorMembershipPage />);
    expect(screen.queryByTestId("creator-membership-rea-churn-bar")).toBeNull();
    const text = container.textContent ?? "";
    expect(text).not.toContain("REA");
    expect(text).not.toContain("Pixiv Fanbox");
    expect(text).not.toContain("Patreon");
    expect(text).not.toContain("Naver Preview");
    expect(text).not.toContain("Kakao Wait-Free");
    expect(screen.getAllByText("후원 티어")[0]?.closest("details")).toBeNull();
    expect(TIERS[0].monthlyPriceKrw).toBe(4900);
  });

  it("영어 로케일(en)에서 페이지 상단 및 수익화 메뉴가 영어로 표시된다", () => {
    useI18n.setState({ lang: "en" });
    render(<CreatorMembershipPage />);
    expect(screen.getByText("Monetization menu")).toBeTruthy();
    expect(screen.getByTestId("creator-membership-annual-projection").textContent).toContain("KRW");
  });

  it("표시 밀도를 simple에서 expert로 전환하면 후원 등급 계단 공시가 리마운트 없이 동기화된다", () => {
    const { container } = render(<CreatorMembershipPage />);

    const ladderDisclosure = screen.getByTestId("creator-membership-ladder-disclosure") as HTMLDetailsElement;
    const ladderBefore = screen.getByTestId("membership-tier-visual-ladder");
    const previewDetails = container.querySelector("#creator-membership-preview details") as HTMLDetailsElement | null;

    expect(ladderDisclosure.open).toBe(false);
    expect(ladderDisclosure.className).toContain("group/tier-ladder");
    expect(ladderDisclosure.className).toContain("border-y");
    expect(ladderDisclosure.className).not.toContain("rounded-2xl");
    expect(previewDetails?.className).toContain("group/tier-preview");
    expect(previewDetails?.className).toContain("border-y");
    expect(previewDetails?.className).not.toContain("rounded-2xl");
    expect(screen.getByTestId("creator-membership-annual-projection")).toBeTruthy();
    expect(screen.getByText("수익화 메뉴")).toBeTruthy();

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    expect(ladderDisclosure.open).toBe(true);
    expect(screen.getByTestId("membership-tier-visual-ladder")).toBe(ladderBefore);
    expect(screen.getByTestId("creator-membership-annual-projection")).toBeTruthy();

    act(() => {
      setStudioUiExperienceLevel("simple");
    });

    expect(ladderDisclosure.open).toBe(false);
    expect(screen.getByTestId("membership-tier-visual-ladder")).toBe(ladderBefore);
  });
});
