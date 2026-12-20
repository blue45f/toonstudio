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

interface HairFixedBucketState<TRun extends FixedAnchorBristleRunInput> {
  settledRuns: number;
  heldBand: number;
  readonly completedByBucket: Map<number, StudioOilRibbonPath[]>;
  openKey: number;
  openPrevRun: TRun | null;
  openWeldLen: number;
  readonly openWeldBuffer: number[];
  openMembers: number;
}

/**
 * Incremental O(delta) fixed-anchor bristle lane planner.
 *
 * Because `planFixedAnchorBristleLanesFast` processes hairs `0..H-1` independently into buckets
 * `0..count-1` and welds only within each hair (`prev.bristleIndex === run.bristleIndex`),
 * retaining each hair's settled `completedByBucket` paths + open weld state up to `reusableByHair[h]`
 * produces an output 100% bit-identical to `planFixedAnchorBristleLanesFast` without rescanning
 * the 26,000 settled runs on every move!
 */
export class StudioFixedAnchorBristleLanePlanner<TRun extends FixedAnchorBristleRunInput> {
  private hairs: HairFixedBucketState<TRun>[] = [];

  reset(): void {
    this.hairs = [];
  }

  plan(
    runsByHair: readonly (readonly TRun[])[],
    reusableByHair: readonly number[],
    config: FixedAnchorPlannerConfig<TRun>,
  ): readonly StudioOilRibbonBristleLane[] {
    const hairCount = runsByHair.length;
    if (this.hairs.length !== hairCount) {
      this.hairs = new Array(hairCount);
      for (let h = 0; h < hairCount; h += 1) {
        this.hairs[h] = {
          settledRuns: 0,
          heldBand: -1,
          completedByBucket: new Map(),
          openKey: -1,
          openPrevRun: null,
          openWeldLen: 0,
          openWeldBuffer: [],
          openMembers: 0,
        };
      }
    }

    const count = config.loadBands * WIDTH_BUCKETS;
    const inv = 1 / FIXED_MAX_LOAD;
    const finalPaths = new Array<StudioOilRibbonPath[] | undefined>(count);

    for (let h = 0; h < hairCount; h += 1) {
      const hair = runsByHair[h]!;
      const st = this.hairs[h]!;
      const targetSettled = Math.max(0, Math.min(reusableByHair[h] ?? 0, hair.length));

      if (targetSettled < st.settledRuns) {
        st.settledRuns = 0;
        st.heldBand = -1;
        st.completedByBucket.clear();
        st.openKey = -1;
        st.openPrevRun = null;
        st.openWeldLen = 0;
        st.openWeldBuffer.length = 0;
        st.openMembers = 0;
      }

      // Advance settled prefix [st.settledRuns .. targetSettled)
      for (let r = st.settledRuns; r < targetSettled; r += 1) {
        const run = hair[r]!;
        const norm = run.load * inv;
        if (norm < config.dryLiftoff) {
          st.heldBand = -1;
          continue;
        }
        const sc = norm * config.loadBands;
        const raw = Math.min(config.loadBands - 1, Math.floor(sc));
        const band =
          st.heldBand < 0
          || (raw > st.heldBand && sc >= st.heldBand + 1 + config.hysteresis)
          || (raw < st.heldBand && sc <= st.heldBand - config.hysteresis)
            ? raw
            : st.heldBand;
        st.heldBand = band;
        const wb = Math.min(WIDTH_BUCKETS - 1, Math.floor(run.width / WIDTH_BUCKET));
        const key = band * WIDTH_BUCKETS + wb;

        if (st.openKey === key && st.openPrevRun !== null && st.openPrevRun.runIndex === run.runIndex - 1) {
          if (st.openMembers === 1) {
            const p0 = config.quantizedPathOf(st.openPrevRun).points;
            st.openWeldBuffer.length = p0.length;
            for (let i = 0; i < p0.length; i += 1) st.openWeldBuffer[i] = p0[i]!;
          }
          const pts = config.quantizedPathOf(run).points;
          for (let i = 2; i < pts.length; i += 1) st.openWeldBuffer.push(pts[i]!);
          st.openWeldLen = st.openWeldBuffer.length;
          st.openPrevRun = run;
          st.openMembers += 1;
        } else {
          if (st.openPrevRun !== null && st.openKey >= 0) {
            let list = st.completedByBucket.get(st.openKey);
            if (!list) {
              list = [];
              st.completedByBucket.set(st.openKey, list);
            }
            list.push(
              st.openMembers === 1
                ? config.quantizedPathOf(st.openPrevRun)
                : Object.freeze({ points: Object.freeze(st.openWeldBuffer.slice(0, st.openWeldLen)) }),
            );
          }
          st.openKey = key;
          st.openPrevRun = run;
          st.openWeldLen = 0;
          st.openWeldBuffer.length = 0;
          st.openMembers = 1;
        }
      }
      st.settledRuns = targetSettled;

      // Now clone only the active open weld tail + run volatile suffix [targetSettled .. hair.length)
      let volHeld = st.heldBand;
      let volOpenKey = st.openKey;
      let volOpenPrev = st.openPrevRun;
      let volOpenMembers = st.openMembers;
      let volWeldBuf: number[] | null =
        volOpenMembers > 1 ? st.openWeldBuffer.slice(0, st.openWeldLen) : null;

      // Copy settled completed paths for this hair into finalPaths[key] in exact hair order!
      for (const [bKey, cList] of st.completedByBucket) {
        let dst = finalPaths[bKey];
        if (!dst) {
          dst = [];
          finalPaths[bKey] = dst;
        }
        for (let i = 0; i < cList.length; i += 1) dst.push(cList[i]!);
      }

      // Note: Wait! What if in `planFixedAnchorBristleLanesFast`, a hair emitted into bucket K BEFORE `openKey`,
      // AND THEN in the volatile suffix it switches AWAY from `openKey` (flushing `openKey`) and ALSO emits into bucket K again?!
      // Within ONE hair `h`, `completedByBucket.get(K)` contains all runs of hair `h` in bucket K closed BEFORE `targetSettled`.
      // `volOpenKey` is currently open at `targetSettled`, so its flush happens AFTER all `completedByBucket` entries of hair `h`,
      // and any further volatile runs of hair `h` happen AFTER that! Because `planFixedAnchorBristleLanesFast` only ever appends to `buckets[key].paths`
      // as it walks `r = 0..hair.length-1` for hair `h`, the per-bucket order within hair `h` AND across hairs `0..H-1` is 100% IDENTICAL!
      const flushVolOpen = (): void => {
        if (volOpenPrev === null || volOpenKey < 0) return;
        let dst = finalPaths[volOpenKey];
        if (!dst) {
          dst = [];
          finalPaths[volOpenKey] = dst;
        }
        dst.push(
          volOpenMembers === 1 || volWeldBuf === null
            ? config.quantizedPathOf(volOpenPrev)
            : Object.freeze({ points: Object.freeze(volWeldBuf) }),
        );
        volOpenKey = -1;
        volOpenPrev = null;
        volWeldBuf = null;
        volOpenMembers = 0;
      };

      for (let r = targetSettled; r < hair.length; r += 1) {
        const run = hair[r]!;
        const norm = run.load * inv;
        if (norm < config.dryLiftoff) {
          volHeld = -1;
          continue;
        }
        const sc = norm * config.loadBands;
        const raw = Math.min(config.loadBands - 1, Math.floor(sc));
        const band =
          volHeld < 0
          || (raw > volHeld && sc >= volHeld + 1 + config.hysteresis)
          || (raw < volHeld && sc <= volHeld - config.hysteresis)
            ? raw
            : volHeld;
        volHeld = band;
        const wb = Math.min(WIDTH_BUCKETS - 1, Math.floor(run.width / WIDTH_BUCKET));
        const key = band * WIDTH_BUCKETS + wb;

        if (volOpenKey === key && volOpenPrev !== null && volOpenPrev.runIndex === run.runIndex - 1) {
          if (volWeldBuf === null) {
            volWeldBuf = [...config.quantizedPathOf(volOpenPrev).points];
          }
          const pts = config.quantizedPathOf(run).points;
          for (let i = 2; i < pts.length; i += 1) volWeldBuf.push(pts[i]!);
          volOpenPrev = run;
          volOpenMembers += 1;
        } else {
          flushVolOpen();
          volOpenKey = key;
          volOpenPrev = run;
          volWeldBuf = null;
          volOpenMembers = 1;
        }
      }
      flushVolOpen();
    }

    const lanes: StudioOilRibbonBristleLane[] = [];
    for (let k = 0; k < count; k += 1) {
      const paths = finalPaths[k];
      if (!paths || paths.length === 0) continue;
      const band = Math.floor(k / WIDTH_BUCKETS);
      const wb = k % WIDTH_BUCKETS;
      lanes.push(Object.freeze({
        runs: Object.freeze(paths),
        lineWidth: config.quantize((wb + 0.5) * WIDTH_BUCKET),
        opacity: config.quantize(config.bandDepositOpacity(band)),
        loadBand: band,
      }));
    }
    return Object.freeze(lanes);
  }
}
