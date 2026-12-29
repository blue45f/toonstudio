// @vitest-environment jsdom

import { cleanup, configure, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createElement, createRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  addOpticalFilterLayer,
  applyBloomHalationGlowFilter,
  applyCrystallizeFilter,
  applyDirectionalRelightFilter,
  applyGradientMapFilterLayer,
  applyInflateFilter,
  applyOilPaintFilter,
  applyReliefHqFilter,
  createDefaultOpticalFilterLayer,
  createOpticalFilterStack,
  evaluateOpticalFilterStack,
  OPTICAL_FILTER_LABELS,
  removeOpticalFilterLayer,
  reorderOpticalFilterLayer,
  toggleOpticalFilterLayer,
} from "./studio-advanced-optical-filters";
import {
  buildFilterComparisonCandidates,
  compositePresetComparisonGrid,
} from "./studio-filter-comparison-view";
import { createStudioFilterPreviewSwatchRgba } from "./studio-filter-split-preview";
import { StudioFilterDialog } from "./StudioFilterDialog";

// 버튼을 누를 때마다 엔진 모듈을 처음 불러온다. 바쁜 기계에서는 그 시간만으로 기본 대기 1초를 넘긴다.
configure({ asyncUtilTimeout: 10_000 });

function countRgbDiffs(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let diff = 0;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] !== b[i] || a[i + 1] !== b[i + 1] || a[i + 2] !== b[i + 2]) diff += 1;
  }
  return diff;
}

afterEach(() => {
  cleanup();
});

describe("studio-advanced-optical-filters — 신규 광학·질감 필터 6종 + 비파괴 스택", () => {
  it("Relief HQ · Oil Paint · Directional Relight · Bloom & Halation · Crystallize · Inflate 6종이 결정적으로 동작한다", () => {
    const swatch = createStudioFilterPreviewSwatchRgba(40, 32);

    const results = [
      applyReliefHqFilter(swatch),
      applyOilPaintFilter(swatch, { radiusPx: 2 }),
      applyDirectionalRelightFilter(swatch),
      applyBloomHalationGlowFilter(swatch, { threshold01: 0.45 }),
      applyCrystallizeFilter(swatch, { cellSizePx: 6 }),
      applyInflateFilter(swatch, { strength01: 0.65 }),
    ];

    for (const res of results) {
      expect(res.width).toBe(swatch.width);
      expect(res.height).toBe(swatch.height);
      expect(countRgbDiffs(swatch.data, res.data)).toBeGreaterThan(40);
      // 불투명 알파 보존
      expect(res.data[3]).toBe(255);
    }
  });

  it("비파괴 필터 + 그라디언트 맵 레이어 스택에서 토글·재정렬·부분 마스크·제거가 동작한다", () => {
    const swatch = createStudioFilterPreviewSwatchRgba(24, 24);
    const relief = createDefaultOpticalFilterLayer("relief-hq", "r1");
    const bloom = createDefaultOpticalFilterLayer("bloom-halation-glow", "b1");
    const gmap = createDefaultOpticalFilterLayer("gradient-map", "g1");

    let stack = createOpticalFilterStack([relief]);
    stack = addOpticalFilterLayer(stack, bloom);
    stack = addOpticalFilterLayer(stack, gmap);
    stack = reorderOpticalFilterLayer(stack, 0, 2);
    expect(stack.layers.map((l) => l.id)).toEqual(["b1", "g1", "r1"]);

    stack = toggleOpticalFilterLayer(stack, "g1");
    const evaluated = evaluateOpticalFilterStack(swatch, stack);
    expect(evaluated.appliedLayerIds).toEqual(["b1", "r1"]);
    expect(countRgbDiffs(swatch.data, evaluated.imageData.data)).toBeGreaterThan(20);

    const gmapOnly = applyGradientMapFilterLayer(swatch, {
      stops: [
        { pos01: 0, colorHex: "#101028" },
        { pos01: 1, colorHex: "#ffe6a8" },
      ],
    });
    expect(countRgbDiffs(swatch.data, gmapOnly.data)).toBeGreaterThan(20);

    stack = removeOpticalFilterLayer(stack, "b1");
    expect(stack.layers.map((l) => l.id)).toEqual(["g1", "r1"]);
  });

  it("광학 스택 레지스트리의 신규 6종과 그라디언트 맵을 모두 평가한다", () => {
    const kinds = [
      "relief-hq", "oil-paint-hq", "directional-relight", "bloom-halation-glow",
      "crystallize", "inflate", "gradient-map",
    ] as const;
    expect(Object.keys(OPTICAL_FILTER_LABELS).sort()).toEqual([...kinds].sort());
    const swatch = createStudioFilterPreviewSwatchRgba(24, 24);
    const original = swatch.data.slice();
    for (const kind of kinds) {
      const layer = createDefaultOpticalFilterLayer(kind, kind);
      expect(layer).toMatchObject({ id: kind, kind, labelKo: OPTICAL_FILTER_LABELS[kind], enabled: true, opacity01: 1 });
      const evaluated = evaluateOpticalFilterStack(swatch, createOpticalFilterStack([layer]));
      expect(evaluated.appliedLayerIds).toEqual([kind]);
      expect(evaluated.imageData).toMatchObject({ width: swatch.width, height: swatch.height });
      expect(evaluated.imageData.data.length).toBe(original.length);
      expect(swatch.data).toEqual(original);
    }
  });

  it("4분할 후보 비교 버퍼 생성기가 2x2 그리드 합성과 호환된다", () => {
    const orig = new Uint8ClampedArray(16 * 16 * 4).fill(100);
    const filt = new Uint8ClampedArray(16 * 16 * 4).fill(200);
    const candidates = buildFilterComparisonCandidates(orig, filt);
    expect(candidates).toHaveLength(4);
    const grid = compositePresetComparisonGrid(candidates, 16, 16);
    expect(grid[0]).toBe(100);
    expect(grid[(12 * 16 + 12) * 4]).toBe(235);
  });

  it("StudioFilterDialog UI에서 분할 비교·부분 조정 브러시·선화 벡터 추출·광학 스택 액션이 실연결된다", async () => {
    const rootRef = createRef<HTMLDivElement>();
    const onExtractedVectorPath = vi.fn();

    render(
      createElement(
        "div",
        { ref: rootRef },
        createElement(StudioFilterDialog, {
          activeKey: "filter:optical-connect",
          kind: "gaussian-blur",
          image: {},
          rootRef,
          onPreview: vi.fn(),
          onApply: vi.fn(),
          onClose: vi.fn(),
          onExtractedVectorPath,
        }),
      ),
    );

    // 1. 분할 비교 모드 전환(상하 분할 / 4분할)
    fireEvent.click(document.querySelector('[data-studio-filter-split-compare-toggle="true"]')!);
    const verticalBtn = document.querySelector('[data-studio-filter-comparison-mode="split-vertical"]') as HTMLButtonElement;
    expect(verticalBtn).not.toBeNull();
    fireEvent.click(verticalBtn);
    expect(document.querySelector('[data-studio-filter-comparison-composite="split-vertical"]')).not.toBeNull();

    const gridBtn = document.querySelector('[data-studio-filter-comparison-mode="preset-grid"]') as HTMLButtonElement;
    fireEvent.click(gridBtn);
    expect(document.querySelector('[data-studio-filter-comparison-composite="preset-grid"]')).not.toBeNull();

    // 2. 확장 도구 <details> 열기 -> 부분 조정 브러시 실행
    const details = document.querySelector('[data-studio-filter-pro-tools="true"]') as HTMLDetailsElement;
    fireEvent.click(details.querySelector("summary")!);
    fireEvent.click(document.querySelector('[data-studio-filter-adjustment-brush-run="true"]')!);
    await waitFor(() => {
      expect(screen.getByText(/작은 미리보기에 칠해 봤어요: 부분 밝히기\. 그림은 바뀌지 않아요/u)).toBeTruthy();
    });

    // 공간 브러시(Pencil Filter - 광채) 실행
    fireEvent.click(screen.getByRole("button", { name: "광채 브러시" }));
    fireEvent.click(document.querySelector('[data-studio-filter-adjustment-brush-run="true"]')!);
    await waitFor(() => {
      expect(screen.getByText(/작은 미리보기에 칠해 봤어요: 광채 브러시/u)).toBeTruthy();
    });

    // 3. 선화 벡터 추출 실행
    fireEvent.click(document.querySelector('[data-studio-filter-vectorize-btn="true"]')!);
    await waitFor(() => {
      expect(onExtractedVectorPath).toHaveBeenCalledTimes(1);
    });
    expect(document.querySelector('[data-studio-filter-vector-preview="true"] svg path')).not.toBeNull();

    // 4. 신규 광학 필터 스택 토글(Relief HQ + Inflate)
    fireEvent.click(document.querySelector('[data-studio-optical-filter-toggle="relief-hq"]')!);
    await waitFor(() => {
      expect(screen.getByText(/작은 미리보기에 켠 효과: Relief HQ\. 그림은 바뀌지 않아요/u)).toBeTruthy();
    });
  });
});
