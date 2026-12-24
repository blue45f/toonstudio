// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioProjectIntegratedPage } from "./StudioProjectIntegratedPage";
import {
  buildProjectIntegratedIntegrityCsv,
  buildProjectSectionSafeShareHref,
  escapeProjectIntegratedCsvCell,
} from "./studio-project-integrated-csv";

vi.mock("./StudioProjectShellPage", () => ({
  StudioProjectShellPage: ({ primaryWorkflow, moreTools }: { primaryWorkflow?: ReactNode; moreTools?: ReactNode }) => <>
    <div data-testid="mock-shell-page">{primaryWorkflow}</div>
    <div data-testid="mock-shell-tools">{moreTools}</div>
  </>,
}));
vi.mock("./StudioReviewPanel", () => ({
  StudioReviewPanel: ({ projectId }: { projectId: string }) => <div data-testid="selected-review">{projectId}</div>,
}));
vi.mock("./StudioProjectFeatureSuitePanel", () => ({
  StudioProjectFeatureSuitePanel: () => null,
}));
vi.mock("./StudioProjectAssistantPanel", () => ({
  StudioProjectAssistantPanel: () => null,
}));
vi.mock("./StudioProjectMediaGuide", () => ({
  StudioProjectMediaGuide: () => null,
}));
vi.mock("../project-graph/StudioProjectGraphContextBar", () => ({
  StudioProjectGraphContextBar: () => null,
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("현재 작품의 검토 패널은 해당 단계의 주 작업 위치에 한 번만 렌더링한다", async () => {
  render(
    <MemoryRouter initialEntries={["/studio/p/harbor/review?view=inbox"]}>
      <Routes>
        <Route path="/studio/p/:projectId/review" element={<StudioProjectIntegratedPage section="review" />} />
      </Routes>
    </MemoryRouter>,
  );
  const review = await screen.findByTestId("selected-review");
  expect(review.textContent).toBe("harbor");
  expect(screen.getByTestId("mock-shell-page").contains(review)).toBe(true);
});

describe("StudioProjectIntegratedPage CSV & Safe Link", () => {
  it("UTF-8 BOM과 수식 인젝션 방어를 적용해 프로젝트 무결성·단계 CSV를 생성하고 공유 주소에서 민감 키를 제거한다", () => {
    expect(escapeProjectIntegratedCsvCell("=PROJ()")).toBe("'=PROJ()");
    expect(
      buildProjectSectionSafeShareHref(
        "http://localhost:5173",
        "/studio/p/proj-1/review",
        "?view=versions&sharedReview=priv-pin",
      ),
    ).toBe("http://localhost:5173/studio/p/proj-1/review?view=versions");

    const csv = buildProjectIntegratedIntegrityCsv({
      projectId: "proj-1",
      section: "overview",
      view: "dashboard",
      summary: {
        artifactId: "art-1",
        revisionCount: 2,
        issueCount: 0,
        blockerCount: 0,
        canRequestReview: true,
        checkedAt: "2026-10-05T00:00:00.000Z",
      },
    });
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("프로젝트ID,단계섹션,세부화면,진단실행여부");
    expect(csv).toContain("proj-1,overview,dashboard,checked,sample-only-not-current-manuscript,art-1,2,0,0,sample-ready");
  });

  it("무결성 진단 섹션에서 44px 이상의 섹션 링크 복사 및 무결성·단계 CSV 버튼을 제공한다", () => {
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/studio/p/proj-1/overview"]}>
        <Routes>
          <Route
            path="/studio/p/:projectId/overview"
            element={<StudioProjectIntegratedPage section="overview" />}
          />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.getByText(/현재 원고, 실제 리비전|does not inspect this manuscript/u)).toBeTruthy();
    const exportBtn = screen.getByTestId("project-integrated-export-csv");
    const copyBtn = screen.getByTestId("project-integrated-copy-link");
    expect(exportBtn.className).toContain("min-h-11");
    expect(copyBtn.className).toContain("min-h-11");

    fireEvent.click(exportBtn);
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
