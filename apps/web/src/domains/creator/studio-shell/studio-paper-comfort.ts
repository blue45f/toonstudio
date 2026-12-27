import { useSyncExternalStore } from "react";

export type StudioPaperComfortTone = "default" | "warm-paper" | "night-low-glare";

export const STUDIO_PAPER_COMFORT_ATTRIBUTE = "data-studio-paper-comfort";

interface StudioPaperComfortOption {
  readonly id: StudioPaperComfortTone;
  readonly label: string;
  readonly description: string;
}

export const STUDIO_PAPER_COMFORT_OPTIONS: readonly StudioPaperComfortOption[] = [
  { id: "default", label: "기본", description: "선택한 테마의 기본 여백을 그대로 유지해요." },
  { id: "warm-paper", label: "따뜻한 미색", description: "원고지 느낌의 미색으로 캔버스 바깥 눈부심을 낮춰요." },
  { id: "night-low-glare", label: "야간 저반사", description: "어두운 작업실에서 반사와 명암 자극을 부드럽게 줄여요." },
] as const;

const VALID_TONES = new Set<StudioPaperComfortTone>(["default", "warm-paper", "night-low-glare"]);

let currentTone: StudioPaperComfortTone = "default";
const listeners = new Set<() => void>();

export function syncStudioPaperComfortAttribute(tone: StudioPaperComfortTone = currentTone): void {
  if (typeof document === "undefined") return;
  document.documentElement.setAttribute(STUDIO_PAPER_COMFORT_ATTRIBUTE, tone);
}

export function getStudioPaperComfortTone(): StudioPaperComfortTone {
  return currentTone;
}

export function setStudioPaperComfortTone(next: StudioPaperComfortTone): void {
  if (!VALID_TONES.has(next)) return;
  const changed = currentTone !== next;
  currentTone = next;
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
