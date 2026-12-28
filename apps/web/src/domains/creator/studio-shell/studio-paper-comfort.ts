import { useSyncExternalStore } from "react";

import { readBrowserPreference, writeBrowserPreference } from "@/shared/lib/browser-preferences";

export type StudioPaperComfortTone = "default" | "warm-paper" | "night-low-glare";

export const STUDIO_PAPER_COMFORT_ATTRIBUTE = "data-studio-paper-comfort";
export const STUDIO_PAPER_COMFORT_STORAGE_KEY = "toonstudio-paper-comfort";

interface StudioPaperComfortOption {
  readonly id: StudioPaperComfortTone;
  readonly label: string;
  readonly labelEn: string;
  readonly description: string;
  readonly descriptionEn: string;
}

export const STUDIO_PAPER_COMFORT_OPTIONS: readonly StudioPaperComfortOption[] = [
  {
    id: "default",
    label: "기본",
    labelEn: "Default",
    description: "선택한 테마의 기본 여백을 그대로 유지해요.",
    descriptionEn: "Keeps your selected theme's default canvas surround.",
  },
  {
    id: "warm-paper",
    label: "따뜻한 미색",
    labelEn: "Warm paper",
    description: "원고지 느낌의 미색으로 캔버스 바깥 눈부심을 낮춰요.",
    descriptionEn: "Softens glare around the canvas with a warm paper tone.",
  },
  {
    id: "night-low-glare",
    label: "야간 저반사",
    labelEn: "Night low-glare",
    description: "어두운 작업실에서 반사와 명암 자극을 부드럽게 줄여요.",
    descriptionEn: "Gently lowers reflections and contrast strain in dark rooms.",
  },
] as const;

const VALID_TONES = new Set<StudioPaperComfortTone>(["default", "warm-paper", "night-low-glare"]);
const browserStorage = () => (typeof window === "undefined" ? undefined : window.localStorage);

function parseStudioPaperComfortTone(raw: string | null): StudioPaperComfortTone {
  return STUDIO_PAPER_COMFORT_OPTIONS.find((item) => item.id === raw)?.id ?? "default";
}

export function readStoredStudioPaperComfortTone(): StudioPaperComfortTone {
  return parseStudioPaperComfortTone(
    readBrowserPreference(browserStorage, STUDIO_PAPER_COMFORT_STORAGE_KEY),
  );
}

let currentTone: StudioPaperComfortTone = readStoredStudioPaperComfortTone();
const listeners = new Set<() => void>();

export function syncStudioPaperComfortAttribute(tone: StudioPaperComfortTone = currentTone): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE, tone);
}

export function restoreStudioPaperComfortTone(): StudioPaperComfortTone {
  const stored = readStoredStudioPaperComfortTone();
  const changed = currentTone !== stored;
  currentTone = stored;
  syncStudioPaperComfortAttribute(stored);
  if (changed) {
    for (const listener of listeners) listener();
  }
  return stored;
}

export function getStudioPaperComfortTone(): StudioPaperComfortTone {
  return currentTone;
}

export function setStudioPaperComfortTone(next: StudioPaperComfortTone): void {
  if (!VALID_TONES.has(next)) return;
  const changed = currentTone !== next;
  currentTone = next;
  writeBrowserPreference(browserStorage, STUDIO_PAPER_COMFORT_STORAGE_KEY, next);
  syncStudioPaperComfortAttribute(next);
  if (!changed) return;
  for (const listener of listeners) listener();
}

function subscribeStudioPaperComfortTone(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function useStudioPaperComfortTone(): readonly [
  StudioPaperComfortTone,
  (next: StudioPaperComfortTone) => void,
] {
  const tone = useSyncExternalStore<StudioPaperComfortTone>(
    subscribeStudioPaperComfortTone,
    getStudioPaperComfortTone,
    (): StudioPaperComfortTone => "default",
  );
  return [tone, setStudioPaperComfortTone] as const;
}
