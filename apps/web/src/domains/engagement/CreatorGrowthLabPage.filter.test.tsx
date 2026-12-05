// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildGrowthExperimentsCsv } from "./creator-growth-csv";
import { CreatorGrowthLabPage } from "./CreatorGrowthLabPage";
import { useEngagement } from "./engagement-store";
import type { GrowthExperiment } from "./engagement-model";

function makeExperiment(
  id: string,
  name: string,
  status: GrowthExperiment["status"],
  projectId = "proj-1",
): GrowthExperiment {
  return {
    id,
    projectId,
    name,
    hypothesis: `${name} 가설 설명`,
    primaryMetric: "open-rate",
    minimumSample: 100,
    status,
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
    variants: [
      {
        id: `${id}-a`,
        label: "A안",
        note: "",
        metrics: { impressions: 120, opens: 45, starts: 30, completes: 20, subscribes: 8 },
      },
      {
        id: `${id}-b`,
        label: "B안",
        note: "",
        metrics: { impressions: 120, opens: 62, starts: 40, completes: 29, subscribes: 14 },
      },
    ],
  };
}

function RouteProbe() {
  const location = useLocation();
  return <output data-testid="growth-route">{`${location.pathname}${location.search}`}</output>;
}

beforeEach(() => {
  useEngagement.setState({
    growthExperiments: [
      makeExperiment("exp-run", "1화 썸네일 구도 실험", "running", "proj-1"),
      makeExperiment("exp-done", "프롤로그 제목 실험", "completed", "proj-1"),
    ],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("CreatorGrowthLabPage 상태·검색 URL 필터 및 실험 CSV", () => {
  it("buildGrowthExperimentsCsv가 UTF-8 BOM과 수식 인젝션 방어를 적용한다", () => {
    const csv = buildGrowthExperimentsCsv([
      makeExperiment("exp-1", "=SUM(1,2)", "running", "@proj"),
    ]);

    expect(csv.startsWith("\uFEFFexperimentId,projectId,experimentName,status")).toBe(true);
    expect(csv).toContain(`exp-1,'@proj,"'=SUM(1,2)",running,open-rate`);
  });

  it("projectId를 유지하면서 상태·검색 URL 필터를 동기화하고 빈 필터 결과를 복구한다", () => {
    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-1"]}>
        <CreatorGrowthLabPage />
        <RouteProbe />
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "1화 썸네일 구도 실험" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "프롤로그 제목 실험" })).toBeTruthy();

    fireEvent.click(screen.getByTestId("growth-status-filter-running"));
    expect(screen.getByTestId("growth-route").textContent).toBe("/creator/growth?projectId=proj-1&status=running");
    expect(screen.getByRole("heading", { name: "1화 썸네일 구도 실험" })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "프롤로그 제목 실험" })).toBeNull();

    const searchInput = screen.getByTestId("growth-experiment-search");
    fireEvent.change(searchInput, { target: { value: "없는실험명" } });
    expect(screen.getByText("선택한 상태·검색어와 일치하는 실험이 없어요")).toBeTruthy();

    fireEvent.click(screen.getByTestId("growth-filter-reset"));
    expect(screen.getByTestId("growth-route").textContent).toBe("/creator/growth?projectId=proj-1");
    expect(screen.getByRole("heading", { name: "프롤로그 제목 실험" })).toBeTruthy();
  });

  it("실험 리포트 CSV 버튼이 UTF-8 CSV 다운로드를 실행한다", () => {
    const createObjectUrlSpy = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:growth-csv");
    vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    render(
      <MemoryRouter initialEntries={["/creator/growth?projectId=proj-1"]}>
        <CreatorGrowthLabPage />
      </MemoryRouter>,
    );

    const exportBtn = screen.getByTestId("growth-export-csv");
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);

    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    const blobArg = createObjectUrlSpy.mock.calls[0]?.[0] as Blob;
    expect(blobArg.type).toBe("text/csv;charset=utf-8;");
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
