import { describe, expect, it } from "vitest";

import {
  BENCHMARK_DECK_CLIP_SLIDES,
  BENCHMARK_DECK_TABLE_LAYOUT,
  type BenchmarkDeckTableKind,
} from "./benchmark-presentation-slides";

const { tableWidthPx, tableAvailableHeightPx, headerHeightPx, denseRowThreshold } =
  BENCHMARK_DECK_TABLE_LAYOUT;

/** 16~17px 글자 기준 보수적 폭 추정: 한글 17px, 영숫자 9.5px, 공백 5px, 기호 10px. */
function estimateTextWidthPx(text: string): number {
  let width = 0;
  for (const char of text) {
    if (/[가-힣]/.test(char)) width += 17;
    else if (/[A-Za-z0-9]/.test(char)) width += 9.5;
    else if (char === " ") width += 5;
    else width += 10;
  }
  return width;
}

function columnWidthPx(kind: BenchmarkDeckTableKind, columnIndex: number): number {
  return tableWidthPx * (BENCHMARK_DECK_TABLE_LAYOUT.columnRatios[kind][columnIndex] ?? 0);
}

const tableSlides = BENCHMARK_DECK_CLIP_SLIDES.filter(
  (slide): slide is typeof slide & { visualKind: BenchmarkDeckTableKind } =>
    slide.visualKind === "gate-table" ||
    slide.visualKind === "metric-table" ||
    slide.visualKind === "competitor-table",
);

describe("벤치마크 덱 표 셀 길이 상한", () => {
  it("표 슬라이드는 게이트·지표·경쟁사 3종이고 행 수가 상한 이하이다", () => {
    expect(tableSlides.map((slide) => slide.visualKind).sort()).toEqual([
      "competitor-table",
      "gate-table",
      "metric-table",
    ]);
    for (const slide of tableSlides) {
      expect(slide.tableRows.length).toBeLessThanOrEqual(
        BENCHMARK_DECK_TABLE_LAYOUT.maxTableRows,
      );
    }
  });

  it("열 비율 합은 1이다", () => {
    for (const ratios of Object.values(BENCHMARK_DECK_TABLE_LAYOUT.columnRatios)) {
      expect(ratios.reduce((sum, ratio) => sum + ratio, 0)).toBeCloseTo(1, 6);
    }
  });

  it("nowrap 셀(값·배지, 게이트 외 기준)은 열 폭 안에 들어간다", () => {
    for (const slide of tableSlides) {
      for (const row of slide.tableRows) {
        // 값 열(2)·배지 열(3)은 항상 nowrap이다. 좌우 패딩 12px를 뺀 폭과 비교한다.
        expect(estimateTextWidthPx(row.value), `${slide.id} 값: ${row.value}`).toBeLessThanOrEqual(
          columnWidthPx(slide.visualKind, 2) - 12,
        );
        expect(estimateTextWidthPx(row.badge), `${slide.id} 배지: ${row.badge}`).toBeLessThanOrEqual(
          columnWidthPx(slide.visualKind, 3) - 12,
        );
        if (slide.visualKind !== "gate-table") {
          expect(estimateTextWidthPx(row.base), `${slide.id} 기준: ${row.base}`).toBeLessThanOrEqual(
            columnWidthPx(slide.visualKind, 1) - 24,
          );
        }
      }
    }
  });

  it("게이트 기준 문장은 · 구간 단위로 줄바꿈되며 구간이 열 폭을 넘지 않는다", () => {
    const gate = tableSlides.find((slide) => slide.visualKind === "gate-table");
    expect(gate).toBeDefined();
    for (const row of gate?.tableRows ?? []) {
      expect(row.base.length, `게이트 기준 길이: ${row.base}`).toBeLessThanOrEqual(40);
      for (const segment of row.base.split("·")) {
        expect(
          estimateTextWidthPx(segment.trim()),
          `게이트 구간: ${segment.trim()}`,
        ).toBeLessThanOrEqual(columnWidthPx("gate-table", 1) - 24);
      }
    }
  });

  it("라벨은 40자 이하이고 추정 표 높이가 카드 가용 높이를 넘지 않는다", () => {
    for (const slide of tableSlides) {
      const dense = slide.tableRows.length >= denseRowThreshold;
      const padY = dense
        ? BENCHMARK_DECK_TABLE_LAYOUT.denseRowPaddingYPx
        : BENCHMARK_DECK_TABLE_LAYOUT.rowPaddingYPx;
      let totalHeight = headerHeightPx;
      for (const row of slide.tableRows) {
        expect(row.label.length, `${slide.id} 라벨: ${row.label}`).toBeLessThanOrEqual(40);
        const labelLines = Math.ceil(
          estimateTextWidthPx(row.label) / (columnWidthPx(slide.visualKind, 0) - 12),
        );
        const baseLines =
          slide.visualKind === "gate-table"
            ? Math.ceil(
                estimateTextWidthPx(row.base) / (columnWidthPx(slide.visualKind, 1) - 24),
              )
            : 1;
        const lines = Math.max(1, labelLines, baseLines);
        totalHeight += padY * 2 + lines * BENCHMARK_DECK_TABLE_LAYOUT.lineHeightPx;
      }
      expect(totalHeight, `${slide.id} 추정 표 높이`).toBeLessThanOrEqual(
        tableAvailableHeightPx,
      );
    }
  });
});
