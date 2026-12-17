/** 이름표(풍선 도움말) 켜기/끄기. 설정에서 끄면 마우스·길게 누르기 모두 이름표를 띄우지 않는다. */
const STORAGE_KEY = "toonstudio.tooltips";
const listeners = new Set<() => void>();
let cached: boolean | null = null;

export function areTooltipsEnabled(): boolean {
  if (cached !== null) return cached;
  try {
    cached = globalThis.localStorage?.getItem(STORAGE_KEY) !== "off";
  } catch {
    cached = true;
  }
  return cached;
}

export function setTooltipsEnabled(enabled: boolean): void {
  cached = enabled;
  try {
    if (enabled) globalThis.localStorage?.removeItem(STORAGE_KEY);
    else globalThis.localStorage?.setItem(STORAGE_KEY, "off");
  } catch {
    // 저장소를 못 써도 이번 세션에는 적용한다.
  }
  for (const listener of listeners) listener();
}

export function subscribeTooltipPreference(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
