/**
 * 브러시·잉크·표면 렌더링 도메인 지연 팩.
 */
import * as m0 from "../wasm64-wave68-shallow-water-fluid-paint";
import * as m1 from "../wasm64-wave73-4d-ink-drying-rewetting-knife";
import * as m2 from "../wasm64-wave74-25d-relighting-optical-refraction";
import * as m3 from "../wasm64-wave87-causal-stroke-time-travel-canvas";
import * as m4 from "../wasm64-wave90-non-euclidean-curvilinear-perspective-brush";
import * as m5 from "../wasm64-wave91-kinematic-pen-dynamics-twin-cleanup";
import * as m6 from "../wasm64-wave99-subframe-predictive-ink-latency-zero";
import * as m7 from "../wasm64-wave101-procedural-screentone-anti-moire-engine";
import * as m8 from "../wasm64-wave102-emotional-color-script-relighting-engine";
import * as m9 from "../wasm64-wave111-2d-normal-contact-ao-and-rimlight-extractor";
import * as m10 from "../wasm64-wave112-sumi-e-hanji-capillary-ink-simulator";
import * as m11 from "../wasm64-wave116-arclength-pattern-ribbon-brush-engine";
import * as m12 from "../wasm64-wave119-gap-closing-flat-fill-and-underbleed-solver";
import * as m13 from "../wasm64-wave120-vector-ink-reeditable-width-and-4k-rerender-kernel";
import * as m14 from "../wasm64-wave124-curvature-aligned-cross-hatching-tone-engine";
import * as m15 from "../wasm64-wave130-sketch-overdraw-centerline-consolidation-engine";
import * as m16 from "../wasm64-wave136-kubelka-munk-subtractive-pigment-mixer-engine";
import * as m17 from "../wasm64-wave152-stylus-pressure-tilt-barrel-calibration-engine";
import * as m18 from "../wasm64-wave162-600dpi-monochrome-ink-hairline-preservation-kernel";
import * as m19 from "../wasm64-wave163-cel-shading-band-and-specular-consistency-kernel";
import * as m20 from "../wasm64-wave165-lineart-semantic-depth-mask-and-antibleed-solver";

export const BRUSH_SURFACE_DIAGNOSTIC_MODULES = {
  "../wasm64-wave68-shallow-water-fluid-paint": m0,
  "../wasm64-wave73-4d-ink-drying-rewetting-knife": m1,
  "../wasm64-wave74-25d-relighting-optical-refraction": m2,
  "../wasm64-wave87-causal-stroke-time-travel-canvas": m3,
  "../wasm64-wave90-non-euclidean-curvilinear-perspective-brush": m4,
  "../wasm64-wave91-kinematic-pen-dynamics-twin-cleanup": m5,
  "../wasm64-wave99-subframe-predictive-ink-latency-zero": m6,
  "../wasm64-wave101-procedural-screentone-anti-moire-engine": m7,
  "../wasm64-wave102-emotional-color-script-relighting-engine": m8,
  "../wasm64-wave111-2d-normal-contact-ao-and-rimlight-extractor": m9,
  "../wasm64-wave112-sumi-e-hanji-capillary-ink-simulator": m10,
  "../wasm64-wave116-arclength-pattern-ribbon-brush-engine": m11,
  "../wasm64-wave119-gap-closing-flat-fill-and-underbleed-solver": m12,
  "../wasm64-wave120-vector-ink-reeditable-width-and-4k-rerender-kernel": m13,
  "../wasm64-wave124-curvature-aligned-cross-hatching-tone-engine": m14,
  "../wasm64-wave130-sketch-overdraw-centerline-consolidation-engine": m15,
  "../wasm64-wave136-kubelka-munk-subtractive-pigment-mixer-engine": m16,
  "../wasm64-wave152-stylus-pressure-tilt-barrel-calibration-engine": m17,
  "../wasm64-wave162-600dpi-monochrome-ink-hairline-preservation-kernel": m18,
  "../wasm64-wave163-cel-shading-band-and-specular-consistency-kernel": m19,
  "../wasm64-wave165-lineart-semantic-depth-mask-and-antibleed-solver": m20,
} as const;
