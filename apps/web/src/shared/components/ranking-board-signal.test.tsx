// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { SignalWorkbench } from "./ranking-board-signal";
import { completeRankingInsights } from "./ranking-insights";

import type { RankingMeta } from "./ranking-board-types";

const partialMeta = {
  generatedAt: "2026-12-22T12:26:56.424Z",
  refreshSeconds: 60,
  total: 60234,
  reliability: { confidence: 64, level: "medium", label: "보통", fallbackReason: null },
} as unknown as RankingMeta;

describe("SignalWorkbench", () => {
  afterEach(cleanup);

  it("서버가 1위 작품만 보내도 화면이 깨지지 않고 없는 신호는 감춘다", () => {
    const insights = completeRankingInsights({ leader: { title: "마음의소리", rank: 1, score: 10 } });
    const { container } = render(<SignalWorkbench insights={insights} meta={partialMeta} />);

    expect(screen.getByText("보통")).toBeTruthy();
    expect(screen.queryByText("급상승")).toBeNull();
    expect(screen.queryByText("점수 간격")).toBeNull();
    expect(screen.queryByText("근거")).toBeNull();
    expect(container.textContent).not.toContain("판타지");
  });

  it("신호가 오면 장르 비중과 급상승을 보여 준다", () => {
    const insights = completeRankingInsights({
      topGenres: [{ name: "로맨스", count: 12, share: 60 }],
      rising: { title: "항구의 편지", delta: 4, rank: 7 },
      scoreSpread: 120,
    });
    render(<SignalWorkbench insights={insights} meta={{ ...partialMeta, reliability: { ...partialMeta.reliability, basis: ["조회수"] } }} />);

    expect(screen.getByText("로맨스 60%")).toBeTruthy();
    expect(screen.getByText("항구의 편지")).toBeTruthy();
    expect(screen.getByText("#7 · +4")).toBeTruthy();
    expect(screen.getByText("점수 간격")).toBeTruthy();
    expect(screen.getByText("조회수")).toBeTruthy();
  });
});
