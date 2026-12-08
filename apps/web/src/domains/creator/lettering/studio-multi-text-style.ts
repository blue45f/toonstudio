import { normalizeHexColor } from "../studio-color-utils";

import type { BubbleEl, El, TextEl } from "../studio-element-model";

export const STUDIO_MULTI_TEXT_FONT_MIN = 12;
export const STUDIO_MULTI_TEXT_FONT_MAX = 96;

export type StudioTextStyleElement = TextEl | BubbleEl;

export interface StudioMultiTextStyleState {
  readonly targets: readonly StudioTextStyleElement[];
  readonly fontSize: number | null;
  readonly fontSizeMixed: boolean;
  readonly fill: string | null;
  readonly fillMixed: boolean;
  readonly lockedCount: number;
}

export interface StudioMultiTextTargetOptions {
  readonly isLocked?: (element: El) => boolean;
}

function isTextStyleElement(element: El): element is StudioTextStyleElement {
  return element.type === "text" || element.type === "bubble";
}

function fontSizeOf(element: StudioTextStyleElement): number {
  return element.type === "text" ? element.fontSize : element.fontSize ?? 24;
}

function fillOf(element: StudioTextStyleElement): string {
  const raw = element.type === "text" ? element.fill : element.textFill;
  return normalizeHexColor(raw) ?? raw.trim().toLowerCase();
}

export function clampStudioMultiTextFontSize(value: number): number {
  if (!Number.isFinite(value)) return STUDIO_MULTI_TEXT_FONT_MIN;
  return Math.max(STUDIO_MULTI_TEXT_FONT_MIN, Math.min(STUDIO_MULTI_TEXT_FONT_MAX, Math.round(value)));
}

export function resolveStudioMultiTextStyle(
  elements: readonly El[],
  selectedIds: readonly string[],
  options: StudioMultiTextTargetOptions = {},
): StudioMultiTextStyleState {
  const selected = new Set(selectedIds);
  const isLocked = options.isLocked ?? (() => false);
  const capable = elements.filter(
    (element): element is StudioTextStyleElement => selected.has(element.id) && isTextStyleElement(element),
  );
  const targets = capable.filter((element) => !isLocked(element));
  const sizes = targets.map(fontSizeOf);
  const fills = targets.map(fillOf);
  const sizeMixed = new Set(sizes).size > 1;
  const fillMixed = new Set(fills).size > 1 || targets.some((element) => element.type === "text" && element.fillType === "gradient");
  return {
    targets,
    fontSize: sizes[0] ?? null,
    fontSizeMixed: sizeMixed,
    fill: fills[0] ?? null,
    fillMixed,
    lockedCount: capable.length - targets.length,
  };
}

export function applyStudioMultiTextFontSize(
  elements: readonly El[],
  selectedIds: readonly string[],
  fontSize: number,
  options: StudioMultiTextTargetOptions = {},
): El[] {
  const nextSize = clampStudioMultiTextFontSize(fontSize);
  const selected = new Set(selectedIds);
  const isLocked = options.isLocked ?? (() => false);
  let changed = false;
  const next = elements.map((element) => {
    if (!selected.has(element.id) || !isTextStyleElement(element) || isLocked(element)) return element;
    if (fontSizeOf(element) === nextSize) return element;
    changed = true;
    return { ...element, fontSize: nextSize };
  });
  return changed ? next : [...elements];
}

export function applyStudioMultiTextFill(
  elements: readonly El[],
  selectedIds: readonly string[],
  color: string,
  options: StudioMultiTextTargetOptions = {},
): El[] {
  const nextFill = normalizeHexColor(color) ?? color;
  const selected = new Set(selectedIds);
  const isLocked = options.isLocked ?? (() => false);
  let changed = false;
  const next = elements.map((element) => {
    if (!selected.has(element.id) || !isTextStyleElement(element) || isLocked(element)) return element;
    const sameColor = fillOf(element) === (normalizeHexColor(nextFill) ?? nextFill.trim().toLowerCase());
    if (sameColor && (element.type !== "text" || element.fillType !== "gradient")) return element;
    changed = true;
    if (element.type === "text") return { ...element, fill: nextFill, fillType: "solid" as const };
    return { ...element, textFill: nextFill };
  });
  return changed ? next : [...elements];
}
