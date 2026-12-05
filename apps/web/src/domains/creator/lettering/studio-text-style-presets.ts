import { textCharacterStylePatch } from "./studio-text-style-clipboard";

import type { TextEl } from "../studio-element-model";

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
  return patch;
}

function isPatch(value: unknown): value is Partial<TextEl> {
  if (typeof value !== "object" || value === null) return false;
  const fontSize = (value as { fontSize?: unknown }).fontSize;
  const fill = (value as { fill?: unknown }).fill;
  return typeof fontSize === "number" && Number.isFinite(fontSize) && typeof fill === "string";
}

function sanitize(value: unknown): StudioTextStylePreset | null {
  if (typeof value !== "object" || value === null) return null;
  const record = value as { id?: unknown; name?: unknown; patch?: unknown; forNewText?: unknown };
  if (typeof record.id !== "string" || record.id.length === 0 || record.id.length > 40) return null;
  if (typeof record.name !== "string" || record.name.trim().length === 0) return null;
  if (!isPatch(record.patch)) return null;
  return {
    id: record.id,
    name: record.name.trim().slice(0, MAX_NAME_LENGTH),
    patch: record.patch,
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
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ nextNumber, presets }));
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
    name: `모양 ${nextNumber}`.slice(0, MAX_NAME_LENGTH),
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
  if (typeof localStorage !== "undefined") localStorage.removeItem(STORAGE_KEY);
  for (const listener of listeners) listener();
}

export const STUDIO_TEXT_STYLE_PRESET_LIMIT = MAX_PRESETS;
