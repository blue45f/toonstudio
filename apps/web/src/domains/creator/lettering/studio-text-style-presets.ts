import { textCharacterStylePatch } from "./studio-text-style-clipboard";

import type { TextEl } from "../studio-element-model";

import { formatI18nTemplate, translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioTextStylePreset {
  readonly id: string;
  readonly name: string;
  readonly patch: Partial<TextEl>;
  readonly forNewText: boolean;
}

const STORAGE_KEY = "toonstudio:text-style-presets:v1";
const MAX_PRESETS = 8;
const MAX_NAME_LENGTH = 24;

let presets: StudioTextStylePreset[] = [];
let nextNumber = 1;
let hydrated = false;
const listeners = new Set<() => void>();

function stylePatch(source: TextEl): Partial<TextEl> {
  const patch = textCharacterStylePatch(source);
  if (source.align) patch.align = source.align;
  if (typeof source.baselineShift === "number" && source.baselineShift !== 0) {
    patch.baselineShift = source.baselineShift;
  }
  if (source.dominantBaseline && source.dominantBaseline !== "alphabetic") {
    patch.dominantBaseline = source.dominantBaseline;
  }
  if (source.alignmentBaseline) patch.alignmentBaseline = source.alignmentBaseline;
  return patch;
}

function readStylePatch(value: unknown): Partial<TextEl> | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  if (typeof fields.fontSize !== "number" || !Number.isFinite(fields.fontSize) ||
      typeof fields.fill !== "string") return null;
  const patch: Partial<TextEl> = { fontSize: fields.fontSize, fill: fields.fill };
  for (const key of ["font", "stroke"] as const) {
    const value = fields[key];
    if (typeof value === "string") patch[key] = value;
  }
  for (const key of ["strokeWidth", "letterSpacing", "lineHeight", "baselineShift", "textHorizontalRatio", "textVerticalRatio"] as const) {
    const value = fields[key];
    if (typeof value === "number" && Number.isFinite(value)) patch[key] = value;
  }
  if (fields.align === "left" || fields.align === "center" || fields.align === "right") patch.align = fields.align;
  if (fields.fontStyle === "normal" || fields.fontStyle === "bold" || fields.fontStyle === "italic" || fields.fontStyle === "bold italic") patch.fontStyle = fields.fontStyle;
  if (fields.dominantBaseline === "alphabetic" || fields.dominantBaseline === "central" || fields.dominantBaseline === "hanging" || fields.dominantBaseline === "ideographic") patch.dominantBaseline = fields.dominantBaseline;
  if (fields.alignmentBaseline === "alphabetic" || fields.alignmentBaseline === "central" || fields.alignmentBaseline === "hanging") patch.alignmentBaseline = fields.alignmentBaseline;
  return patch;
}

function sanitize(value: unknown): StudioTextStylePreset | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as { id?: unknown; name?: unknown; patch?: unknown; forNewText?: unknown };
  if (typeof record.id !== "string" || record.id.length === 0 || record.id.length > 40) return null;
  if (typeof record.name !== "string" || record.name.trim().length === 0) return null;
  const patch = readStylePatch(record.patch);
  if (!patch) return null;
  return {
    id: record.id,
    name: record.name.trim().slice(0, MAX_NAME_LENGTH),
    patch,
    forNewText: record.forNewText === true,
  };
}

function hydrate(): void {
  if (hydrated || typeof localStorage === "undefined") return;
  hydrated = true;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return;
    const record = parsed as { nextNumber?: unknown; presets?: unknown };
    const loaded = Array.isArray(record.presets)
      ? record.presets.map(sanitize).filter((preset): preset is StudioTextStylePreset => preset !== null).slice(0, MAX_PRESETS)
      : [];
    let marked = false;
    presets = loaded.map((preset) => {
      if (!preset.forNewText || marked) return { ...preset, forNewText: false };
      marked = true;
      return preset;
    });
    nextNumber = typeof record.nextNumber === "number" && record.nextNumber > 0
      ? Math.floor(record.nextNumber)
      : presets.length + 1;
  } catch {
    presets = [];
    nextNumber = 1;
  }
}

function persist(): void {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(STORAGE_KEY, JSON.stringify({ nextNumber, presets }));
  } catch {
    // 저장 실패에도 이번 탭의 프리셋과 알림은 유지한다.
  }
}

function publish(): void {
  persist();
  for (const listener of listeners) listener();
}

export function readStudioTextStylePresets(): readonly StudioTextStylePreset[] {
  hydrate();
  return presets;
}

export function subscribeStudioTextStylePresets(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function saveStudioTextStylePreset(source: TextEl): StudioTextStylePreset | null {
  hydrate();
  if (presets.length >= MAX_PRESETS) return null;
  const preset: StudioTextStylePreset = {
    id: `text-style-${nextNumber}`,
    name: formatI18nTemplate(translateBilingualPair("studio.textStylePresets", "모양 {number}", "Style {number}"), { number: nextNumber }).slice(0, MAX_NAME_LENGTH),
    patch: stylePatch(source),
    forNewText: false,
  };
  nextNumber += 1;
  presets = [...presets, preset];
  publish();
  return preset;
}

export function deleteStudioTextStylePreset(id: string): void {
  hydrate();
  presets = presets.filter((preset) => preset.id !== id);
  publish();
}

export function setStudioTextStylePresetForNewText(id: string): void {
  hydrate();
  const already = presets.some((preset) => preset.id === id && preset.forNewText);
  presets = presets.map((preset) => ({ ...preset, forNewText: !already && preset.id === id }));
  publish();
}

export function readStudioNewTextStylePatch(): Partial<TextEl> {
  hydrate();
  return presets.find((preset) => preset.forNewText)?.patch ?? {};
}

export function resetStudioTextStylePresetsForTests(): void {
  hydrated = true;
  presets = [];
  nextNumber = 1;
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  } catch {
    // 테스트 저장소가 막혀도 메모리는 초기화한다.
  }
  for (const listener of listeners) listener();
}

export const STUDIO_TEXT_STYLE_PRESET_LIMIT = MAX_PRESETS;
