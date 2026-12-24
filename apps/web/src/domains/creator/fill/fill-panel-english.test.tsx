// @vitest-environment jsdom

/** 영어 화면의 채우기 패널에 한국어가 남지 않는지 지킨다. */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { StudioFloodFillPanel, type StudioFloodFillPanelProps } from "../StudioFloodFillPanel";

import { DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS } from "./advanced-fill-settings";

import type { AdvancedFillDiagnostics } from "./advanced-fill";

const fill = (over: Partial<StudioFloodFillPanelProps> = {}) => {
  const panel = <StudioFloodFillPanel
    active={false} busy={false} fillColor="#336699" settings={{ ...DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS }} referenceLayerCount={2} visibleRasterCount={3} selectedIsReference={false}
    onToggleActive={vi.fn()} onFillColorChange={vi.fn()} onSettingsChange={vi.fn()} onToggleSelectedReference={vi.fn()} onResetSettings={vi.fn()} canUndoFill onUndoFill={vi.fn()} {...over}
  />;
  const view = render(panel);
  for (const details of view.container.querySelectorAll("details")) details.open = true;
  return view;
};
const result = (status: AdvancedFillDiagnostics["status"], over: Record<string, unknown> = {}) => ({
  status, paintedPixelCount: 1200, referenceSource: "reference-image", leakGuard: { triggered: status === "leak-guarded" }, matched: { areaRatio: 0.7 }, final: { areaRatio: 0.2, touchesCanvasEdge: true }, ...over,
}) as unknown as AdvancedFillDiagnostics;
const settings = (over: Partial<StudioFloodFillPanelProps["settings"]>) => ({ ...DEFAULT_STUDIO_ADVANCED_FILL_SETTINGS, ...over });

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  showStudioIn("ko");
});

describe("영어 화면의 채우기 패널", () => {
  it.each<[string, Partial<StudioFloodFillPanelProps>, RegExp]>([
    ["꺼져 있을 때", {}, /Fill on the canvas/u],
    ["켜져 있을 때", { active: true, selectedIsReference: true }, /Turn off fill/u],
    ["계산할 때", { active: true, busy: true }, /Press this at any time/u],
    ["앞 계산이 남았을 때", { busy: true }, /Working…/u],
    ["끌어서 허용 오차를 맞출 때", { active: true, colorDropGesture: { percent: 73, startPercent: 13 } as StudioFloodFillPanelProps["colorDropGesture"] }, /Dragging: 73% · .*go back to 13%/u],
    ["막혔을 때", { targetUnsupportedReason: "선택한 레이어가 잠겨 있어요." }, /Unlock|unlocked|locked/u],
    ["올가미로 채울 때", { settings: settings({ lassoFill: true }) }, /outline the area to fill/u],
    ["올가미로 지울 때", { settings: settings({ lassoFill: "erase-visible" }) }, /Turn on lasso eraser/u],
    ["틈을 닫고 넓힐 때", { settings: settings({ closeGapPx: 8, expansionPx: 3 }) }, /Spreads \+3px under the lines · Close gaps 8px/u],
    ["틈을 닫지 않고 좁힐 때", { settings: settings({ closeGapPx: 0, expansionPx: -2, tolerance: 240 }) }, /Stops -2px inside the lines · Close gaps off/u],
    ["참조가 없을 때", { settings: settings({ referenceScope: "reference" }), referenceLayerCount: 0 }, /No layers are available/u],
    ["채웠을 때", { diagnostics: result("applied") }, /Filled/u],
    ["샜을 때", { diagnostics: result("leak-guarded", { referenceSource: "target" }) }, /Stopped a leak/u],
    ["채울 곳이 없을 때", { diagnostics: result("empty"), statusMessage: "Combined preview" }, /This fill/u],
  ])("%s 한글이 남지 않는다", (_name, over, words) => {
    const { container } = fill(over);
    expect(container.textContent).toMatch(words);
    expect(hangulOnScreen(container)).toEqual([]);
  });

  it("화면 언어를 바꾸면 이름과 요약이 함께 바뀐다", () => {
    const { container } = fill();
    expect(screen.getByRole("slider", { name: "Close gaps" })).toBeTruthy();
    showStudioIn("ko");
    expect(screen.getByRole("slider", { name: "선 틈 메우기" })).toBeTruthy();
    expect(container.textContent).toContain("오차 ");
  });
});
