import {
  isStudioStrokePaintModel,
  type StudioStrokePaintModel,
} from "../brush/studio-stroke-paint-model";

import type { StudioCausalInkDab } from "./causal-ink";
import type { StudioCausalInkNib } from "./marker-nib-profile";

/** Small structural surface shared by Konva.Context and native CanvasRenderingContext2D. */
export interface StudioCausalInkFillContext {
  fillStyle: string | CanvasGradient | CanvasPattern;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo?(x: number, y: number): void;
  closePath?(): void;
  arc(x: number, y: number, radius: number, startAngle: number, endAngle: number): void;
  /**
   * Chisel-nib footprint. Both Konva's Context and CanvasRenderingContext2D implement it; it is
   * optional here only so structural test doubles built for the round engine keep type-checking.
   * A nib is never requested for a brush without one, and a context that cannot stamp a wedge
   * falls back to the round dab it would have drawn anyway.
   */
  ellipse?(
    x: number,
    y: number,
    radiusX: number,
    radiusY: number,
    rotation: number,
    startAngle: number,
    endAngle: number,
  ): void;
  fill(): void;
}

/**
 * Emits the exact outer common-tangent quad bridging two consecutive rotated ellipses that share
 * one fixed nib angle and aspect ratio. Working in the isotropic nib frame turns both ellipses
 * into circles so the tangents are exact; positive winding matches `context.ellipse(..., 0, 2π)`
 * so Canvas2D nonzero fill unions smoothly without cancelling overlapping regions on U-turns.
 */
function traceEllipseTangentQuad(
  context: StudioCausalInkFillContext,
  a: StudioCausalInkDab,
  b: StudioCausalInkDab,
  aspect: number,
  cosAngle: number,
  sinAngle: number,
): void {
  const r0 = a.radius;
  const r1 = b.radius;
  if (!(r0 > 0 && r1 > 0) || !Number.isFinite(r0) || !Number.isFinite(r1)) return;
  const invAspect = 1 / aspect;
  const u0 = a.x * cosAngle + a.y * sinAngle;
  const v0 = (-a.x * sinAngle + a.y * cosAngle) * invAspect;
  const u1 = b.x * cosAngle + b.y * sinAngle;
  const v1 = (-b.x * sinAngle + b.y * cosAngle) * invAspect;
  const du = u1 - u0;
  const dv = v1 - v0;
  const dist = Math.hypot(du, dv);
  if (dist <= Math.abs(r0 - r1) + 1e-6) return;

  const ex = du / dist;
  const ey = dv / dist;
  const nx = -ey;
  const ny = ex;
  const cosTangent = (r0 - r1) / dist;
  const sinTangent = Math.sqrt(Math.max(0, 1 - cosTangent * cosTangent));
  const m1x = cosTangent * ex - sinTangent * nx;
  const m1y = cosTangent * ey - sinTangent * ny;
  const m2x = cosTangent * ex + sinTangent * nx;
  const m2y = cosTangent * ey + sinTangent * ny;

  const toCanvasX = (u: number, v: number): number => u * cosAngle - v * aspect * sinAngle;
  const toCanvasY = (u: number, v: number): number => u * sinAngle + v * aspect * cosAngle;

  const q0m1u = u0 + r0 * m1x;
  const q0m1v = v0 + r0 * m1y;
  const q1m1u = u1 + r1 * m1x;
  const q1m1v = v1 + r1 * m1y;
  const q1m2u = u1 + r1 * m2x;
  const q1m2v = v1 + r1 * m2y;
  const q0m2u = u0 + r0 * m2x;
  const q0m2v = v0 + r0 * m2y;

  context.moveTo(toCanvasX(q0m1u, q0m1v), toCanvasY(q0m1u, q0m1v));
  context.lineTo!(toCanvasX(q1m1u, q1m1v), toCanvasY(q1m1u, q1m1v));
  context.lineTo!(toCanvasX(q1m2u, q1m2v), toCanvasY(q1m2u, q1m2v));
  context.lineTo!(toCanvasX(q0m2u, q0m2v), toCanvasY(q0m2u, q0m2v));
  context.closePath!();
}

/**
 * Paints an already planned causal round-dab sequence without changing its geometry.
 *
 * Legacy round strokes intentionally issue one fill per dab, preserving historical source-over
 * alpha. `layered-flow-v1` (currently authored with flow=1) builds one compound circle union and
 * fills it once. Chisel/bullet marker nibs always emit one compound union of rotated ellipses
 * plus exact outer tangent quads so markers stay seamless even when `paintModel` is absent
 * (e.g. symmetry strokes or opaque legacy markers).
 */
export function fillStudioCausalInkDabs(
  context: StudioCausalInkFillContext,
  dabs: readonly StudioCausalInkDab[],
  color: string,
  paintModel?: StudioStrokePaintModel,
  nib?: StudioCausalInkNib,
): void {
  if (dabs.length === 0) return;
  context.fillStyle = color;
  const stampNib =
    nib
    && typeof context.ellipse === "function"
    && Number.isFinite(nib.aspect)
    && nib.aspect > 0
    && Number.isFinite(nib.angleRad)
      ? nib
      : null;

  if (stampNib) {
    const cosAngle = Math.cos(stampNib.angleRad);
    const sinAngle = Math.sin(stampNib.angleRad);
    const canBridgeQuads =
      typeof context.lineTo === "function" && typeof context.closePath === "function";
    context.beginPath();
    for (let index = 0; index < dabs.length; index += 1) {
      const dab = dabs[index]!;
      // Start at the exact parametric 0-angle point of the rotated ellipse to avoid chord spikes.
      context.moveTo(dab.x + dab.radius * cosAngle, dab.y + dab.radius * sinAngle);
      context.ellipse!(
        dab.x,
        dab.y,
        dab.radius,
        dab.radius * stampNib.aspect,
        stampNib.angleRad,
        0,
        Math.PI * 2,
      );
      if (canBridgeQuads && index > 0) {
        traceEllipseTangentQuad(
          context,
          dabs[index - 1]!,
          dab,
          stampNib.aspect,
          cosAngle,
          sinAngle,
        );
      }
    }
    context.fill();
    return;
  }

  if (isStudioStrokePaintModel(paintModel)) {
    context.beginPath();
    for (const dab of dabs) {
      // moveTo begins a separate subpath, avoiding accidental straight connectors between arcs.
      context.moveTo(dab.x + dab.radius, dab.y);
      context.arc(dab.x, dab.y, dab.radius, 0, Math.PI * 2);
    }
    context.fill();
    return;
  }

  for (const dab of dabs) {
    context.beginPath();
    context.arc(dab.x, dab.y, dab.radius, 0, Math.PI * 2);
    context.fill();
  }
}
