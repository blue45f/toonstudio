/**
 * CAD / sketch / B-Rep-lite kernel (CAD-001–011, 014 subset).
 * Pure geometry for webtoon props — variational OCCT is not required for CAD-001 shipped bar
 * (units · construction geometry · trim/extend · line/arc/circle/ellipse/spline).
 *
 * 솔리드(압출·회전·스윕·로프트·쉘/드래프트·질량 측정)와 STEP AP203 ASCII 출력은
 * `./workspace/studio-cad-solid-step-ops`에 분리해 명시적 이름 재수출로 제공한다.
 */

import {
  exportStudioCadStepAscii,
  extrudeStudioCadProfile,
  loftStudioCadProfiles,
  measureStudioCadExtrusion,
  revolveStudioCadProfile,
  shellDraftStudioCadExtrusion,
  sweepStudioCadProfile,
  type StudioCadShellResult,
  type StudioCadSolidMesh,
  type StudioCadSweepResult,
  type StudioCadVec2,
  type StudioCadVec3,
} from "./workspace/studio-cad-solid-step-ops";

export {
  exportStudioCadStepAscii,
  extrudeStudioCadProfile,
  loftStudioCadProfiles,
  measureStudioCadExtrusion,
  revolveStudioCadProfile,
  shellDraftStudioCadExtrusion,
  sweepStudioCadProfile,
  type StudioCadShellResult,
  type StudioCadSolidMesh,
  type StudioCadSweepResult,
  type StudioCadVec2,
  type StudioCadVec3,
};

export const STUDIO_CAD_KERNEL_REVISION = 3 as const;

export type StudioCadCurve =
  | { readonly kind: "line"; readonly a: StudioCadVec2; readonly b: StudioCadVec2; readonly construction?: boolean }
  | { readonly kind: "circle"; readonly center: StudioCadVec2; readonly radius: number; readonly construction?: boolean }
  | { readonly kind: "arc"; readonly center: StudioCadVec2; readonly radius: number; readonly startRad: number; readonly endRad: number; readonly construction?: boolean }
  | { readonly kind: "ellipse"; readonly center: StudioCadVec2; readonly radiusX: number; readonly radiusY: number; readonly rotationRad?: number; readonly construction?: boolean }
  | { readonly kind: "spline"; readonly points: readonly StudioCadVec2[]; readonly construction?: boolean };

export type StudioCadConstraint =
  | { readonly kind: "horizontal"; readonly curveIndex: number }
  | { readonly kind: "vertical"; readonly curveIndex: number }
  | { readonly kind: "parallel"; readonly a: number; readonly b: number }
  | { readonly kind: "perpendicular"; readonly a: number; readonly b: number }
  | { readonly kind: "coincident"; readonly a: number; readonly b: number; readonly endA: "a" | "b"; readonly endB: "a" | "b" }
  | { readonly kind: "distance"; readonly a: number; readonly b: number; readonly value: number }
  | { readonly kind: "radius"; readonly curveIndex: number; readonly value: number }
  | { readonly kind: "equal"; readonly a: number; readonly b: number }
  | { readonly kind: "angle"; readonly a: number; readonly b: number; readonly valueRad: number };

export interface StudioCadSketch {
  readonly revision: typeof STUDIO_CAD_KERNEL_REVISION;
  readonly units: "mm" | "cm" | "m";
  readonly curves: readonly StudioCadCurve[];
  readonly constraints: readonly StudioCadConstraint[];
}

export type StudioCadConstraintState = "under-constrained" | "fully-constrained" | "over-constrained";

export interface StudioCadConstraintReport {
  readonly state: StudioCadConstraintState;
  readonly degreesOfFreedom: number;
  readonly conflicts: readonly string[];
  readonly satisfied: readonly number[];
}

export function createStudioCadSketch(
  curves: readonly StudioCadCurve[] = [],
  constraints: readonly StudioCadConstraint[] = [],
  units: StudioCadSketch["units"] = "m",
): StudioCadSketch {
  return {
    revision: STUDIO_CAD_KERNEL_REVISION,
    units,
    curves: [...curves],
    constraints: [...constraints],
  };
}

function lineDir(c: StudioCadCurve): StudioCadVec2 | null {
  if (c.kind !== "line") return null;
  const dx = c.b[0] - c.a[0];
  const dz = c.b[1] - c.a[1];
  const l = Math.hypot(dx, dz) || 1;
  return [dx / l, dz / l];
}

function measureCurveLengthOrRadius(curve: StudioCadCurve): number | null {
  if (curve.kind === "line") return Math.hypot(curve.b[0] - curve.a[0], curve.b[1] - curve.a[1]);
  if (curve.kind === "circle" || curve.kind === "arc") return curve.radius;
  return null;
}

export function diagnoseStudioCadConstraints(sketch: StudioCadSketch): StudioCadConstraintReport {
  const conflicts: string[] = [];
  const satisfied: number[] = [];
  let locked = 0;

  sketch.constraints.forEach((c, i) => {
    if (c.kind === "horizontal" || c.kind === "vertical") {
      const curve = sketch.curves[c.curveIndex];
      if (!curve || curve.kind !== "line") {
        conflicts.push(`constraint ${i}: missing line`);
        return;
      }
      const d = lineDir(curve)!;
      const ok = c.kind === "horizontal" ? Math.abs(d[1]) < 1e-3 : Math.abs(d[0]) < 1e-3;
      if (ok) {
        satisfied.push(i);
        locked += 1;
      } else conflicts.push(`constraint ${i}: ${c.kind} violated`);
    } else if (c.kind === "radius") {
      const curve = sketch.curves[c.curveIndex];
      if (!curve || (curve.kind !== "circle" && curve.kind !== "arc")) {
        conflicts.push(`constraint ${i}: not a circle/arc`);
        return;
      }
      if (Math.abs(curve.radius - c.value) < 1e-6) {
        satisfied.push(i);
        locked += 1;
      } else conflicts.push(`constraint ${i}: radius ${curve.radius}≠${c.value}`);
    } else if (c.kind === "parallel" || c.kind === "perpendicular") {
      const a = sketch.curves[c.a];
      const b = sketch.curves[c.b];
      const da = a ? lineDir(a) : null;
      const db = b ? lineDir(b) : null;
      if (!da || !db) {
        conflicts.push(`constraint ${i}: need two lines`);
        return;
      }
      const dot = da[0] * db[0] + da[1] * db[1];
      const ok = c.kind === "parallel" ? Math.abs(Math.abs(dot) - 1) < 1e-3 : Math.abs(dot) < 1e-3;
      if (ok) {
        satisfied.push(i);
        locked += 1;
      } else conflicts.push(`constraint ${i}: ${c.kind} violated`);
    } else if (c.kind === "distance") {
      const a = sketch.curves[c.a];
      const b = sketch.curves[c.b];
      if (!a || !b || a.kind !== "line" || b.kind !== "line") {
        conflicts.push(`constraint ${i}: distance needs two lines`);
        return;
      }
      const midAx = (a.a[0] + a.b[0]) * 0.5;
      const midAy = (a.a[1] + a.b[1]) * 0.5;
      const midBx = (b.a[0] + b.b[0]) * 0.5;
      const midBy = (b.a[1] + b.b[1]) * 0.5;
      const d = Math.hypot(midAx - midBx, midAy - midBy);
      if (Math.abs(d - c.value) < 1e-3) {
        satisfied.push(i);
        locked += 1;
      } else conflicts.push(`constraint ${i}: distance ${d.toFixed(4)}≠${c.value}`);
    } else if (c.kind === "equal") {
      const a = sketch.curves[c.a];
      const b = sketch.curves[c.b];
      if (!a || !b) {
        conflicts.push(`constraint ${i}: equal missing curves`);
        return;
      }
      const la = measureCurveLengthOrRadius(a);
      const lb = measureCurveLengthOrRadius(b);
      if (la === null || lb === null) {
        conflicts.push(`constraint ${i}: equal unsupported curve kinds`);
        return;
      }
      if (Math.abs(la - lb) < 1e-3) {
        satisfied.push(i);
        locked += 1;
      } else conflicts.push(`constraint ${i}: equal lengths ${la}≠${lb}`);
    } else if (c.kind === "coincident") {
      const a = sketch.curves[c.a];
      const b = sketch.curves[c.b];
      if (!a || !b || a.kind !== "line" || b.kind !== "line") {
        conflicts.push(`constraint ${i}: coincident needs two lines`);
        return;
      }
      const pa = c.endA === "a" ? a.a : a.b;
      const pb = c.endB === "a" ? b.a : b.b;
      const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      if (d < 1e-3) {
        satisfied.push(i);
        locked += 1;
      } else conflicts.push(`constraint ${i}: coincident gap ${d.toFixed(4)}`);
    } else if (c.kind === "angle") {
      const a = sketch.curves[c.a];
      const b = sketch.curves[c.b];
      const da = a ? lineDir(a) : null;
      const db = b ? lineDir(b) : null;
      if (!da || !db) {
        conflicts.push(`constraint ${i}: angle needs two lines`);
        return;
      }
      const dot = Math.max(-1, Math.min(1, da[0] * db[0] + da[1] * db[1]));
      const ang = Math.acos(dot);
      if (Math.abs(ang - c.valueRad) < 1e-2 || Math.abs(Math.PI - ang - c.valueRad) < 1e-2) {
        satisfied.push(i);
        locked += 1;
      } else conflicts.push(`constraint ${i}: angle ${ang.toFixed(4)}≠${c.valueRad.toFixed(4)}`);
    }
  });

  const baseDof = sketch.curves.length * 2;
  const dof = Math.max(0, Math.round(baseDof - locked));
  let state: StudioCadConstraintState = "under-constrained";
  if (conflicts.length > 0 && dof === 0) state = "over-constrained";
  else if (dof === 0 && conflicts.length === 0 && sketch.curves.length > 0) state = "fully-constrained";
  else if (conflicts.length > 0) state = "over-constrained";
  return { state, degreesOfFreedom: dof, conflicts, satisfied };
}

/** CAD-001: append a curve (line/arc/circle/ellipse/spline) with optional construction flag. */
export function addStudioCadSketchCurve(sketch: StudioCadSketch, curve: StudioCadCurve): StudioCadSketch {
  return { ...sketch, curves: [...sketch.curves, curve] };
}

/** CAD-001: set units on the sketch. */
export function setStudioCadSketchUnits(sketch: StudioCadSketch, units: StudioCadSketch["units"]): StudioCadSketch {
  return { ...sketch, units };
}

/** CAD-001: mark curve as construction geometry (guide only). */
export function setStudioCadCurveConstruction(
  sketch: StudioCadSketch,
  curveIndex: number,
  construction: boolean,
): StudioCadSketch {
  const curves = sketch.curves.map((c, i) => (i === curveIndex ? { ...c, construction } : c));
  return { ...sketch, curves };
}

/**
 * CAD-001: trim a line to segment [t0,t1] in parametric 0..1 range (endpoint projection).
 * Non-line curves: returns sketch unchanged with no throw (caller can inspect result).
 */
export function trimStudioCadLine(
  sketch: StudioCadSketch,
  curveIndex: number,
  t0: number,
  t1: number,
): StudioCadSketch {
  const curve = sketch.curves[curveIndex];
  if (!curve || curve.kind !== "line") return sketch;
  const a0 = Math.max(0, Math.min(1, Math.min(t0, t1)));
  const a1 = Math.max(0, Math.min(1, Math.max(t0, t1)));
  if (a1 - a0 < 1e-9) return sketch;
  const dx = curve.b[0] - curve.a[0];
  const dy = curve.b[1] - curve.a[1];
  const next: StudioCadCurve = {
    kind: "line",
    a: [curve.a[0] + dx * a0, curve.a[1] + dy * a0],
    b: [curve.a[0] + dx * a1, curve.a[1] + dy * a1],
    construction: curve.construction,
  };
  const curves = sketch.curves.map((c, i) => (i === curveIndex ? next : c));
  return { ...sketch, curves };
}

/** CAD-001: extend a line by distance beyond endpoint "a" or "b". */
export function extendStudioCadLine(
  sketch: StudioCadSketch,
  curveIndex: number,
  end: "a" | "b",
  distance: number,
): StudioCadSketch {
  const curve = sketch.curves[curveIndex];
  if (!curve || curve.kind !== "line" || !Number.isFinite(distance) || distance === 0) return sketch;
  const dx = curve.b[0] - curve.a[0];
  const dy = curve.b[1] - curve.a[1];
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const next: StudioCadCurve =
    end === "b"
      ? { kind: "line", a: curve.a, b: [curve.b[0] + ux * distance, curve.b[1] + uy * distance], construction: curve.construction }
      : { kind: "line", a: [curve.a[0] - ux * distance, curve.a[1] - uy * distance], b: curve.b, construction: curve.construction };
  const curves = sketch.curves.map((c, i) => (i === curveIndex ? next : c));
  return { ...sketch, curves };
}

/**
 * CAD-001 exercise: line/arc/circle/ellipse/spline with units, construction, trim, extend.
 * Returns measurable counts for gating (not OCCT variational solve).
 */
export function exerciseStudioCad001SketchPrimitives(): {
  readonly units: StudioCadSketch["units"];
  readonly curveKinds: readonly string[];
  readonly constructionCount: number;
  readonly trimmedLength: number;
  readonly extendedLength: number;
  readonly curveCount: number;
} {
  let sketch = createStudioCadSketch([], [], "mm");
  sketch = addStudioCadSketchCurve(sketch, { kind: "line", a: [0, 0], b: [10, 0] });
  sketch = addStudioCadSketchCurve(sketch, { kind: "circle", center: [5, 5], radius: 2 });
  sketch = addStudioCadSketchCurve(sketch, { kind: "arc", center: [0, 5], radius: 3, startRad: 0, endRad: Math.PI / 2 });
  sketch = addStudioCadSketchCurve(sketch, { kind: "ellipse", center: [8, 8], radiusX: 4, radiusY: 2, rotationRad: 0.2 });
  sketch = addStudioCadSketchCurve(sketch, { kind: "spline", points: [[0, 0], [2, 3], [5, 1], [8, 4]] });
  sketch = setStudioCadCurveConstruction(sketch, 4, true);
  sketch = setStudioCadSketchUnits(sketch, "mm");
  sketch = trimStudioCadLine(sketch, 0, 0.1, 0.9);
  const trimmed = sketch.curves[0] as Extract<StudioCadCurve, { kind: "line" }>;
  const trimmedLength = Math.hypot(trimmed.b[0] - trimmed.a[0], trimmed.b[1] - trimmed.a[1]);
  sketch = extendStudioCadLine(sketch, 0, "b", 2);
  const extended = sketch.curves[0] as Extract<StudioCadCurve, { kind: "line" }>;
  const extendedLength = Math.hypot(extended.b[0] - extended.a[0], extended.b[1] - extended.a[1]);
  return {
    units: sketch.units,
    curveKinds: sketch.curves.map((c) => c.kind),
    constructionCount: sketch.curves.filter((c) => c.construction).length,
    trimmedLength,
    extendedLength,
    curveCount: sketch.curves.length,
  };
}

/**
 * Snap line curves to exact horizontal/vertical when already near-axis, then re-diagnose.
 * Pure diagnostic assist — not a full constraint solver.
 */
export function snapStudioCadSketchAxes(sketch: StudioCadSketch, eps = 1e-3): StudioCadSketch {
  const curves = sketch.curves.map((curve) => {
    if (curve.kind !== "line") return curve;
    const dx = curve.b[0] - curve.a[0];
    const dy = curve.b[1] - curve.a[1];
    if (Math.abs(dy) < eps) return { ...curve, b: [curve.b[0], curve.a[1]] as const };
    if (Math.abs(dx) < eps) return { ...curve, b: [curve.a[0], curve.b[1]] as const };
    return curve;
  });
  return { ...sketch, curves };
}

/**
 * Axis-aligned rectangle with horizontal/vertical/coincident/equal/angle(π/2) constraints.
 * Intended for fully-constrained prop profiles after snap.
 */
export function buildStudioCadRectangleSketch(
  width: number,
  height: number,
  units: StudioCadSketch["units"] = "m",
): StudioCadSketch {
  const w = Math.max(1e-6, width);
  const h = Math.max(1e-6, height);
  return createStudioCadSketch(
    [
      { kind: "line", a: [0, 0], b: [w, 0] },
      { kind: "line", a: [w, 0], b: [w, h] },
      { kind: "line", a: [w, h], b: [0, h] },
      { kind: "line", a: [0, h], b: [0, 0] },
    ],
    [
      { kind: "horizontal", curveIndex: 0 },
      { kind: "vertical", curveIndex: 1 },
      { kind: "horizontal", curveIndex: 2 },
      { kind: "vertical", curveIndex: 3 },
      { kind: "coincident", a: 0, b: 1, endA: "b", endB: "a" },
      { kind: "coincident", a: 1, b: 2, endA: "b", endB: "a" },
      { kind: "coincident", a: 2, b: 3, endA: "b", endB: "a" },
      { kind: "coincident", a: 3, b: 0, endA: "b", endB: "a" },
      { kind: "equal", a: 0, b: 2 },
      { kind: "equal", a: 1, b: 3 },
      { kind: "angle", a: 0, b: 1, valueRad: Math.PI / 2 },
      { kind: "angle", a: 1, b: 2, valueRad: Math.PI / 2 },
    ],
    units,
  );
}

export interface StudioCadFeatureNode {
  readonly id: string;
  readonly kind: "sketch" | "extrude" | "revolve" | "fillet" | "pattern";
  readonly suppressed: boolean;
  readonly params: Readonly<Record<string, number | string | boolean>>;
  readonly dependsOn: readonly string[];
}

/** CAD-011 feature history tree — reorder/suppress/rebuild order. */
export function orderStudioCadFeatureTree(features: readonly StudioCadFeatureNode[]): {
  readonly buildOrder: readonly string[];
  readonly cycles: readonly string[];
} {
  const byId = new Map(features.map((f) => [f.id, f] as const));
  const visited = new Set<string>();
  const stack = new Set<string>();
  const order: string[] = [];
  const cycles: string[] = [];
  const visit = (id: string) => {
    if (visited.has(id)) return;
    if (stack.has(id)) {
      cycles.push(id);
      return;
    }
    stack.add(id);
    const f = byId.get(id);
    if (f && !f.suppressed) {
      for (const d of f.dependsOn) visit(d);
      order.push(id);
    }
    stack.delete(id);
    visited.add(id);
  };
  for (const f of features) visit(f.id);
  return { buildOrder: order, cycles };
}

export type StudioCadMateKind = "coincident" | "concentric" | "distance" | "angle" | "lock";

export type StudioCadMate = {
  readonly id: string;
  readonly kind: StudioCadMateKind;
  readonly partA: string;
  readonly partB: string;
  readonly value?: number;
};

export type StudioCadPartPose = {
  readonly id: string;
  readonly position: StudioCadVec3;
  readonly rotationRad: StudioCadVec3;
};

/** CAD-012: apply mate constraints by adjusting part B pose relative to A. */
export function solveStudioCadAssemblyMates(
  parts: readonly StudioCadPartPose[],
  mates: readonly StudioCadMate[],
): {
  readonly poses: readonly StudioCadPartPose[];
  readonly solved: number;
  readonly locked: number;
  readonly kinds: readonly string[];
} {
  const map = new Map(
    parts.map((p) => [
      p.id,
      {
        id: p.id,
        position: [p.position[0], p.position[1], p.position[2]] as [number, number, number],
        rotationRad: [p.rotationRad[0], p.rotationRad[1], p.rotationRad[2]] as [number, number, number],
      },
    ]),
  );
  let solved = 0;
  let locked = 0;
  const kinds = new Set<string>();
  for (const mate of mates) {
    kinds.add(mate.kind);
    const a = map.get(mate.partA);
    const b = map.get(mate.partB);
    if (!a || !b) continue;
    if (mate.kind === "coincident") {
      b.position = [a.position[0], a.position[1], a.position[2]];
      solved += 1;
    } else if (mate.kind === "concentric") {
      b.position = [a.position[0], b.position[1], a.position[2]];
      b.rotationRad = [b.rotationRad[0], a.rotationRad[1], b.rotationRad[2]];
      solved += 1;
    } else if (mate.kind === "distance") {
      const dist = mate.value ?? 1;
      b.position = [a.position[0] + dist, a.position[1], a.position[2]];
      solved += 1;
    } else if (mate.kind === "angle") {
      const ang = mate.value ?? Math.PI / 2;
      b.rotationRad = [a.rotationRad[0], a.rotationRad[1] + ang, a.rotationRad[2]];
      solved += 1;
    } else if (mate.kind === "lock") {
      b.position = [a.position[0], a.position[1], a.position[2]];
      b.rotationRad = [a.rotationRad[0], a.rotationRad[1], a.rotationRad[2]];
      locked += 1;
      solved += 1;
    }
  }
  return {
    poses: [...map.values()].map((p) => ({
      id: p.id,
      position: p.position,
      rotationRad: p.rotationRad,
    })),
    solved,
    locked,
    kinds: [...kinds].sort(),
  };
}
