// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { WorkSummary } from "@/platform/creator-client";
import { useI18n } from "@/shared/lib/i18n";

import { SeriesEpisodeCadenceVisualHud } from "./SeriesEpisodeCadenceVisualHud";

function makeEpisode(overrides: Partial<WorkSummary> & { id: string }): WorkSummary {
  return {
    id: overrides.id,
    title: overrides.title ?? "1화",
    description: overrides.description ?? "",
    cover: overrides.cover ?? "",
    tags: overrides.tags ?? [],
    format: overrides.format ?? "cuttoon",
    titleId: overrides.titleId ?? null,
    status: overrides.status ?? "published",
    author: overrides.author ?? { id: "u-1", name: "작가", avatar: "" },
    likes: overrides.likes ?? 10,
    comments: overrides.comments ?? 2,
    views: overrides.views ?? 100,
    liked: overrides.liked ?? false,
    createdAt: overrides.createdAt ?? "2026-12-10T00:00:00Z",
    episodeNo: overrides.episodeNo ?? 1,
  };
}

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("SeriesEpisodeCadenceVisualHud", () => {
  it("회차별 조회 스파크 막대와 공개·초안 집계 및 추이 오디오 브리핑을 렌더링한다", () => {
    const episodes = [
      makeEpisode({ id: "ep-1", views: 120, status: "published" }),
      makeEpisode({ id: "ep-2", views: 180, status: "published" }),
      makeEpisode({ id: "ep-3", views: 60, status: "draft" }),
    ];

    const { container } = render(
      <SeriesEpisodeCadenceVisualHud seriesTitle="별빛 연대기" episodes={episodes} />,
    );

    expect(screen.getByTestId("series-episode-cadence-visual-hud")).toBeTruthy();
    expect(screen.getByText("공개 2화 · 평균 120 조회")).toBeTruthy();
    expect(screen.getByText("초안 1")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 36'] rect")).toHaveLength(3);

    const btn = screen.getByTestId("series-cadence-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 없이 영문 회차 추이 요약을 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <SeriesEpisodeCadenceVisualHud
        seriesTitle="Starlight Chronicle"
        episodes={[makeEpisode({ id: "ep-en", views: 90, status: "published" })]}
      />,
    );

    expect(screen.getByText("1 published · avg 90 views")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
