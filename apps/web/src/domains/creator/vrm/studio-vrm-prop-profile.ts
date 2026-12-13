import { anchor, HAIR_CLIP_ANCHORS } from "./studio-vrm-prop-anchors";
import type { PropFitProfile, PropFitReference, PropGripKind, PropGripProfile } from "./studio-vrm-props";

export function propGrip(kind: PropGripKind, radius: number, fingerCurlDeg: number, thumbOppositionDeg: number): PropGripProfile {
  return { kind, radius, fingerCurlDeg, thumbOppositionDeg };
}

export function propFit(reference: PropFitReference, designReference: number, minScale = 0.65, maxScale = 1.65): PropFitProfile {
  return { reference, designReference, minScale, maxScale };
}

export const HAIR_CLIP_PROFILE = {
  anchors: Object.values(HAIR_CLIP_ANCHORS).map(id => anchor(id, "surface", [0, 0, 0])),
  fit: propFit("head", 0.20, 0.7, 1.4),
};

export const defaultPropRigScale = (id: string) => id === "glasses" ? 0.9 : 1;
