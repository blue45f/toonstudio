import type {
  OilCarrierStation,
  StudioOilRibbonBristleLane,
  StudioOilRibbonPath,
} from "./studio-oil-ribbon-carrier-types";
import { clampOilRibbonEdgeStep } from "./studio-oil-ribbon-geometry";
import { tryWasmOilBandRunsInto } from "../wasm64/runtime-bridge/studio-wasm64-drawing-hotpath-accelerators";

export interface FixedAnchorBristleRunInput { readonly points: readonly number[]; readonly load: number; readonly width: number; readonly bristleIndex: number; readonly runIndex: number; }
interface Bucket { readonly band: number; readonly bucket: number; readonly paths: StudioOilRibbonPath[]; prevRun: FixedAnchorBristleRunInput | null; weldBuffer: number[] | null; members: number; }
const FIXED_MAX_LOAD = 0.62, WIDTH_BUCKET = 4, WIDTH_BUCKETS = 8;
let oilBandLoadsScratch = new Float32Array(0);
let oilBandWidthsScratch = new Float32Array(0);
let oilBandOutScratch = new Int8Array(0);
let oilBucketOutScratch = new Int8Array(0);
function ensureOilBandScratch(length: number): void {
  if (oilBandLoadsScratch.length >= length) return;
  const capacity = Math.max(length, oilBandLoadsScratch.length * 2, 64);
  oilBandLoadsScratch = new Float32Array(capacity);
  oilBandWidthsScratch = new Float32Array(capacity);
  oilBandOutScratch = new Int8Array(capacity);
  oilBucketOutScratch = new Int8Array(capacity);
}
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
    const hairLen = hair.length;
    ensureOilBandScratch(hairLen);
    for (let r = 0; r < hairLen; r += 1) { oilBandLoadsScratch[r] = hair[r]!.load; oilBandWidthsScratch[r] = hair[r]!.width; }
    const accelerated = tryWasmOilBandRunsInto(
      oilBandLoadsScratch,
      oilBandWidthsScratch,
      hairLen,
      config.loadBands,
      config.dryLiftoff,
      config.hysteresis,
      oilBandOutScratch,
      oilBucketOutScratch,
    );
    let held = -1;
    for (let r = 0; r < hairLen; r += 1) {
      const run = hair[r]!;
      let band: number, wb: number;
      if (accelerated) {
        band = oilBandOutScratch[r]!; wb = oilBucketOutScratch[r]!;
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
  readonly completedByBucket: (StudioOilRibbonPath[] | undefined)[];
  openKey: number;
  openPrevRun: TRun | null;
  openWeldLen: number;
  readonly openWeldBuffer: number[];
  openMembers: number;
}

interface VolatileBucketSlice {
  totalCount: number;
  readonly byHair: (StudioOilRibbonPath[] | undefined)[];
}

/**
 * Incremental O(delta) fixed-anchor bristle lane planner.
 *
 * Caches frozen `StudioOilRibbonBristleLane` instances (`cachedCleanLanes[k]`) for every bucket `k`
 * that receives zero newly settled runs and zero volatile tail runs on a pointer move, avoiding
 * `O(N)` path-reference copying and `Object.freeze` traversal on ~12–14 untouched buckets per move.
 */
export class StudioFixedAnchorBristleLanePlanner<TRun extends FixedAnchorBristleRunInput> {
  private hairs: HairFixedBucketState<TRun>[] = [];
  private bucketCount = 0;
  private lastDryLiftoff = Number.NaN;
  private lastHysteresis = Number.NaN;
  private settledBucketCounts = new Int32Array(0);
  private cachedCleanLanes: (StudioOilRibbonBristleLane | undefined)[] = [];

  reset(): void {
    this.hairs = [];
    this.bucketCount = 0;
    this.lastDryLiftoff = Number.NaN;
    this.lastHysteresis = Number.NaN;
    this.settledBucketCounts = new Int32Array(0);
    this.cachedCleanLanes = [];
  }

  plan(
    runsByHair: readonly (readonly TRun[])[],
    reusableByHair: readonly number[],
    config: FixedAnchorPlannerConfig<TRun>,
  ): readonly StudioOilRibbonBristleLane[] {
    const hairCount = runsByHair.length;
    const count = config.loadBands * WIDTH_BUCKETS;
    if (
      this.hairs.length !== hairCount
      || this.bucketCount !== count
      || !Object.is(this.lastDryLiftoff, config.dryLiftoff)
      || !Object.is(this.lastHysteresis, config.hysteresis)
    ) {
      this.bucketCount = count;
      this.lastDryLiftoff = config.dryLiftoff;
      this.lastHysteresis = config.hysteresis;
      this.settledBucketCounts = new Int32Array(count);
      this.cachedCleanLanes = new Array<StudioOilRibbonBristleLane | undefined>(count);
      this.hairs = new Array(hairCount);
      for (let h = 0; h < hairCount; h += 1) {
        this.hairs[h] = {
          settledRuns: 0,
          heldBand: -1,
          completedByBucket: new Array<StudioOilRibbonPath[] | undefined>(count),
          openKey: -1,
          openPrevRun: null,
          openWeldLen: 0,
          openWeldBuffer: [],
          openMembers: 0,
        };
      }
    }

    const inv = 1 / FIXED_MAX_LOAD;
    const settledCounts = this.settledBucketCounts;
    const cleanLanes = this.cachedCleanLanes;
    const volSlices = new Array<VolatileBucketSlice | undefined>(count);

    for (let h = 0; h < hairCount; h += 1) {
      const hair = runsByHair[h]!;
      const st = this.hairs[h]!;
      const targetSettled = Math.max(0, Math.min(reusableByHair[h] ?? 0, hair.length));

      if (targetSettled < st.settledRuns) {
        for (let k = 0; k < count; k += 1) {
          const list = st.completedByBucket[k];
          if (list && list.length > 0) {
            settledCounts[k] -= list.length;
            st.completedByBucket[k] = undefined;
            cleanLanes[k] = undefined;
          }
        }
        st.settledRuns = 0;
        st.heldBand = -1;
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
            const prevKey = st.openKey;
            let list = st.completedByBucket[prevKey];
            if (!list) {
              list = [];
              st.completedByBucket[prevKey] = list;
            }
            list.push(
              st.openMembers === 1
                ? config.quantizedPathOf(st.openPrevRun)
                : Object.freeze({ points: Object.freeze(st.openWeldBuffer.slice(0, st.openWeldLen)) }),
            );
            settledCounts[prevKey] += 1;
            cleanLanes[prevKey] = undefined;
          }
          st.openKey = key;
          st.openPrevRun = run;
          st.openWeldLen = 0;
          st.openWeldBuffer.length = 0;
          st.openMembers = 1;
        }
      }
      st.settledRuns = targetSettled;

      // Run volatile suffix [targetSettled .. hair.length)
      let volHeld = st.heldBand;
      let volOpenKey = st.openKey;
      let volOpenPrev = st.openPrevRun;
      let volOpenMembers = st.openMembers;
      let volWeldBuf: number[] | null =
        volOpenMembers > 1 ? st.openWeldBuffer.slice(0, st.openWeldLen) : null;

      const flushVolOpen = (): void => {
        if (volOpenPrev === null || volOpenKey < 0) return;
        let slice = volSlices[volOpenKey];
        if (!slice) {
          slice = { totalCount: 0, byHair: new Array<StudioOilRibbonPath[] | undefined>(hairCount) };
          volSlices[volOpenKey] = slice;
        }
        let hList = slice.byHair[h];
        if (!hList) {
          hList = [];
          slice.byHair[h] = hList;
        }
        hList.push(
          volOpenMembers === 1 || volWeldBuf === null
            ? config.quantizedPathOf(volOpenPrev)
            : Object.freeze({ points: Object.freeze(volWeldBuf) }),
        );
        slice.totalCount += 1;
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
      const settledLen = settledCounts[k]!;
      const volSlice = volSlices[k];
      if (!volSlice) {
        if (settledLen === 0) continue;
        let lane = cleanLanes[k];
        if (!lane) {
          const paths = new Array<StudioOilRibbonPath>(settledLen);
          let cursor = 0;
          for (let h = 0; h < hairCount; h += 1) {
            const cList = this.hairs[h]!.completedByBucket[k];
            if (!cList) continue;
            for (let i = 0; i < cList.length; i += 1) paths[cursor++] = cList[i]!;
          }
          const band = Math.floor(k / WIDTH_BUCKETS);
          const wb = k % WIDTH_BUCKETS;
          lane = Object.freeze({
            runs: Object.freeze(paths),
            lineWidth: config.quantize((wb + 0.5) * WIDTH_BUCKET),
            opacity: config.quantize(config.bandDepositOpacity(band)),
            loadBand: band,
          });
          cleanLanes[k] = lane;
        }
        lanes.push(lane);
        continue;
      }

      const paths = new Array<StudioOilRibbonPath>(settledLen + volSlice.totalCount);
      let cursor = 0;
      for (let h = 0; h < hairCount; h += 1) {
        const cList = this.hairs[h]!.completedByBucket[k];
        if (cList) {
          for (let i = 0; i < cList.length; i += 1) paths[cursor++] = cList[i]!;
        }
        const vList = volSlice.byHair[h];
        if (vList) {
          for (let i = 0; i < vList.length; i += 1) paths[cursor++] = vList[i]!;
        }
      }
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

const RIGHT_BASE_COMPACT_THRESHOLD_STATIONS = 128;

export interface IncrementalOilBodyCache {
  settledLen: number;
  baseRightLen: number;
  lastLeftX: number;
  lastLeftY: number;
  lastRightX: number;
  lastRightY: number;
  readonly leftPoints: number[];
  readonly rightForwardTail: number[];
  rightBaseRev: number[];
}

export function createIncrementalOilBodyCache(): IncrementalOilBodyCache {
  return {
    settledLen: 0,
    baseRightLen: 0,
    lastLeftX: 0,
    lastLeftY: 0,
    lastRightX: 0,
    lastRightY: 0,
    leftPoints: [],
    rightForwardTail: [],
    rightBaseRev: [],
  };
}

export function resetIncrementalOilBodyCache(cache: IncrementalOilBodyCache): void {
  cache.settledLen = 0;
  cache.baseRightLen = 0;
  cache.lastLeftX = 0;
  cache.lastLeftY = 0;
  cache.lastRightX = 0;
  cache.lastRightY = 0;
  cache.leftPoints.length = 0;
  cache.rightForwardTail.length = 0;
  cache.rightBaseRev = [];
}

export function assembleIncrementalOilBodyPath(
  stations: readonly OilCarrierStation[],
  settledStations: number,
  cache: IncrementalOilBodyCache,
  quantize: (v: number) => number,
  bodyCapLength: (s: OilCarrierStation) => number,
  capShoulder: number,
  capShoulderWidth: number,
): StudioOilRibbonPath {
  if (settledStations < cache.settledLen || settledStations < 1) {
    resetIncrementalOilBodyCache(cache);
  }
  if (settledStations > cache.settledLen) {
    for (let i = cache.settledLen; i < settledStations; i += 1) {
      const st = stations[i]!;
      const rawLx = st.x + st.normalX * st.radiusY;
      const rawLy = st.y + st.normalY * st.radiusY;
      const rawRx = st.x - st.normalX * st.radiusY;
      const rawRy = st.y - st.normalY * st.radiusY;
      let lx = rawLx;
      let ly = rawLy;
      let rx = rawRx;
      let ry = rawRy;
      if (i > 0) {
        const prev = stations[i - 1]!;
        [lx, ly] = clampOilRibbonEdgeStep(
          cache.lastLeftX, cache.lastLeftY, rawLx, rawLy,
          prev.tangentX, prev.tangentY, st.tangentX, st.tangentY,
        );
        [rx, ry] = clampOilRibbonEdgeStep(
          cache.lastRightX, cache.lastRightY, rawRx, rawRy,
          prev.tangentX, prev.tangentY, st.tangentX, st.tangentY,
        );
      }
      cache.lastLeftX = lx;
      cache.lastLeftY = ly;
      cache.lastRightX = rx;
      cache.lastRightY = ry;
      cache.leftPoints.push(quantize(lx), quantize(ly));
      cache.rightForwardTail.push(quantize(rx), quantize(ry));
    }
    cache.settledLen = settledStations;
    if (settledStations - cache.baseRightLen >= RIGHT_BASE_COMPACT_THRESHOLD_STATIONS) {
      const tail = cache.rightForwardTail;
      const revChunk: number[] = [];
      for (let i = tail.length - 2; i >= 0; i -= 2) {
        revChunk.push(tail[i]!, tail[i + 1]!);
      }
      cache.rightBaseRev = cache.rightBaseRev.length > 0 ? revChunk.concat(cache.rightBaseRev) : revChunk;
      tail.length = 0;
      cache.baseRightLen = settledStations;
    }
  }

  const sLen = stations.length;
  const first = stations[0]!;
  const last = stations[sLen - 1]!;
  const firstCap = bodyCapLength(first);
  const lastCap = bodyCapLength(last);
  const lastShoulder = lastCap * capShoulder;
  const lastShoulderWidth = last.radiusY * capShoulderWidth;

  const head = [
    quantize(first.x - first.tangentX * firstCap),
    quantize(first.y - first.tangentY * firstCap),
    quantize(first.x - first.tangentX * firstCap * capShoulder + first.normalX * first.radiusY * capShoulderWidth),
    quantize(first.y - first.tangentY * firstCap * capShoulder + first.normalY * first.radiusY * capShoulderWidth),
  ];
  const tailCount = sLen - settledStations;
  const tailRightX = new Float64Array(tailCount);
  const tailRightY = new Float64Array(tailCount);
  let curLx = cache.lastLeftX;
  let curLy = cache.lastLeftY;
  let curRx = cache.lastRightX;
  let curRy = cache.lastRightY;
  const mid: number[] = [];
  for (let i = settledStations; i < sLen; i += 1) {
    const st = stations[i]!;
    const rawLx = st.x + st.normalX * st.radiusY;
    const rawLy = st.y + st.normalY * st.radiusY;
    const rawRx = st.x - st.normalX * st.radiusY;
    const rawRy = st.y - st.normalY * st.radiusY;
    let lx = rawLx;
    let ly = rawLy;
    let rx = rawRx;
    let ry = rawRy;
    if (i > 0) {
      const prev = stations[i - 1]!;
      [lx, ly] = clampOilRibbonEdgeStep(
        curLx, curLy, rawLx, rawLy,
        prev.tangentX, prev.tangentY, st.tangentX, st.tangentY,
      );
      [rx, ry] = clampOilRibbonEdgeStep(
        curRx, curRy, rawRx, rawRy,
        prev.tangentX, prev.tangentY, st.tangentX, st.tangentY,
      );
    }
    curLx = lx;
    curLy = ly;
    curRx = rx;
    curRy = ry;
    mid.push(quantize(lx), quantize(ly));
    tailRightX[i - settledStations] = quantize(rx);
    tailRightY[i - settledStations] = quantize(ry);
  }
  mid.push(
    quantize(last.x + last.tangentX * lastShoulder + last.normalX * lastShoulderWidth),
    quantize(last.y + last.tangentY * lastShoulder + last.normalY * lastShoulderWidth),
    quantize(last.x + last.tangentX * lastCap),
    quantize(last.y + last.tangentY * lastCap),
    quantize(last.x + last.tangentX * lastShoulder - last.normalX * lastShoulderWidth),
    quantize(last.y + last.tangentY * lastShoulder - last.normalY * lastShoulderWidth),
  );
  for (let j = tailCount - 1; j >= 0; j -= 1) {
    mid.push(tailRightX[j]!, tailRightY[j]!);
  }
  const rTail = cache.rightForwardTail;
  for (let i = rTail.length - 2; i >= 0; i -= 2) {
    mid.push(rTail[i]!, rTail[i + 1]!);
  }
  const endCap = [
    quantize(first.x - first.tangentX * firstCap * capShoulder - first.normalX * first.radiusY * capShoulderWidth),
    quantize(first.y - first.tangentY * firstCap * capShoulder - first.normalY * first.radiusY * capShoulderWidth),
  ];
  const bodyPts = head.concat(cache.leftPoints, mid, cache.rightBaseRev, endCap);
  return { points: bodyPts };
}
