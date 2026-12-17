import { describe, expect, it } from "vitest";

import {
  ACTIVITY_POINT_POLICIES,
  automaticCreatorLevel,
  estimateCreditCost,
  evaluateFreeEntryUse,
  FREE_ENTRY_POLICY,
  isFreeEntryGenerationFeature,
  highestMembershipPlan,
  MEMBERSHIP_ECONOMY_POLICY,
  membershipPolicy,
  REWARD_MILESTONES,
} from "./membership-wallet";

describe("membership wallet policy", () => {
  it("selects the highest active membership plan", () => {
    expect(highestMembershipPlan(["free", "creator", "pro"])).toBe("pro");
    expect(highestMembershipPlan([])).toBe("free");
  });

  it("separates membership credits from reward points while payments stay off", () => {
    expect(MEMBERSHIP_ECONOMY_POLICY.publicAsset).toBe("reward_point");
    expect(MEMBERSHIP_ECONOMY_POLICY.studioCreditsEnabled).toBe(true);
    expect(MEMBERSHIP_ECONOMY_POLICY.membershipCreditsEnabled).toBe(true);
    expect(MEMBERSHIP_ECONOMY_POLICY.creditPurchasesEnabled).toBe(false);
    expect(MEMBERSHIP_ECONOMY_POLICY.paymentsEnabled).toBe(false);
    expect(MEMBERSHIP_ECONOMY_POLICY.pointExpiryDays).toBe(365);
    expect(ACTIVITY_POINT_POLICIES["creator.work.published"].points).toBe(100);
    expect(ACTIVITY_POINT_POLICIES["community.comment.created"].dailyGrantLimit).toBe(10);
  });

  it("grants the welcome milestone once at 100P, below the first-public-work milestone", () => {
    expect(REWARD_MILESTONES.welcome).toEqual({
      points: 100,
      label: "신규 가입 웰컴",
    });
    expect(REWARD_MILESTONES.welcome.points).toBe(
      REWARD_MILESTONES["profile-complete"].points,
    );
    expect(REWARD_MILESTONES.welcome.points).toBeLessThan(
      REWARD_MILESTONES["first-public-work"].points,
    );
  });

  it("derives creator level from verified, published and activity signals", () => {
    expect(automaticCreatorLevel({
      verifiedCreator: false,
      publishedWorks: 99,
      activityPoints: 99_999,
    })).toBe("new");
    expect(automaticCreatorLevel({
      verifiedCreator: true,
      publishedWorks: 0,
      activityPoints: 0,
    })).toBe("verified");
    expect(automaticCreatorLevel({
      verifiedCreator: true,
      publishedWorks: 5,
      activityPoints: 1_500,
    })).toBe("trusted");
    expect(automaticCreatorLevel({
      verifiedCreator: true,
      publishedWorks: 20,
      activityPoints: 5_000,
    })).toBe("professional");
  });

  it("keeps future credit cost estimates bounded", () => {
    expect(estimateCreditCost("ai.image.generate")).toBe(8);
    expect(estimateCreditCost("ai.3d.generate")).toBe(20);
    expect(estimateCreditCost("ai.video.generate", 20)).toBe(500);
    expect(estimateCreditCost("ai.text.generate", 0)).toBe(1);
  });

  it("tiers storage, upload and collaboration limits from one policy source", () => {
    const free = membershipPolicy("free");
    const creator = membershipPolicy("creator");
    const team = membershipPolicy("team");

    expect(creator.entitlements["storage.bytes"]).toBeGreaterThan(
      free.entitlements["storage.bytes"] as number,
    );
    expect(creator.entitlements["upload.file.maxBytes"]).toBeGreaterThan(
      free.entitlements["upload.file.maxBytes"] as number,
    );
    expect(team.entitlements["collaboration.members"]).toBeGreaterThan(
      creator.entitlements["collaboration.members"] as number,
    );
    expect(free.entitlements["storage.bytes"]).toBe(10_000_000_000);
    expect(creator.entitlements["storage.bytes"]).toBe(100_000_000_000);
    expect(team.entitlements["storage.bytes"]).toBe(1_000_000_000_000);
    expect(free.entitlements["credit.monthlyIncluded"]).toBe(500);
    expect(free.entitlements["storage.warningRatio"]).toBe(0.8);
  });

  it("keeps planning free and bounds free generation by limits and cooldown", () => {
    expect(FREE_ENTRY_POLICY.cardRequired).toBe(false);
    expect(FREE_ENTRY_POLICY.monthlyIncludedCredits).toBe(500);
    expect(FREE_ENTRY_POLICY.dailyCreditLimit).toBe(150);
    expect(isFreeEntryGenerationFeature("ai.image.generate")).toBe(true);
    expect(isFreeEntryGenerationFeature("ai.text.generate")).toBe(false);
    expect(evaluateFreeEntryUse({
      stage: "planning", requestedCredits: 8,
      usedTodayCredits: 150, usedThisMonthCredits: 500, nowMs: 0,
    })).toEqual({ allowed: true, credits: 0 });
    expect(evaluateFreeEntryUse({
      stage: "generation", requestedCredits: 8,
      usedTodayCredits: 0, usedThisMonthCredits: 0,
      lastGenerationAtMs: 0, nowMs: 10_000,
    })).toEqual({ allowed: false, reason: "cooldown", retryAfterSeconds: 20 });
    expect(evaluateFreeEntryUse({
      stage: "generation", requestedCredits: 8,
      usedTodayCredits: 145, usedThisMonthCredits: 0, nowMs: 100_000,
    })).toEqual({ allowed: false, reason: "daily-limit", retryAfterSeconds: null });
    expect(evaluateFreeEntryUse({
      stage: "generation", requestedCredits: 8,
      usedTodayCredits: 0, usedThisMonthCredits: 495, nowMs: 100_000,
    })).toEqual({ allowed: false, reason: "monthly-limit", retryAfterSeconds: null });
    expect(evaluateFreeEntryUse({
      stage: "generation", requestedCredits: 8,
      usedTodayCredits: 0, usedThisMonthCredits: 0,
      lastGenerationAtMs: 0, nowMs: 31_000,
    })).toEqual({ allowed: true, credits: 8 });
  });
});
