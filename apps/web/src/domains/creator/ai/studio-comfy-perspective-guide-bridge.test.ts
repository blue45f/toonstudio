import { inspectComfyInputRasterBytes } from "@toonstudio/contracts/scenario-node-pipeline";
import { describe, expect, it } from "vitest";

import { createDefaultPerspectiveGuide } from "../drawing/studio-perspective-guide-authoring";

import {
  clearStagedStudioComfyLineartGuide,
  readStagedStudioComfyLineartGuide,
} from "./studio-comfy-lineart-guide-bridge";
import {
  render2dPerspectiveComfyGuideDataUrl,
  stage2dPerspectiveComfyGuide,
} from "./studio-comfy-perspective-guide-bridge";

function decodePngBytes(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(",")[1] ?? "";
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

describe("02 2D 원근·원호·동심원·방사 + 말풍선 안전영역 ComfyUI ControlNet 가이드 브리지", () => {
  it("2점 원호(curvilinear) + 어안(fisheye) 곡선 + 대각 S-커브 말풍선 안전영역을 8-bit PNG로 합성한다", () => {
    const guide = createDefaultPerspectiveGuide("two-point", {
      width: 320,
      height: 240,
    });
    const rendered = render2dPerspectiveComfyGuideDataUrl({
      guide,
      sourceCanvas: { width: 320, height: 240 },
      width: 320,
      height: 480,
      displayMode: "fisheye",
      auxiliaryKind: "curvilinear",
      balloonSafeZoneLayout: "dual-diagonal",
    });

    expect(rendered.width).toBe(320);
    expect(rendered.height).toBe(480);
    expect(rendered.segmentCount).toBeGreaterThan(20);
    expect(rendered.auxiliarySegmentCount).toBeGreaterThan(0);
    expect(rendered.plan.exclusionRects).toHaveLength(2);
    expect(rendered.summaryLabelKo).toContain("어안 곡선");
    expect(rendered.summaryLabelKo).toContain("원호 보조선");

    const inspected = inspectComfyInputRasterBytes(decodePngBytes(rendered.dataUrl));
    expect(inspected.mime).toBe("image/png");
    expect(inspected.width).toBe(320);
    expect(inspected.height).toBe(480);
  });

  it("동심원(concentric)·방사(radial) 보조 격자와 우상단 말풍선 여백을 ComfyUI 브리지 슬롯에 즉시 스테이징한다", () => {
    clearStagedStudioComfyLineartGuide("creator-perspective-test");

    const concentric = render2dPerspectiveComfyGuideDataUrl({
      width: 240,
      height: 320,
      auxiliaryKind: "concentric",
      balloonSafeZoneLayout: "top-right-lead",
    });
    const radialPacket = stage2dPerspectiveComfyGuide({
      actorId: "creator-perspective-test",
      cutLabel: "컷 03 액션 등장",
      width: 240,
      height: 320,
      auxiliaryKind: "radial",
      balloonSafeZoneLayout: "top-right-lead",
    });

    expect(concentric.auxiliarySegmentCount).toBeGreaterThan(10);
    expect(radialPacket.origin).toBe("2d-layered-canvas");
    expect(radialPacket.balloonSafeZoneLayout).toBe("top-right-lead");
    expect(radialPacket.labelKo).toContain("컷 03 액션 등장");
    expect(radialPacket.labelKo).toContain("방사 격자");

    const readBack = readStagedStudioComfyLineartGuide("creator-perspective-test");
    expect(readBack?.packetId).toBe(radialPacket.packetId);
    expect(readBack?.width).toBe(240);
    expect(readBack?.height).toBe(320);
  });
});
