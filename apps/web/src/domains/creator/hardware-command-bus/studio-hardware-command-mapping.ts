/** 기기 패널에서만 쓰는 입력 변환. 편집기의 동기 버스 수명과 분리한다. */

import type { LeftHandStudioActionId } from "../drawing/studio-webhid-left-hand-device";
import type {
  WatchCompanionRouteResult,
  WatchCompanionStudioState,
} from "../spatial-device-routing/mac-ipad-watch-companion";

import type { StudioHardwareCommand } from "./studio-hardware-command-bus";

const clampNumber = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** WebHID 왼손 리모컨 액션 ID와 변화량을 정규 캔버스 커맨드로 결정적 변환한다. */
export function mapLeftHandHidActionToHardwareCommand(
  actionId: LeftHandStudioActionId,
  delta?: number,
): StudioHardwareCommand | null {
  if (delta !== undefined && (!Number.isFinite(delta) || delta === 0)) return null;
  switch (actionId) {
    case "brush.size+":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: clampNumber(Math.round(Math.abs(delta ?? 1)), 1, 100), source: "webhid-left-hand" });
    case "brush.size-":
      return Object.freeze({ kind: "brush-size-delta", deltaPx: -clampNumber(Math.round(Math.abs(delta ?? 1)), 1, 100), source: "webhid-left-hand" });
    case "canvas.rotate": {
      const deg = clampNumber(Math.round(delta ?? 15), -180, 180);
      return deg === 0 ? null : Object.freeze({ kind: "canvas-rotate-delta", deltaDeg: deg, source: "webhid-left-hand" });
    }
    case "history.undo":
      return Object.freeze({ kind: "history-undo", source: "webhid-left-hand" });
    case "history.redo":
      return Object.freeze({ kind: "history-redo", source: "webhid-left-hand" });
    case "eyedropper":
      return Object.freeze({ kind: "activate-eyedropper", source: "webhid-left-hand" });
    default:
      return null;
  }
}

/** 워치 BLE 컴패니언 라우팅 결과를 이전 상태 대비 실캔버스 커맨드로 변환한다. */
export function mapWatchRouteResultToHardwareCommand(
  prevState: WatchCompanionStudioState,
  routeResult: WatchCompanionRouteResult,
): StudioHardwareCommand | null {
  if (!routeResult.handled) return null;
  switch (routeResult.action) {
    case "adjust-brush-size": {
      const deltaPx = Math.round(routeResult.nextState.brushSizePx - prevState.brushSizePx);
      return Number.isFinite(deltaPx) && deltaPx !== 0 ? Object.freeze({ kind: "brush-size-delta", deltaPx, source: "watch-ble" }) : null;
    }
    case "adjust-canvas-zoom": {
      const deltaPercent = Math.round(routeResult.nextState.canvasZoomPercent - prevState.canvasZoomPercent);
      return Number.isFinite(deltaPercent) && deltaPercent !== 0 ? Object.freeze({ kind: "canvas-zoom-delta", deltaPercent, source: "watch-ble" }) : null;
    }
    case "adjust-layer-opacity": {
      const deltaPercent = Math.round(routeResult.nextState.layerOpacityPercent - prevState.layerOpacityPercent);
      return Number.isFinite(deltaPercent) && deltaPercent !== 0 ? Object.freeze({ kind: "layer-opacity-delta", deltaPercent, source: "watch-ble" }) : null;
    }
    case "toggle-layer-visibility":
      return Object.freeze({ kind: "toggle-layer-visibility", source: "watch-ble" });
    case "history-undo":
      return Object.freeze({ kind: "history-undo", source: "watch-ble" });
    case "history-redo":
      return Object.freeze({ kind: "history-redo", source: "watch-ble" });
    case "scrub-timeline":
    case "cycle-crown-mode":
    case "noop":
    default:
      return null;
  }
}
