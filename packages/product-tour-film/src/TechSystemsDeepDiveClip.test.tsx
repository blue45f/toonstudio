import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import {
  TECH_SYSTEMS_DEEP_DIVE_CLIP_FPS,
  TECH_SYSTEMS_DEEP_DIVE_SLIDES,
  TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES,
  TECH_SYSTEMS_DEEP_DIVE_TOTAL_FRAMES,
  TechSystemsDeepDiveFrameView,
  frameForSystemsDeepDiveSlideIndex,
  slideIndexForSystemsDeepDiveFrame,
} from "./TechSystemsDeepDiveClip";

describe("TechSystemsDeepDiveClip 슬라이드 데이터", () => {
  it("6개 슬라이드 id가 유일하고 번호가 1부터 연속이다", () => {
    expect(TECH_SYSTEMS_DEEP_DIVE_SLIDES).toHaveLength(6);
    expect(new Set(TECH_SYSTEMS_DEEP_DIVE_SLIDES.map((slide) => slide.id)).size).toBe(6);
    TECH_SYSTEMS_DEEP_DIVE_SLIDES.forEach((slide, index) => {
      expect(slide.slideNumber).toBe(index + 1);
    });
  });

  it("모든 슬라이드에 제목·설명·핵심 메시지·경로·근거가 있다", () => {
    for (const slide of TECH_SYSTEMS_DEEP_DIVE_SLIDES) {
      expect(slide.title.trim().length).toBeGreaterThan(0);
      expect(slide.subtitle.trim().length).toBeGreaterThan(0);
      expect(slide.takeaway.trim().length).toBeGreaterThan(0);
      expect(slide.kicker.trim().length).toBeGreaterThan(0);
      expect(slide.route.startsWith("/")).toBe(true);
      expect(slide.source.trim().length).toBeGreaterThan(0);
    }
  });

  it("모든 슬라이드에 핵심 지표가 정확히 3개 있고 상태는 current/target이다", () => {
    for (const slide of TECH_SYSTEMS_DEEP_DIVE_SLIDES) {
      expect(slide.metrics).toHaveLength(3);
      for (const metric of slide.metrics) {
        expect(metric.value.trim().length).toBeGreaterThan(0);
        expect(metric.label.trim().length).toBeGreaterThan(0);
        expect(["current", "target"]).toContain(metric.status);
      }
    }
  });

  it("시각 요소가 종류별 규칙을 지킨다", () => {
    for (const slide of TECH_SYSTEMS_DEEP_DIVE_SLIDES) {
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
      } else {
        expect(visual.nodes).toHaveLength(4);
        expect(new Set(visual.nodes).size).toBe(4);
      }
    }
  });

  it("검증 게이트 슬라이드는 CI core 7개 검사를 그대로 쓴다", () => {
    const gates = TECH_SYSTEMS_DEEP_DIVE_SLIDES.find((slide) => slide.id === "verify-gates");
    expect(gates).toBeDefined();
    expect(gates?.visual.kind).toBe("pipeline-flow");
    if (gates?.visual.kind === "pipeline-flow") {
      expect(gates.visual.steps).toEqual([
        "lint",
        "types",
        "regression",
        "performance",
        "accessibility",
        "build",
        "database",
      ]);
    }
  });

  it("렌더러 원장 슬라이드는 원장에 등록된 엔진 수를 적는다", () => {
    const roles = TECH_SYSTEMS_DEEP_DIVE_SLIDES.find((slide) => slide.id === "renderer-roles");
    expect(roles?.metrics.map((metric) => metric.value)).toContain("20개 엔진");
    expect(roles?.source).toContain("renderer-roles.ts");
  });

  it("저장 복구 슬라이드의 3초 진입은 목표 상태로 구분한다", () => {
    const save = TECH_SYSTEMS_DEEP_DIVE_SLIDES.find((slide) => slide.id === "save-recovery");
    const entry = save?.metrics.find((metric) => metric.value === "3초 진입");
    expect(entry?.status).toBe("target");
  });
});

describe("TechSystemsDeepDiveClip 프레임 매핑", () => {
  it("전체 프레임 수는 슬라이드 수 × 슬라이드당 프레임이다", () => {
    expect(TECH_SYSTEMS_DEEP_DIVE_TOTAL_FRAMES).toBe(
      TECH_SYSTEMS_DEEP_DIVE_SLIDES.length * TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES,
    );
    expect(TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES).toBe(180);
  });

  it("슬라이드 인덱스와 프레임이 왕복한다", () => {
    TECH_SYSTEMS_DEEP_DIVE_SLIDES.forEach((_, index) => {
      const frame = frameForSystemsDeepDiveSlideIndex(index);
      expect(slideIndexForSystemsDeepDiveFrame(frame)).toBe(index);
      expect(slideIndexForSystemsDeepDiveFrame(frame + TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES - 1)).toBe(index);
    });
  });

  it("범위를 벗어난 프레임은 처음·마지막 슬라이드로 고정한다", () => {
    expect(slideIndexForSystemsDeepDiveFrame(-10)).toBe(0);
    expect(slideIndexForSystemsDeepDiveFrame(TECH_SYSTEMS_DEEP_DIVE_TOTAL_FRAMES + 999)).toBe(
      TECH_SYSTEMS_DEEP_DIVE_SLIDES.length - 1,
    );
    expect(frameForSystemsDeepDiveSlideIndex(-1)).toBe(0);
    expect(frameForSystemsDeepDiveSlideIndex(999)).toBe(
      (TECH_SYSTEMS_DEEP_DIVE_SLIDES.length - 1) * TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES,
    );
  });
});

describe("TechSystemsDeepDiveClip 렌더 스모크", () => {
  it("모든 슬라이드의 첫·중간·마지막 프레임에 제목·핵심 메시지·근거가 렌더된다", () => {
    for (const slide of TECH_SYSTEMS_DEEP_DIVE_SLIDES) {
      const start = frameForSystemsDeepDiveSlideIndex(slide.slideNumber - 1);
      for (const frame of [start, start + 90, start + TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES - 1]) {
        const html = renderToStaticMarkup(
          <TechSystemsDeepDiveFrameView frame={frame} fps={TECH_SYSTEMS_DEEP_DIVE_CLIP_FPS} reducedMotion />,
        );
        expect(html).toContain(slide.title);
        expect(html).toContain(slide.takeaway);
        expect(html).toContain(slide.source);
        expect(html).toContain(`data-tech-systems-deep-dive-slide-id="${slide.id}"`);
        for (const metric of slide.metrics) {
          expect(html).toContain(metric.value);
        }
      }
    }
  });

  it("파이프라인 슬라이드의 모든 단계가 마지막 프레임에 보인다", () => {
    for (const slide of TECH_SYSTEMS_DEEP_DIVE_SLIDES) {
      if (slide.visual.kind !== "pipeline-flow") continue;
      const lastFrame =
        frameForSystemsDeepDiveSlideIndex(slide.slideNumber - 1) +
        TECH_SYSTEMS_DEEP_DIVE_SLIDE_DURATION_FRAMES - 1;
      const html = renderToStaticMarkup(
        <TechSystemsDeepDiveFrameView frame={lastFrame} fps={TECH_SYSTEMS_DEEP_DIVE_CLIP_FPS} reducedMotion />,
      );
      for (const step of slide.visual.steps) {
        expect(html).toContain(step);
      }
    }
  });
});
