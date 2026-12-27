export type StudioFocusQuickPaletteSection = "ink" | "bubble";
export type StudioFocusQuickBubbleVariant = "speech" | "thought" | "shout";

interface StudioFocusQuickControlsOwner {
  readonly color: string;
  readonly strokeWidth: number;
  readonly setColor: (hex: string) => void;
  readonly setStrokeWidth: (width: number) => void;
  readonly addBubble: (variant: StudioFocusQuickBubbleVariant) => void;
}

const listeners = new Set<() => void>();
let activeOwner: Readonly<{
  token: symbol;
  value: StudioFocusQuickControlsOwner;
}> | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

/**
 * 집중 캔버스 44px 상단 바의 퀵 팔레트가 편집기 본체(색·획 굵기·말풍선)를 직접 호출하도록
 * 최신 마운트 세대를 등록한다. StrictMode 지연 정리는 새 세대 소유자를 지우지 않는다.
 */
export function registerStudioFocusQuickControlsOwner(
  value: StudioFocusQuickControlsOwner,
): () => void {
  const token = Symbol("studio-focus-quick-controls-owner");
  activeOwner = Object.freeze({ token, value: Object.freeze({ ...value }) });
  emit();
  return () => {
    if (activeOwner?.token === token) {
      activeOwner = null;
      emit();
    }
  };
}

export function subscribeStudioFocusQuickControls(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getStudioFocusQuickControlsSnapshot(): StudioFocusQuickControlsOwner | null {
  return activeOwner?.value ?? null;
}
