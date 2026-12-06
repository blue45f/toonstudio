import { hexToHsl, hslToHex } from "../studio-color-harmony-engine";

import { STUDIO_BRUSH_SIZE_RANGE } from "./studio-brush-size-range";

/** 한 번의 붓 흔들기가 크기·기울기·색을 움직이는 폭. 0이면 그 값은 그대로다. */
export interface StudioBrushMutationRanges {
  readonly sizeRatio: number;
  readonly rotationDeg: number;
  readonly hueDeg: number;
}

export const DEFAULT_STUDIO_BRUSH_MUTATION_RANGES: StudioBrushMutationRanges = {
  sizeRatio: 0.25,
  rotationDeg: 20,
  hueDeg: 12,
};

const SIZE_RATIO_MAX = 0.5;
const ROTATION_MAX = 90;
const HUE_MAX = 40;
const TIP_ANGLE_MIN = -180;
const TIP_ANGLE_MAX = 180;
const STORAGE_KEY = "toonstudio:brush-mutation-ranges:v1";
const HEX_COLOR = /^#[0-9a-f]{6}$/iu;

export interface StudioBrushMutationInput {
  readonly strokeWidth: number;
  readonly tipAngle: number;
  readonly color: string;
  readonly ranges?: StudioBrushMutationRanges;
  readonly random?: () => number;
}

export interface StudioBrushMutation {
  readonly strokeWidth: number;
  readonly tipAngle: number;
  readonly color: string;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function normalizeStudioBrushMutationRanges(
  ranges: Partial<StudioBrushMutationRanges> | null | undefined,
): StudioBrushMutationRanges {
  return {
    sizeRatio: clamp(finiteOr(ranges?.sizeRatio, DEFAULT_STUDIO_BRUSH_MUTATION_RANGES.sizeRatio), 0, SIZE_RATIO_MAX),
    rotationDeg: clamp(finiteOr(ranges?.rotationDeg, DEFAULT_STUDIO_BRUSH_MUTATION_RANGES.rotationDeg), 0, ROTATION_MAX),
    hueDeg: clamp(finiteOr(ranges?.hueDeg, DEFAULT_STUDIO_BRUSH_MUTATION_RANGES.hueDeg), 0, HUE_MAX),
  };
}

function signedUnit(random: () => number): number {
  const sample = random();
  if (!Number.isFinite(sample)) return 0;
  return clamp(sample, 0, 1) * 2 - 1;
}

function placeTipAngle(degrees: number): number {
  const rounded = Math.round(degrees);
  if (rounded >= TIP_ANGLE_MIN && rounded <= TIP_ANGLE_MAX) return rounded;
  const span = TIP_ANGLE_MAX - TIP_ANGLE_MIN;
  return ((rounded - TIP_ANGLE_MIN) % span + span) % span + TIP_ANGLE_MIN;
}

function shiftHue(color: string, delta: number): string {
  if (!HEX_COLOR.test(color.trim()) || delta === 0) return color;
  const hsl = hexToHsl(color);
  return hslToHex((hsl.h + delta + 360) % 360, hsl.s, hsl.l);
}

/** 지금 붓 값을 폭 안에서 한 번 움직인다. 폭이 0인 항목은 바꾸지 않는다. */
export function planStudioBrushMutation(input: StudioBrushMutationInput): StudioBrushMutation {
  const ranges = normalizeStudioBrushMutationRanges(input.ranges ?? DEFAULT_STUDIO_BRUSH_MUTATION_RANGES);
  const random = input.random ?? Math.random;
  const width = finiteOr(input.strokeWidth, STUDIO_BRUSH_SIZE_RANGE.min);
  const widthRoll = ranges.sizeRatio === 0 ? 0 : signedUnit(random);
  const angleRoll = ranges.rotationDeg === 0 ? 0 : signedUnit(random);
  const hueRoll = ranges.hueDeg === 0 ? 0 : signedUnit(random);
  return {
    strokeWidth: clamp(
      Math.round(width * (1 + widthRoll * ranges.sizeRatio)),
      STUDIO_BRUSH_SIZE_RANGE.min,
      STUDIO_BRUSH_SIZE_RANGE.max,
    ),
    tipAngle: placeTipAngle(finiteOr(input.tipAngle, 0) + angleRoll * ranges.rotationDeg),
    color: shiftHue(input.color, hueRoll * ranges.hueDeg),
  };
}

let ranges = DEFAULT_STUDIO_BRUSH_MUTATION_RANGES;
let hydrated = false;
const listeners = new Set<() => void>();

function hydrateStudioBrushMutationRanges(): void {
  if (hydrated || typeof localStorage === "undefined") return;
  hydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return;
    ranges = normalizeStudioBrushMutationRanges(parsed as Partial<StudioBrushMutationRanges>);
  } catch {
    ranges = DEFAULT_STUDIO_BRUSH_MUTATION_RANGES;
  }
}

export function readStudioBrushMutationRanges(): StudioBrushMutationRanges {
  hydrateStudioBrushMutationRanges();
  return ranges;
}

export function subscribeStudioBrushMutationRanges(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setStudioBrushMutationRanges(next: Partial<StudioBrushMutationRanges>): StudioBrushMutationRanges {
  hydrateStudioBrushMutationRanges();
  const normalized = normalizeStudioBrushMutationRanges({ ...ranges, ...next });
  ranges = normalized;
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // 설정 저장이 막혀도 현재 브러시에 적용한다.
  }
  for (const listener of listeners) listener();
  return normalized;
}

export function resetStudioBrushMutationRangesForTests(): void {
  hydrated = true;
  ranges = DEFAULT_STUDIO_BRUSH_MUTATION_RANGES;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 메모리의 초기값은 유지한다.
  }
  for (const listener of listeners) listener();
}
