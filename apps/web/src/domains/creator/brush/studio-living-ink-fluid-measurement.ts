/** 살아 있는 잉크의 기준 계산에 소용돌이를 넣고 결과를 재는 함수. */

import { STUDIO_LIVING_INK_FLUID_DEFAULTS } from "../studio-living-ink-execution-protocol";
import { clampIndex, clampNumber, type StudioLivingInkFluidReferenceField } from "../studio-living-ink-fluid-reference";

/** Enstrophy ∑ω² — how much rotational energy the wash still carries. */
export function studioLivingInkReferenceEnstrophy(
  field: StudioLivingInkFluidReferenceField,
): number {
  const { coarseWidth: w, coarseHeight: h, velocity } = field;
  let total = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const leftY = velocity[(y * w + clampIndex(x - 1, w)) * 2 + 1] ?? 0;
      const rightY = velocity[(y * w + clampIndex(x + 1, w)) * 2 + 1] ?? 0;
      const lowerX = velocity[(clampIndex(y - 1, h) * w + x) * 2] ?? 0;
      const upperX = velocity[(clampIndex(y + 1, h) * w + x) * 2] ?? 0;
      const curl = 0.5 * ((rightY - leftY) - (upperX - lowerX));
      total += curl * curl;
    }
  }
  return total;
}

/** Angular momentum about the field centre — the visible "is it still spinning" quantity. */
export function studioLivingInkReferenceAngularMomentum(
  field: StudioLivingInkFluidReferenceField,
): number {
  const { coarseWidth: w, coarseHeight: h, velocity } = field;
  const centerX = (w - 1) / 2;
  const centerY = (h - 1) / 2;
  let total = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const rx = x - centerX;
      const ry = y - centerY;
      total += rx * (velocity[(y * w + x) * 2 + 1] ?? 0) - ry * (velocity[(y * w + x) * 2] ?? 0);
    }
  }
  return total;
}

/**
 * Injects an outward capillary impulse — the deliberately *divergent* field a dwell water mark
 * creates (the GLSL deposit shader's `radialVector` splat, and what a wet brush physically does
 * when it adds water to paper). Pressure projection removes divergence by construction, so this is
 * the initial condition a gate needs in order to notice that over-solving the Poisson equation
 * suppresses the capillary outflow and leaves the pigment piled in the middle of the dab.
 */
export function seedStudioLivingInkReferenceRadialImpulse(
  field: StudioLivingInkFluidReferenceField,
  strength: number,
): void {
  const { coarseWidth: w, coarseHeight: h, velocity } = field;
  const centerX = (w - 1) / 2;
  const centerY = (h - 1) / 2;
  const radius = Math.max(1.5, Math.min(w, h) * 0.12);
  const clamp = STUDIO_LIVING_INK_FLUID_DEFAULTS.velocityClamp;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      const distance = Math.max(1e-3, Math.hypot(dx, dy));
      const falloff = Math.exp(-(distance * distance) / (radius * radius));
      const index = (y * w + x) * 2;
      velocity[index] = clampNumber((dx / distance) * strength * falloff, -clamp, clamp);
      velocity[index + 1] = clampNumber((dy / distance) * strength * falloff, -clamp, clamp);
    }
  }
}

/**
 * Mean pigment density over an annulus about the field centre, in the same core/rim geometry the
 * browser probe uses for `isolatedBloomRimMinusCenterDarkness`.
 */
export function studioLivingInkReferenceAnnulusDensity(
  field: StudioLivingInkFluidReferenceField,
  minimumRadius: number,
  maximumRadius: number,
): number {
  const { width, height, pigment } = field;
  const centerX = width / 2;
  const centerY = height / 2;
  let total = 0;
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const distance = Math.hypot(x + 0.5 - centerX, y + 0.5 - centerY);
      if (distance < minimumRadius || distance >= maximumRadius) continue;
      const cell = (y * width + x) * 4;
      total += (pigment[cell] ?? 0) + (pigment[cell + 1] ?? 0) + (pigment[cell + 2] ?? 0);
      count += 1;
    }
  }
  return total / Math.max(1, count);
}

/** Injects a rigid-body vortex into the coarse velocity field (quality-gate initial condition). */
export function seedStudioLivingInkReferenceVortex(
  field: StudioLivingInkFluidReferenceField,
  strength: number,
): void {
  const { coarseWidth: w, coarseHeight: h, velocity } = field;
  const centerX = (w - 1) / 2;
  const centerY = (h - 1) / 2;
  const radius = Math.max(1, Math.min(w, h) * 0.35);
  const clamp = STUDIO_LIVING_INK_FLUID_DEFAULTS.velocityClamp;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const dx = x - centerX;
      const dy = y - centerY;
      const distance = Math.hypot(dx, dy);
      const falloff = Math.exp(-(distance * distance) / (2 * radius * radius));
      const index = (y * w + x) * 2;
      velocity[index] = clampNumber(-dy * strength * falloff, -clamp, clamp);
      velocity[index + 1] = clampNumber(dx * strength * falloff, -clamp, clamp);
    }
  }
}
