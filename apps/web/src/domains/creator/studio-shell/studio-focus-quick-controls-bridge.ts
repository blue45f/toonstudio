import type {
  StudioBubbleInlinePatch,
  StudioBubbleInlineState,
} from "../selection/StudioSelectionContextBar";

export type StudioFocusQuickPaletteSection = "ink" | "bubble";
export type StudioFocusQuickBubbleVariant = "speech" | "thought" | "shout";

interface StudioFocusQuickControlsOwner {
  readonly color: string;
  readonly strokeWidth: number;
  readonly setColor: (hex: string) => void;
  readonly setStrokeWidth: (width: number) => void;
  readonly addBubble: (variant: StudioFocusQuickBubbleVariant) => void;
  readonly bubbleInlineState?: StudioBubbleInlineState | null;
  readonly onChangeBubbleInline?: (patch: StudioBubbleInlinePatch) => void;
  readonly bubbleReadingOrderOpen?: boolean;
  readonly onToggleBubbleReadingOrder?: () => void;
}

const listeners = new Set<() => void>();
let activeOwner: Readonly<{
  token: symbol;
  value: StudioFocusQuickControlsOwner;
}> | null = null;

function emit(): void {
  for (const listener of listeners) listener();
}

export interface StudioFocusQuickControlsOwnerHandle {
  readonly update: (value: StudioFocusQuickControlsOwner) => void;
  readonly dispose: () => void;
}

/**
 * 집중 캔버스 44px 상단 바의 퀵 팔레트가 편집기 본체(색·획 굵기·말풍선)를 직접 호출하도록
 * 최신 마운트 세대를 등록한다. 입력 중 상태 갱신 시 null 공백 없이 제자리 갱신할 수 있는 핸들을 제공한다.
 */
export function mountStudioFocusQuickControlsOwner(
  initialValue: StudioFocusQuickControlsOwner,
): StudioFocusQuickControlsOwnerHandle {
  const token = Symbol("studio-focus-quick-controls-owner");
  activeOwner = Object.freeze({ token, value: Object.freeze({ ...initialValue }) });
  emit();
  return {
    update(nextValue) {
      if (activeOwner?.token === token) {
        activeOwner = Object.freeze({ token, value: Object.freeze({ ...nextValue }) });
        emit();
      }
    },
    dispose() {
      if (activeOwner?.token === token) {
        activeOwner = null;
        emit();
      }
    },
  };
}

export function registerStudioFocusQuickControlsOwner(
  value: StudioFocusQuickControlsOwner,
): () => void {
  return mountStudioFocusQuickControlsOwner(value).dispose;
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
