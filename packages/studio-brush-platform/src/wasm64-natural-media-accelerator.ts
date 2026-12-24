/**
 * `@toonstudio/studio-brush-platform` 내추럴 미디어(만화 딥펜·유화 임파스토) 및
 * 2D↔3D Linked-Ink 바리센트릭 평가기 전용 Native `wasm64` (`memory64`, `i64` 포인터) 가속기.
 */

export interface StudioBrushNaturalMediaWasm64 {
  readonly addressBits: 64 | 32;
  readonly memory64Active: boolean;
  readonly stepDipPenNibFlex: (
    state2: Float32Array,
    pressure: number,
    dtMs: number,
    spec7: readonly [number, number, number, number, number, number, number],
  ) => readonly [number, number, number, number];
  readonly evaluateDipPenRailroading: (
    nibGap: number,
    gapMax: number,
    railroadThresholdRatio: number,
    crossPos: number,
  ) => readonly [number, number, number, number];
  readonly sampleDipPenCrossSection: (
    nibGap: number,
    gapMax: number,
    railroadThresholdRatio: number,
    samples: number,
  ) => Float32Array;
  readonly oilDepositWindow: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    dep: Float32Array,
    color: readonly [number, number, number],
    mixing: number,
  ) => void;
  readonly oilPushWindow: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    amount: Float32Array,
    dirX: Int8Array,
    dirY: Int8Array,
    mixing: number,
  ) => void;
  readonly oilScrapePaletteKnife: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    params7: readonly [number, number, number, number, number, number, number],
  ) => void;
  readonly oilStepBinghamLeveling: (
    width: number,
    heightPx: number,
    height: Float32Array,
    base: Float32Array,
    wet: Float32Array,
    cr: Float32Array,
    cg: Float32Array,
    cb: Float32Array,
    params4: readonly [number, number, number, number],
  ) => number;
  readonly oilComputeReliefNormals: (
    width: number,
    heightPx: number,
    height: Float32Array,
    reliefScale: number,
  ) => Float32Array;
  readonly projectWorldPointScreen: (
    worldPos: readonly [number, number, number],
    camera14: readonly number[],
  ) => readonly [number, number, number, number];
  readonly evaluateLinkedInkBatch: (
    triangles9: Float64Array,
    anchors8: Float64Array,
    camera16: Float64Array,
  ) => { readonly samples7: Float64Array; readonly summary8: Float64Array; readonly validCount: number };
  readonly dispose: () => void;
}

let activeNaturalMediaWasm64: StudioBrushNaturalMediaWasm64 | null = null;

export function registerStudioBrushNaturalMediaWasm64(
  instance: StudioBrushNaturalMediaWasm64 | null,
): void {
  activeNaturalMediaWasm64 = instance;
}

export function getStudioBrushNaturalMediaWasm64(): StudioBrushNaturalMediaWasm64 | null {
  return activeNaturalMediaWasm64;
}
