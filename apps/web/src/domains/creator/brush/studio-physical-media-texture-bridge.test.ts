import { describe, expect, it } from "vitest";

import { renderStudioDynamicBrushCoverage } from "../studio-dynamic-brush-coverage-renderer";
import { planStudioDynamicBrushRender, shapeStudioBrushSamplesWithErgonomics } from "../studio-dynamic-brush-render-plan";
import {
  applyPhysicalMediaTilePipeline,
  evaluatePhysicalMediaDabModulation,
  isStudioPhysicalMediaBridgeProgramPin,
  mixColorsKubelkaMunk,
  resolveRecommendedPhysicalMediaProfile,
  studioPhysicalMediaBridgeProgramPin,
} from "./studio-physical-media-texture-bridge";
import { createPhysicalMediaBridgePin, preloadPhysicalMediaBridgeRuntime } from "./studio-watercolor-and-bristle-enhancements";
import { wetMixStroke } from "./studio-wet-mix";
import { resolveStudioWetMixPhysicalProfile } from "./studio-wet-mix-texture";

describe("studio-physical-media-texture-bridge", () => {
  it("옵트인 프로그램 핀을 검증하고 파랑+노랑 Kubelka-Munk 감산 혼색 시 녹색 우위를 보존한다", () => {
    const pin = studioPhysicalMediaBridgeProgramPin();
    expect(isStudioPhysicalMediaBridgeProgramPin(pin)).toBe(true);
    expect(isStudioPhysicalMediaBridgeProgramPin(null)).toBe(false);

    const mixed = mixColorsKubelkaMunk([24, 92, 224], [244, 214, 34], 0.5);
    expect(mixed[1]).toBeGreaterThan(mixed[0]);
    expect(mixed[1]).toBeGreaterThan(mixed[2]);
  });

  it("128×128 밉맵 팁 · R2 블루노이즈 · 종이 높이장 · 틸트 음영 · 필압 커브를 결합한다", () => {
    const oilProfile = resolveRecommendedPhysicalMediaProfile("oil-paint");
    expect(oilProfile.tipId).toBe("hog-bristle-oil");
    expect(oilProfile.paperPreset).toBe("linen-canvas");
    expect(oilProfile.enableImpasto).toBe(true);

    const mod = evaluatePhysicalMediaDabModulation({
      brushId: "charcoal-rough",
      dabIndex: 7,
      worldX: 120,
      worldY: 88,
      strokeDistancePx: 64,
      diameterPx: 24,
      pressure: 0.72,
      tiltDeg: 58,
    });
    expect(mod.tipId).toBe("square-charcoal");
    expect(mod.tipMipSize).toBe(32);
    expect(mod.grazingRatio).toBeGreaterThan(0);
    expect(mod.alphaMultiplier).toBeGreaterThan(0.05);
  });

  it("타일별 impastoHeight · wetnessMap · waxMask 누적과 임파스토/수채 백런/왁스 저항·떡지우개 상호작용을 실행한다", () => {
    const [w, h] = [48, 48];
    const tileKey = "test-shared-tile-48x48";
    const blank = new Uint8ClampedArray(w * h * 4);
    for (let y = 12; y < 36; y += 1) {
      for (let x = 12; x < 36; x += 1) {
        const off = (y * w + x) * 4;
        blank[off] = 60;
        blank[off + 1] = 130;
        blank[off + 2] = 210;
        blank[off + 3] = 190;
      }
    }

    const oilRes = applyPhysicalMediaTilePipeline({
      rgba: blank,
      width: w,
      height: h,
      brushId: "oil-paint",
      tileKey,
      pigmentRgb: [204, 62, 42],
    });
    expect(oilRes.impastoLitPixels).toBeGreaterThan(0);
    expect(oilRes.tileBuffers.impastoHeight.some((v) => v > 0)).toBe(true);

    const crayonRes = applyPhysicalMediaTilePipeline({
      rgba: blank,
      width: w,
      height: h,
      brushId: "crayon",
      tileKey: "wax-tile",
    });
    expect(crayonRes.tileBuffers.waxMask.some((v) => v > 0)).toBe(true);

    const wcOverWax = applyPhysicalMediaTilePipeline({
      rgba: blank,
      width: w,
      height: h,
      brushId: "watercolor",
      tileKey: "wax-tile",
    });
    expect(wcOverWax.tileBuffers.wetnessMap.some((v) => v > 0)).toBe(true);
    expect(wcOverWax.wetEdgePixelCount).toBeGreaterThan(0);
    expect(wcOverWax.crossMediaAffectedPixels).toBeGreaterThan(0);

    const erased = applyPhysicalMediaTilePipeline({
      rgba: blank,
      width: w,
      height: h,
      brushId: "kneaded-eraser",
      tileKey: "eraser-tile",
    });
    expect(erased.crossMediaAffectedPixels).toBeGreaterThan(0);
  });

  it("render-plan · wetMixStroke · coverage-renderer 가 옵트인 핀과 KM 혼색·수채 경계로 직결 동작한다", async () => {
    await preloadPhysicalMediaBridgeRuntime();

    const pin = createPhysicalMediaBridgePin();
    const planned = planStudioDynamicBrushRender(
      {
        id: "stroke-oil-1",
        type: "draw",
        kind: "freehand",
        mode: "pen",
        points: [0, 0, 20, 10, 44, 18],
        pressures: [0.4, 0.8, 0.6],
        strokeWidth: 16,
        stroke: "#cc4422",
        opacity: 0.9,
        brush: "oil-paint",
      },
      "oil-paint",
      false,
      undefined,
      { applyRecommendedDefaultProfile: true, enablePhysicalMediaBridge: true },
    );
    expect(planned.status).toBe("ready");
    if (planned.status === "ready") {
      expect(planned.plan.physicalMedia?.programPin).toEqual(pin);
      expect(planned.plan.physicalMedia?.profile?.enableImpasto).toBe(true);
    }

    const shaped = shapeStudioBrushSamplesWithErgonomics({
      pressures: [0.2, 0.8],
      tiltXs: [42, 42],
      tiltYs: [0, 0],
      pressureCurve: { preset: "heavy" },
      handedness: "left",
    });
    expect(shaped.pressures?.[0]).toBeLessThan(0.2);
    expect(shaped.tiltExpansions?.[0]).toBeGreaterThan(1);

    // wetMixStroke + kubelkaMunkFast + vividEdgeStrength + perBristleColorJitter 실측
    const buf = new Uint8ClampedArray(32 * 32 * 4);
    for (let i = 0; i < 32 * 32; i += 1) {
      buf[i * 4] = 240;
      buf[i * 4 + 1] = 210;
      buf[i * 4 + 2] = 30;
      buf[i * 4 + 3] = 255;
    }
    const wetProfile = resolveStudioWetMixPhysicalProfile("watercolor");
    expect(wetProfile.kubelkaMunkFast).toBe(true);
    expect(wetProfile.vividEdgeStrength).toBeGreaterThan(0.5);
    const out = wetMixStroke(
      buf,
      32,
      32,
      [{ x: 6, y: 16 }, { x: 26, y: 16 }],
      {
        radiusPx: 8,
        hardness: 0.7,
        strength: 0.85,
        wetness: 0.5,
        pickup: 0.7,
        paintColor: { r: 24, g: 92, b: 224 },
        ...wetProfile,
      },
    );
    expect(out[(16 * 32 + 16) * 4 + 1]).toBeGreaterThan(100);
    expect(typeof renderStudioDynamicBrushCoverage).toBe("function");
  });
});
