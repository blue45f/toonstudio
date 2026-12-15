/**
 * 통합 Studio와 Draw의 두/세/네 손가락 톡을 캔버스 래퍼 한 곳에서 처리한다(톡 처리기는 여기 하나뿐).
 * 터치 이벤트만 구독하므로 모바일과 터치 노트북에 같은 사용자 설정을 적용한다.
 * 다른 캔버스 제스처가 소유 중이거나, 뷰 도구 HUD·조작 컨트롤 위에서 시작한 손가락이 있으면 후보를 버린다.
 * 톡 판정(시간·이동·두 손가락 거리)은 `studio-touch-gesture-policy`의 `isStudioMultiTouchTap` 하나로 한다.
 * touchstart·touchmove의 `defaultPrevented`는 보지 않는다. Konva 스테이지가 캔버스 위 touchstart마다
 * 기본 동작을 막고, 캔버스의 두 손가락 이동·확대 처리기도 touchmove를 막기 때문에 그 값으로는 톡을 가를 수 없다.
 * 톡 문턱(`isStudioPinchSpreadChange`·12px) 안의 움직임에는 캔버스가 보기 변환을 하지 않으므로 흔들린 톡이 배율·위치를 바꾸지 않는다.
 */

import { useEffect } from "react";

import { isStudioViewToolsHudEventTarget } from "../project/page-shell-runtime";
import {
  isStudioMultiTouchTap,
  resolveStudioTouchTapAction,
  studioMultiTouchSpreadChangePx,
  studioMultiTouchTravelPx,
  type StudioMultiTouchPoint,
} from "../studio-cuttoon-editor/studio-touch-gesture-policy";

import type { StudioAppSettings } from "../studio-app-settings";
import type { RefObject } from "react";

const TOUCH_CONTROL_SELECTOR =
  'button, a[href], input, textarea, select, [role="slider"], [contenteditable="true"]';

/** 조작 컨트롤 위에서 시작한 손가락이 하나라도 있으면 캔버스 톡이 아니다. */
export function isStudioTouchStartOnControl(event: Pick<TouchEvent, "target" | "touches">): boolean {
  const targets: (EventTarget | null | undefined)[] = [event.target];
  for (const touch of Array.from(event.touches)) targets.push(touch.target);
  return targets.some(
    (target) => target instanceof Element && target.closest(TOUCH_CONTROL_SELECTOR) !== null,
  );
}

/** 제스처가 부를 동작. 호스트가 매 렌더 갱신하는 ref 로 넘어와 최신 클로저를 본다. */
export type StudioMobileHistoryGestureActions = {
  undo: () => void;
  /** 없으면 세 손가락 '다시'는 아무것도 하지 않고 브라우저 기본 동작도 막지 않는다. */
  redo?: () => void;
  toggleUi: () => void;
};

export function useStudioMobileHistoryTouchGestures({
  surfaceRef,
  canvasPointerGestureIsOwned,
  appSettingsRef,
  gestureRef,
}: {
  readonly surfaceRef: RefObject<HTMLDivElement | null>;
  readonly canvasPointerGestureIsOwned: () => boolean;
  readonly appSettingsRef: RefObject<StudioAppSettings>;
  readonly gestureRef: RefObject<StudioMobileHistoryGestureActions>;
}): void {
  // 최신 설정과 명령은 ref에서 읽어 렌더 중에도 진행 중인 탭 후보를 유지한다.
  useEffect(() => {
    const node = surfaceRef.current;
    if (!node) return;
    let candidate: {
      count: 2 | 3 | 4;
      startedAt: number;
      ids: number[];
      start: StudioMultiTouchPoint[];
      maxTravelPx: number;
      maxSpreadChangePx: number;
    } | null = null;
    const onTouchStart = (event: TouchEvent) => {
      if (isStudioViewToolsHudEventTarget(event.target) || isStudioTouchStartOnControl(event)) {
        candidate = null;
        return;
      }
      if (canvasPointerGestureIsOwned()) {
        candidate = null;
        return;
      }
      if (event.touches.length !== 2 && event.touches.length !== 3 && event.touches.length !== 4) {
        candidate = null;
        return;
      }
      if (!resolveStudioTouchTapAction(event.touches.length, appSettingsRef.current.touch)) {
        candidate = null;
        return;
      }
      const touches = Array.from(event.touches);
      const start = touches.map((touch) => ({ x: touch.clientX, y: touch.clientY }));
      candidate = {
        count: event.touches.length,
        startedAt: candidate?.startedAt ?? performance.now(),
        ids: touches.map((touch) => touch.identifier),
        start,
        maxTravelPx: 0,
        maxSpreadChangePx: 0,
      };
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!candidate || canvasPointerGestureIsOwned() || event.touches.length !== candidate.count) {
        candidate = null;
        return;
      }
      const byId = new Map(Array.from(event.touches).map((touch) => [touch.identifier, touch]));
      const latest: StudioMultiTouchPoint[] = [];
      for (const id of candidate.ids) {
        const touch = byId.get(id);
        if (!touch) {
          candidate = null;
          return;
        }
        latest.push({ x: touch.clientX, y: touch.clientY });
      }
      candidate.maxTravelPx = Math.max(candidate.maxTravelPx, studioMultiTouchTravelPx(candidate.start, latest));
      candidate.maxSpreadChangePx = Math.max(
        candidate.maxSpreadChangePx,
        studioMultiTouchSpreadChangePx(candidate.start, latest),
      );
    };
    const onTouchEnd = (event: TouchEvent) => {
      if (!candidate) return;
      if (event.touches.length > 0) return;
      const finished = candidate;
      candidate = null;
      const completed = isStudioMultiTouchTap({
        durationMs: performance.now() - finished.startedAt,
        start: finished.start,
        maxTravelPx: finished.maxTravelPx,
        maxSpreadChangePx: finished.maxSpreadChangePx,
      });
      if (!completed || event.defaultPrevented || canvasPointerGestureIsOwned()) return;
      const action = resolveStudioTouchTapAction(finished.count, appSettingsRef.current.touch);
      if (!action) return;
      const actions = gestureRef.current;
      if (action === "redo" && !actions.redo) return;
      if (event.cancelable) event.preventDefault();
      if (action === "undo") actions.undo();
      else if (action === "redo") actions.redo?.();
      else gestureRef.current.toggleUi();
      if (typeof globalThis.navigator?.vibrate === "function") globalThis.navigator.vibrate(8);
    };
    const onTouchCancel = () => {
      candidate = null;
    };
    node.addEventListener("touchstart", onTouchStart, { passive: true });
    node.addEventListener("touchmove", onTouchMove, { passive: true });
    node.addEventListener("touchend", onTouchEnd, { passive: false });
    node.addEventListener("touchcancel", onTouchCancel, { passive: true });
    return () => {
      node.removeEventListener("touchstart", onTouchStart);
      node.removeEventListener("touchmove", onTouchMove);
      node.removeEventListener("touchend", onTouchEnd);
      node.removeEventListener("touchcancel", onTouchCancel);
    };
  }, [canvasPointerGestureIsOwned, surfaceRef, appSettingsRef, gestureRef]);
}
