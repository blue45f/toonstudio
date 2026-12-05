// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  BRUSH_LAB_MEASUREMENT_PENDING_TAG,
  buildCharacterLabTelemetryFromVrmSync,
  CHARACTER_LAB_MEASUREMENT_PENDING_TAG,
  CROSS_LABS_TELEMETRY_STORAGE_KEY,
  deriveCharacterOutlineWidthMm,
  loadCrossLabsMeasuredTelemetry,
  recordBrushLabTelemetry,
  recordCharacterLabTelemetry,
  resetCrossLabsMeasuredTelemetry,
  subscribeCrossLabsMeasuredTelemetry,
} from "./character-lab-fresh-ideas-telemetry";

describe("character-lab-fresh-ideas-telemetry", () => {
  afterEach(() => {
    resetCrossLabsMeasuredTelemetry();
    sessionStorage.clear();
  });

  it("starts empty (pending) with zero fabricated fallback scores", () => {
    const initial = loadCrossLabsMeasuredTelemetry();
    expect(initial.characterLab).toBeNull();
    expect(initial.brushLab).toBeNull();
    expect(CHARACTER_LAB_MEASUREMENT_PENDING_TAG).toContain("측정 필요");
    expect(BRUSH_LAB_MEASUREMENT_PENDING_TAG).toContain("측정 필요");
  });

  it("derives real outline width in mm from toon material settings", () => {
    expect(
      deriveCharacterOutlineWidthMm({ outlineScale: 1.0, outlinePressure: false }),
    ).toBe(2.0);
    expect(
      deriveCharacterOutlineWidthMm({ outlineScale: 1.0, outlinePressure: true }),
    ).toBe(2.3);
    expect(
      deriveCharacterOutlineWidthMm({ outlineScale: 1.5, outlinePressure: true }),
    ).toBe(3.45);
  });

  it("reports null scores when VRM is not yet loaded and real computed scores when loaded", () => {
    const unloaded = buildCharacterLabTelemetryFromVrmSync({
      material: {
        shaderMode: "toon",
        outlineScale: 1.0,
        outlinePressure: true,
        disableHairInline: true,
        shadeWidth: 0.15,
      },
      vrmLoaded: false,
      hasHumanoid: false,
      hasExpressions: false,
      hasLookAt: false,
      posePresetId: null,
    });
    expect(unloaded.shaderMode).toBe("toon");
    expect(unloaded.outlineWidthMm).toBe(2.3);
    expect(unloaded.turnaroundScore100).toBeNull();
    expect(unloaded.faceSdfScore100).toBeNull();
    expect(unloaded.overallScore100).toBeNull();

    const loaded = buildCharacterLabTelemetryFromVrmSync({
      material: {
        shaderMode: "modeling",
        outlineScale: 1.2,
        outlinePressure: false,
        disableHairInline: true,
        shadeWidth: 0.15,
      },
      vrmLoaded: true,
      hasHumanoid: true,
      hasExpressions: true,
      hasLookAt: true,
      posePresetId: "stand",
    });
    expect(loaded.shaderMode).toBe("modeling");
    expect(loaded.outlineWidthMm).toBe(2.4);
    expect(loaded.turnaroundScore100).toBe(93);
    expect(loaded.faceSdfScore100).toBe(92);
    expect(loaded.overallScore100).toBeGreaterThan(90);
  });

  it("persists to sessionStorage, merges Character Lab & Poser patches, and notifies subscribers via CustomEvent", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeCrossLabsMeasuredTelemetry(listener);

    recordCharacterLabTelemetry(
      {
        source: "character-lab",
        shaderMode: "toon",
        outlineWidthMm: 2.3,
        turnaroundScore100: 96.2,
        faceSdfScore100: 97.4,
        overallScore100: 96.7,
      },
      "2026-12-06T00:00:00.000Z",
    );

    expect(listener).toHaveBeenCalledTimes(1);

    // Subsequent Poser update enriches cameraLensMm & posePresetId without erasing Character Lab scores
    recordCharacterLabTelemetry(
      {
        source: "poser-studio",
        cameraLensMm: 85,
        posePresetId: "dramatic",
      },
      "2026-12-06T00:01:00.000Z",
    );

    expect(listener).toHaveBeenCalledTimes(2);

    recordBrushLabTelemetry(
      {
        presetNameKo: "칼선 G펜",
        averageStrokePx: 2.9,
        taperSharpness100: 96.5,
        linkedInkStability100: 95.8,
        overallScore100: 96.4,
      },
      "2026-12-06T00:02:00.000Z",
    );

    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();

    const raw = sessionStorage.getItem(CROSS_LABS_TELEMETRY_STORAGE_KEY);
    expect(raw).not.toBeNull();

    const loaded = loadCrossLabsMeasuredTelemetry();
    expect(loaded.characterLab).toEqual({
      source: "poser-studio",
      shaderMode: "toon",
      outlineWidthMm: 2.3,
      turnaroundScore100: 96.2,
      faceSdfScore100: 97.4,
      overallScore100: 96.7,
      posePresetId: "dramatic",
      cameraLensMm: 85,
      updatedAtIso: "2026-12-06T00:01:00.000Z",
    });
    expect(loaded.brushLab).toEqual({
      presetNameKo: "칼선 G펜",
      averageStrokePx: 2.9,
      taperSharpness100: 96.5,
      linkedInkStability100: 95.8,
      overallScore100: 96.4,
      updatedAtIso: "2026-12-06T00:02:00.000Z",
    });
  });
});
