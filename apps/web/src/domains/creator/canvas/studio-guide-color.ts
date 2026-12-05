/** 사각 격자와 사용자 안내선이 함께 쓰는 색. 기본값은 문서에 키를 남기지 않는다. */

export const STUDIO_GUIDE_COLOR_DEFAULT = "#2563eb";

export const STUDIO_GUIDE_COLOR_EVENT = "toonstudio:guide-color";

const GUIDE_COLOR = /^#[0-9a-f]{6}$/u;

let guideColor = STUDIO_GUIDE_COLOR_DEFAULT;
const listeners = new Set<() => void>();

export function normalizeStudioGuideColor(color: string | null | undefined): string {
  if (typeof color !== "string") return STUDIO_GUIDE_COLOR_DEFAULT;
  const next = color.trim().toLowerCase();
  return GUIDE_COLOR.test(next) ? next : STUDIO_GUIDE_COLOR_DEFAULT;
}

/** 기본색은 키를 빼서 예전 페이지 직렬화와 같게 둔다. */
export function studioGuideColorForDocument(color: string | null | undefined): string | undefined {
  const next = normalizeStudioGuideColor(color);
  return next === STUDIO_GUIDE_COLOR_DEFAULT ? undefined : next;
}

export function studioGuideColorStroke(color: string, alpha: "0.20" | "0.42"): string {
  const hex = normalizeStudioGuideColor(color);
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  return `rgba(${red}, ${green}, ${blue}, ${alpha})`;
}

export function readStudioGuideColor(): string {
  return guideColor;
}

export function subscribeStudioGuideColor(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function setStudioGuideColor(color: string | null | undefined): string {
  const next = normalizeStudioGuideColor(color);
  if (next !== guideColor) {
    guideColor = next;
    for (const listener of listeners) listener();
  }
  return next;
}

/** 화면 저장소를 바꾸고, 편집 호스트가 현재 페이지에 적도록 알린다. */
export function requestStudioGuideColor(color: string): string {
  const next = setStudioGuideColor(color);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(STUDIO_GUIDE_COLOR_EVENT, { detail: next }));
  }
  return next;
}

export function resetStudioGuideColorForTests(): void {
  setStudioGuideColor(STUDIO_GUIDE_COLOR_DEFAULT);
}
