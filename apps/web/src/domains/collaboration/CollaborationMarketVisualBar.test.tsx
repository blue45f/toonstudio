// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import type { CollaborationPost } from "@toonstudio/contracts/collaboration";

import { CollaborationMarketVisualBar } from "./CollaborationMarketVisualBar";
import { useI18n } from "@/shared/lib/i18n";

function makePost(overrides: Partial<CollaborationPost>): CollaborationPost {
  return {
    id: overrides.id ?? "post-1",
    title: overrides.title ?? "주간 연재 선화 어시 모집",
    author: overrides.author ?? { id: "u-1", name: "작가A" },
    type: overrides.type ?? "team",
    role: overrides.role ?? "ink",
    payType: overrides.payType ?? "paid",
    workMode: overrides.workMode ?? "remote",
    status: overrides.status ?? "open",
    version: overrides.version ?? 1,
    hidden: overrides.hidden ?? false,
    saved: overrides.saved ?? false,
    expired: overrides.expired ?? false,
    createdAt: overrides.createdAt ?? "2026-12-01T00:00:00Z",
    updatedAt: overrides.updatedAt ?? "2026-12-01T00:00:00Z",
    details: overrides.details ?? {
      deadline: "",
      location: "",
      genre: "",
      tools: ["ToonStudio"],
      portfolioUrl: "",
      description: "선화 보조",
      compensation: "",
      terms: "",
      deliverables: "선화 레이어",
      budgetMin: 5000,
      budgetMax: 8000,
      budgetUnit: "cut",
    },
  };
}

afterEach(() => {
  useI18n.setState({ lang: "ko" });
  cleanup();
});

describe("CollaborationMarketVisualBar", () => {
  it("공고 유형 분포 막대와 유급·원격 비율, 오디오 브리핑 토글을 렌더링한다", () => {
    const posts: CollaborationPost[] = [
      makePost({ id: "p-1", type: "team", payType: "paid", workMode: "remote", status: "open" }),
      makePost({ id: "p-2", type: "commission", payType: "negotiable", workMode: "remote", status: "open" }),
      makePost({ id: "p-3", type: "available", payType: "volunteer", workMode: "onsite", status: "closed" }),
    ];

    const { container } = render(<CollaborationMarketVisualBar posts={posts} />);
    expect(screen.getByTestId("collaboration-market-visual-bar")).toBeTruthy();
    expect(screen.getByText("모집 중 2/3")).toBeTruthy();
    expect(screen.getByText("유급·협의 67%")).toBeTruthy();
    expect(screen.getByText("원격 67%")).toBeTruthy();
    expect(container.querySelectorAll("svg[viewBox='0 0 360 12'] rect")).toHaveLength(3);

    const btn = screen.getByTestId("collaboration-market-audio-btn");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(btn);
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("영문 로케일에서 한글 잔존 없이 영문 지표를 표시한다", () => {
    useI18n.setState({ lang: "en" });
    const { container } = render(
      <CollaborationMarketVisualBar posts={[makePost({ id: "p-en", type: "team" })]} />,
    );
    expect(screen.getByText("Open 1/1")).toBeTruthy();
    expect(/[가-힣]/u.test(container.textContent ?? "")).toBe(false);
  });
});
