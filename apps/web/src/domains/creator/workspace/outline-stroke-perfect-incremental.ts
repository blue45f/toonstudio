import {
  peekStudioPerfectFreehandStroker,
  studioPerfectFreehandOutlineToPathData,
  studioPerfectFreehandStrokeOptions,
} from "./perfect-freehand";
import type {
  StudioIncrementalPerfectFreehandRenderPlanner,
  StudioOutlineStrokeContractV1,
  StudioPerfectFreehandRenderPlan,
  StudioPerfectFreehandRenderPlanInput,
} from "./outline-stroke-contract";

const PF_FIXED_PI = Math.PI + 1e-4;

interface PfCachedStrokePoint {
  px: number;
  py: number;
  pressure: number;
  vx: number;
  vy: number;
  distance: number;
  runningLength: number;
  rawIndex: number;
  gateTrue: boolean;
}

function pfRadius(size: number, thinning: number, pressure: number): number {
  return size * (0.5 - thinning * (0.5 - pressure));
}

function pfSimPressure(prev: number, dist: number, size: number): number {
  const sp = Math.min(1, dist / size);
  return Math.min(1, prev + (Math.min(1, 1 - sp) - prev) * (sp * 0.275));
}

function pfRotAround(px: number, py: number, cx: number, cy: number, ang: number): readonly [number, number] {
  const s = Math.sin(ang);
  const c = Math.cos(ang);
  const dx = px - cx;
  const dy = py - cy;
  return Object.freeze([dx * c - dy * s + cx, dx * s + dy * c + cy] as const);
}

function pfRound2(v: number): number {
  return Math.round(v * 100) / 100;
}

function pfSegQ(c: readonly number[], n: readonly number[]): string {
  const cx = c[0]!;
  const cy = c[1]!;
  const nx = n[0]!;
  const ny = n[1]!;
  return "Q" + pfRound2(cx) + " " + pfRound2(cy) + " " + pfRound2((cx + nx) * 0.5) + " " + pfRound2((cy + ny) * 0.5);
}

export function createIncrementalPerfectEngineWalker(
  fallbackPlan: (input: StudioPerfectFreehandRenderPlanInput) => StudioPerfectFreehandRenderPlan,
  capsuleEngineId: "croquis-capsule-outline",
) {
  let optKey = "";
  let rawCount = 0;
  let lastAcceptedRawX = 0;
  let lastAcceptedRawY = 0;
  let lastAcceptedRawP = 0;
  let prevLastRawX = 0;
  let prevLastRawY = 0;
  let prevLastRawP = 0;
  let rawPathLengthPrefix = 0;
  let runningPressureSumPrefix = 0;
  let srcMinXPrefix = 0;
  let srcMaxXPrefix = 0;
  let srcMinYPrefix = 0;
  let srcMaxYPrefix = 0;
  const sp: PfCachedStrokePoint[] = [];

  let cpSpIdx = 0;
  let cpStartTaper = -1;
  let cpZ: (readonly number[])[] = [];
  let cpB: (readonly number[])[] = [];
  let cpV = 0;
  let cpU: number | undefined = undefined;
  let cpWx = 0;
  let cpWy = 0;
  let cpGx = 0;
  let cpGy = 0;
  let cpKx = 0;
  let cpKy = 0;
  let cpY = false;
  let cpOutMinX = 0;
  let cpOutMaxX = 0;
  let cpOutMinY = 0;
  let cpOutMaxY = 0;
  let cpPathPrefix = "";
  let cpPathLz = 0;
  let cpRevBSuffix = "";
  let cpPathLb = 0;

  const reset = (): void => {
    optKey = "";
    rawCount = 0;
    rawPathLengthPrefix = 0;
    runningPressureSumPrefix = 0;
    sp.length = 0;
    cpSpIdx = 0;
    cpStartTaper = -1;
    cpZ = [];
    cpB = [];
    cpPathPrefix = "";
    cpPathLz = 0;
    cpRevBSuffix = "";
    cpPathLb = 0;
  };

  const plan = (
    contract: StudioOutlineStrokeContractV1,
    input: StudioPerfectFreehandRenderPlanInput,
    renderStrokeWidth: number,
  ): StudioPerfectFreehandRenderPlan => {
    if (contract.engine === capsuleEngineId) {
      return fallbackPlan(input);
    }
    const profile = contract.profile;
    // Delegate short strokes, missing stroker, non-default stroker mocks, or non-recorded pressure edge cases to batch
    if (
      !input.stroker
      || input.stroker !== peekStudioPerfectFreehandStroker()
      || !Array.isArray(input.points)
      || input.points.length % 2 !== 0
      || input.points.length < 48
      || (profile as { sizeDynamics?: readonly unknown[] }).sizeDynamics?.length
    ) {
      reset();
      return fallbackPlan(input);
    }
    const pointCount = input.points.length / 2;
    const hasPressures = contract.pressureSource === "recorded";
    const pressures = input.pressures;
    if (hasPressures) {
      if (!Array.isArray(pressures) || pressures.length !== pointCount) {
        reset();
        return fallbackPlan(input);
      }
    } else if (Array.isArray(pressures) && pressures.length > 0 && pressures.length !== pointCount) {
      reset();
      return fallbackPlan(input);
    }

    const size = Math.min(400, Math.max(0.5, renderStrokeWidth));
    const key = `${profile.id}|${size}|${profile.thinning}|${profile.smoothing}|${profile.streamline}|${profile.taperStartFactor}|${profile.taperEndFactor}|${profile.capStart}|${profile.capEnd}|${hasPressures}`;

    // Verify O(1) prefix anchor at rawCount - 2 (since rawCount - 1 was the volatile `last: true` point)
    let startRaw: number;
    if (
      key === optKey
      && rawCount >= 20
      && pointCount >= rawCount
      && input.points[(rawCount - 2) * 2] === prevLastRawX
      && input.points[(rawCount - 2) * 2 + 1] === prevLastRawY
      && (hasPressures ? pressures![rawCount - 2] : 0.5) === prevLastRawP
      && input.points[(rawCount - 1) * 2] === lastAcceptedRawX
      && input.points[(rawCount - 1) * 2 + 1] === lastAcceptedRawY
      && (hasPressures ? pressures![rawCount - 1] : 0.5) === lastAcceptedRawP
      && sp.length >= 4
      && sp[1]!.gateTrue
    ) {
      // Validate only unseen suffix `[rawCount .. pointCount)`
      for (let i = rawCount; i < pointCount; i += 1) {
        const x = input.points[i * 2];
        const y = input.points[i * 2 + 1];
        if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) {
          return Object.freeze({ kind: "invalid-input", reason: "invalid-points" });
        }
        if (hasPressures) {
          const pr = pressures![i];
          if (typeof pr !== "number" || !Number.isFinite(pr) || pr < 0 || pr > 1) {
            return Object.freeze({ kind: "invalid-input", reason: "invalid-recorded-pressure" });
          }
        }
      }
      // Pop sp entries produced by the old volatile last point (`rawIndex >= rawCount - 1`)
      while (sp.length > 1 && sp[sp.length - 1]!.rawIndex >= rawCount - 1) {
        sp.pop();
      }
      startRaw = rawCount - 1;
    } else {
      // Full validation & fresh walk
      reset();
      for (let i = 0; i < pointCount; i += 1) {
        const x = input.points[i * 2];
        const y = input.points[i * 2 + 1];
        if (typeof x !== "number" || !Number.isFinite(x) || typeof y !== "number" || !Number.isFinite(y)) {
          return Object.freeze({ kind: "invalid-input", reason: "invalid-points" });
        }
      }
      if (hasPressures) {
        for (let i = 0; i < pointCount; i += 1) {
          const pr = pressures![i];
          if (typeof pr !== "number" || !Number.isFinite(pr) || pr < 0 || pr > 1) {
            return Object.freeze({ kind: "invalid-input", reason: "invalid-recorded-pressure" });
          }
        }
      }
      optKey = key;
      const x0 = input.points[0]!;
      const y0 = input.points[1]!;
      const p0 = hasPressures ? pressures![0]! : (Array.isArray(pressures) && pressures.length === pointCount ? pressures[0]! : 0.5);
      sp.push({
        px: x0,
        py: y0,
        pressure: p0 >= 0 ? p0 : 0.25,
        vx: 1,
        vy: 1,
        distance: 0,
        runningLength: 0,
        rawIndex: 0,
        gateTrue: false,
      });
      srcMinXPrefix = x0;
      srcMaxXPrefix = x0;
      srcMinYPrefix = y0;
      srcMaxYPrefix = y0;
      rawPathLengthPrefix = 0;
      runningPressureSumPrefix = hasPressures ? pressures![0]! : 0.5;
      startRaw = 1;
    }

    const simulatePressure = !(Array.isArray(pressures) && pressures.length > 0);
    const sFactor = 0.15 + (1 - profile.streamline) * 0.85;
    const h = pointCount - 1;
    let m = sp[sp.length - 1]!;
    let runningLen = m.runningLength;
    let gate = sp.length > 1 ? sp[sp.length - 1]!.gateTrue : false;

    let totalRawPathLen = rawPathLengthPrefix;
    let totalPresSum = runningPressureSumPrefix;
    let curMinX = srcMinXPrefix;
    let curMaxX = srcMaxXPrefix;
    let curMinY = srcMinYPrefix;
    let curMaxY = srcMaxYPrefix;

    for (let e = startRaw; e <= h; e += 1) {
      const rx = input.points[e * 2]!;
      const ry = input.points[e * 2 + 1]!;
      const prevRx = input.points[(e - 1) * 2]!;
      const prevRy = input.points[(e - 1) * 2 + 1]!;
      const segRaw = Math.hypot(rx - prevRx, ry - prevRy);
      const rp = !simulatePressure ? pressures![e]! : 0.5;

      totalRawPathLen += segRaw;
      totalPresSum += rp;
      if (rx < curMinX) curMinX = rx;
      if (rx > curMaxX) curMaxX = rx;
      if (ry < curMinY) curMinY = ry;
      if (ry > curMaxY) curMaxY = ry;

      if (e === h - 1) {
        rawPathLengthPrefix = totalRawPathLen;
        runningPressureSumPrefix = totalPresSum;
        srcMinXPrefix = curMinX;
        srcMaxXPrefix = curMaxX;
        srcMinYPrefix = curMinY;
        srcMaxYPrefix = curMaxY;
      }

      const tx = e === h ? rx : m.px + (rx - m.px) * sFactor;
      const ty = e === h ? ry : m.py + (ry - m.py) * sFactor;
      if (m.px === tx && m.py === ty) continue;
      const dist = Math.hypot(ty - m.py, tx - m.px);
      runningLen += dist;
      if (e < h && !gate) {
        if (runningLen < size) continue;
        gate = true;
      }
      const dx = m.px - tx;
      const dy = m.py - ty;
      const dlen = Math.hypot(dx, dy);
      m = {
        px: tx,
        py: ty,
        pressure: rp >= 0 ? rp : 0.5,
        vx: dx / dlen,
        vy: dy / dlen,
        distance: dist,
        runningLength: runningLen,
        rawIndex: e,
        gateTrue: gate,
      };
      sp.push(m);
    }

    rawCount = pointCount;
    prevLastRawX = input.points[(pointCount - 2) * 2]!;
    prevLastRawY = input.points[(pointCount - 2) * 2 + 1]!;
    prevLastRawP = hasPressures ? pressures![pointCount - 2]! : 0.5;
    lastAcceptedRawX = input.points[(pointCount - 1) * 2]!;
    lastAcceptedRawY = input.points[(pointCount - 1) * 2 + 1]!;
    lastAcceptedRawP = hasPressures ? pressures![pointCount - 1]! : 0.5;

    if (sp.length < 2 || !sp[1]?.gateTrue) {
      reset();
      return fallbackPlan(input);
    }
    sp[0]!.vx = sp[1]!.vx;
    sp[0]!.vy = sp[1]!.vy;

    const strokeDistance = Math.hypot(curMaxX - curMinX, curMaxY - curMinY);
    const sparseSpacing = strokeDistance / Math.max(1, pointCount - 1);
    if (
      profile.id === "perfect-ink"
      && strokeDistance >= 180
      && sparseSpacing >= Math.max(20, input.strokeWidth * 4)
    ) {
      reset();
      return fallbackPlan(input);
    }

    const options = studioPerfectFreehandStrokeOptions(
      profile as unknown as Parameters<typeof studioPerfectFreehandStrokeOptions>[0],
      renderStrokeWidth,
      !simulatePressure,
      totalRawPathLen,
    );
    const startTaper = typeof options.start?.taper === "number" ? options.start.taper : 0;
    const endTaper = typeof options.end?.taper === "number" ? options.end.taper : 0;
    const eLen = sp.length;
    const F = sp[eLen - 1]!.runningLength;
    const R = (size * profile.smoothing) ** 2;

    if (cpSpIdx >= eLen - 1 || (cpSpIdx > 0 && cpStartTaper !== startTaper)) {
      cpSpIdx = 0;
      cpZ = [];
      cpB = [];
      cpPathPrefix = "";
      cpPathLz = 0;
      cpRevBSuffix = "";
      cpPathLb = 0;
    }

    let startN = 0;
    let z: (readonly number[])[];
    let B: (readonly number[])[];
    let V: number;
    let H = pfRadius(size, profile.thinning, sp[eLen - 1]!.pressure);
    let U: number | undefined;
    let Wx: number;
    let Wy: number;
    let Gx: number;
    let Gy: number;
    let Kx: number;
    let Ky: number;
    let Y: boolean;
    let outMinX = Number.POSITIVE_INFINITY;
    let outMaxX = Number.NEGATIVE_INFINITY;
    let outMinY = Number.POSITIVE_INFINITY;
    let outMaxY = Number.NEGATIVE_INFINITY;

    const foldVertex = (pt: readonly number[]): void => {
      const vx = pt[0]!;
      const vy = pt[1]!;
      if (vx < outMinX) outMinX = vx;
      if (vx > outMaxX) outMaxX = vx;
      if (vy < outMinY) outMinY = vy;
      if (vy > outMaxY) outMaxY = vy;
    };

    if (cpSpIdx > 0) {
      startN = cpSpIdx;
      z = cpZ.slice();
      B = cpB.slice();
      V = cpV;
      U = cpU;
      Wx = cpWx;
      Wy = cpWy;
      Gx = cpGx;
      Gy = cpGy;
      Kx = cpKx;
      Ky = cpKy;
      Y = cpY;
      outMinX = cpOutMinX;
      outMaxX = cpOutMaxX;
      outMinY = cpOutMinY;
      outMaxY = cpOutMaxY;
    } else {
      z = [];
      B = [];
      V = sp[0]!.pressure;
      const lim10 = Math.min(10, eLen);
      for (let k = 0; k < lim10; k += 1) {
        let pr = sp[k]!.pressure;
        if (simulatePressure) pr = pfSimPressure(V, sp[k]!.distance, size);
        V = (V + pr) / 2;
      }
      U = undefined;
      Wx = sp[0]!.vx;
      Wy = sp[0]!.vy;
      Gx = sp[0]!.px;
      Gy = sp[0]!.py;
      Kx = Gx;
      Ky = Gy;
      Y = false;
    }

    const settleMaxLen = F - Math.max(3, endTaper) - size * 2;
    for (let n = startN; n < eLen; n += 1) {
      if (
        n >= 12
        && n <= eLen - 3
        && sp[n]!.runningLength < settleMaxLen
        && n > cpSpIdx + 16
        && z.length >= 2
        && B.length >= 2
      ) {
        // Advance cached forward prefix string for z[0..z.length-1]
        if (cpPathLz === 0) {
          cpPathPrefix = `M${pfRound2(z[0]![0]!)} ${pfRound2(z[0]![1]!)}`;
          for (let i = 0; i < z.length - 1; i += 1) {
            cpPathPrefix += " " + pfSegQ(z[i]!, z[i + 1]!);
          }
        } else {
          for (let i = cpPathLz - 1; i < z.length - 1; i += 1) {
            cpPathPrefix += " " + pfSegQ(z[i]!, z[i + 1]!);
          }
        }
        cpPathLz = z.length;

        // Advance cached reversed-B suffix string for B[B.length-1..0]
        if (cpPathLb === 0) {
          let rev = "";
          for (let i = B.length - 1; i >= 1; i -= 1) {
            rev += " " + pfSegQ(B[i]!, B[i - 1]!);
          }
          cpRevBSuffix = rev;
        } else if (B.length > cpPathLb) {
          let prep = "";
          for (let i = B.length - 1; i >= cpPathLb; i -= 1) {
            prep += " " + pfSegQ(B[i]!, B[i - 1]!);
          }
          cpRevBSuffix = prep + cpRevBSuffix;
        }
        cpPathLb = B.length;

        cpSpIdx = n;
        cpStartTaper = startTaper;
        cpZ = z.slice();
        cpB = B.slice();
        cpV = V;
        cpU = U;
        cpWx = Wx;
        cpWy = Wy;
        cpGx = Gx;
        cpGy = Gy;
        cpKx = Kx;
        cpKy = Ky;
        cpY = Y;
        cpOutMinX = outMinX;
        cpOutMaxX = outMaxX;
        cpOutMinY = outMinY;
        cpOutMaxY = outMaxY;
      }

      const spn = sp[n]!;
      let a = spn.pressure;
      const sx = spn.px;
      const sy = spn.py;
      const hx = spn.vx;
      const hy = spn.vy;
      const v = spn.distance;
      const b = spn.runningLength;
      const isLast = n === eLen - 1;
      if (!isLast && F - b < 3) continue;
      if (profile.thinning) {
        if (simulatePressure) a = pfSimPressure(V, v, size);
        H = pfRadius(size, profile.thinning, a);
      } else {
        H = size / 2;
      }
      if (U === undefined) U = H;
      const tStart = b < startTaper ? (b / startTaper) * (2 - b / startTaper) : 1;
      let tEnd = 1;
      if (F - b < endTaper) {
        const u = (F - b) / endTaper - 1;
        tEnd = u * u * u + 1;
      }
      H = Math.max(0.01, H * Math.min(tStart, tEnd));
      const nxt = isLast ? spn : sp[n + 1]!;
      const kx = nxt.vx;
      const ky = nxt.vy;
      const A = isLast ? 1 : hx * kx + hy * ky;
      const j = hx * Wx + hy * Wy < 0 && !Y;
      const M = A < 0;
      if (j || M) {
        const Ex = Wy * H;
        const Ey = -Wx * H;
        let qx = Gx;
        let qy = Gy;
        let Jx = Kx;
        let Jy = Ky;
        for (let step = 0; step <= 1; step += 1 / 13) {
          const q = pfRotAround(sx - Ex, sy - Ey, sx, sy, PF_FIXED_PI * step);
          qx = q[0];
          qy = q[1];
          z.push(q);
          foldVertex(q);
          const J = pfRotAround(sx + Ex, sy + Ey, sx, sy, PF_FIXED_PI * -step);
          Jx = J[0];
          Jy = J[1];
          B.push(J);
          foldVertex(J);
        }
        Gx = qx;
        Gy = qy;
        Kx = Jx;
        Ky = Jy;
        if (M) Y = true;
        continue;
      }
      Y = false;
      if (isLast) {
        const Ex = hy * H;
        const Ey = -hx * H;
        const q = Object.freeze([sx - Ex, sy - Ey] as const);
        const J = Object.freeze([sx + Ex, sy + Ey] as const);
        z.push(q);
        B.push(J);
        foldVertex(q);
        foldVertex(J);
        continue;
      }
      const lx = kx + (hx - kx) * A;
      const ly = ky + (hy - ky) * A;
      const Ex = ly * H;
      const Ey = -lx * H;
      const qx = sx - Ex;
      const qy = sy - Ey;
      if (n <= 1 || (Gx - qx) ** 2 + (Gy - qy) ** 2 > R) {
        const q = Object.freeze([qx, qy] as const);
        z.push(q);
        foldVertex(q);
        Gx = qx;
        Gy = qy;
      }
      const Jx = sx + Ex;
      const Jy = sy + Ey;
      if (n <= 1 || (Kx - Jx) ** 2 + (Ky - Jy) ** 2 > R) {
        const J = Object.freeze([Jx, Jy] as const);
        B.push(J);
        foldVertex(J);
        Kx = Jx;
        Ky = Jy;
      }
      V = a;
      Wx = hx;
      Wy = hy;
    }

    if (z.length === 0 || B.length === 0) {
      reset();
      return fallbackPlan(input);
    }

    const X0 = sp[0]!.px;
    const X1 = sp[0]!.py;
    const Z0 = sp[eLen - 1]!.px;
    const Z1 = sp[eLen - 1]!.py;
    const Q: (readonly number[])[] = [];
    const endCapPts: (readonly number[])[] = [];

    if (!startTaper) {
      if (profile.capStart) {
        for (let step = 1 / 13; step <= 1; step += 1 / 13) {
          const pt = pfRotAround(B[0]![0]!, B[0]![1]!, X0, X1, PF_FIXED_PI * step);
          Q.push(pt);
          foldVertex(pt);
        }
      } else {
        const rx = z[0]![0]! - B[0]![0]!;
        const ry = z[0]![1]! - B[0]![1]!;
        const p1 = Object.freeze([X0 - rx * 0.5, X1 - ry * 0.5] as const);
        const p2 = Object.freeze([X0 - rx * 0.51, X1 - ry * 0.51] as const);
        const p3 = Object.freeze([X0 + rx * 0.51, X1 + ry * 0.51] as const);
        const p4 = Object.freeze([X0 + rx * 0.5, X1 + ry * 0.5] as const);
        Q.push(p1, p2, p3, p4);
        foldVertex(p1); foldVertex(p2); foldVertex(p3); foldVertex(p4);
      }
    }

    const tx = -sp[eLen - 1]!.vy;
    const ty = sp[eLen - 1]!.vx;
    if (endTaper) {
      const zPt = Object.freeze([Z0, Z1] as const);
      endCapPts.push(zPt);
      foldVertex(zPt);
    } else if (profile.capEnd) {
      const ox = Z0 + tx * H;
      const oy = Z1 + ty * H;
      for (let step = 1 / 29; step < 1; step += 1 / 29) {
        const pt = pfRotAround(ox, oy, Z0, Z1, PF_FIXED_PI * 3 * step);
        endCapPts.push(pt);
        foldVertex(pt);
      }
    } else {
      const p1 = Object.freeze([Z0 + tx * H, Z1 + ty * H] as const);
      const p2 = Object.freeze([Z0 + tx * H * 0.99, Z1 + ty * H * 0.99] as const);
      const p3 = Object.freeze([Z0 - tx * H * 0.99, Z1 - ty * H * 0.99] as const);
      const p4 = Object.freeze([Z0 - tx * H, Z1 - ty * H] as const);
      endCapPts.push(p1, p2, p3, p4);
      foldVertex(p1); foldVertex(p2); foldVertex(p3); foldVertex(p4);
    }

    const totalLen = z.length + endCapPts.length + B.length + Q.length;
    if (totalLen < 3) {
      reset();
      return fallbackPlan(input);
    }

    const outlineDistance = Math.hypot(outMaxX - outMinX, outMaxY - outMinY);
    if ((totalLen < 12 && strokeDistance < 120) || outlineDistance < Math.max(6, strokeDistance * 0.35)) {
      reset();
      return fallbackPlan(input);
    }

    // Assemble outline array by copying pre-frozen vertex refs (cheap pointer copy, 0 per-vertex Object.freeze)
    const outline = new Array<readonly number[]>(totalLen);
    let cursor = 0;
    for (let i = 0; i < z.length; i += 1) outline[cursor++] = z[i]!;
    for (let i = 0; i < endCapPts.length; i += 1) outline[cursor++] = endCapPts[i]!;
    for (let i = B.length - 1; i >= 0; i -= 1) outline[cursor++] = B[i]!;
    for (let i = 0; i < Q.length; i += 1) outline[cursor++] = Q[i]!;

    // Assemble pathData in O(tail) when checkpointed, or single-pass when fresh!
    let pathData: string;
    if (cpPathLz >= 2 && cpPathLb >= 2 && z.length >= cpPathLz && B.length >= cpPathLb) {
      let mid = "";
      let prev = z[cpPathLz - 1]!;
      for (let i = cpPathLz; i < z.length; i += 1) {
        const cur = z[i]!;
        mid += " " + pfSegQ(prev, cur);
        prev = cur;
      }
      for (let i = 0; i < endCapPts.length; i += 1) {
        const cur = endCapPts[i]!;
        mid += " " + pfSegQ(prev, cur);
        prev = cur;
      }
      for (let i = B.length - 1; i >= cpPathLb - 1; i -= 1) {
        const cur = B[i]!;
        mid += " " + pfSegQ(prev, cur);
        prev = cur;
      }
      let closing = "";
      let cPrev = B[0]!;
      for (let i = 0; i < Q.length; i += 1) {
        const cur = Q[i]!;
        closing += " " + pfSegQ(cPrev, cur);
        cPrev = cur;
      }
      closing += " " + pfSegQ(cPrev, z[0]!) + " Z";
      pathData = cpPathPrefix + mid + cpRevBSuffix + closing;
    } else {
      pathData = studioPerfectFreehandOutlineToPathData(outline);
    }

    return Object.freeze({
      kind: "outline" as const,
      contract,
      outline: Object.freeze(outline),
      pathData,
      metrics: Object.freeze({
        pointCount,
        strokeDistance,
        sparseSpacing,
        outlinePointCount: totalLen,
        outlineDistance,
      }),
    });
  };

  return { reset, plan };
}

const INCREMENTAL_OUTLINE_PLANNER_LIMIT = 8;

/**
 * 획 키(요소 id)로 증분 아웃라인 플래너를 보관하는 LRU 캐시 실행기를 만든다.
 * 크로키 캡슐과 perfect-freehand 엔진 모두 증분 플래너를 재사용하며, 지원되지 않는 필압 입력은 내부에서 배치로 위임한다.
 */
export function createIncrementalOutlineRenderCache(
  createPlanner: () => StudioIncrementalPerfectFreehandRenderPlanner,
): (strokeKey: string, input: StudioPerfectFreehandRenderPlanInput) => StudioPerfectFreehandRenderPlan {
  const cache = new Map<string, StudioIncrementalPerfectFreehandRenderPlanner>();
  return (strokeKey, input) => {
    let planner = cache.get(strokeKey);
    if (planner) {
      cache.delete(strokeKey);
    } else {
      planner = createPlanner();
    }
    cache.set(strokeKey, planner);
    while (cache.size > INCREMENTAL_OUTLINE_PLANNER_LIMIT) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    return planner.plan(input);
  };
}
