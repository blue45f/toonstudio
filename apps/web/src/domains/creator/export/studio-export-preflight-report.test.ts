import { describe, expect, it } from "vitest";

import {
  buildExportPreflightReport,
  type ExportPreflightReportInput,
} from "./studio-export-preflight-report";

const MB = 1024 * 1024;

function baseInput(
  overrides: Partial<ExportPreflightReportInput> = {},
): ExportPreflightReportInput {
  return {
    target: "webtoon-platform",
    format: "png",
    widthPx: 800,
    heightPx: 6400,
    segmentHeightsPx: [3200, 3200],
    segmentBytes: [2 * MB, 2 * MB],
    phone: {
      cuts: [
        { id: "cut-1", topY: 0, bottomY: 1500 },
        { id: "cut-2", topY: 1700, bottomY: 3100 },
        { id: "cut-3", topY: 3300, bottomY: 4700 },
        { id: "cut-4", topY: 4900, bottomY: 6300 },
      ],
      bubbles: [{ id: "b1", text: "대사", fontSizePx: 28, topY: 400, bottomY: 520 }],
      sliceBoundaryYsPx: [3200],
    },
    provenance: {
      aiGeneratedCount: 3,
      disclosurePrepared: true,
      sidecarReceiptPlanned: false,
    },
    ...overrides,
  };
}

describe("buildExportPreflightReport", () => {
  it("규격·스마트폰·출처 표시가 맞으면 통과한다", () => {
    const report = buildExportPreflightReport(baseInput());
    expect(report.grade).toBe("pass");
    expect(report.counts.blocked).toBe(0);
    expect(report.counts.warn).toBe(0);
    expect(report.fileCount).toBe(2);
    expect(report.totalBytes).toBe(4 * MB);
    expect(report.nextFixKo).toBeNull();
    expect(report.provenanceMissingFormats).toEqual([]);
    // 800px 폭을 375px로 줄이면 가장 작은 글자는 28 * 375/800 = 13.1px
    expect(report.phonePreview.smallestTextPx).toBe(13.1);
    expect(report.phonePreview.screenCount).toBeGreaterThan(1);
    expect(report.phonePreview.screens[0]?.cutIds).toContain("cut-1");
  });

  it("폭·슬라이스 길이·용량·파일 수를 한 번에 검사한다", () => {
    const report = buildExportPreflightReport(baseInput({
      platformId: "webtoon-canvas",
      widthPx: 700,
      heightPx: 26000,
      segmentHeightsPx: [13000, 13000],
      segmentBytes: [30 * MB, 30 * MB],
    }));
    const byId = new Map(report.items.map((entry) => [entry.id, entry]));
    expect(report.grade).toBe("blocked");
    // 공식 규격 폭 위반은 차단, 슬라이스 상한 초과와 장당 용량 초과도 차단
    expect(byId.get("spec:platform-width")?.grade).toBe("blocked");
    expect(byId.get("spec:slice-length")?.grade).toBe("blocked");
    expect(byId.get("spec:file-size")?.grade).toBe("blocked");
    expect(byId.get("spec:file-count")?.detailKo).toContain("2개");
    expect(report.nextFixKo).toBeTruthy();
    // 차단 항목이 앞에 온다
    expect(report.items[0]?.grade).toBe("blocked");
  });

  it("근거가 약한 플랫폼 수치는 차단이 아니라 경고로 낮춘다", () => {
    // 690px 폭은 맞추고, 외부 정리본 기준인 슬라이스 상한(1280px)만 넘긴다.
    const report = buildExportPreflightReport(baseInput({
      platformId: "naver-webtoon",
      format: "jpg",
      widthPx: 690,
      heightPx: 4000,
      segmentHeightsPx: [2000, 2000],
      segmentBytes: [1 * MB, 1 * MB],
      provenance: {
        aiGeneratedCount: 0,
        disclosurePrepared: false,
        sidecarReceiptPlanned: false,
      },
    }));
    const slice = report.items.find((entry) => entry.id === "spec:slice-length");
    expect(slice?.grade).toBe("warn");
    expect(report.counts.blocked).toBe(0);
  });

  it("전체 추정 용량을 높이 비율로 나눠 장당 용량을 본다", () => {
    const report = buildExportPreflightReport(baseInput({
      segmentBytes: undefined,
      estimatedTotalBytes: 8 * MB,
    }));
    expect(report.bytesEstimated).toBe(true);
    expect(report.totalBytes).toBe(8 * MB);
    const size = report.items.find((entry) => entry.id === "spec:file-size");
    expect(size?.grade).toBe("pass");
    expect(size?.detailKo).toContain("추정치");
  });

  it("스마트폰 글자가 작고 경계가 말풍선을 자르면 표시한다", () => {
    const report = buildExportPreflightReport(baseInput({
      phone: {
        cuts: [{ id: "cut-1", topY: 0, bottomY: 6400 }],
        bubbles: [{ id: "b1", text: "대사", fontSizePx: 18, topY: 3100, bottomY: 3300 }],
        sliceBoundaryYsPx: [3200],
      },
    }));
    const byId = new Map(report.items.map((entry) => [entry.id, entry]));
    // 18 * 375/800 = 8.4px
    expect(report.phonePreview.smallestTextPx).toBe(8.4);
    expect(byId.get("phone:text")?.grade).toBe("warn");
    expect(byId.get("phone:boundary-bubble")?.grade).toBe("blocked");
    expect(byId.get("phone:cut-flow")?.grade).toBe("warn");
    expect(report.grade).toBe("blocked");
  });

  it("컷·대사 정보가 없으면 통과로 꾸미지 않고 경고한다", () => {
    const report = buildExportPreflightReport(baseInput({ phone: {} }));
    const byId = new Map(report.items.map((entry) => [entry.id, entry]));
    expect(byId.get("phone:text")?.grade).toBe("warn");
    expect(byId.get("phone:cut-flow")?.grade).toBe("warn");
    expect(report.phonePreview.smallestTextPx).toBeNull();
  });

  it("AI 출처 표시가 형식마다 파일 안에 들어가는지 점검한다", () => {
    const report = buildExportPreflightReport(baseInput({
      format: "jpg",
      provenance: {
        aiGeneratedCount: 2,
        disclosurePrepared: true,
        plannedFormats: ["png", "jpg", "webp", "pdf", "psd", "epub", "webm"],
        sidecarReceiptPlanned: false,
      },
    }));
    const byId = new Map(report.items.map((entry) => [entry.id, entry]));
    for (const format of ["png", "jpg", "webp", "pdf", "psd", "epub"]) {
      expect(byId.get(`provenance:${format}`)?.grade).toBe("pass");
      expect(byId.get(`provenance:${format}`)?.detailKo).toContain("파일 안에");
    }
    // 심을 수 없는 형식만 누락으로 남고 이유가 붙는다
    expect(byId.get("provenance:webm")?.grade).toBe("warn");
    expect(byId.get("provenance:webm")?.detailKo).toContain("누락");
    expect(report.provenanceMissingFormats).toEqual(["webm"]);
  });

  it("미리보기 3종 모델을 함께 돌려준다", () => {
    const report = buildExportPreflightReport(baseInput({
      platformId: "webtoon-canvas",
    }));
    expect(report.phonePreview.screenCount).toBeGreaterThan(1);
    expect(report.platformPreview.specWidthPx).toBe(800);
    expect(report.platformPreview.frames).toHaveLength(2);
    expect(report.printPreview.pageCount).toBeGreaterThan(1);
    expect(report.printPreview.trimWidthMm).toBe(152);
  });

  it("표시를 준비하지 않은 채 AI 생성물을 내보내면 차단한다", () => {
    const report = buildExportPreflightReport(baseInput({
      provenance: {
        aiGeneratedCount: 1,
        disclosurePrepared: false,
        sidecarReceiptPlanned: false,
      },
    }));
    const entry = report.items.find((item) => item.id === "provenance:png");
    expect(entry?.grade).toBe("blocked");
    expect(entry?.fixKo).toContain("켜세요");
  });

  it("별도 기록 파일을 함께 받으면 경고로 낮춘다", () => {
    const report = buildExportPreflightReport(baseInput({
      format: "webm",
      target: "video",
      provenance: {
        aiGeneratedCount: 1,
        disclosurePrepared: true,
        sidecarReceiptPlanned: true,
      },
    }));
    const entry = report.items.find((item) => item.id === "provenance:webm");
    expect(entry?.grade).toBe("warn");
    expect(entry?.detailKo).toContain("별도 기록 파일");
    expect(report.provenanceMissingFormats).toEqual([]);
  });

  it("잘못된 입력은 거부한다", () => {
    expect(() => buildExportPreflightReport(baseInput({ widthPx: 0 }))).toThrow(RangeError);
    expect(() => buildExportPreflightReport(baseInput({ segmentHeightsPx: [] }))).toThrow(
      RangeError,
    );
  });
});
