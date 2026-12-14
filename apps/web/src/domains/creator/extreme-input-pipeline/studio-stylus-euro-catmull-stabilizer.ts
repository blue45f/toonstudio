/**
 * 240Hz 등방성 1-Euro 필터 + 매크로 현(Macro-Chord) 잉크 모서리 고정 +
 * Barry-Goldman C2/G2 구심성(Centripetal, alpha = 0.5) Catmull-Rom 서브디비전 스태빌라이저.
 * - 사전 할당된 SoA(Float64Array) 링 아레나만 변이시켜 드로잉 핫패스 힙 할당을 0 B/event로 고정한다.
 */

export interface RawStylusSample {
  x: number;
  y: number;
  pressure: number;
  tiltX: number;
  tiltY: number;
  timestampMs: number;
}

export interface StylusEmitArena {
  readonly capacity: number;
  readonly mask: number;
  count: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly pressure: Float64Array;
  readonly tiltX: Float64Array;
  readonly tiltY: Float64Array;
  readonly timestampMs: Float64Array;
}

export interface StabilizerBatchCursor {
  emitStartSlot: number;
  emitCount: number;
  predictedCount: number;
  activeLod: number;
}

export interface StabilizerConfig {
  readonly minCutoffHz?: number;
  readonly betaSpeedCoeff?: number;
  readonly derivCutoffHz?: number;
  readonly cornerCosThreshold?: number;
  readonly maxChordErrorPx?: number;
  readonly arenaCapacity?: number;
}

const TWO_PI = Math.PI * 2.0;

function smoothingAlpha(dtSec: number, cutoffHz: number): number {
  const tau = 1.0 / (TWO_PI * Math.max(0.05, cutoffHz));
  return 1.0 / (1.0 + tau / Math.max(1e-4, dtSec));
}

function nextPow2(n: number): number {
  let v = Math.max(256, Math.ceil(n)) - 1;
  v |= v >>> 1;
  v |= v >>> 2;
  v |= v >>> 4;
  v |= v >>> 8;
  v |= v >>> 16;
  return v + 1;
}

export class StudioStylusEuroCatmullStabilizer {
  public readonly emitArena: StylusEmitArena;
  public readonly predictedX = new Float64Array(32);
  public readonly predictedY = new Float64Array(32);

  private readonly minCutoffHz: number;
  private readonly betaSpeedCoeff: number;
  private readonly derivCutoffHz: number;
  private readonly cornerCosThreshold: number;
  private readonly maxChordErrorPx: number;

  private initialized = false;
  private filtX = 0;
  private filtY = 0;
  private filtPressure = 0.5;
  private filtDx = 0;
  private filtDy = 0;
  private lastTsMs = 0;

  // 4-point sliding control window for Barry-Goldman Centripetal Catmull-Rom
  private knotCount = 0;
  private readonly kx = new Float64Array(4);
  private readonly ky = new Float64Array(4);
  private readonly kp = new Float64Array(4);
  private readonly ktx = new Float64Array(4);
  private readonly kty = new Float64Array(4);
  private readonly kts = new Float64Array(4);

  private readonly cursorScratch: StabilizerBatchCursor = {
    emitStartSlot: 0,
    emitCount: 0,
    predictedCount: 0,
    activeLod: 0,
  };
  private readonly evalOut = new Float64Array(6);

  public constructor(config: StabilizerConfig = {}) {
    const cap = nextPow2(config.arenaCapacity ?? 16_384);
    this.minCutoffHz = config.minCutoffHz ?? 1.35;
    this.betaSpeedCoeff = config.betaSpeedCoeff ?? 0.018;
    this.derivCutoffHz = config.derivCutoffHz ?? 1.5;
    this.cornerCosThreshold = config.cornerCosThreshold ?? -0.15;
    this.maxChordErrorPx = config.maxChordErrorPx ?? 0.045;
    this.emitArena = {
      capacity: cap,
      mask: cap - 1,
      count: 0,
      x: new Float64Array(cap),
      y: new Float64Array(cap),
      pressure: new Float64Array(cap),
      tiltX: new Float64Array(cap),
      tiltY: new Float64Array(cap),
      timestampMs: new Float64Array(cap),
    };
  }

  public beginStroke(): void {
    this.initialized = false;
    this.knotCount = 0;
    this.emitArena.count = 0;
    this.filtDx = 0;
    this.filtDy = 0;
  }

  public ingestBatch(
    coalesced: readonly RawStylusSample[],
    coalescedCount: number,
    predicted: readonly RawStylusSample[] | null,
    predictedCount: number,
    frameDeltaMs: number,
  ): StabilizerBatchCursor {
    const startTotal = this.emitArena.count;
    const mask = this.emitArena.mask;

    for (let i = 0; i < coalescedCount; i += 1) {
      const s = coalesced[i];
      if (!s) continue;
      this.ingestSingleCoalesced(s);
    }

    let outPred = 0;
    if (predicted !== null && predictedCount > 0 && this.initialized) {
      const lim = predictedCount < 32 ? predictedCount : 32;
      for (let j = 0; j < lim; j += 1) {
        const p = predicted[j];
        if (!p) continue;
        const w = 1.0 / (j + 2.0);
        this.predictedX[outPred] = this.filtX + (p.x - this.filtX) * w;
        this.predictedY[outPred] = this.filtY + (p.y - this.filtY) * w;
        outPred += 1;
      }
    }

    const activeLod = frameDeltaMs > 9.5 ? 2 : frameDeltaMs > 6.5 ? 1 : 0;
    this.cursorScratch.emitStartSlot = startTotal & mask;
    this.cursorScratch.emitCount = this.emitArena.count - startTotal;
    this.cursorScratch.predictedCount = outPred;
    this.cursorScratch.activeLod = activeLod;
    return this.cursorScratch;
  }

  /** pointerup 시 마지막 제어점(kx[2] -> kx[3]) 및 펜 리프트 종점까지 무할당 마감 방출한다. */
  public finishStrokeTail(releaseX?: number, releaseY?: number): StabilizerBatchCursor {
    const startTotal = this.emitArena.count;
    if (this.initialized && this.knotCount === 4) {
      const x2 = this.kx[2] ?? 0, y2 = this.ky[2] ?? 0, x3 = this.kx[3] ?? 0, y3 = this.ky[3] ?? 0;
      const p3 = this.kp[3] ?? 0.5, tx3 = this.ktx[3] ?? 0, ty3 = this.kty[3] ?? 0, ts3 = this.kts[3] ?? 0;
      const endX = releaseX ?? (2 * x3 - x2), endY = releaseY ?? (2 * y3 - y2);
      if (Math.hypot(x3 - x2, y3 - y2) >= 0.02) {
        this.pushKnot(endX, endY, p3, tx3, ty3, ts3);
        this.subdivideCentripetalSpan();
      }
      if (releaseX !== undefined && releaseY !== undefined && Math.hypot(endX - x3, endY - y3) >= 0.02) {
        this.pushKnot(2 * endX - x3, 2 * endY - y3, p3, tx3, ty3, ts3);
        this.subdivideCentripetalSpan();
      }
    }
    this.cursorScratch.emitStartSlot = startTotal & this.emitArena.mask;
    this.cursorScratch.emitCount = this.emitArena.count - startTotal;
    this.cursorScratch.predictedCount = 0;
    this.cursorScratch.activeLod = 0;
    return this.cursorScratch;
  }

  private ingestSingleCoalesced(s: RawStylusSample): void {
    if (!this.initialized) {
      this.initialized = true;
      this.filtX = s.x;
      this.filtY = s.y;
      this.filtPressure = Math.max(0, Math.min(1, s.pressure));
      this.lastTsMs = s.timestampMs;
      this.pushKnot(this.filtX, this.filtY, this.filtPressure, s.tiltX, s.tiltY, s.timestampMs);
      this.appendEmitPoint(this.filtX, this.filtY, this.filtPressure, s.tiltX, s.tiltY, s.timestampMs);
      return;
    }

    const dtSec = Math.max(1.0 / 1000.0, (s.timestampMs - this.lastTsMs) * 0.001);
    this.lastTsMs = s.timestampMs;

    const rawVx = (s.x - this.filtX) / dtSec;
    const rawVy = (s.y - this.filtY) / dtSec;
    const aDeriv = smoothingAlpha(dtSec, this.derivCutoffHz);
    this.filtDx += aDeriv * (rawVx - this.filtDx);
    this.filtDy += aDeriv * (rawVy - this.filtDy);

    const speedPxPerSec = Math.hypot(this.filtDx, this.filtDy);
    let cutoff = this.minCutoffHz + this.betaSpeedCoeff * speedPxPerSec;

    // Macro-chord ink corner clamping: boost cutoff at sharp intentional direction reversals
    if (this.knotCount >= 2) {
      const prevIdx = this.knotCount - 1;
      const prev2Idx = this.knotCount - 2;
      const ux = (this.kx[prevIdx] ?? 0) - (this.kx[prev2Idx] ?? 0);
      const uy = (this.ky[prevIdx] ?? 0) - (this.ky[prev2Idx] ?? 0);
      const vx = s.x - (this.kx[prevIdx] ?? 0);
      const vy = s.y - (this.ky[prevIdx] ?? 0);
      const uLen = Math.hypot(ux, uy);
      const vLen = Math.hypot(vx, vy);
      if (uLen > 0.75 && vLen > 0.75) {
        const cosTurn = (ux * vx + uy * vy) / (uLen * vLen);
        if (cosTurn < this.cornerCosThreshold) {
          cutoff = Math.max(cutoff, 95.0);
        }
      }
    }

    const aPos = smoothingAlpha(dtSec, cutoff);
    this.filtX += aPos * (s.x - this.filtX);
    this.filtY += aPos * (s.y - this.filtY);
    const clampedP = Math.max(0, Math.min(1, s.pressure));
    this.filtPressure += aPos * (clampedP - this.filtPressure);

    const lastK = this.knotCount - 1;
    const chord = Math.hypot(this.filtX - (this.kx[lastK] ?? 0), this.filtY - (this.ky[lastK] ?? 0));
    if (chord < 0.02) return;

    this.pushKnot(this.filtX, this.filtY, this.filtPressure, s.tiltX, s.tiltY, s.timestampMs);
    if (this.knotCount < 4) {
      this.appendEmitPoint(this.filtX, this.filtY, this.filtPressure, s.tiltX, s.tiltY, s.timestampMs);
      return;
    }

    this.subdivideCentripetalSpan();
  }

  private pushKnot(x: number, y: number, p: number, tx: number, ty: number, ts: number): void {
    if (this.knotCount < 4) {
      const idx = this.knotCount;
      this.kx[idx] = x;
      this.ky[idx] = y;
      this.kp[idx] = p;
      this.ktx[idx] = tx;
      this.kty[idx] = ty;
      this.kts[idx] = ts;
      this.knotCount += 1;
      return;
    }
    for (let i = 0; i < 3; i += 1) {
      this.kx[i] = this.kx[i + 1] ?? 0;
      this.ky[i] = this.ky[i + 1] ?? 0;
      this.kp[i] = this.kp[i + 1] ?? 0;
      this.ktx[i] = this.ktx[i + 1] ?? 0;
      this.kty[i] = this.kty[i + 1] ?? 0;
      this.kts[i] = this.kts[i + 1] ?? 0;
    }
    this.kx[3] = x;
    this.ky[3] = y;
    this.kp[3] = p;
    this.ktx[3] = tx;
    this.kty[3] = ty;
    this.kts[3] = ts;
  }

  private subdivideCentripetalSpan(): void {
    const x0 = this.kx[0] ?? 0, y0 = this.ky[0] ?? 0;
    const x1 = this.kx[1] ?? 0, y1 = this.ky[1] ?? 0;
    const x2 = this.kx[2] ?? 0, y2 = this.ky[2] ?? 0;
    const x3 = this.kx[3] ?? 0, y3 = this.ky[3] ?? 0;

    const dt01 = Math.max(1e-3, Math.pow((x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0), 0.25));
    const dt12 = Math.max(1e-3, Math.pow((x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1), 0.25));
    const dt23 = Math.max(1e-3, Math.pow((x3 - x2) * (x3 - x2) + (y3 - y2) * (y3 - y2), 0.25));

    const t0 = 0.0;
    const t1 = dt01;
    const t2 = t1 + dt12;
    const t3 = t2 + dt23;

    this.evalBarryGoldman(t1 + 0.5 * dt12, t0, t1, t2, t3);
    const midX = this.evalOut[0] ?? 0;
    const midY = this.evalOut[1] ?? 0;
    const linMidX = 0.5 * (x1 + x2);
    const linMidY = 0.5 * (y1 + y2);
    const sagitta = Math.hypot(midX - linMidX, midY - linMidY);

    const steps = Math.max(1, Math.min(16, Math.ceil(Math.sqrt(sagitta / this.maxChordErrorPx))));
    const invSteps = 1.0 / steps;
    for (let s = 1; s <= steps; s += 1) {
      const u = s * invSteps;
      this.evalBarryGoldman(t1 + u * dt12, t0, t1, t2, t3);
      this.appendEmitPoint(
        this.evalOut[0] ?? 0,
        this.evalOut[1] ?? 0,
        this.evalOut[2] ?? 0.5,
        this.evalOut[3] ?? 0,
        this.evalOut[4] ?? 0,
        this.evalOut[5] ?? 0,
      );
    }
  }

  private evalBarryGoldman(t: number, t0: number, t1: number, t2: number, t3: number): void {
    const w01 = (t - t0) / Math.max(1e-6, t1 - t0);
    const w12 = (t - t1) / Math.max(1e-6, t2 - t1);
    const w23 = (t - t2) / Math.max(1e-6, t3 - t2);

    const a1x = (1 - w01) * (this.kx[0] ?? 0) + w01 * (this.kx[1] ?? 0);
    const a1y = (1 - w01) * (this.ky[0] ?? 0) + w01 * (this.ky[1] ?? 0);
    const a2x = (1 - w12) * (this.kx[1] ?? 0) + w12 * (this.kx[2] ?? 0);
    const a2y = (1 - w12) * (this.ky[1] ?? 0) + w12 * (this.ky[2] ?? 0);
    const a3x = (1 - w23) * (this.kx[2] ?? 0) + w23 * (this.kx[3] ?? 0);
    const a3y = (1 - w23) * (this.ky[2] ?? 0) + w23 * (this.ky[3] ?? 0);

    const wb1 = (t - t0) / Math.max(1e-6, t2 - t0);
    const wb2 = (t - t1) / Math.max(1e-6, t3 - t1);
    const b1x = (1 - wb1) * a1x + wb1 * a2x;
    const b1y = (1 - wb1) * a1y + wb1 * a2y;
    const b2x = (1 - wb2) * a2x + wb2 * a3x;
    const b2y = (1 - wb2) * a2y + wb2 * a3y;

    this.evalOut[0] = (1 - w12) * b1x + w12 * b2x;
    this.evalOut[1] = (1 - w12) * b1y + w12 * b2y;
    this.evalOut[2] = Math.max(0, Math.min(1, (1 - w12) * (this.kp[1] ?? 0) + w12 * (this.kp[2] ?? 0)));
    this.evalOut[3] = (1 - w12) * (this.ktx[1] ?? 0) + w12 * (this.ktx[2] ?? 0);
    this.evalOut[4] = (1 - w12) * (this.kty[1] ?? 0) + w12 * (this.kty[2] ?? 0);
    this.evalOut[5] = (1 - w12) * (this.kts[1] ?? 0) + w12 * (this.kts[2] ?? 0);
  }

  private appendEmitPoint(x: number, y: number, p: number, tx: number, ty: number, ts: number): void {
    const slot = this.emitArena.count & this.emitArena.mask;
    this.emitArena.x[slot] = x;
    this.emitArena.y[slot] = y;
    this.emitArena.pressure[slot] = p;
    this.emitArena.tiltX[slot] = tx;
    this.emitArena.tiltY[slot] = ty;
    this.emitArena.timestampMs[slot] = ts;
    this.emitArena.count += 1;
  }
}
