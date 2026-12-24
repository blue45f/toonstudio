// @vitest-environment jsdom

/** 영어 화면에서 이미지 도구를 준비하고 영역을 고르는 칸(대상 준비·선택 도구·선택 작업대·마술봉·배경 제거 등)에 한국어가 남지 않는지 지킨다. */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioRadianceExportButton } from "../canvas/StudioRadianceExportButton";
import { resolveStudioRasterToolAvailability, STUDIO_RASTER_TOOL_IDS } from "../render/studio-raster-tool-availability";
import { StudioMagicWandPanel } from "../selection/StudioMagicWandPanel";
import { StudioSelectionFrameScale } from "../selection/StudioSelectionFrameScale";
import { StudioBgRemoveButton } from "../StudioBgRemoveButton";
import { StudioColorPalettePanel } from "../StudioColorPalettePanel";
import { StudioLineCleanupPanel } from "../StudioLineCleanupPanel";
import { StudioInspectorFilterLauncher, StudioInspectorPixelSelectionLauncher, StudioRasterToolRecoveryPanel } from "../StudioRasterToolRecoveryPanel";
import { StudioRasterVectorizeButton } from "../StudioRasterVectorizeButton";
import { StudioSelectionWorkbenchPanel } from "../StudioSelectionWorkbenchPanel";
import { emptyPixelSelection, rectSelectionPolygon } from "../studio-selection-tools";

import { imageToolReason } from "./image-tool-reasons";

import type { StudioRasterToolAvailabilityContext } from "../render/studio-raster-tool-availability";

const palette = vi.hoisted(() => ({ extract: vi.fn(), create: vi.fn() }));
vi.mock("../color/color-palette", async (load) => ({ ...(await load<typeof import("../color/color-palette")>()), extractPalette: palette.extract }));
vi.mock("../color/palette-library", async (load) => ({ ...(await load<typeof import("../color/palette-library")>()), createPalette: palette.create }));

vi.mock("../selection/selection-source-browser", async (load) => ({
  ...(await load<typeof import("../selection/selection-source-browser")>()),
  selectOpaqueFromImageSource: () => Promise.reject(new Error("이미지를 읽지 못했어요.")),
}));

const SOURCE = "data:image/png;base64,iVBORw0KGgo=";
const selection = {
  ...emptyPixelSelection(),
  featherPx: 3,
  subpaths: [{ mode: "add" as const, points: rectSelectionPolygon({ x: 0.1, y: 0.1 }, { x: 0.8, y: 0.8 }) }],
};

beforeEach(() => {
  palette.extract.mockResolvedValue(["#ff0000", "#336699", "#ffffff"]);
  palette.create.mockReturnValue(null);
  showStudioIn("en");
});
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  showStudioIn("ko");
});

describe("영어 화면의 이미지 도구 준비와 영역 선택", () => {
  it.each<[string, StudioRasterToolAvailabilityContext]>([
    ["그림을 골랐을 때", { selectedType: "image" }],
    ["고른 것이 없을 때", {}],
    ["선만 있을 때", { selectedType: "draw", exactRenderableVisibleCount: 2, visibleVectorDrawCount: 2 }],
    ["숨긴 그림일 때", { selectedType: "image", selectedHidden: true }],
    ["잠긴 그림일 때", { selectedType: "image", selectedMutationBlockedReason: "선택한 레이어가 잠겨 있어요.", selectedMutationRecovery: "unlock" }],
    ["페이지가 잠겼을 때", { documentMutationBlockedReason: "저장이 끝난 뒤 편집할 수 있어요." }],
    ["움직이는 그림일 때", { selectedType: "image", selectedAnimated: true }],
  ])("%s 대상 준비와 도구 고르기에 한글이 남지 않는다", (_name, context) => {
    const { container } = render(<>
      <StudioRasterToolRecoveryPanel entries={STUDIO_RASTER_TOOL_IDS.map((id) => resolveStudioRasterToolAvailability(id, context))} onRecover={vi.fn()} />
      <StudioInspectorPixelSelectionLauncher availability={resolveStudioRasterToolAvailability("pixel-marquee", context)} activeTool="lasso" onPickTool={vi.fn()} onRecover={vi.fn()} />
      <StudioInspectorFilterLauncher availability={resolveStudioRasterToolAvailability("filter", context)} onRecover={vi.fn()} onSelect={vi.fn()} />
    </>);
    expect(container.textContent).toContain("Magic wand");
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("선택 작업대는 저장한 이름과 결과까지 영어로 알린다", async () => {
    const { container } = render(<StudioSelectionWorkbenchPanel
      selection={selection} operation="intersect" imageSource={SOURCE} scopeKey="picture" storage={window.localStorage} onCommitSelection={vi.fn()}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Save the current selection" }));
    await waitFor(() => expect(screen.getByText("Saved “Selection 1” on this device.")).toBeTruthy());
    expect(within(screen.getByRole("list", { name: "Saved selections" })).getByText("Areas: 1 · feather 3px")).toBeTruthy();
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("하지 못한 일은 영어 화면에서도 경고 색으로 알린다", async () => {
    const { container } = render(<StudioSelectionWorkbenchPanel
      selection={selection} operation="replace" imageSource={SOURCE} scopeKey="picture" storage={null} onCommitSelection={vi.fn()}
    />);
    fireEvent.click(screen.getByRole("button", { name: "Select pixels by the layer's opacity" }));
    await waitFor(() => expect(container.querySelector(".text-warning")?.textContent).toContain("The selection couldn't be made"));
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("마술봉·배경 제거·벡터 변환·선화 정리·저장 단추에 한글이 남지 않는다", async () => {
    const image = { id: "picture", type: "image", src: SOURCE, x: 0, y: 0, width: 80, height: 60, rotation: 0 } as never;
    const { container } = render(<>
      <StudioMagicWandPanel active busy tolerance={24} onToggleActive={vi.fn()} onToleranceChange={vi.fn()} />
      <StudioMagicWandPanel active={false} tolerance={24} onToggleActive={vi.fn()} onToleranceChange={vi.fn()} hasReference={false} />
      <StudioSelectionFrameScale onScaleAlong={vi.fn()} />
      <StudioBgRemoveButton src={SOURCE} onResult={vi.fn()} onOpenLayerLift={vi.fn()} />
      <StudioRasterVectorizeButton src={SOURCE} image={image} onInsert={vi.fn()} onInsertVectorLayer={vi.fn()} />
      <StudioLineCleanupPanel src={SOURCE} onResult={vi.fn()} />
      <StudioRadianceExportButton src={SOURCE} />
      <StudioColorPalettePanel src={SOURCE} onPickColor={vi.fn()} />
    </>);
    await screen.findByText("Main colors");
    for (const name of ["Line art", "Logo", "Poster"]) fireEvent.click(screen.getByRole("button", { name }));
    fireEvent.click(await screen.findByRole("button", { name: "Save to my palettes" }));
    expect(palette.create).toHaveBeenCalledWith("Colors from an image", expect.any(Array));
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it.each([
    "layer/studio-layer-lift-availability.ts", "layer/studio-layer-lift-disabled-reason.ts",
    "workspace/linked-3d-raster-edit-policy.ts", "project/work-asset-edit-guard.ts",
  ])("%s가 만드는 막힌 까닭에는 모두 영어 짝이 있다", (path) => {
    const source = readFileSync(join(import.meta.dirname, "..", path), "utf8");
    const reasons = [...source.matchAll(/"([^"\n]*[가-힣][^"\n]*)"/gu)].map(([, reason]) => reason!);
    expect(reasons.length).toBeGreaterThan(0);
    expect(reasons.filter((reason) => /isn't available right now|[가-힣]/u.test(imageToolReason(reason, false)!))).toEqual([]);
  });

  it("짝이 없는 까닭도 영어 화면에 한국어로 보이지 않는다", () => {
    expect(imageToolReason("처음 보는 까닭", false)).toMatch(/isn't available right now/u);
    expect(imageToolReason("처음 보는 까닭", true)).toBe("처음 보는 까닭");
    expect(imageToolReason(null, false)).toBeNull();
  });
});
