import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  STUDIO_CC0_MYPAINT_PRESET_IMPORTS,
} from "./cc0-mypaint-preset-import";
import {
  isStudioCc0MypaintPresetBrushId,
  resolveStudioCc0MypaintDabDynamicsStyle,
  resolveStudioCc0MypaintStampBrushKind,
  resolveStudioCc0MypaintStampTuning,
  STUDIO_CC0_MYPAINT_PRESET_BRUSH_ID_PREFIX,
  studioCc0MypaintPresetUsesIntentionalDiscreteCarrier,
  studioLibmypaintDabsPerPixel,
  studioLibmypaintLinearizedDabAlpha,
} from "./cc0-mypaint-stamp-tuning";

describe("cc0-mypaint-stamp-tuning bit-exact parity", () => {
  it("stays completely decoupled from the verbatim .myb catalog module", () => {
    const source = readFileSync(new URL("./cc0-mypaint-stamp-tuning.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/\bfrom\s+["'][^"']*cc0-mypaint-preset-import/u);
    expect(source).not.toMatch(/\bimport\s*\(\s*["'][^"']*cc0-mypaint-preset-import/u);
    expect(source).not.toMatch(/^\s*import\b/mu);
  });

  it("matches every STUDIO_CC0_MYPAINT_PRESET_IMPORTS entry bit-for-bit across all lookups", () => {
    expect(STUDIO_CC0_MYPAINT_PRESET_IMPORTS).toHaveLength(17);

    for (const entry of STUDIO_CC0_MYPAINT_PRESET_IMPORTS) {
      expect(entry.brushId.startsWith(STUDIO_CC0_MYPAINT_PRESET_BRUSH_ID_PREFIX)).toBe(true);
      expect(isStudioCc0MypaintPresetBrushId(entry.brushId)).toBe(true);
      expect(resolveStudioCc0MypaintStampBrushKind(entry.brushId)).toBe(entry.kind);
      expect(studioCc0MypaintPresetUsesIntentionalDiscreteCarrier(entry.brushId)).toBe(
        entry.mapped.spacingRatio >= 1 || (entry.mapped.burstDroplets ?? 0) > 0,
      );
      if (entry.presetId === "splatter") {
        expect(studioCc0MypaintPresetUsesIntentionalDiscreteCarrier(entry.brushId)).toBe(true);
      }

      const tuning = resolveStudioCc0MypaintStampTuning(entry.brushId);
      expect(tuning, entry.brushId).not.toBeNull();
      expect(Object.isFrozen(tuning)).toBe(true);
      expect(tuning).toStrictEqual(entry.mapped);

      // Bit-exact IEEE-754 parity on every scalar and flowPressureResponse sample.
      expect(Object.is(tuning!.spacingRatio, entry.mapped.spacingRatio), `${entry.brushId}.spacingRatio`).toBe(true);
      expect(Object.is(tuning!.flow, entry.mapped.flow), `${entry.brushId}.flow`).toBe(true);
      expect(Object.is(tuning!.hardness, entry.mapped.hardness), `${entry.brushId}.hardness`).toBe(true);
      expect(Object.is(tuning!.minSizeRatio, entry.mapped.minSizeRatio), `${entry.brushId}.minSizeRatio`).toBe(true);
      expect(Object.is(tuning!.sizeScale, entry.mapped.sizeScale), `${entry.brushId}.sizeScale`).toBe(true);
      expect(Object.is(tuning!.scatter, entry.mapped.scatter), `${entry.brushId}.scatter`).toBe(true);
      expect(Object.is(tuning!.scatterPressureResponse, entry.mapped.scatterPressureResponse), `${entry.brushId}.scatterPressureResponse`).toBe(true);
      expect(Object.is(tuning!.radiusJitter, entry.mapped.radiusJitter), `${entry.brushId}.radiusJitter`).toBe(true);
      expect(Object.is(tuning!.opaqueLinearize, entry.mapped.opaqueLinearize), `${entry.brushId}.opaqueLinearize`).toBe(true);
      expect(Object.is(tuning!.dabsPerPixel, entry.mapped.dabsPerPixel), `${entry.brushId}.dabsPerPixel`).toBe(true);
      expect(Object.is(tuning!.reliefBody, entry.mapped.reliefBody), `${entry.brushId}.reliefBody`).toBe(true);
      expect(Object.is(tuning!.ellipticalRatio, entry.mapped.ellipticalRatio), `${entry.brushId}.ellipticalRatio`).toBe(true);
      expect(Object.is(tuning!.ellipticalAngleDegrees, entry.mapped.ellipticalAngleDegrees), `${entry.brushId}.ellipticalAngleDegrees`).toBe(true);
      expect(Object.is(tuning!.burstDroplets, entry.mapped.burstDroplets), `${entry.brushId}.burstDroplets`).toBe(true);

      if (entry.mapped.flowPressureResponse === undefined) {
        expect(tuning!.flowPressureResponse).toBeUndefined();
      } else {
        expect(tuning!.flowPressureResponse).toBeDefined();
        expect(Object.isFrozen(tuning!.flowPressureResponse)).toBe(true);
        expect(tuning!.flowPressureResponse!.length).toBe(entry.mapped.flowPressureResponse.length);
        for (let i = 0; i < entry.mapped.flowPressureResponse.length; i += 1) {
          expect(
            Object.is(tuning!.flowPressureResponse![i], entry.mapped.flowPressureResponse[i]),
            `${entry.brushId}.flowPressureResponse[${i}]`,
          ).toBe(true);
        }
      }

      for (const sampleFlow of [0.15, entry.mapped.flow, 0.92]) {
        expect(resolveStudioCc0MypaintDabDynamicsStyle(tuning!, sampleFlow)).toStrictEqual(
          resolveStudioCc0MypaintDabDynamicsStyle(entry.mapped, sampleFlow),
        );
      }
    }
  });

  it("fails closed for unregistered, empty, or nullish brush ids", () => {
    for (const unknown of [null, undefined, "", "pen", "mypaint-cc0--", "mypaint-cc0--unregistered"]) {
      expect(isStudioCc0MypaintPresetBrushId(unknown)).toBe(false);
      expect(studioCc0MypaintPresetUsesIntentionalDiscreteCarrier(unknown)).toBe(false);
      expect(resolveStudioCc0MypaintStampBrushKind(unknown)).toBeNull();
      expect(resolveStudioCc0MypaintStampTuning(unknown)).toBeNull();
    }
  });

  it("matches libmypaint linearization helpers on edge and reference inputs", () => {
    expect(studioLibmypaintDabsPerPixel(Number.NaN, -1, 0.9)).toBe(1);
    expect(studioLibmypaintDabsPerPixel(3.32, 0, 0.9)).toBeCloseTo(6.076, 12);
    expect(studioLibmypaintLinearizedDabAlpha(0.5, 6.076)).toBeCloseTo(0.107812996151362, 12);
    expect(studioLibmypaintLinearizedDabAlpha(0.6, 1)).toBe(0.6);
  });
});
