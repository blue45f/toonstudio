import type { PropFitProfile, PropFitReference, PropGripKind, PropGripProfile } from "./studio-vrm-props";

export function propGrip(kind: PropGripKind, radius: number, fingerCurlDeg: number, thumbOppositionDeg: number): PropGripProfile {
  return { kind, radius, fingerCurlDeg, thumbOppositionDeg };
}

export function propFit(reference: PropFitReference, designReference: number, minScale = 0.65, maxScale = 1.65): PropFitProfile {
  return { reference, designReference, minScale, maxScale };
}
