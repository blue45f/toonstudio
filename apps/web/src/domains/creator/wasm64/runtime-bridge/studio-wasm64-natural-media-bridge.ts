/**
 * 스튜디오 내추럴 미디어·듀얼 브러시·습식 물리·웹툰 핀홀/블리드 QA Native `wasm64` (`memory64`) 동기식 가속 브리지.
 */

import type {
  AutoRedlinePinPayload,
  AutoSealTrimResult,
  ColorBleedDefect,
  PinholeBleedScanResult,
  PinholeDefect,
  PinholeFillReason,
  ResolvedPinholeBleedScanOptions,
} from "../../auto-qa-pixel-engine/pinhole-bleed-scanner";
import {
  getCachedStudioWasmSuiteRuntime,
  recordStudioWasmBridgeOutcome,
} from "./studio-wasm64-drawing-tools-bridge";
import {
  WASM_PINHOLE_BLEED_RECORD_STRIDE,
  type WasmCapillarySoakRawResult,
  type WasmCrossMediaRawResult,
  type WasmImpastoSobelRawResult,
} from "./wasm64-extended-suite-natural-media";

function withNaturalMedia<T>(
  toolName: string,
  fn: (
    nm: NonNullable<ReturnType<typeof getCachedStudioWasmSuiteRuntime>>["naturalMedia"],
  ) => T,
): T | null {
  const suite = getCachedStudioWasmSuiteRuntime();
  if (!suite) {
    recordStudioWasmBridgeOutcome(toolName, false);
    return null;
  }
  try {
    const out = fn(suite.naturalMedia);
    recordStudioWasmBridgeOutcome(toolName, true);
    return out;
  } catch (err: unknown) {
    recordStudioWasmBridgeOutcome(
      toolName,
      false,
      err instanceof Error ? err.message : String(err),
    );
    return null;
  }
}

export function tryWasmGenerateDualBrushTextureTile(
  textureKind: 0 | 1 | 2 | 3 | 4 | 5,
  size: number,
  seed: number,
): Float32Array | null {
  return withNaturalMedia("dual-brush-tile", (nm) =>
    nm.generateDualBrushTextureTile(textureKind, size, seed),
  );
}

export function tryWasmCompositeDualBrushF32(
  baseMask: Float32Array,
  textureTile: Float32Array,
  tileSize: number,
  width: number,
  height: number,
  blendMode: 0 | 1 | 2 | 3 | 4,
  strength: number,
  scale: number,
  target?: Float32Array,
): Float32Array | null {
  return withNaturalMedia("dual-brush-composite", (nm) =>
    nm.compositeDualBrushF32(
      baseMask,
      textureTile,
      tileSize,
      width,
      height,
      blendMode,
      strength,
      scale,
      target,
    ),
  );
}

export function tryWasmSimulateCapillarySoakRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  paperHeights: Float32Array,
  initWetness: Float32Array | null,
  width: number,
  height: number,
  iterations: number,
  params7: Float32Array | readonly number[],
): WasmCapillarySoakRawResult | null {
  return withNaturalMedia("capillary-soak-wet-edge", (nm) =>
    nm.simulateCapillarySoakRgba(
      srcRgba,
      paperHeights,
      initWetness,
      width,
      height,
      iterations,
      params7,
    ),
  );
}

export function tryWasmDepositImpastoBristleRidge(
  rgba: Uint8Array | Uint8ClampedArray,
  heightField: Float32Array,
  width: number,
  height: number,
  params11: Float32Array | readonly number[],
): number | null {
  return withNaturalMedia("impasto-bristle-ridge", (nm) =>
    nm.depositImpastoBristleRidgeInPlace(rgba, heightField, width, height, params11),
  );
}

export function tryWasmApplyImpastoSobelReliefRgba(
  srcRgba: Uint8Array | Uint8ClampedArray,
  effectiveHeight: Float32Array,
  rawHeight: Float32Array,
  width: number,
  height: number,
  params5: Float32Array | readonly number[],
): WasmImpastoSobelRawResult | null {
  return withNaturalMedia("impasto-sobel-relief", (nm) =>
    nm.applyImpastoSobelReliefRgba(srcRgba, effectiveHeight, rawHeight, width, height, params5),
  );
}

export function tryWasmApplyCrossMediaRgba(
  mode: 0 | 1 | 2,
  baseRgba: Uint8Array | Uint8ClampedArray,
  paperHeights: Float32Array,
  auxMask: Float32Array | null,
  watercolorRgba: Uint8Array | Uint8ClampedArray | null,
  watercolorMask: Float32Array | null,
  width: number,
  height: number,
  params9: Float32Array | readonly number[],
): WasmCrossMediaRawResult | null {
  return withNaturalMedia(`cross-media:${mode}`, (nm) =>
    nm.applyCrossMediaRgba(
      mode,
      baseRgba,
      paperHeights,
      auxMask,
      watercolorRgba,
      watercolorMask,
      width,
      height,
      params9,
    ),
  );
}

export function tryWasmScanPinholeAndColorBleed(
  lineartRgba: Uint8ClampedArray,
  flatRgba: Uint8ClampedArray,
  width: number,
  height: number,
  resolved: ResolvedPinholeBleedScanOptions,
  startedAtMs: number,
  nowFn: () => number,
): PinholeBleedScanResult | null {
  const opts9 = [
    resolved.lineartAlphaThreshold,
    resolved.lineartMaxLuminance,
    resolved.flatAlphaThreshold,
    resolved.pureWhiteLuminanceThreshold,
    resolved.minPinholePixels,
    resolved.maxPinholePixels,
    resolved.minBleedDistancePx,
    resolved.maxBleedDistancePx,
    resolved.maxBleedContactGapPx,
  ];
  return withNaturalMedia("pinhole-bleed-scan", (nm) => {
    const raw = nm.scanAndSealPinholeBleed(false, lineartRgba, flatRgba, width, height, opts9);
    const pinholeCnt = raw.summaryU32[2] ?? 0;
    const bleedCnt = raw.summaryU32[3] ?? 0;
    const pinholeBuckets: number[][] = Array.from({ length: pinholeCnt }, () => []);
    const bleedBuckets: number[][] = Array.from({ length: bleedCnt }, () => []);
    const map = raw.defectMapI32;

    for (let idx = 0; idx < map.length; idx += 1) {
      const tag = map[idx] ?? 0;
      if (tag > 0 && tag <= pinholeCnt) {
        pinholeBuckets[tag - 1]?.push(idx);
      } else if (tag < 0 && -tag <= bleedCnt) {
        bleedBuckets[-tag - 1]?.push(idx);
      }
    }

    const pinholes: PinholeDefect[] = [];
    const colorBleeds: ColorBleedDefect[] = [];
    const rec = raw.recordsF32;

    for (let r = 0; r < raw.recordCount; r += 1) {
      const base = r * WASM_PINHOLE_BLEED_RECORD_STRIDE;
      const kind = Math.round(rec[base] ?? 0);
      const pixelCount = Math.round(rec[base + 1] ?? 0);
      const minX = Math.round(rec[base + 2] ?? 0);
      const minY = Math.round(rec[base + 3] ?? 0);
      const maxX = Math.round(rec[base + 4] ?? 0);
      const maxY = Math.round(rec[base + 5] ?? 0);
      const centerX = Math.round((rec[base + 6] ?? 0) * 10) / 10;
      const centerY = Math.round((rec[base + 7] ?? 0) * 10) / 10;
      const bounds = {
        minX,
        minY,
        maxX,
        maxY,
        width: maxX - minX + 1,
        height: maxY - minY + 1,
      };
      const radiusPx = Math.max(2, Math.ceil(Math.hypot(bounds.width, bounds.height) * 0.5) + 1);

      if (kind === 0) {
        const order = pinholes.length + 1;
        const id = `pinhole-${order}`;
        const rCode = Math.round(rec[base + 8] ?? 0);
        const reason: PinholeFillReason =
          rCode === 2 ? "mixed" : rCode === 1 ? "pure-white" : "transparent";
        const labelKo = `미채색 구멍 #${order} (${pixelCount}px)`;
        const labelEn = `Unfilled Pinhole #${order} (${pixelCount}px)`;
        const redlinePin: AutoRedlinePinPayload = {
          id: `auto-redline-${id}`,
          defectKind: "pinhole",
          xPx: Math.round(centerX),
          yPx: Math.round(centerY),
          radiusPx,
          pixelCount,
          label: labelKo,
          labelKo,
          labelEn,
          stage: "coloring",
          severity: pixelCount >= 6 ? "high" : "medium",
        };
        pinholes.push({
          id,
          centerX,
          centerY,
          pixelCount,
          bounds,
          pixelIndices: pinholeBuckets[order - 1] ?? [],
          reason,
          redlinePin,
        });
      } else {
        const order = colorBleeds.length + 1;
        const id = `bleed-${order}`;
        const protrusionPx = Math.round(rec[base + 8] ?? 1);
        const dominantRgba: readonly [number, number, number, number] = [
          Math.round(rec[base + 9] ?? 0),
          Math.round(rec[base + 10] ?? 0),
          Math.round(rec[base + 11] ?? 0),
          Math.round(rec[base + 12] ?? 0),
        ];
        const labelKo = `선화 삐져나옴 #${order} (${protrusionPx}px 돌출 · ${pixelCount}px)`;
        const labelEn = `Color Bleed #${order} (${protrusionPx}px out · ${pixelCount}px)`;
        const redlinePin: AutoRedlinePinPayload = {
          id: `auto-redline-${id}`,
          defectKind: "color-bleed",
          xPx: Math.round(centerX),
          yPx: Math.round(centerY),
          radiusPx,
          pixelCount,
          label: labelKo,
          labelKo,
          labelEn,
          stage: "coloring",
          severity: protrusionPx >= 4 || pixelCount >= 8 ? "high" : "medium",
        };
        colorBleeds.push({
          id,
          centerX,
          centerY,
          pixelCount,
          protrusionPx,
          bounds,
          pixelIndices: bleedBuckets[order - 1] ?? [],
          dominantRgba,
          redlinePin,
        });
      }
    }

    return {
      width,
      height,
      options: resolved,
      lineartPixelCount: raw.summaryU32[0] ?? 0,
      interiorPixelCount: raw.summaryU32[1] ?? 0,
      pinholes,
      colorBleeds,
      totalPinholePixels: raw.summaryU32[4] ?? 0,
      totalBleedPixels: raw.summaryU32[5] ?? 0,
      totalDefectCount: pinholes.length + colorBleeds.length,
      redlinePins: [
        ...pinholes.map((item) => item.redlinePin),
        ...colorBleeds.map((item) => item.redlinePin),
      ],
      elapsedMs: Math.round((nowFn() - startedAtMs) * 100) / 100,
    };
  });
}

export function tryWasmAutoSealPinholesAndTrimBleed(
  lineartRgba: Uint8ClampedArray,
  flatRgba: Uint8ClampedArray,
  width: number,
  height: number,
  resolved: ResolvedPinholeBleedScanOptions,
): AutoSealTrimResult | null {
  const opts9 = [
    resolved.lineartAlphaThreshold,
    resolved.lineartMaxLuminance,
    resolved.flatAlphaThreshold,
    resolved.pureWhiteLuminanceThreshold,
    resolved.minPinholePixels,
    resolved.maxPinholePixels,
    resolved.minBleedDistancePx,
    resolved.maxBleedDistancePx,
    resolved.maxBleedContactGapPx,
  ];
  return withNaturalMedia("pinhole-bleed-auto-seal", (nm) => {
    const raw = nm.scanAndSealPinholeBleed(true, lineartRgba, flatRgba, width, height, opts9);
    const sealedPixelCount = raw.summaryU32[7] ?? 0;
    const trimmedPixelCount = raw.summaryU32[9] ?? 0;
    return {
      rgba: raw.sealedRgba ?? new Uint8ClampedArray(flatRgba),
      sealedPinholeCount: raw.summaryU32[6] ?? 0,
      sealedPixelCount,
      trimmedBleedCount: raw.summaryU32[8] ?? 0,
      trimmedPixelCount,
      modifiedPixelCount: sealedPixelCount + trimmedPixelCount,
      unresolvedPinholeCount: raw.summaryU32[10] ?? 0,
    };
  });
}
