/**
 * 픽셀 붓(문지르기·닷지/번·혼색·마스크·복구·히스토리)의 한 획을 한 접촉이 쥐게 한다.
 *
 * 펜 도구와 같은 규칙이다(`studio-cuttoon-stroke-interruption-guard`).
 * - 손가락으로 긋던 획에 손가락이 더해지면 화면을 키우거나 옮기려는 것이다. 획을 거두고 비켜선다.
 * - 펜으로 긋는 동안 닿은 손바닥은 무시한다. 손바닥이 먼저 닿았으면 뒤에 온 펜이 새로 긋는다.
 * - 포인터를 붙잡아 캔버스 밖으로 나가도 같은 획으로 잇는다. 붙잡지 않으면 밖에서 떼는 것을 놓쳐, 다시 들어왔을 때 누르지
 *   않아도 획이 이어진다.
 * - 브라우저가 접촉을 끊으면 손가락 획은 거두고(화면 이동이나 손바닥으로 본 것이다), 펜 획은 그은 데까지 남긴다.
 */
import { handleStudioStagePointerRetouchAndMaskUp } from "./studio-cuttoon-stage-pointers-up-retouch";

import type { StudioStageLike } from "../canvas/studio-stage-handle-types";
import type { StudioCuttoonStagePointersHost } from "./studio-cuttoon-stage-pointers-types";

export interface StudioPixelBrushContact {
  readonly pointerId: number;
  readonly pointerType: string;
  readonly stopWatching: () => void;
}

/** 긋고 있는 획의 ref 와 그 획의 화면 표시를 지우는 함수. */
const BRUSH_DRAGS = [
  ["smudgeDragRef", "clearPaintRetouchStrokePreview"],
  ["dodgeBurnDragRef", "clearPaintRetouchStrokePreview"],
  ["wetMixDragRef", "clearPaintRetouchStrokePreview"],
  ["quickMaskDragRef", "clearQuickMaskDragPreview"],
  ["layerMaskDragRef", "clearLayerMaskDragPreview"],
  ["filterMaskDragRef", "clearFilterMaskDragPreview"],
  ["healCloneDragRef", "clearHealCloneDragPreview"],
  ["historyBrushDragRef", "clearHistoryBrushDragPreview"],
] as const;

const ARMED = [
  "smudgeArmed", "dodgeBurnArmed", "wetMixArmed", "liquifyArmed", "quickMaskArmed", "layerMaskPaintArmed",
  "filterMaskPaintArmed", "healCloneArmed", "historyBrushArmed",
] as const;

export function createStudioPixelBrushContact(h: StudioCuttoonStagePointersHost) {
  const drawing = (): boolean => BRUSH_DRAGS.some(([drag]) => h[drag]?.current);
  const contact = (): StudioPixelBrushContact | null => h.pixelBrushContactRef?.current ?? null;
  const letGo = (): void => {
    contact()?.stopWatching();
    if (h.pixelBrushContactRef) h.pixelBrushContactRef.current = null;
  };
  /** 그은 데까지 저장한다. */
  const finish = (): void => {
    letGo();
    handleStudioStagePointerRetouchAndMaskUp(h);
  };
  /** 저장하지 않고 화면 표시까지 거둔다. */
  const drop = (): void => {
    letGo();
    const heal = h.healCloneDragRef?.current;
    if (heal) h.healCloneOffsetRef.current = heal.previousOffset ?? null;
    for (const [drag, clear] of BRUSH_DRAGS) {
      if (!h[drag]?.current) continue;
      h[drag].current = null;
      h[clear]();
    }
  };

  return {
    /** 새 접촉을 붓이 가로챘으면 true. 그러면 이 접촉으로는 아무것도 시작하지 않는다. */
    interceptDown(event: PointerEvent): boolean {
      const touching = event.pointerType === "touch";
      const held = contact();
      if (drawing() && held) {
        // 떼는 것을 놓친 포인터가 다시 눌렸다. 앞 획을 끝내고 새로 시작한다.
        if (held.pointerId === event.pointerId) finish();
        else if (held.pointerType !== "touch") return true;
        else {
          drop();
          if (touching) return true;
        }
      }
      return touching && ARMED.some((armed) => h[armed]) && h.appSettingsRef.current.touch.oneFingerDrag !== "draw";
    },
    /** 방금 시작한 획을 이 접촉이 쥔다. */
    hold(event: PointerEvent, stage: StudioStageLike | null): void {
      if (!drawing() || !h.pixelBrushContactRef) return;
      letGo();
      const surface = stage?.getContent() ?? null;
      const interrupted = (cancel: PointerEvent) => {
        if (cancel.pointerId !== event.pointerId || !drawing()) return;
        if (event.pointerType === "touch") drop();
        else finish();
      };
      surface?.addEventListener("pointercancel", interrupted);
      h.pixelBrushContactRef.current = {
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        stopWatching: () => surface?.removeEventListener("pointercancel", interrupted),
      };
      try {
        surface?.setPointerCapture(event.pointerId);
      } catch {
        // 이미 사라진 포인터다. 눌리지 않은 움직임이 오면 그때 끝낸다.
      }
    },
    /** 긋고 있는 획의 것이 아닌 움직임을 막는다. 떼는 것을 놓쳤으면 여기서 획을 끝낸다. */
    interceptMove(event: PointerEvent): boolean {
      const held = contact();
      if (!held || !drawing()) return false;
      if (held.pointerId !== event.pointerId) return true;
      if (held.pointerType === "touch" || event.buttons !== 0) return false;
      finish();
      return true;
    },
    /** 긋고 있는 획의 것이 아닌 떼기를 막는다. */
    interceptUp(event: PointerEvent): boolean {
      const held = contact();
      if (!held) return false;
      if (drawing() && held.pointerId !== event.pointerId) return true;
      letGo();
      return false;
    },
  };
}
