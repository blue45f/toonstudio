/**
 * 실캔버스 에디터(`StudioCuttoonEditorHost`)와 하드웨어 커맨드 버스를 연결하는 어댑터.
 *
 * - `StudioCuttoonEditorHost.tsx`의 줄 수와 초기 번들 증가를 최소화하기 위해 모든 명령 분기와
 *   스트로크 포커스 동기화를 이 모듈에 격리한다.
 * - `studio-stroke-focus-activity`를 구독해 펜 다운 시 버스 스트로크 가드를 자동 동기화하고,
 *   스트로크 종료 직후 보류된 파괴적 명령이 안전하게 플러시되도록 보장한다.
 */

import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import type { DrawMode } from "../workspace/editor-tool-model";
import {
  studioStrokeFocusActivitySnapshot,
  subscribeStudioStrokeFocusActivity,
} from "../studio-stroke-focus-activity";
import { STUDIO_VIEW_ZOOM_MAX, STUDIO_VIEW_ZOOM_MIN } from "../studio-view-controls";
import {
  attachQrMobileRemoteBroadcastChannel,
  formatHardwareCommandSummaryKo,
  isDestructiveHardwareCommand,
  notifyHardwareBusStrokeState,
  subscribeStudioHardwareCommands,
  type StudioHardwareCommand,
} from "./studio-hardware-command-bus";

const MIN_BRUSH_SIZE_PX = 1;
const MAX_BRUSH_SIZE_PX = 500;
const MIN_BRUSH_OPACITY = 0.05;

export interface StudioHardwareTargetLayer {
  readonly id: string;
  readonly opacity?: number;
  readonly hidden?: boolean;
}

export interface StudioEditorHardwareBridgeActions {
  readonly setStrokeWidth: Dispatch<SetStateAction<number>>;
  readonly setZoom: Dispatch<SetStateAction<number>>;
  readonly rotateCanvasView: (direction: "left" | "right") => void;
  readonly setBrushOpacity: Dispatch<SetStateAction<number>>;
  readonly selected: StudioHardwareTargetLayer | null | undefined;
  readonly activeElementsRef?: MutableRefObject<readonly StudioHardwareTargetLayer[]>;
  readonly patchEl: (
    id: string,
    patch: { readonly opacity?: number; readonly hidden?: boolean },
  ) => boolean;
  readonly companionHistoryHandlerRef: MutableRefObject<(action: "undo" | "redo") => void>;
  readonly setEyedropperActive: Dispatch<SetStateAction<boolean>>;
  readonly disarmAllPixelTools?: () => void;
  readonly activatePrimaryCanvasTool: (tool: "select" | "draw", drawMode?: DrawMode) => void;
  readonly hasActiveStroke?: () => boolean;
  readonly announceShortcut?: (message: string) => void;
  readonly enableQrBroadcastChannel?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function roundToTwoDecimals(value: number): number {
  return Math.round(value * 100) / 100;
}

function resolveTargetLayer(
  actions: StudioEditorHardwareBridgeActions,
): StudioHardwareTargetLayer | null {
  if (actions.selected) return actions.selected;
  const list = actions.activeElementsRef?.current;
  if (!list || list.length === 0) return null;
  return list[list.length - 1] ?? null;
}

/** 단일 하드웨어 커맨드를 실캔버스 에디터 상태와 액션에 적용한다. */
export function applyStudioHardwareCommandToEditor(
  command: StudioHardwareCommand,
  actions: StudioEditorHardwareBridgeActions,
): boolean {
  // 터치 드로잉 등 focus-activity 바깥의 활성 스트로크도 2차 방어선으로 보호한다.
  if (actions.hasActiveStroke?.() && isDestructiveHardwareCommand(command)) {
    return false;
  }

  switch (command.kind) {
    case "brush-size-delta": {
      actions.setStrokeWidth((current) =>
        clamp(Math.round(current + command.deltaPx), MIN_BRUSH_SIZE_PX, MAX_BRUSH_SIZE_PX),
      );
      actions.announceShortcut?.(formatHardwareCommandSummaryKo(command));
      return true;
    }
    case "canvas-zoom-delta": {
      const deltaFactor = command.deltaPercent / 100;
      actions.setZoom((current) =>
        roundToTwoDecimals(clamp(current + deltaFactor, STUDIO_VIEW_ZOOM_MIN, STUDIO_VIEW_ZOOM_MAX)),
      );
      actions.announceShortcut?.(formatHardwareCommandSummaryKo(command));
      return true;
    }
    case "canvas-rotate-delta": {
      if (!Number.isFinite(command.deltaDeg) || command.deltaDeg === 0) return false;
      const direction: "left" | "right" = command.deltaDeg > 0 ? "right" : "left";
      const steps = clamp(Math.round(Math.abs(command.deltaDeg) / 90), 1, 3);
      for (let i = 0; i < steps; i += 1) {
        actions.rotateCanvasView(direction);
      }
      return true;
    }
    case "layer-opacity-delta": {
      const deltaUnit = command.deltaPercent / 100;
      const target = actions.selected ?? null;
      if (target) {
        const baseOpacity = typeof target.opacity === "number" ? target.opacity : 1;
        const nextOpacity = roundToTwoDecimals(clamp(baseOpacity + deltaUnit, 0, 1));
        const applied = actions.patchEl(target.id, { opacity: nextOpacity });
        if (applied) {
          actions.announceShortcut?.(`레이어 불투명도 ${Math.round(nextOpacity * 100)}%`);
        }
        return applied;
      }
      actions.setBrushOpacity((current) =>
        roundToTwoDecimals(clamp(current + deltaUnit, MIN_BRUSH_OPACITY, 1)),
      );
      actions.announceShortcut?.(formatHardwareCommandSummaryKo(command));
      return true;
    }
    case "toggle-layer-visibility": {
      const target = resolveTargetLayer(actions);
      if (!target) return false;
      const nextHidden = !(target.hidden === true);
      const applied = actions.patchEl(target.id, { hidden: nextHidden });
      if (applied) {
        actions.announceShortcut?.(nextHidden ? "현재 레이어 숨김" : "현재 레이어 표시");
      }
      return applied;
    }
    case "history-undo": {
      actions.companionHistoryHandlerRef.current("undo");
      return true;
    }
    case "history-redo": {
      actions.companionHistoryHandlerRef.current("redo");
      return true;
    }
    case "activate-eyedropper": {
      actions.disarmAllPixelTools?.();
      actions.setEyedropperActive((prev) => !prev);
      actions.announceShortcut?.("스포이드 전환");
      return true;
    }
    case "activate-tool": {
      actions.disarmAllPixelTools?.();
      if (command.tool === "select") {
        actions.activatePrimaryCanvasTool("select");
      } else {
        actions.activatePrimaryCanvasTool("draw", command.tool);
      }
      actions.announceShortcut?.(formatHardwareCommandSummaryKo(command));
      return true;
    }
    case "palette-swatch":
    case "light-angle": {
      actions.announceShortcut?.(formatHardwareCommandSummaryKo(command));
      return true;
    }
  }
}

/**
 * 하드웨어 커맨드 버스·스트로크 포커스·QR 리모컨 채널 구독을 묶어 연결하고 단일 해제 함수를 반환한다.
 */
export function bindStudioEditorHardwareCommandBus(
  getActions: () => StudioEditorHardwareBridgeActions,
): () => void {
  const syncStrokeFocus = (): void => {
    notifyHardwareBusStrokeState(studioStrokeFocusActivitySnapshot() === "drawing");
  };
  syncStrokeFocus();

  const unsubscribeStroke = subscribeStudioStrokeFocusActivity(syncStrokeFocus);
  const unsubscribeCommands = subscribeStudioHardwareCommands((command) => {
    applyStudioHardwareCommandToEditor(command, getActions());
  });
  const enableQr = getActions().enableQrBroadcastChannel !== false;
  const detachQrChannel = enableQr ? attachQrMobileRemoteBroadcastChannel() : () => undefined;

  return () => {
    detachQrChannel();
    unsubscribeCommands();
    unsubscribeStroke();
    notifyHardwareBusStrokeState(false);
  };
}

/** `StudioCuttoonEditorHost` 마운트 수명 동안 하드웨어 커맨드 버스를 최신 핸들러 ref에 안정적으로 연결한다. */
export function useStudioEditorHardwareCommandBridge(
  actions: StudioEditorHardwareBridgeActions,
): void {
  const actionsRef = useRef(actions);
  actionsRef.current = actions;

  useEffect(() => bindStudioEditorHardwareCommandBus(() => actionsRef.current), []);
}
