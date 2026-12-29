import { describe, expect, it } from "vitest";

import { renderStudioDynamicBrushCoverage } from "../studio-dynamic-brush-coverage-renderer";
import { planStudioDynamicBrushRender, shapeStudioBrushSamplesWithErgonomics } from "../studio-dynamic-brush-render-plan";
import {
  applyPhysicalMediaTilePipeline,
  applyPhysicalMediaTileToContext2d,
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

  it("임파스토 타일은 하드코딩된 [192, 68, 42] 붉은 가로 줄무늬를 그리지 않고 실제 칠해진 색과 투명 영역을 보존한다", () => {
    const [w, h] = [48, 48];
    const rgba = new Uint8ClampedArray(w * h * 4);
    // 좌상단(4..20, 4..20)에만 에메랄드 그린 [28, 178, 92]을 칠하고, 중앙 가로선(y=24)은 완전히 투명하게 둔다.
    for (let y = 4; y < 20; y += 1) {
      for (let x = 4; x < 20; x += 1) {
        const off = (y * w + x) * 4;
        rgba[off] = 28;
        rgba[off + 1] = 178;
        rgba[off + 2] = 92;
        rgba[off + 3] = 230;
      }
    }
    const res = applyPhysicalMediaTilePipeline({
      rgba,
      width: w,
      height: h,
      brushId: "oil-paint",
      tileKey: "no-red-stripe-oil-48",
      pigmentRgb: [28, 178, 92],
      brushRadiusPx: 10,
    });
    expect(res.impastoLitPixels).toBeGreaterThan(0);
    // 과거 버그 좌표(x: 0.18w..0.82w, y: 0.5h)는 투명 영역 그대로 [0,0,0,0]이어야 한다.
    for (let x = 8; x < 40; x += 1) {
      const off = (24 * w + x) * 4;
      expect(Array.from(res.rgba.subarray(off, off + 4))).toEqual([0, 0, 0, 0]);
    }
    // 실제 칠한 초록 패치는 녹색 우위(G > R + 40)를 유지하고 [192, 68, 42] 붉은색으로 덮이지 않는다.
    const centerOff = (12 * w + 12) * 4;
    expect(res.rgba[centerOff + 1]!).toBeGreaterThan(res.rgba[centerOff]! + 40);
    expect(res.rgba[centerOff + 3]!).toBe(230);
  });

  it("수채 wax-resist 와 applyPhysicalMediaTileToContext2d 는 [42, 118, 198] 기본 파랑 대신 호출자 pigmentRgb/brushColor 를 반영한다", () => {
    const [w, h] = [40, 40];
    const tileKey = "wax-pigment-propagation-40";
    // 좌측 절반에만 왁스 크레용을 칠해 waxMask를 활성화한다.
    const waxRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 4; y < 36; y += 1) {
      for (let x = 4; x < 18; x += 1) {
        const off = (y * w + x) * 4;
        waxRgba[off] = 240; waxRgba[off + 1] = 230; waxRgba[off + 2] = 180; waxRgba[off + 3] = 220;
      }
    }
    applyPhysicalMediaTilePipeline({ rgba: waxRgba, width: w, height: h, brushId: "crayon", tileKey });

    // 우측 절반에 선홍색([224, 52, 44]) 수채화를 올린다.
    const wcRgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 8; y < 32; y += 1) {
      for (let x = 20; x < 34; x += 1) {
        const off = (y * w + x) * 4;
        wcRgba[off] = 224; wcRgba[off + 1] = 52; wcRgba[off + 2] = 44; wcRgba[off + 3] = 200;
      }
    }
    let putCount = 0;
    const fakeCtx = {
      getImageData: () => ({ data: wcRgba, width: w, height: h, colorSpace: "srgb" as PredefinedColorSpace }),
      putImageData: (img: ImageData) => {
        putCount += 1;
        wcRgba.set(img.data);
      },
    };
    const applied = applyPhysicalMediaTileToContext2d(fakeCtx, {
      width: w,
      height: h,
      brushId: "watercolor",
      worldOriginX: 0,
      worldOriginY: 0,
      tileKey,
      brushColor: "#e0342c",
      brushRadiusPx: 12,
    });
    expect(applied).not.toBeNull();
    expect(putCount).toBe(1);
    // 칠해진 영역이 하드코딩 파랑([42, 118, 198])이 아니라 호출자 붉은색(R > B + 60)을 유지해야 한다.
    const sampleOff = (20 * w + 26) * 4;
    expect(wcRgba[sampleOff]!).toBeGreaterThan(wcRgba[sampleOff + 2]! + 60);

    // 비정상 치수·짧은 버퍼·NaN 반경 입력도 예외 없이 안전하게 0건 처리된다.
    const invalid = applyPhysicalMediaTilePipeline({
      rgba: new Uint8ClampedArray(12),
      width: 16,
      height: 16,
      brushId: "oil-paint",
      brushRadiusPx: Number.NaN,
      tileKey: "invalid-short-rgba",
    });
    expect(invalid.impastoLitPixels).toBe(0);
  });
});
