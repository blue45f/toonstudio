/**
 * 모바일 패널·제스처 표준 (공유 모델)
 *
 * 편집기 시트(domains/creator/hardware/mobile-sheet-snap.ts +
 * workspace/useStudioBottomSheetGesture.ts)가 이미 쓰는 수치와 규칙을
 * 비편집 화면까지 같은 값으로 넓힌다. 화면마다 다른 임계값을 만들지 않는다.
 *
 * 표준 규칙
 * 1. 하단 시트 높이는 compact 34dvh / medium 58dvh / full 88dvh 세 단계뿐이다.
 *    목록만 담는 시트는 medium, 캔버스·본문을 곁눈으로 봐야 하면 compact로 연다.
 * 2. 손잡이(그랩바)는 44px 이상이며, 탭하면 다음 단계로 순환한다.
 *    위로 밀면 한 단계 커지고, 아래로 밀면 한 단계 작아진다.
 *    compact에서 아래로 밀 때만 닫힌다. 닫기는 X·배경·Esc로도 항상 가능하다.
 * 3. 스와이프 판정은 거리 84px 또는 속도 0.62px/ms 중 하나를 넘을 때 확정한다.
 *    6px 미만 움직임은 탭으로 본다.
 * 4. 제스처 힌트는 처음 여는 사람에게만 한 번 보여 주고, 닫거나 제스처를
 *    성공하면 이 기기에 기억해 다시 띄우지 않는다.
 * 5. 시트 아래 여백은 safe-area를 포함하고, 움직임은 reduced-motion을 따른다.
 */

export const MOBILE_PANEL_SNAPS = ["compact", "medium", "full"] as const;
export type MobilePanelSnap = (typeof MOBILE_PANEL_SNAPS)[number];

/** 편집기 시트와 같은 높이 비율(dvh). */
export const MOBILE_PANEL_SNAP_HEIGHT_DVH: Readonly<Record<MobilePanelSnap, number>> = {
  compact: 34,
  medium: 58,
  full: 88,
};

export const MOBILE_PANEL_DEFAULT_SNAP: MobilePanelSnap = "medium";
export const MOBILE_PANEL_PEEK_SNAP: MobilePanelSnap = "compact";

/** 편집기 제스처와 같은 판정 임계값. */
export const MOBILE_PANEL_DISMISS_DISTANCE_PX = 84;
export const MOBILE_PANEL_DISMISS_VELOCITY_PX_PER_MS = 0.62;
export const MOBILE_PANEL_DRAG_SLOP_PX = 6;
/** 손잡이와 닫기 버튼의 최소 터치 높이. */
export const MOBILE_PANEL_TOUCH_TARGET_PX = 44;

const SNAP_INDEX = new Map<MobilePanelSnap, number>(
  MOBILE_PANEL_SNAPS.map((snap, index) => [snap, index]),
);

export function mobilePanelSnapValue(snap: MobilePanelSnap): number {
  return SNAP_INDEX.get(snap) ?? 0;
}

export function expandMobilePanelSnap(snap: MobilePanelSnap): MobilePanelSnap {
  const index = SNAP_INDEX.get(snap) ?? 0;
  return MOBILE_PANEL_SNAPS[Math.min(index + 1, MOBILE_PANEL_SNAPS.length - 1)] ?? "full";
}

/** 한 단계 축소. compact에서는 null — 호출자가 닫기로 처리한다. */
export function collapseMobilePanelSnap(snap: MobilePanelSnap): MobilePanelSnap | null {
  const index = SNAP_INDEX.get(snap) ?? 0;
  return index === 0 ? null : (MOBILE_PANEL_SNAPS[index - 1] ?? null);
}

/** 손잡이 탭은 세 단계를 순환한다. 닫기는 탭이 아니라 명시 동작이다. */
export function nextMobilePanelSnap(snap: MobilePanelSnap): MobilePanelSnap {
  const index = SNAP_INDEX.get(snap) ?? 0;
  return MOBILE_PANEL_SNAPS[(index + 1) % MOBILE_PANEL_SNAPS.length] ?? "compact";
}

/**
 * 시트 높이 스타일. 키보드 인셋과 상단 safe-area를 빼서 화면 밖으로 나가지 않게 한다.
 * minimumHeight는 작은 화면에서 핵심 컨트롤이 잘리지 않게 하는 픽셀 바닥이다.
 */
export function mobilePanelSizeStyle(
  snap: MobilePanelSnap,
  keyboardInset = 0,
  minimumHeight?: string,
): { readonly height: string; readonly maxHeight: string } {
  const safeInset = Number.isFinite(keyboardInset) ? Math.max(0, Math.round(keyboardInset)) : 0;
  const requested = minimumHeight
    ? `max(${MOBILE_PANEL_SNAP_HEIGHT_DVH[snap]}dvh, ${minimumHeight})`
    : `${MOBILE_PANEL_SNAP_HEIGHT_DVH[snap]}dvh`;
  const height = `min(${requested}, calc(100dvh - env(safe-area-inset-top) - 0.75rem - ${safeInset}px))`;
  return { height, maxHeight: height };
}

export type MobilePanelSwipeDecision = "expand" | "collapse" | "dismiss" | "tap" | "stay";

export interface MobilePanelSwipeInput {
  /** 아래 방향 양수인 이동 거리(px). */
  readonly deltaY: number;
  /** 아래 방향 양수인 속도(px/ms). */
  readonly velocityY: number;
  readonly snap: MobilePanelSnap;
  /** 단계 조절 없이 닫기만 있는 패널(메뉴 등)이면 true. */
  readonly dismissOnly?: boolean;
}

/**
 * 스와이프 종료 시점의 판정. 거리·속도 어느 쪽이든 임계값을 넘으면 확정하고,
 * 아니면 원래 단계로 돌아간다(stay). 슬롭 미만은 탭이다.
 */
export function decideMobilePanelSwipe(input: MobilePanelSwipeInput): MobilePanelSwipeDecision {
  const { deltaY, velocityY, snap, dismissOnly = false } = input;
  if (!Number.isFinite(deltaY) || !Number.isFinite(velocityY)) return "stay";
  if (Math.abs(deltaY) < MOBILE_PANEL_DRAG_SLOP_PX && Math.abs(velocityY) < MOBILE_PANEL_DISMISS_VELOCITY_PX_PER_MS) {
    return "tap";
  }
  const committedDown =
    deltaY >= MOBILE_PANEL_DISMISS_DISTANCE_PX || velocityY >= MOBILE_PANEL_DISMISS_VELOCITY_PX_PER_MS;
  const committedUp =
    deltaY <= -MOBILE_PANEL_DISMISS_DISTANCE_PX || velocityY <= -MOBILE_PANEL_DISMISS_VELOCITY_PX_PER_MS;
  if (committedDown) {
    if (dismissOnly) return "dismiss";
    return collapseMobilePanelSnap(snap) === null ? "dismiss" : "collapse";
  }
  if (committedUp) {
    if (dismissOnly) return "stay";
    return snap === "full" ? "stay" : "expand";
  }
  return "stay";
}

/** 드래그 중 시트가 따라오는 거리. 위 방향은 저항을 걸어 단계 전환 예고만 한다. */
export function mobilePanelDragOffset(deltaY: number): number {
  if (!Number.isFinite(deltaY)) return 0;
  return deltaY >= 0 ? deltaY : deltaY * 0.35;
}

/* 제스처 힌트 기억 — 패널 종류별로 한 번만 보여 준다. */

export function mobilePanelHintStorageKey(panelId: string): string {
  return `toonstudio:mobile-panel-hint:${panelId}`;
}

export interface MobilePanelHintStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): MobilePanelHintStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function hasSeenMobilePanelHint(
  panelId: string,
  storage: MobilePanelHintStorage | null = defaultStorage(),
): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(mobilePanelHintStorageKey(panelId)) === "seen";
  } catch {
    return false;
  }
}

export function markMobilePanelHintSeen(
  panelId: string,
  storage: MobilePanelHintStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(mobilePanelHintStorageKey(panelId), "seen");
  } catch {
    // 저장할 수 없어도 이번 화면에서는 숨긴다.
  }
}
