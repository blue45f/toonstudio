// @vitest-environment jsdom
import {
  BENCHMARK_DECK_CLIP_FPS,
  BENCHMARK_DECK_CLIP_SLIDES,
  BENCHMARK_DECK_SLIDE_DURATION_FRAMES,
  BENCHMARK_DECK_TOTAL_FRAMES,
  BenchmarkDeckPresentationFrameView,
  frameForBenchmarkDeckSlideIndex,
  slideIndexForBenchmarkDeckFrame,
} from "@toonstudio/product-tour-film";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
  evaluateWebtoonAiCompetitorParity,
} from "../../creator/ai/studio-webtoon-industry-benchmarks";
import {
  evaluateStudioCspBenchmarkScorecard,
  measureLivePigmentEngineBenchmark,
  measureMagmaAndKlekiEngineBenchmark,
} from "../../creator/drawing/studio-csp-benchmark-scorecard";

afterEach(() => {
  cleanup();
});

function ratioOf(text: string): number {
  return Number.parseFloat(text.replace("×", ""));
}

describe("벤치마크 발표 덱 9슬라이드 데이터 무결성", () => {
  it("9개 슬라이드마다 고유 id·출처·3지표·핵심 결론을 갖춘다", () => {
    expect(BENCHMARK_DECK_CLIP_SLIDES).toHaveLength(9);
    expect(new Set(BENCHMARK_DECK_CLIP_SLIDES.map((s) => s.id)).size).toBe(9);
    expect(new Set(BENCHMARK_DECK_CLIP_SLIDES.map((s) => s.visualKind)).size).toBeGreaterThanOrEqual(7);

    BENCHMARK_DECK_CLIP_SLIDES.forEach((slide, idx) => {
      expect(slide.slideNumber).toBe(idx + 1);
      expect(slide.metrics).toHaveLength(3);
      expect(slide.takeaway.length).toBeGreaterThan(10);
      expect(slide.source).toContain(".ts");
      expect(slide.route).toBe("/about/technology/benchmarks");
    });
  });

  it("프레임 매핑이 9슬라이드 30fps·슬라이드당 180프레임으로 결정론적 동작한다", () => {
    expect(BENCHMARK_DECK_CLIP_FPS).toBe(30);
    expect(BENCHMARK_DECK_TOTAL_FRAMES).toBe(9 * BENCHMARK_DECK_SLIDE_DURATION_FRAMES);
    expect(frameForBenchmarkDeckSlideIndex(0)).toBe(0);
    expect(frameForBenchmarkDeckSlideIndex(8)).toBe(8 * BENCHMARK_DECK_SLIDE_DURATION_FRAMES);
    expect(slideIndexForBenchmarkDeckFrame(0)).toBe(0);
    expect(slideIndexForBenchmarkDeckFrame(4 * BENCHMARK_DECK_SLIDE_DURATION_FRAMES + 10)).toBe(4);
    expect(slideIndexForBenchmarkDeckFrame(BENCHMARK_DECK_TOTAL_FRAMES + 999)).toBe(8);
  });

  it("드로잉 성능·품질·기능 슬라이드가 스코어카드 기본 설정 계산값과 일치한다", () => {
    const scorecard = evaluateStudioCspBenchmarkScorecard();
    expect(scorecard.meetsTwoXTarget).toBe(true);

    const overview = BENCHMARK_DECK_CLIP_SLIDES[0]!;
    expect(ratioOf(overview.metrics[0]!.value)).toBeCloseTo(scorecard.compositeRatio, 2);

    const performance = BENCHMARK_DECK_CLIP_SLIDES[3]!;
    expect(ratioOf(performance.metrics[0]!.value)).toBeCloseTo(scorecard.performanceRatio, 2);
    expect(performance.tableRows).toHaveLength(scorecard.performanceMetrics.length);
    performance.tableRows.forEach((row, idx) => {
      const metric = scorecard.performanceMetrics[idx]!;
      expect(row.label).toBe(metric.labelKo);
      expect(ratioOf(row.badge)).toBeCloseTo(metric.superiorityRatio, 2);
    });

    const quality = BENCHMARK_DECK_CLIP_SLIDES[4]!;
    expect(ratioOf(quality.metrics[0]!.value)).toBeCloseTo(scorecard.qualityRatio, 2);
    expect(quality.bars).toHaveLength(scorecard.qualityMetrics.length);
    quality.bars.forEach((bar, idx) => {
      expect(ratioOf(bar.valueLabel)).toBeCloseTo(scorecard.qualityMetrics[idx]!.superiorityRatio, 2);
    });

    const features = BENCHMARK_DECK_CLIP_SLIDES[5]!;
    expect(ratioOf(features.metrics[0]!.value)).toBeCloseTo(scorecard.featureRatio, 2);
    expect(features.bars).toHaveLength(scorecard.featureMetrics.length);
    features.bars.forEach((bar, idx) => {
      expect(ratioOf(bar.valueLabel)).toBeCloseTo(scorecard.featureMetrics[idx]!.superiorityRatio, 2);
    });
  });

  it("경쟁사 비교 슬라이드가 5대 데스크톱·4대 웹 비교값과 일치한다", () => {
    const scorecard = evaluateStudioCspBenchmarkScorecard();
    const competitors = BENCHMARK_DECK_CLIP_SLIDES[6]!;
    const expected = [
      ...scorecard.competitorComparisons,
      ...scorecard.webCompetitorComparisons,
    ];
    expect(competitors.tableRows).toHaveLength(expected.length + 1);
    expect(competitors.tableRows[0]!.label).toContain("ToonStudio");
    expected.forEach((comparison, idx) => {
      const row = competitors.tableRows[idx + 1]!;
      expect(row.label).toBe(comparison.labelKo);
      expect(ratioOf(row.badge)).toBeCloseTo(comparison.superiorityRatio, 2);
    });
  });

  it("업계 패리티 슬라이드가 기본 조건·Claude 연동 조건 산출값과 일치한다", () => {
    const parity = evaluateWebtoonAiCompetitorParity();
    const parityClaude = evaluateWebtoonAiCompetitorParity({ claudeLiveConnected: true });
    expect(parity.benchmarkedServiceCount).toBe(20);

    const slide = BENCHMARK_DECK_CLIP_SLIDES[2]!;
    expect(Number.parseInt(slide.metrics[0]!.value, 10)).toBe(parity.overallParityScore);
    expect(Number.parseInt(slide.metrics[2]!.value, 10)).toBe(parityClaude.overallParityScore);
    expect(slide.bars).toHaveLength(parity.dimensions.length);
    slide.bars.forEach((bar, idx) => {
      expect(Number.parseInt(bar.valueLabel, 10)).toBe(parity.dimensions[idx]!.score);
    });
  });

  it("런타임 실측 슬라이드가 라이브 안료·Magma·Kleki 측정값과 일치한다", () => {
    const pigment = measureLivePigmentEngineBenchmark();
    const magmaKleki = measureMagmaAndKlekiEngineBenchmark();
    expect(magmaKleki.magmaPresetCount).toBe(19);

    const slide = BENCHMARK_DECK_CLIP_SLIDES[8]!;
    expect(ratioOf(slide.metrics[0]!.value)).toBeCloseTo(pigment.greenChromaGainOverLinear, 2);
    expect(Number.parseFloat(slide.metrics[1]!.value.replace("%", ""))).toBeCloseTo(
      Math.round(pigment.cacheHitRateAfterWarmup * 1000) / 10,
      1,
    );
    expect(Number.parseFloat(slide.metrics[2]!.value)).toBeCloseTo(
      pigment.barrelRollCalligraphicContrast,
      2,
    );
    expect(slide.takeaway).toContain("180,000");
    expect(slide.takeaway).toContain("262,144");
  });
});

describe("벤치마크 발표 덱 프레임 렌더 스모크", () => {
  it("9개 슬라이드마다 프레임 뷰가 해당 슬라이드 id와 핵심 수치를 렌더한다", () => {
    const expectedText: readonly string[] = [
      "2.70×",
      "캐릭터 동일성",
      "92점",
      "5.84ms",
      "2.33×",
      "2.92×",
      "Procreate 5.3",
      "≤ 100ms",
      "85.7%",
    ];
    BENCHMARK_DECK_CLIP_SLIDES.forEach((slide, idx) => {
      const { container } = render(
        <BenchmarkDeckPresentationFrameView
          frame={frameForBenchmarkDeckSlideIndex(idx) + 20}
          fps={BENCHMARK_DECK_CLIP_FPS}
          reducedMotion
        />,
      );
      const frameRoot = container.querySelector("[data-benchmark-deck-slide-id]");
      expect(frameRoot?.getAttribute("data-benchmark-deck-slide-id")).toBe(slide.id);
      expect(frameRoot?.getAttribute("data-benchmark-deck-slide-number")).toBe(String(slide.slideNumber));
      expect(container.textContent).toContain(expectedText[idx]!);
      cleanup();
    });
  });
});
