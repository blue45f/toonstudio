import { readBrowserPreference, writeBrowserPreference, type StorageResolver } from "@/shared/lib/browser-preferences";

/**
 * 그리기 «옵션»에서 고른 필압, 펜촉 효과, 실물 질감을 이 브라우저에 기억한다. 손과 기기마다 다른
 * 느낌이라 원고에는 저장하지 않는다. 필기음은 `studio-stroke-sound-preference`가 따로 기억한다.
 */
export type StudioPenFeelKind = "pressure" | "nib" | "tactile";

export const studioPenFeelStorageKey = (kind: StudioPenFeelKind): string => `toonstudio.pen-feel.${kind}.v1`;

const browserStorage: StorageResolver = () => (typeof window === "undefined" ? undefined : window.localStorage);

/** 기억한 선택. 고른 적이 없거나 지금은 없는 선택이면 null을 돌려준다. */
export function readStudioPenFeel<Choice extends string>(
  kind: StudioPenFeelKind,
  choices: readonly Choice[],
  resolveStorage: StorageResolver = browserStorage,
): Choice | null {
  const saved = readBrowserPreference(resolveStorage, studioPenFeelStorageKey(kind));
  return choices.find((choice) => choice === saved) ?? null;
}

/** 저장이 막힌 브라우저에서는 이번 방문에만 적용한다. */
export function writeStudioPenFeel(
  kind: StudioPenFeelKind,
  choice: string,
  resolveStorage: StorageResolver = browserStorage,
): void {
  writeBrowserPreference(resolveStorage, studioPenFeelStorageKey(kind), choice);
}
