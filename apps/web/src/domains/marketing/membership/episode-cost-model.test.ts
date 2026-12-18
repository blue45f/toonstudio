// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { MemoryRouter } from "react-router-dom";

import { useI18n } from "@/shared/lib/i18n";

import {
  estimateEpisodeCost,
  FREE_ENTRY_DISPLAY,
  summarizeEpisodeCostMeasurement,
  TRUST_POLICY_ITEMS,
} from "./episode-cost-model";
import { TrustAndEpisodeCostSection } from "./TrustAndEpisodeCostSection";

const original = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: original });
});

describe("회차 단가 모델", () => {
  it("단가 카탈로그 기준값으로 컷당·회차당을 계산하고 실측 전으로 표시한다", () => {
    const estimate = estimateEpisodeCost({ cutCount: 40 });
    expect(estimate.creditsPerCut).toBe(8);
    expect(estimate.storyboardCredits).toBe(10);
    expect(estimate.episodeCredits).toBe(330);
    expect(estimate.episodeKrw).toBe(3_300);
    expect(estimate.measured).toBe(false);
  });

  it("재생성 횟수를 컷당 단가에 반영한다", () => {
    expect(
      estimateEpisodeCost({ cutCount: 10, regenerationsPerCut: 1 }).episodeCredits,
    ).toBe(170);
  });

  it("실측 표본이 없으면 요약을 만들지 않는다", () => {
    expect(summarizeEpisodeCostMeasurement([])).toBeNull();
    expect(
      summarizeEpisodeCostMeasurement([{ chargedCredits: -1, cutCount: 0 }]),
    ).toBeNull();
  });

  it("실제 정산 표본의 중앙값을 낸다", () => {
    expect(
      summarizeEpisodeCostMeasurement([
        { chargedCredits: 320, cutCount: 40 },
        { chargedCredits: 360, cutCount: 40 },
        { chargedCredits: 400, cutCount: 50 },
      ]),
    ).toEqual({
      sampleCount: 3,
      medianCreditsPerCut: 8,
      medianEpisodeCredits: 360,
    });
  });
});

describe("신뢰 규정과 무료 진입 표시", () => {
  it("사업 결정 항목이 전부 확정 상태다", () => {
    const byId = Object.fromEntries(TRUST_POLICY_ITEMS.map((item) => [item.id, item]));
    for (const id of ["training", "failure-refund", "commercial", "credit-expiry", "shutdown-export", "market-split", "api-limits"]) {
      expect(byId[id]?.status).toBe("confirmed");
    }
    expect(byId.commercial?.bodyKo).toContain("베타 기간이라 실결제가 없어요");
    expect(byId["credit-expiry"]?.bodyKo).toContain("90일 이월");
    expect(byId["shutdown-export"]?.bodyKo).toContain("180일");
    expect(byId["market-split"]?.bodyKo).toContain("창작자 70%");
  });

  it("무료 진입 수치는 정책 정본에서 가져오고 결제는 꺼져 있다", () => {
    expect(FREE_ENTRY_DISPLAY.cardRequired).toBe(false);
    expect(FREE_ENTRY_DISPLAY.planningStageCredits).toBe(0);
    expect(FREE_ENTRY_DISPLAY.monthlyIncludedCredits).toBe(500);
    expect(FREE_ENTRY_DISPLAY.dailyCreditLimit).toBe(150);
    expect(FREE_ENTRY_DISPLAY.generationCooldownSeconds).toBe(30);
    expect(FREE_ENTRY_DISPLAY.paymentsEnabled).toBe(false);
  });

  it("화면에 실측 전 표시를 그대로 보여주고 확정 필요는 없다", () => {
    render(createElement(MemoryRouter, null, createElement(TrustAndEpisodeCostSection)));
    expect(screen.getByText(/카드 등록 없이 시작해요/u)).toBeTruthy();
    expect(screen.getByText(/실측 전 모델값/u)).toBeTruthy();
    expect(screen.queryAllByText("확정 필요").length).toBe(0);
    expect(screen.getByText("330 크레딧")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "100컷" }));
    expect(screen.getByText("810 크레딧")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /결제|구매/u })).toBeNull();
  });
});
