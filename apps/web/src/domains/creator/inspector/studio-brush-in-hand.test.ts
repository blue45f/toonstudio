// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STUDIO_ERASER_PRESETS } from "../brush/studio-eraser-presets";
import { createBrush, DEFAULT_STUDIO_BRUSH_SNAPSHOT } from "../brush/studio-brush-library";
import { resolveStudioRasterToolAvailability } from "../render/studio-raster-tool-availability";
import { StudioInspectorSelectedImageTools } from "../StudioInspectorImageToolsSection";
import { createStudioInspectorTabA11y } from "./inspector-tab-a11y";
import { studioBrushInHand } from "./studio-brush-in-hand";

import type { StudioInspectorAsideModel } from "../useStudioInspectorAsideModel";

// jsdom 에는 SQLite Worker 도 캔버스도 없다.
vi.mock("../workspace/local-database-runtime", () => ({ resetFailedStudioLocalDatabaseOwnership: async () => false, acquireStudioLocalDatabase: () => Promise.reject(new Error("막힘")) }));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const pen = { ...DEFAULT_STUDIO_BRUSH_SNAPSHOT, sourcePresetId: "ink-gpen", sourcePresetName: "G펜" };
const saved = [createBrush("먹선용", pen), createBrush("거친 분필", { ...pen, brushId: "chalk" })];
const model: Parameters<typeof studioBrushInHand>[0] = {
  activeSavedBrushId: null, savedBrushes: saved, activeInspectorBrushName: "G펜", currentBrushSnapshot: pen, drawMode: "pen",
};

describe("그리기에서 고른 브러시", () => {
  it("브러시 목록에서 골랐으면 목록에 적힌 이름과 지금 설정을 그대로 준다", () => {
    const { name, brush, eraser } = studioBrushInHand(model);
    expect({ name, eraser }).toEqual({ name: "G펜", eraser: false });
    expect(brush).toBe(pen);
  });

  it("작가가 저장한 브러시는 붙인 이름으로 부른다", () => {
    expect(studioBrushInHand({ ...model, activeSavedBrushId: saved[1]!.id }).name).toBe("거친 분필");
  });

  it("쓰던 브러시를 저장함에서 지웠으면 목록의 이름으로 돌아간다", () => {
    expect(studioBrushInHand({ ...model, activeSavedBrushId: "지운 브러시" }).name).toBe("G펜");
  });

  it("그리기 브러시를 들었으면 어떤 도구에서든 가져올 수 있고, 지우개를 들었을 때만 지우개라고 알린다", () => {
    const modes = ["pen", "eraser", "shape", "pixel", "lasso-fill"] as const;
    expect(modes.filter((drawMode) => studioBrushInHand({ ...model, drawMode }).eraser)).toEqual(["eraser"]);
  });

  it("지우개를 든 채 도형이나 픽셀 펜으로 바꾸면 손에는 여전히 지우개가 있다", () => {
    for (const { id } of STUDIO_ERASER_PRESETS) {
      const currentBrushSnapshot = { ...pen, brushId: id };
      for (const drawMode of ["eraser", "shape", "pixel", "lasso-fill"] as const) {
        expect(studioBrushInHand({ ...model, currentBrushSnapshot, drawMode }).eraser).toBe(true);
      }
    }
  });

  it("속성 패널의 리터치 칸은 세 픽셀 붓에 모두 지금 브러시를 알려 준다", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const picture = {
      id: "그림", type: "image", src: "data:image/png;base64,AAAA", x: 0, y: 0, width: 100, height: 100, rotation: 0,
    } as const;
    const inspector: Partial<StudioInspectorAsideModel> = {
      ...model, activeSavedBrushId: saved[0]!.id,
      selected: picture, elements: [picture], groups: [], marqueeIds: [],
      colorRangeSamples: [], puppetWarpPins: [], liquifyRadius: 40, liquifyStrength: 50,
      activeImageInspectorTab: "retouch", shouldMountImageInspectorTab: (tab) => tab === "retouch",
      inspectorLayout: { image: "retouch" } as StudioInspectorAsideModel["inspectorLayout"],
      inspectorInteractionPolicy: { page: {}, selection: {} } as StudioInspectorAsideModel["inspectorInteractionPolicy"],
      rasterAvailability: (id) => resolveStudioRasterToolAvailability(id, { selectedType: "image" }),
    };
    render(createElement(StudioInspectorSelectedImageTools, {
      model: inspector as StudioInspectorAsideModel, tabA11y: createStudioInspectorTabA11y("시험"),
    }));
    await screen.findByRole("button", { name: "물감 섞어 칠하기 켜기" }, { timeout: 20_000 });
    expect(screen.queryAllByText("지금 브러시: 먹선용")).toHaveLength(3);
  });
});
