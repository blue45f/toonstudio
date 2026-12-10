import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  TECH_DEEP_DIVE_CLIP_FPS,
  TECH_DEEP_DIVE_SLIDES,
  TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES,
  TECH_DEEP_DIVE_TOTAL_FRAMES,
  TechCodeDeepDiveFrameView,
  frameForDeepDiveSlideIndex,
  slideIndexForDeepDiveFrame,
} from "./TechCodeDeepDiveClip";

describe("TechCodeDeepDiveClip 슬라이드 데이터", () => {
  it("8개 슬라이드 id가 유일하고 번호가 1부터 연속이다", () => {
    expect(TECH_DEEP_DIVE_SLIDES).toHaveLength(8);
    expect(new Set(TECH_DEEP_DIVE_SLIDES.map((slide) => slide.id)).size).toBe(8);
    TECH_DEEP_DIVE_SLIDES.forEach((slide, index) => {
      expect(slide.slideNumber).toBe(index + 1);
    });
  });

  it("모든 슬라이드에 제목·설명·핵심 메시지·경로·근거가 있다", () => {
    for (const slide of TECH_DEEP_DIVE_SLIDES) {
      expect(slide.title.trim().length).toBeGreaterThan(0);
      expect(slide.subtitle.trim().length).toBeGreaterThan(0);
      expect(slide.takeaway.trim().length).toBeGreaterThan(0);
      expect(slide.kicker.trim().length).toBeGreaterThan(0);
      expect(slide.route.startsWith("/")).toBe(true);
      expect(slide.source.trim().length).toBeGreaterThan(0);
    }
  });

  it("모든 슬라이드에 핵심 지표가 정확히 3개 있고 상태는 current/target이다", () => {
    for (const slide of TECH_DEEP_DIVE_SLIDES) {
      expect(slide.metrics).toHaveLength(3);
      for (const metric of slide.metrics) {
        expect(metric.value.trim().length).toBeGreaterThan(0);
        expect(metric.label.trim().length).toBeGreaterThan(0);
        expect(["current", "target"]).toContain(metric.status);
      }
    }
  });

  it("시각 요소가 종류별 규칙을 지킨다", () => {
    for (const slide of TECH_DEEP_DIVE_SLIDES) {
      const visual = slide.visual;
      if (visual.kind === "pipeline-flow") {
        expect(visual.steps.length).toBeGreaterThanOrEqual(2);
        expect(visual.steps.length).toBeLessThanOrEqual(7);
        expect(new Set(visual.steps).size).toBe(visual.steps.length);
      } else if (visual.kind === "layer-stack") {
        expect(visual.layers.length).toBeGreaterThanOrEqual(2);
        expect(visual.layers.length).toBeLessThanOrEqual(5);
      } else if (visual.kind === "compare-table") {
        expect(visual.rows.length).toBeGreaterThanOrEqual(1);
        for (const row of visual.rows) {
          expect(row.label.trim().length).toBeGreaterThan(0);
          expect(row.snapshot.trim().length).toBeGreaterThan(0);
          expect(row.current.trim().length).toBeGreaterThan(0);
          expect(["changed", "note"]).toContain(row.note);
        }
      } else {
        expect(visual.nodes).toHaveLength(4);
        expect(new Set(visual.nodes).size).toBe(4);
      }
    }
  });

  it("작가실 슬라이드는 코드에 있는 7단계를 그대로 쓴다", () => {
    const writerRoom = TECH_DEEP_DIVE_SLIDES.find((slide) => slide.id === "writer-room-7-stages");
    expect(writerRoom).toBeDefined();
    expect(writerRoom?.visual.kind).toBe("pipeline-flow");
    if (writerRoom?.visual.kind === "pipeline-flow") {
      expect(writerRoom.visual.steps).toEqual([
        "전제",
        "시놉시스",
        "회차 개요",
        "비트",
        "장면",
        "컷 계획",
        "대사 · SFX",
      ]);
    }
  });

  it("에셋 규모 슬라이드는 스냅샷과 현재 HEAD 수치를 함께 적는다", () => {
    const assetScale = TECH_DEEP_DIVE_SLIDES.find((slide) => slide.id === "asset-scale-sources");
    expect(assetScale).toBeDefined();
    expect(assetScale?.visual.kind).toBe("compare-table");
    if (assetScale?.visual.kind === "compare-table") {
      expect(assetScale.visual.rows.map((row) => row.label)).toContain("테마 팩");
      const packs = assetScale.visual.rows.find((row) => row.label === "테마 팩");
      expect(packs?.current).toContain("49개");
      expect(packs?.snapshot).toContain("42개");
    }
  });
});

describe("TechCodeDeepDiveClip 프레임 매핑", () => {
  it("전체 프레임 수는 슬라이드 수 × 슬라이드당 프레임이다", () => {
    expect(TECH_DEEP_DIVE_TOTAL_FRAMES).toBe(
      TECH_DEEP_DIVE_SLIDES.length * TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES,
    );
    expect(TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES).toBe(180);
  });

  it("슬라이드 인덱스와 프레임이 왕복한다", () => {
    TECH_DEEP_DIVE_SLIDES.forEach((_, index) => {
      const frame = frameForDeepDiveSlideIndex(index);
      expect(slideIndexForDeepDiveFrame(frame)).toBe(index);
      expect(slideIndexForDeepDiveFrame(frame + TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES - 1)).toBe(index);
    });
  });

  it("범위를 벗어난 프레임은 처음·마지막 슬라이드로 고정한다", () => {
    expect(slideIndexForDeepDiveFrame(-10)).toBe(0);
    expect(slideIndexForDeepDiveFrame(TECH_DEEP_DIVE_TOTAL_FRAMES + 999)).toBe(
      TECH_DEEP_DIVE_SLIDES.length - 1,
    );
    expect(frameForDeepDiveSlideIndex(-1)).toBe(0);
    expect(frameForDeepDiveSlideIndex(999)).toBe(
      (TECH_DEEP_DIVE_SLIDES.length - 1) * TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES,
    );
  });
});

describe("TechCodeDeepDiveClip 렌더 스모크", () => {
  it("모든 슬라이드의 첫·중간·마지막 프레임에 제목·핵심 메시지·근거가 렌더된다", () => {
    for (const slide of TECH_DEEP_DIVE_SLIDES) {
      const start = frameForDeepDiveSlideIndex(slide.slideNumber - 1);
      for (const frame of [start, start + 90, start + TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES - 1]) {
        const html = renderToStaticMarkup(
          <TechCodeDeepDiveFrameView frame={frame} fps={TECH_DEEP_DIVE_CLIP_FPS} reducedMotion />,
        );
        expect(html).toContain(slide.title);
        expect(html).toContain(slide.takeaway);
        expect(html).toContain(slide.source);
        expect(html).toContain(`data-tech-deep-dive-slide-id="${slide.id}"`);
        for (const metric of slide.metrics) {
          expect(html).toContain(metric.value);
        }
      }
    }
  });

  it("파이프라인 슬라이드의 모든 단계가 마지막 프레임에 보인다", () => {
    for (const slide of TECH_DEEP_DIVE_SLIDES) {
      if (slide.visual.kind !== "pipeline-flow") continue;
      const lastFrame =
        frameForDeepDiveSlideIndex(slide.slideNumber - 1) + TECH_DEEP_DIVE_SLIDE_DURATION_FRAMES - 1;
      const html = renderToStaticMarkup(
        <TechCodeDeepDiveFrameView frame={lastFrame} fps={TECH_DEEP_DIVE_CLIP_FPS} reducedMotion />,
      );
      for (const step of slide.visual.steps) {
        expect(html).toContain(step);
      }
    }
  });

  it("에셋 규모 슬라이드의 표 행이 모두 보인다", () => {
    const slide = TECH_DEEP_DIVE_SLIDES.find((entry) => entry.id === "asset-scale-sources");
    expect(slide).toBeDefined();
    const frame = frameForDeepDiveSlideIndex((slide?.slideNumber ?? 1) - 1);
    const html = renderToStaticMarkup(
      <TechCodeDeepDiveFrameView frame={frame} fps={TECH_DEEP_DIVE_CLIP_FPS} reducedMotion />,
    );
    expect(html).toContain("테마 팩");
    expect(html).toContain("배치 가능 에셋");
    expect(html).toContain("13,597개");
    expect(html).toContain("1,929개");
    expect(html).toContain("과거 나열 수치");
    expect(html).not.toContain("14,928개");
  });
});
