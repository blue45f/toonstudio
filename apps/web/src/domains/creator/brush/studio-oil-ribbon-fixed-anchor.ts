import type { StudioOilRibbonBristleLane, StudioOilRibbonPath } from "./studio-oil-ribbon-carrier-types";
import { tryWasmOilBandRuns } from "../wasm64/runtime-bridge/studio-wasm64-drawing-hotpath-accelerators";

export interface FixedAnchorBristleRunInput { readonly points: readonly number[]; readonly load: number; readonly width: number; readonly bristleIndex: number; readonly runIndex: number; }
interface Bucket { readonly band: number; readonly bucket: number; readonly paths: StudioOilRibbonPath[]; prevRun: FixedAnchorBristleRunInput | null; weldBuffer: number[] | null; members: number; }
const FIXED_MAX_LOAD = 0.62, WIDTH_BUCKET = 4, WIDTH_BUCKETS = 8;
export interface FixedAnchorPlannerConfig<TRun extends FixedAnchorBristleRunInput> { readonly loadBands: number; readonly dryLiftoff: number; readonly hysteresis: number; readonly quantize: (v: number) => number; readonly quantizedPathOf: (r: TRun) => StudioOilRibbonPath; readonly bandDepositOpacity: (b: number) => number; }
function flush<TRun extends FixedAnchorBristleRunInput>(b: Bucket, q: (r: TRun) => StudioOilRibbonPath): void {
  const p = b.prevRun as TRun | null; if (!p) return;
  b.paths.push(b.members === 1 || !b.weldBuffer ? q(p) : Object.freeze({ points: Object.freeze(b.weldBuffer) }));
  b.prevRun = null; b.weldBuffer = null; b.members = 0;
}
export function planFixedAnchorBristleLanesFast<TRun extends FixedAnchorBristleRunInput>(
  runsByHair: readonly (readonly TRun[])[], config: FixedAnchorPlannerConfig<TRun>,
): readonly StudioOilRibbonBristleLane[] {
  const count = config.loadBands * WIDTH_BUCKETS, buckets = new Array<Bucket | undefined>(count), inv = 1 / FIXED_MAX_LOAD;
  for (let h = 0; h < runsByHair.length; h += 1) {
    const hair = runsByHair[h]!;
    const loads = new Float32Array(hair.length), widths = new Float32Array(hair.length);
    for (let r = 0; r < hair.length; r += 1) { loads[r] = hair[r]!.load; widths[r] = hair[r]!.width; }
    const accelerated = tryWasmOilBandRuns(loads, widths, config.loadBands, config.dryLiftoff, config.hysteresis);
    let held = -1;
    for (let r = 0; r < hair.length; r += 1) {
      const run = hair[r]!;
      let band: number, wb: number;
      if (accelerated) {
        band = accelerated.bands[r]!; wb = accelerated.buckets[r]!;
        if (band < 0 || wb < 0) { held = -1; continue; }
      } else {
        const norm = run.load * inv;
        if (norm < config.dryLiftoff) { held = -1; continue; }
        const sc = norm * config.loadBands, raw = Math.min(config.loadBands - 1, Math.floor(sc));
        band = held < 0 || (raw > held && sc >= held + 1 + config.hysteresis) || (raw < held && sc <= held - config.hysteresis) ? raw : held;
        held = band;
        wb = Math.min(WIDTH_BUCKETS - 1, Math.floor(run.width / WIDTH_BUCKET));
      }
      const key = band * WIDTH_BUCKETS + wb;
      let e = buckets[key]; if (e === undefined) { e = { band, bucket: wb, paths: [], prevRun: null, weldBuffer: null, members: 0 }; buckets[key] = e; }
      const prev = e.prevRun;
      if (prev !== null && prev.bristleIndex === run.bristleIndex && prev.runIndex === run.runIndex - 1) {
        let buf = e.weldBuffer; if (buf === null) { buf = [...config.quantizedPathOf(prev as TRun).points]; e.weldBuffer = buf; }
        const pts = config.quantizedPathOf(run).points; for (let i = 2; i < pts.length; i += 1) buf.push(pts[i]!);
        e.prevRun = run; e.members += 1;
      } else { if (prev !== null) flush(e, config.quantizedPathOf); e.prevRun = run; e.weldBuffer = null; e.members = 1; }
    }
  }
  const lanes: StudioOilRibbonBristleLane[] = [];
  for (let k = 0; k < count; k += 1) {
    const e = buckets[k]; if (e === undefined) continue; flush(e, config.quantizedPathOf);
    lanes.push(Object.freeze({ runs: Object.freeze(e.paths), lineWidth: config.quantize((e.bucket + 0.5) * WIDTH_BUCKET), opacity: config.quantize(config.bandDepositOpacity(e.band)), loadBand: e.band }));
  }
  return Object.freeze(lanes);
}
