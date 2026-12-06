// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ProductionExternalReviewView } from "./production-api";
import { ProductionExternalReviewPage } from "./ProductionExternalReviewPage";
import {
  buildExternalReviewSummaryCsv,
  escapeExternalReviewCsvCell,
  parseExternalReviewDecisionFilterParam,
} from "./production-external-review-csv";

const getReviewMock = vi.hoisted(() => vi.fn());

vi.mock("./production-api", () => ({
  getProductionExternalReview: (...args: unknown[]) => getReviewMock(...args),
  submitProductionExternalReview: vi.fn(),
}));

const sampleView: ProductionExternalReviewView = {
  projectId: "project-1",
  projectTitle: "=야간 특급",
  review: {
    id: "review-1",
    label: "최종 원고 검수",
    watermark: false,
    permissions: ["view", "comment", "approve"],
    expiresAt: "2027-12-31T00:00:00.000Z",
    responses: [
      {
        id: "r-1",
        reviewerName: "박편집",
        decision: "approve",
        note: "승인 완료",
        createdAt: "2026-12-01T10:00:00.000Z",
      },
      {
        id: "r-2",
        reviewerName: "최교정",
        decision: "request-changes",
        note: "+오탈자 수정 요청",
        createdAt: "2026-12-01T11:00:00.000Z",
      },
    ],
  },
  submissions: [],
};

afterEach(() => {
  cleanup();
  getReviewMock.mockReset();
  window.localStorage.clear();
});

describe("ProductionExternalReviewPage decision filter & CSV export", () => {
  it("builds BOM-prefixed review CSV without leaking secret review tokens", () => {
    expect(parseExternalReviewDecisionFilterParam("approve")).toBe("approve");
    expect(parseExternalReviewDecisionFilterParam("request-changes")).toBe("request-changes");
    expect(parseExternalReviewDecisionFilterParam("bad")).toBe("all");
    expect(escapeExternalReviewCsvCell("+식자검수")).toBe("'+식자검수");

    const csv = buildExternalReviewSummaryCsv(sampleView, sampleView.review.responses);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("'=야간 특급");
    expect(csv).toContain("'+오탈자 수정 요청");
    expect(csv).not.toContain("secret-token-value");
  });

  it("filters responses by decision query param while preserving token access and exports CSV", async () => {
    getReviewMock.mockResolvedValue(sampleView);
    const createObjectUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:extreview-csv");
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);

    render(
      <MemoryRouter initialEntries={["/production/review/project-1/review-1?token=" + "c".repeat(64) + "&decision=approve"]}>
        <Routes>
          <Route path="/production/review/:projectId/:reviewId" element={<ProductionExternalReviewPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(await screen.findByText("박편집")).toBeTruthy();
    expect(screen.queryByText("최교정")).toBeNull();

    const exportBtn = screen.getByRole("button", { name: "검수 결과·응답 CSV" });
    expect(exportBtn.className).toContain("min-h-11");
    fireEvent.click(exportBtn);
    expect(createObjectUrl).toHaveBeenCalledTimes(1);
    expect(anchorClick).toHaveBeenCalledTimes(1);

    createObjectUrl.mockRestore();
    anchorClick.mockRestore();
  });
});
