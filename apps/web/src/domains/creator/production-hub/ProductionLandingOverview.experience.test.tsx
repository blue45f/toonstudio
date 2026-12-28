// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { ProductionPersonalInboxItem, ProductionProjectSummary } from "./production-dashboard-api";
import { ProductionLandingOverview } from "./ProductionLandingOverview";

import { useI18n } from "@/shared/lib/i18n";
import { setStudioUiExperienceLevel } from "@/shared/lib/studio-ui-experience-level";

const PROJECTS: readonly ProductionProjectSummary[] = [
  {
    projectId: "p-1",
    workId: "w-1",
    title: "새벽의 펜",
    coverImageUrl: null,
    collaborationModel: "studio-production",
    revision: 1,
    updatedAt: "2026-10-01T00:00:00.000Z",
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
    healthScore: 80,
    activeEpisodeCount: 2,
    readyBufferCount: 1,
    criticalRiskCount: 1,
    overdueTaskCount: 0,
    blockedTaskCount: 1,
    unassignedTaskCount: 3,
    reviewTaskCount: 1,
    nextReleaseAt: null,
    forecastFinishAt: "2026-11-15T00:00:00.000Z",
    scheduleConfidencePercent: 78,
  },
  {
    projectId: "p-2",
    workId: "w-2",
    title: "잉크 골목",
    coverImageUrl: null,
    collaborationModel: "studio-production",
    revision: 1,
    updatedAt: "2026-10-01T00:00:00.000Z",
    access: { view: true, comment: true, edit: true, manage: true, owner: true, role: "owner" },
    healthScore: 60,
    activeEpisodeCount: 1,
    readyBufferCount: 0,
    criticalRiskCount: 2,
    overdueTaskCount: 1,
    blockedTaskCount: 0,
    unassignedTaskCount: 2,
    reviewTaskCount: 0,
    nextReleaseAt: null,
    forecastFinishAt: null,
    scheduleConfidencePercent: null,
  },
];

const INBOX: readonly ProductionPersonalInboxItem[] = [];

beforeEach(() => {
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  useI18n.setState({ lang: "ko" });
  setStudioUiExperienceLevel("simple");
});

describe("ProductionLandingOverview 표시 밀도 연동", () => {
  it("간편 모드에서는 보조 지표 줄과 상세 표를 접고, 전문가 모드에서 실제 집계와 확장 열을 바로 연다", () => {
    const { container } = render(
      <MemoryRouter>
        <ProductionLandingOverview projects={PROJECTS} inboxItems={INBOX} />
      </MemoryRouter>,
    );

    expect(screen.queryByTestId("production-expert-metrics-strip")).toBeNull();
    expect(container.querySelector("details")?.open).toBe(false);

    act(() => {
      setStudioUiExperienceLevel("expert");
    });

    const strip = screen.getByTestId("production-expert-metrics-strip");
    expect(strip.textContent).toContain("70");
    expect(strip.textContent).toContain("5");
    expect(strip.textContent).toContain("3");
    expect(strip.textContent).toContain("1/2");

    const details = container.querySelector("details");
    expect(details?.open).toBe(true);
    expect(screen.getByRole("columnheader", { name: "미배정" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "예상 마감" })).toBeTruthy();
    expect(container.querySelectorAll("details details")).toHaveLength(0);
    expect(screen.getByText(/막힌 작업 1건 · 기한 초과 1건/u)).toBeTruthy();
  });

  it("전문가 모드 영어 화면에는 한글이 섞이지 않는다", () => {
    useI18n.setState({ lang: "en" });
    setStudioUiExperienceLevel("expert");
    render(
      <MemoryRouter>
        <ProductionLandingOverview
          projects={PROJECTS.map((item, idx) => ({ ...item, title: `Series ${idx + 1}` }))}
          inboxItems={INBOX}
        />
      </MemoryRouter>,
    );

    expect(screen.getByTestId("production-expert-metrics-strip").textContent ?? "").not.toMatch(/[가-힣]/u);
    expect(screen.getByRole("columnheader", { name: "Unassigned" })).toBeTruthy();
  });
});
