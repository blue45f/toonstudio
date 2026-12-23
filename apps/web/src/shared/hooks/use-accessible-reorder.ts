/**
 * 컷 스트립·스토리보드·퀵 독에서 공용으로 쓰는 WCAG 2.2 AA 순서 재배열 훅.
 *
 * - 포인터(마우스·펜·터치 손잡이): 임계 거리(기본 6px)를 넘으면 드래그를 시작해
 *   등록된 항목들의 화면 좌표를 기준으로 놓을 위치를 실시간 계산한다.
 * - 키보드(Pick-and-Place): `Space`로 항목을 집고 방향키(`↑↓` 또는 `←→`, `Home`/`End`)로
 *   위치를 고른 뒤 `Space`/`Enter`로 놓으며, `Escape`로 원위치 취소한다.
 * - 모든 집기·이동·놓기·취소 결과는 `aria-live="polite"` 한국어 문구로 안내한다.
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { resolveJosa } from "@/shared/lib/resolve-josa";

export type AccessibleReorderOrientation = "horizontal" | "vertical";
export type AccessibleReorderMode = "pointer" | "keyboard";
export type AccessibleReorderItemVisualState = "idle" | "grabbed" | "dragging" | "drop-target";
export type AccessibleReorderDropPosition = "before" | "after";

export interface AccessibleReorderMoveEvent<TId extends string = string> {
  readonly id: TId;
  readonly fromIndex: number;
  readonly toIndex: number;
  readonly mode: AccessibleReorderMode;
}

export interface AccessibleReorderState<TId extends string = string> {
  readonly activeId: TId;
  readonly originIndex: number;
  readonly targetIndex: number;
  readonly mode: AccessibleReorderMode;
}

export interface UseAccessibleReorderOptions<TId extends string = string> {
  /** 화면 순서대로 정렬된 항목 ID 목록. */
  readonly itemIds: readonly TId[];
  /** 가로(컷 스트립·퀵 독) 또는 세로(목록·패널) 축. 기본 `"vertical"`. */
  readonly orientation?: AccessibleReorderOrientation;
  /** 가로 배치에서 RTL 순서를 사용할지 여부. 기본 `false`. */
  readonly rtl?: boolean;
  /** 비활성화(읽기 전용·필터 적용 중 등). 기본 `false`. */
  readonly disabled?: boolean;
  /** 스크린리더 안내에 표시할 항목 이름. 생략 시 `N번 항목`을 사용한다. */
  readonly getItemLabel?: (id: TId, index: number) => string;
  /** 포인터 드래그 시작 임계 거리(px). 기본 6. */
  readonly pointerThresholdPx?: number;
  /** 항목 이동이 확정되었을 때 호출된다. */
  readonly onReorder: (move: AccessibleReorderMoveEvent<TId>) => void;
}

export interface AccessibleReorderItemProps {
  readonly ref: (node: HTMLElement | null) => void;
  readonly "aria-roledescription": string;
  readonly "aria-keyshortcuts": string;
  readonly "data-reorder-state": AccessibleReorderItemVisualState;
  readonly "data-reorder-drop-position"?: AccessibleReorderDropPosition;
  readonly onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  readonly onKeyDown: (event: ReactKeyboardEvent<HTMLElement>) => void;
  readonly onBlur: () => void;
}

export interface AccessibleReorderLiveRegionProps {
  readonly role: "status";
  readonly "aria-live": "polite";
  readonly "aria-atomic": true;
  readonly className: "sr-only";
}

export interface UseAccessibleReorderReturn<TId extends string = string> {
  readonly state: AccessibleReorderState<TId> | null;
  readonly announcement: string;
  readonly liveRegionProps: AccessibleReorderLiveRegionProps;
  readonly getItemProps: (id: TId, index: number) => AccessibleReorderItemProps;
  readonly cancel: () => void;
}

export interface AccessibleReorderSlotRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

const DEFAULT_POINTER_THRESHOLD_PX = 6;

const LIVE_REGION_PROPS: AccessibleReorderLiveRegionProps = {
  role: "status",
  "aria-live": "polite",
  "aria-atomic": true,
  className: "sr-only",
};

/** 배열 원소를 불변 방식으로 `fromIndex`에서 `toIndex`로 이동한다. */
export function reorderAccessibleItems<T>(
  items: readonly T[],
  fromIndex: number,
  toIndex: number
): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return [...items];
  next.splice(toIndex, 0, moved);
  return next;
}

/** 포인터 좌표와 항목 사각형 목록으로부터 가장 알맞은 목표 인덱스를 계산한다. */
export function resolveAccessibleReorderDropIndex(input: {
  readonly rects: readonly (AccessibleReorderSlotRect | null)[];
  readonly clientX: number;
  readonly clientY: number;
  readonly orientation: AccessibleReorderOrientation;
  readonly rtl: boolean;
  readonly fallbackIndex: number;
}): number {
  const { rects, clientX, clientY, orientation, rtl, fallbackIndex } = input;
  const pointer = orientation === "horizontal" ? clientX : clientY;
  const entries: Array<{ index: number; center: number }> = [];

  for (let index = 0; index < rects.length; index += 1) {
    const rect = rects[index];
    if (!rect) continue;
    const center =
      orientation === "horizontal"
        ? rect.left + rect.width / 2
        : rect.top + rect.height / 2;
    entries.push({ index, center });
  }
  if (entries.length === 0) return fallbackIndex;

  let nearest = entries[0]!;
  let minDistance = Math.abs(pointer - nearest.center);
  for (let i = 1; i < entries.length; i += 1) {
    const candidate = entries[i]!;
    const distance = Math.abs(pointer - candidate.center);
    if (distance < minDistance) {
      minDistance = distance;
      nearest = candidate;
    }
  }

  // 경계 밖(첫 항목보다 앞 또는 마지막 항목보다 뒤)으로 크게 벗어나면 양 끝 슬롯에 고정한다.
  const first = entries[0]!;
  const last = entries[entries.length - 1]!;
  if (orientation === "horizontal" && rtl) {
    if (pointer > first.center) return first.index;
    if (pointer < last.center) return last.index;
  } else {
    if (pointer < first.center) return first.index;
    if (pointer > last.center) return last.index;
  }
  return nearest.index;
}

function suppressTrailingClick(): void {
  if (typeof window === "undefined") return;
  const stop = (event: Event) => {
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", stop, true);
  window.setTimeout(() => window.removeEventListener("click", stop, true), 0);
}

interface PointerSession<TId extends string> {
  readonly pointerId: number;
  readonly id: TId;
  readonly originIndex: number;
  readonly originX: number;
  readonly originY: number;
  started: boolean;
  targetIndex: number;
}

export function useAccessibleReorder<TId extends string = string>(
  options: UseAccessibleReorderOptions<TId>
): UseAccessibleReorderReturn<TId> {
  const {
    itemIds,
    orientation = "vertical",
    disabled = false,
  } = options;

  const latestRef = useRef(options);
  useEffect(() => {
    latestRef.current = options;
  });

  const [state, setState] = useState<AccessibleReorderState<TId> | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const stateRef = useRef<AccessibleReorderState<TId> | null>(null);
  const itemElementsRef = useRef<Map<TId, HTMLElement>>(new Map());
  const pointerCleanupRef = useRef<(() => void) | null>(null);

  const publishState = useCallback((next: AccessibleReorderState<TId> | null) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const labelFor = useCallback((id: TId, index: number): string => {
    const custom = latestRef.current.getItemLabel?.(id, index)?.trim();
    return custom || `${index + 1}번 항목`;
  }, []);

  const clearPointerSession = useCallback(() => {
    pointerCleanupRef.current?.();
    pointerCleanupRef.current = null;
  }, []);

  const cancel = useCallback(() => {
    clearPointerSession();
    const current = stateRef.current;
    if (!current) return;
    const label = labelFor(current.activeId, current.originIndex);
    publishState(null);
    setAnnouncement(`${label} 순서 이동을 취소했어요. 원래 ${current.originIndex + 1}번 위치로 돌아가요.`);
  }, [clearPointerSession, labelFor, publishState]);

  // 비활성화되거나 활성 항목이 목록에서 사라지면 진행 중인 세션을 안전하게 정리한다.
  useEffect(() => {
    const current = stateRef.current;
    if (!current) return;
    if (disabled || !itemIds.includes(current.activeId)) {
      clearPointerSession();
      publishState(null);
    }
  }, [disabled, itemIds, clearPointerSession, publishState]);

  useEffect(() => {
    return () => {
      clearPointerSession();
    };
  }, [clearPointerSession]);

  const beginPointerDrag = useCallback(
    (event: ReactPointerEvent<HTMLElement>, id: TId, originIndex: number) => {
      const currentOptions = latestRef.current;
      if (currentOptions.disabled || currentOptions.itemIds.length < 2) return;
      if (event.isPrimary === false) return;
      if (event.pointerType === "mouse" && typeof event.button === "number" && event.button !== 0) return;

      clearPointerSession();
      if (stateRef.current?.mode === "keyboard") publishState(null);

      const session: PointerSession<TId> = {
        pointerId: event.pointerId,
        id,
        originIndex,
        originX: event.clientX,
        originY: event.clientY,
        started: false,
        targetIndex: originIndex,
      };
      const threshold = Math.max(1, currentOptions.pointerThresholdPx ?? DEFAULT_POINTER_THRESHOLD_PX);

      const handleMove = (moveEvent: PointerEvent) => {
        if (moveEvent.pointerId !== session.pointerId) return;
        const dx = moveEvent.clientX - session.originX;
        const dy = moveEvent.clientY - session.originY;
        if (!session.started) {
          if (Math.hypot(dx, dy) < threshold) return;
          session.started = true;
          if (typeof window !== "undefined") window.getSelection?.()?.removeAllRanges();
          const label = labelFor(session.id, session.originIndex);
          setAnnouncement(`${label} 순서를 옮기는 중이에요.`);
        }

        const liveOptions = latestRef.current;
        const rects = liveOptions.itemIds.map((candidateId) => {
          const el = itemElementsRef.current.get(candidateId);
          return el ? el.getBoundingClientRect() : null;
        });
        const nextIndex = resolveAccessibleReorderDropIndex({
          rects,
          clientX: moveEvent.clientX,
          clientY: moveEvent.clientY,
          orientation: liveOptions.orientation ?? "vertical",
          rtl: liveOptions.rtl ?? false,
          fallbackIndex: session.targetIndex,
        });
        session.targetIndex = nextIndex;
        publishState({
          activeId: session.id,
          originIndex: session.originIndex,
          targetIndex: nextIndex,
          mode: "pointer",
        });
      };

      const finish = (commit: boolean) => {
        clearPointerSession();
        if (!session.started) return;
        suppressTrailingClick();
        const label = labelFor(session.id, session.originIndex);
        publishState(null);
        if (!commit) {
          setAnnouncement(`${label} 순서 이동을 취소했어요. 원래 ${session.originIndex + 1}번 위치로 돌아가요.`);
          return;
        }
        if (session.targetIndex !== session.originIndex) {
          latestRef.current.onReorder({
            id: session.id,
            fromIndex: session.originIndex,
            toIndex: session.targetIndex,
            mode: "pointer",
          });
          setAnnouncement(resolveJosa(`${label}을(를) ${session.targetIndex + 1}번 위치로 옮겼어요.`));
        } else {
          setAnnouncement(resolveJosa(`${label}을(를) 원래 ${session.originIndex + 1}번 위치에 두었어요.`));
        }
      };

      const handleUp = (upEvent: PointerEvent) => {
        if (upEvent.pointerId === session.pointerId) finish(true);
      };
      const handleCancel = (cancelEvent: PointerEvent) => {
        if (cancelEvent.pointerId === session.pointerId) finish(false);
      };
      const handleEscape = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key !== "Escape") return;
        keyEvent.preventDefault();
        finish(false);
      };

      if (typeof window !== "undefined") {
        window.addEventListener("pointermove", handleMove);
        window.addEventListener("pointerup", handleUp);
        window.addEventListener("pointercancel", handleCancel);
        window.addEventListener("keydown", handleEscape, true);
        pointerCleanupRef.current = () => {
          window.removeEventListener("pointermove", handleMove);
          window.removeEventListener("pointerup", handleUp);
          window.removeEventListener("pointercancel", handleCancel);
          window.removeEventListener("keydown", handleEscape, true);
        };
      }
    },
    [clearPointerSession, labelFor, publishState]
  );

  const handleKeyboardReorder = useCallback(
    (event: ReactKeyboardEvent<HTMLElement>, id: TId, index: number) => {
      const currentOptions = latestRef.current;
      if (currentOptions.disabled || currentOptions.itemIds.length < 2) return;
      if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;

      const current = stateRef.current;
      const total = currentOptions.itemIds.length;
      const axis = currentOptions.orientation ?? "vertical";
      const isRtl = currentOptions.rtl ?? false;

      if (!current) {
        if (event.key !== " ") return;
        event.preventDefault();
        const label = labelFor(id, index);
        publishState({ activeId: id, originIndex: index, targetIndex: index, mode: "keyboard" });
        const directionHint = axis === "horizontal" ? "좌우 방향키" : "위아래 방향키";
        setAnnouncement(
          resolveJosa(`${label}을(를) 집었어요. 현재 ${total}개 중 ${index + 1}번 위치예요. ${directionHint}로 옮기고 Space나 Enter로 놓거나 Esc로 취소하세요.`)
        );
        return;
      }

      if (current.mode !== "keyboard" || current.activeId !== id) return;
      const label = labelFor(id, current.originIndex);

      if (event.key === "Escape") {
        event.preventDefault();
        publishState(null);
        setAnnouncement(`${label} 순서 이동을 취소했어요. 원래 ${current.originIndex + 1}번 위치로 돌아가요.`);
        return;
      }

      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        const { originIndex, targetIndex } = current;
        publishState(null);
        if (targetIndex !== originIndex) {
          currentOptions.onReorder({ id, fromIndex: originIndex, toIndex: targetIndex, mode: "keyboard" });
          setAnnouncement(resolveJosa(`${label}을(를) ${targetIndex + 1}번 위치에 놓았어요.`));
        } else {
          setAnnouncement(resolveJosa(`${label}을(를) 원래 ${originIndex + 1}번 위치에 두었어요.`));
        }
        return;
      }

      let nextIndex: number | null = null;
      if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = total - 1;
      } else if (axis === "horizontal" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        const delta = event.key === "ArrowRight" ? (isRtl ? -1 : 1) : isRtl ? 1 : -1;
        nextIndex = Math.max(0, Math.min(total - 1, current.targetIndex + delta));
      } else if (axis === "vertical" && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        const delta = event.key === "ArrowDown" ? 1 : -1;
        nextIndex = Math.max(0, Math.min(total - 1, current.targetIndex + delta));
      }

      if (nextIndex === null) return;
      event.preventDefault();
      if (nextIndex === current.targetIndex) {
        setAnnouncement(nextIndex === 0 ? "이미 맨 앞 위치예요." : "이미 맨 뒤 위치예요.");
        return;
      }
      publishState({ ...current, targetIndex: nextIndex });
      setAnnouncement(`${label}, ${total}개 중 ${nextIndex + 1}번 위치로 이동 예정이에요.`);
    },
    [labelFor, publishState]
  );

  const keyShortcuts =
    orientation === "horizontal"
      ? "Space ArrowLeft ArrowRight Home End Enter Escape"
      : "Space ArrowUp ArrowDown Home End Enter Escape";

  const getItemProps = (id: TId, index: number): AccessibleReorderItemProps => {
    let visualState: AccessibleReorderItemVisualState = "idle";
    let dropPosition: AccessibleReorderDropPosition | undefined;

    if (state) {
      if (state.activeId === id) {
        visualState = state.mode === "keyboard" ? "grabbed" : "dragging";
      } else if (state.targetIndex === index) {
        visualState = "drop-target";
        dropPosition = state.originIndex < index ? "after" : "before";
      }
    }

    return {
      ref: (node: HTMLElement | null) => {
        if (node) itemElementsRef.current.set(id, node);
        else itemElementsRef.current.delete(id);
      },
      "aria-roledescription": "순서 이동 가능 항목",
      "aria-keyshortcuts": keyShortcuts,
      "data-reorder-state": visualState,
      ...(dropPosition ? { "data-reorder-drop-position": dropPosition } : {}),
      onPointerDown: (event) => beginPointerDrag(event, id, index),
      onKeyDown: (event) => handleKeyboardReorder(event, id, index),
      onBlur: () => {
        if (stateRef.current?.mode === "keyboard" && stateRef.current.activeId === id) {
          cancel();
        }
      },
    };
  };

  return {
    state,
    announcement,
    liveRegionProps: LIVE_REGION_PROPS,
    getItemProps,
    cancel,
  };
}
