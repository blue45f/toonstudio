/**
 * 집계는 그림을 만들지 않는다.
 *
 * 속성 칸과 필터 사전점검은 획을 그을 때마다 페이지 전체를 훑어 무엇을 픽셀로 옮길 수 있는지 센다. 예전에는 이때도
 * 실제 내보내기처럼 도장마다 질감 PNG를 만들었다. 굵은 분필은 획 하나에 1~4초를 멈췄고, 네 획이면 SVG 질감 용량 한도를
 * 넘어 오류가 화면을 그리는 중에 나서 편집기가 통째로 오류 화면이 됐다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { materializeStudioBrushCatalogSelection } from "../brush/studio-brush-selection";
import { runStudioFilterPreflightEffect } from "../cuttoon-edit/studio-host-workspace-helpers";
import * as svgExport from "../export/studio-svg-export";

import {
  planStudioEditableRasterCopy,
  summarizeStudioRasterPreparationSources,
} from "./studio-raster-edit-preparation";

import type { DrawEl } from "../studio-element-model";

vi.mock("../export/studio-svg-export", async (importOriginal) => {
  const original = await importOriginal<typeof import("../export/studio-svg-export")>();
  return { ...original, exportPageToSvg: vi.fn(original.exportPageToSvg) };
});

const PAGE = { width: 720, height: 1_080 };

async function stroke(brush: string, index: number, strokeWidth: number): Promise<DrawEl> {
  const picked = await materializeStudioBrushCatalogSelection(brush);
  if (!picked?.brushDynamics) throw new Error(`카탈로그에 없는 브러시: ${brush}`);
  const count = 81;
  const channel = (value: number) => new Array<number>(count).fill(value);
  return {
    id: `${brush}-${index}`, type: "draw", kind: "freehand", mode: "pen", stroke: "#22334a", strokeWidth, opacity: 0.9,
    points: Array.from({ length: count }, (_, step) => [40 + step * 8, 100 + index * 90]).flat(),
    brush: picked.runtimeBrushId, brushCatalogId: picked.catalogId, sampleSpacing: 1, paintModel: "bounded-flow-v2",
    pressures: channel(0.7), tangentialPressures: channel(0), speeds: channel(0),
    tiltXs: channel(0), tiltYs: channel(0), twists: channel(0), brushDynamics: picked.brushDynamics,
  };
}

const exported = () => vi.mocked(svgExport.exportPageToSvg).mock.results.map((result) => (
  result.type === "return" ? result.value.svg : `오류: ${String(result.value)}`
));

afterEach(() => vi.mocked(svgExport.exportPageToSvg).mockClear());

describe("픽셀로 옮길 수 있는지 세기", () => {
  it("굵은 분필 네 획도 질감 그림 없이 세고, 모두 옮길 수 있다고 답한다", async () => {
    const elements = await Promise.all([0, 1, 2, 3].map((index) => stroke("chalk", index, 60)));
    const summary = summarizeStudioRasterPreparationSources({ ...PAGE, elements });
    expect(summary).toMatchObject({ visibleVectorDrawCount: 4, exactRenderableVisibleCount: 4, unsupportedVisibleCount: 0 });
    expect(planStudioEditableRasterCopy({ pageId: "page", ...PAGE, elements }, true)).toMatchObject({ ok: true });
    expect(exported()).toHaveLength(2);
    for (const svg of exported()) {
      expect(svg).toMatch(/data-brush-coverage="ellipse"/u);
      expect(svg).not.toContain("data:image/png");
    }
  });

  it("그림을 만들지 않아도 답은 실제 내보내기와 같다", async () => {
    const drawn = await Promise.all(["chalk", "airbrush", "charcoal", "crayon"].map((brush, index) => stroke(brush, index, 16)));
    for (const elements of [drawn, [{ ...drawn[0]!, points: [Number.NaN, 0, 1, 1] }, drawn[1]!]]) {
      const input = { pageId: "page", ...PAGE, elements };
      expect(planStudioEditableRasterCopy(input, true)).toEqual(planStudioEditableRasterCopy(input));
    }
    expect(exported()[1]).toContain("data:image/png");
  });

  it("합성 폴더에 굵은 분필이 있어도 집계와 실제 내보내기의 클리핑 판정은 같다", async () => {
    const chalk = await Promise.all([0, 1, 2, 3].map((index) => stroke("chalk", index, 59)));
    const elements: DrawEl[] = [
      { id: "paper", type: "draw", kind: "rect", points: [0, 0, PAGE.width, PAGE.height], stroke: "#ffcc88", strokeWidth: 0, fill: "#ffcc88" },
      ...chalk.map((element) => ({ ...element, groupId: "g" })),
    ];
    const groups = [{ id: "g", name: "합성 폴더", compositePath: [{ id: "f", opacity: 0.6 }] }];
    const input = { pageId: "page", ...PAGE, bg: "#ffffff", elements, groups };
    expect(planStudioEditableRasterCopy(input, true)).toEqual(planStudioEditableRasterCopy(input));
    expect(planStudioEditableRasterCopy(input, true)).toMatchObject({ ok: true });
    const exact = svgExport.exportPageToSvg(input);
    expect(exact.skipped).toEqual([]);
    expect(exact.svg.match(/data-brush-coverage="textured-stroke"/gu)).toHaveLength(4);
    expect(exact.svg).toContain("isolation:isolate");

    const clipped = { ...input, groups: [{ ...groups[0]!, compositePath: [{ id: "f", opacity: 0.6, clipBelow: true }] }] };
    const clippedCensus = planStudioEditableRasterCopy(clipped, true);
    expect(clippedCensus).toEqual(planStudioEditableRasterCopy(clipped));
    expect(clippedCensus).toMatchObject({ ok: false });
    expect(svgExport.exportPageToSvg(clipped).skipped).toContainEqual(expect.objectContaining({ mode: "approximated", label: { code: "clipMaskUnsupported" } }));
  });

  it("획을 그을 때마다 도는 필터 사전점검은 그림을 만들지 않는다", async () => {
    vi.useFakeTimers();
    try {
      const elements = [await stroke("chalk", 0, 60)];
      const setReason = vi.fn();
      runStudioFilterPreflightEffect({
        studioDirectImageFilterTarget: false, viewTransformSuppressed: false, timelinePlaying: false,
        drawingRef: { current: null },
        studioFilterPreflightContextRef: { current: () => ({ input: { pageId: "page", ...PAGE, elements } }) },
        setStudioFilterDocumentPreflightReason: setReason,
      });
      await vi.advanceTimersByTimeAsync(300);
      vi.useRealTimers();
      await vi.waitFor(() => expect(setReason).toHaveBeenCalledWith(null), { timeout: 20_000 });
      expect(exported()).toHaveLength(1);
      expect(exported()[0]).not.toContain("data:image/png");
    } finally {
      vi.useRealTimers();
    }
  });
});
