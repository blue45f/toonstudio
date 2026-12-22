import { describe, expect, it } from "vitest";

import { BRUSH_PRESETS } from "../brush/brush";
import { toStudioBrushEraseStroke } from "../brush/studio-brush-erase-stroke";
import { isDirectLiveDraftEl, resolveStudioDraftPreviewActiveLane } from "../brush/studio-draw-rendering";
import { planStudioDrawPointerStart } from "../brush/studio-draw-pointer-start-plan";
import { isStudioSkiaDocumentElement } from "../render/studio-skia-document-plan";
import { STUDIO_PIXEL_PENCIL_RENDER_MODE } from "../workspace/pixel-pencil";
import { selectStudioLiveStrokeMedia } from "./studio-live-stroke-media-selection";

import type { DrawEl } from "../studio-element-model";
import type { StudioLiveStrokeMediaSelectionInput } from "./studio-live-stroke-media-selection";

// 브러시로 지우는 획은 지우개 획이지만 둥근 붓 자국이 아니다. 둥근 지우개만 그릴 줄 아는 빠른 길(직접 그리기,
// 덮개, GPU, 정착 화면)로 들어가면 긋는 동안이나 뗀 뒤에 모양이 달라지므로, 본문 레이어에서만 그려야 한다.

const LANE: StudioLiveStrokeMediaSelectionInput = {
  livingInkPhysicalModeEnabled: true,
  retainedHasSettledStrokes: true,
  explicitBackend: "webgpu",
  hardwareReady: true,
  rolloutPrefersGpu: true,
};

function pen(brush: string): DrawEl {
  const { element } = planStudioDrawPointerStart({
    id: `stroke-${brush}`,
    position: { x: 12, y: 34 },
    pointer: { pointerType: "pen", pressure: 0.42, tiltX: 31, tiltY: -22, twist: 271, timeStamp: 456 },
    drawMode: "pen", drawShape: "line", shapeFill: false, color: "#123456", strokeWidth: 8, brushOpacity: 1,
    brush, stampTuning: null, brushDynamics: {}, stabilizer: 0, stabilizerMode: "standard",
    velocitySensitivity: 0.65, pressureCurve: 1, positionScale: 2,
    brushTip: { tiltEnabled: true, angleDeg: 45, roundness: 0.32 },
    symmetry: { type: "none", centerX: 400, centerY: 600, radialCount: 6 },
  });
  return { ...element, points: [12, 34, 40, 50, 80, 44] };
}

const brushes = [
  ...BRUSH_PRESETS.filter((preset) => (preset.operation ?? "paint") === "paint").map((preset) => preset.id),
  STUDIO_PIXEL_PENCIL_RENDER_MODE,
];

describe("브러시로 지우는 획이 지나는 길", () => {
  it("어떤 브러시든 둥근 지우개만 그리는 빠른 길을 고르지 않는다", () => {
    for (const brush of brushes) {
      const erase = toStudioBrushEraseStroke(pen(brush));
      expect(erase.eraseWithBrush, brush).toBeDefined();
      expect(isDirectLiveDraftEl(erase), brush).toBe(false);
      expect(isStudioSkiaDocumentElement(erase), brush).toBe(false);
      expect(selectStudioLiveStrokeMedia(erase, LANE), brush).toEqual({ kind: "none" });
      expect(resolveStudioDraftPreviewActiveLane(erase), brush).toBeNull();
    }
  });

  it("둥근 지우개가 지나는 길은 그대로다", () => {
    const round: DrawEl = { ...toStudioBrushEraseStroke(pen("pen")), eraseWithBrush: undefined };
    expect(isDirectLiveDraftEl(round)).toBe(true);
    expect(isStudioSkiaDocumentElement(round)).toBe(true);
    expect(selectStudioLiveStrokeMedia(round, LANE)).toEqual({ kind: "retained" });
    expect(selectStudioLiveStrokeMedia(round, { ...LANE, retainedHasSettledStrokes: false })).toEqual({ kind: "canvas2d" });
  });
});
