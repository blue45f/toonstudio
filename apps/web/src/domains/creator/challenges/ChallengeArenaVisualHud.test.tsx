// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { ChallengeSummary } from "@/platform/creator-client";
import { useI18n } from "@/shared/lib/i18n";

import { ChallengeArenaVisualHud } from "./ChallengeArenaVisualHud";

const SAMPLE_CHALLENGES: readonly ChallengeSummary[] = [
  {
    id: "c-1",
    slug: "open-theme",
    title: "새벽 골목",
    theme: "새벽 공기",
    startsAt: null,
    endsAt: null,
    state: "ongoing",
    entries: 15,
    createdAt: "2026-12-01T00:00:00Z",
  },
  {
    id: "c-2",
    slug: "urgent-theme",
    title: "첫눈 스케치",
    theme: "첫눈",
    startsAt: null,
    endsAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    state: "ongoing",
    entries: 9,
    createdAt: "2026-12-01T00:00:00Z",
  },
  {
    id: "c-3",
    slug: "past-theme",
    title: "가을 편지",
    theme: "가을",
    startsAt: null,
    endsAt: "2026-10-01T00:00:00Z",
    state: "ended",
    entries: 20,
    createdAt: "2026-09-20T00:00:00Z",
  },
];

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("ChallengeArenaVisualHud", () => {
  it("진행 여유·마감 임박·종료 3단 분포 막대와 누적 참여작 및 오디오 브리핑을 표시한다", () => {
    const { container } = render(<ChallengeArenaVisualHud challenges={SAMPLE_CHALLENGES} />);

    expect(screen.getByTestId("challenge-arena-visual-hud")).toBeTruthy();
    expect(screen.getByText("열린 주제 2개 · 누적 참여작 44편")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 10'] rect")).toHaveLength(3);

    const btn = screen.getByTestId("challenge-arena-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 챌린지 집계를 출력한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(<ChallengeArenaVisualHud challenges={SAMPLE_CHALLENGES} />);

    expect(screen.getByText("2 open · 44 total entries")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
