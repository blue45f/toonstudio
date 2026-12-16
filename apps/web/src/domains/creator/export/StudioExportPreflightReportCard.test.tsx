// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StudioExportPreflightReportCard } from "./StudioExportPreflightReportCard";
import { buildExportPreflightReport } from "./studio-export-preflight-report";

afterEach(cleanup);

describe("StudioExportPreflightReportCard", () => {
  it("상태 점·큰 숫자·고칠 행동을 44px 버튼으로 보여 준다", () => {
    const report = buildExportPreflightReport({
      target: "webtoon-platform",
      format: "jpg",
      widthPx: 700,
      heightPx: 6400,
      segmentHeightsPx: [3200, 3200],
      segmentBytes: [2 * 1024 * 1024, 2 * 1024 * 1024],
      phone: {
        cuts: [{ id: "cut-1", topY: 0, bottomY: 3000 }],
        bubbles: [{ id: "b1", text: "대사", fontSizePx: 28, topY: 100, bottomY: 220 }],
        sliceBoundaryYsPx: [3200],
      },
      provenance: {
        aiGeneratedCount: 2,
        disclosurePrepared: true,
        sidecarReceiptPlanned: false,
      },
    });
    const onFix = vi.fn();
    render(<StudioExportPreflightReportCard report={report} onFix={onFix} />);

    expect(screen.getByTestId("studio-export-preflight-report")).toBeTruthy();
    expect(screen.getByTestId("studio-export-preflight-dot")).toBeTruthy();
    expect(screen.getByText("차단")).toBeTruthy();
    expect(screen.getByText("스마트폰 화면")).toBeTruthy();
    expect(screen.getByTestId("studio-export-preview-tab-phone")).toBeTruthy();
    expect(screen.getByTestId("studio-export-preview-phone")).toBeTruthy();
    fireEvent.click(screen.getByTestId("studio-export-preview-tab-platform"));
    expect(screen.getByTestId("studio-export-preview-platform")).toBeTruthy();
    fireEvent.click(screen.getByTestId("studio-export-preview-tab-print"));
    expect(screen.getByTestId("studio-export-preview-print")).toBeTruthy();
    expect(screen.getByText(/신국판/)).toBeTruthy();

    const fixButton = screen.getByRole("button", { name: /가로 폭을 800px로/ });
    expect(fixButton.className).toContain("min-h-11");
    fireEvent.click(fixButton);
    expect(onFix).toHaveBeenCalledTimes(1);
    expect(onFix.mock.calls[0]?.[0]?.id).toBe("spec:width");
  });

  it("전부 통과하면 고칠 목록 없이 통과를 알린다", () => {
    const report = buildExportPreflightReport({
      target: "webtoon-platform",
      format: "png",
      widthPx: 800,
      heightPx: 3200,
      segmentHeightsPx: [3200],
      segmentBytes: [2 * 1024 * 1024],
      phone: {
        cuts: [
          { id: "cut-1", topY: 0, bottomY: 1400 },
          { id: "cut-2", topY: 1600, bottomY: 3000 },
        ],
        bubbles: [{ id: "b1", text: "대사", fontSizePx: 28, topY: 100, bottomY: 220 }],
        sliceBoundaryYsPx: [],
      },
      provenance: {
        aiGeneratedCount: 0,
        disclosurePrepared: false,
        sidecarReceiptPlanned: false,
      },
    });
    render(<StudioExportPreflightReportCard report={report} />);
    expect(screen.getByText("내보낼 준비가 됐어요.")).toBeTruthy();
    expect(screen.getByText(/모두 통과했어요/)).toBeTruthy();
    // 고칠 행동 버튼은 없고 미리보기 탭만 있다
    expect(screen.getAllByRole("tab")).toHaveLength(3);
    expect(screen.queryByRole("button", { name: /켜세요|바꾸세요/ })).toBeNull();
  });
});
