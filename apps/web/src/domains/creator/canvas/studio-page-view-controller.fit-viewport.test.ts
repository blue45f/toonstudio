import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { STUDIO_FIT_MAXIMUM_SCALE, resolveStudioPageFitScale } from "./studio-page-view-controller";

const source = readFileSync(
  new URL("./studio-page-view-controller.ts", import.meta.url),
  "utf8",
);

function functionBody(name: string): string {
  const start = source.indexOf(`function ${name}(`);
  const end = source.indexOf("\n  }\n", start);
  expect(start).toBeGreaterThanOrEqual(0);
  return source.slice(start, end);
}

describe("Studio page whole-viewport fit wiring", () => {
  it("passes the unrotated document dimensions exactly once", () => {
    const body = functionBody("fitCanvasToViewport");
    expect(body).toContain('kind: "viewport"');
    expect(body).toContain("documentWidth: CANVAS_W");
    expect(body).toContain("documentHeight: canvasH");
    expect(body).toContain("rotation: canvasRotation");
    expect(body).not.toContain("studioViewDocumentWidth");
  });
});

// 의도된 변경: '원고 전체 보기'(⌘0·메뉴)가 1440 화면에서 187%로 키우던 것은 이름과 결과가 반대였다.
// 맞춤 계열은 이제 같은 계산을 지나고 100%를 넘기지 않는다. 사용자가 직접 확대하는 경로는 그대로다.
describe("맞춤 계열 배율 상한", () => {
  it("상한은 100%다", () => {
    expect(STUDIO_FIT_MAXIMUM_SCALE).toBe(1);
  });

  it("화면이 원고보다 넓으면 100%에서 멈춘다(확대하지 않는다)", () => {
    expect(resolveStudioPageFitScale({ kind: "width", viewportWidth: 1392, viewportHeight: 812, documentWidth: 720, documentHeight: 1280 })).toBe(1);
    expect(resolveStudioPageFitScale({ kind: "width", viewportWidth: 1440, viewportHeight: 849, documentWidth: 720, documentHeight: 1280 })).toBe(1);
    expect(resolveStudioPageFitScale({ kind: "viewport", viewportWidth: 3000, viewportHeight: 3000, documentWidth: 720, documentHeight: 1280 })).toBe(1);
  });

  it("화면이 원고보다 좁으면 줄여서 담는다", () => {
    // 375 폭: 양쪽 24px 여백을 뺀 327 / 720
    expect(resolveStudioPageFitScale({ kind: "width", viewportWidth: 375, viewportHeight: 768, documentWidth: 720, documentHeight: 1280 })).toBeCloseTo(327 / 720, 5);
    // 원고 전체를 담는 맞춤은 세로가 더 좁으면 세로에 맞춘다.
    const whole = resolveStudioPageFitScale({ kind: "viewport", viewportWidth: 1392, viewportHeight: 812, documentWidth: 720, documentHeight: 1280 });
    expect(whole).toBeCloseTo((812 - 48) / 1280, 5);
    expect(whole).toBeLessThan(1);
  });

  it("너비 맞춤·원고 전체 보기·화면 리셋이 모두 같은 계산을 지난다", () => {
    for (const name of ["fitCanvasToWidth", "fitCanvasToViewport", "resetView"]) {
      const body = functionBody(name);
      expect(body).toContain("resolveStudioPageFitScale({");
      expect(body).not.toMatch(/\? 4 : 2\.5/u);
    }
  });
});
