// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { useI18n } from "@/shared/lib/i18n";
import { HOME_SAMPLE_REVIEW_STEPS } from "./home-bands-content";
import { HomeSampleReviewFlow } from "./HomeSampleReviewFlow";

const original = useI18n.getState().lang;

beforeEach(() => {
  useI18n.setState({ lang: "ko" });
});

afterEach(() => {
  cleanup();
  useI18n.setState({ lang: original });
});

describe("홈 샘플 회차 체험 동선", () => {
  it("샘플 열기, 컷 의견, 버전·공유 확인 순서로 기존 샘플 화면에 잇는다", () => {
    expect(HOME_SAMPLE_REVIEW_STEPS.map((step) => step.href)).toEqual([
      "/production/projects/sample-project/overview",
      "/production/projects/sample-project/episodes/episode-12",
      "/production/projects/sample-project/manuscripts",
    ]);
  });

  it("세 단계 링크와 샘플 발급 한계를 함께 보여 준다", () => {
    render(
      <MemoryRouter>
        <HomeSampleReviewFlow />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link", { name: /샘플 회차 열기/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /컷에 수정 의견 남기기/u })).toBeTruthy();
    expect(screen.getByRole("link", { name: /버전과 공유 링크 확인/u })).toBeTruthy();
    expect(screen.getByText(/실제 공유 링크 발급은 내 프로젝트에서 해요/u)).toBeTruthy();
  });
});
