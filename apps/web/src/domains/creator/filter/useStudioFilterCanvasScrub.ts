/**
 * 필터 대화상자 스크림의 캔버스 끌기 조절. studio-filter-canvas-scrub.ts 의 계산을 포인터 입력에 잇는다.
 *
 * 스크림(배경 버튼)은 여전히 화면 전체를 덮는 클릭 캐처다. 캔버스 구멍 안에서 눌러도 끌기 문턱을 넘지 않고 떼면 예전처럼
 * 대화상자를 닫는다. 문턱을 넘으면 포인터를 잡고 주 매개변수를 바꾸며, 뗀 뒤 이어지는 클릭은 삼킨다. 한 번 끈 것은 같은
 * 묶음 키로 기록해 실행 취소 한 걸음이 된다. 적용 중이거나 캔버스 미리보기가 꺼져 구멍이 없으면 끌기를 쓰지 않는다.
 */
import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

import {
  STUDIO_FILTER_CANVAS_SCRUB_THRESHOLD_PX,
  studioFilterCanvasScrubDraft,
  studioFilterCanvasScrubReadout,
  studioFilterCanvasScrubTarget,
} from "./studio-filter-canvas-scrub";

import type { StudioFilterDraft } from "./studio-filter-menu";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export interface StudioFilterCanvasScrubRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface ScrubGesture {
  readonly pointerId: number;
  readonly startX: number;
  readonly startY: number;
  readonly start: StudioFilterDraft;
  readonly mergeKey: string;
  active: boolean;
}

export interface StudioFilterCanvasScrubOptions {
  readonly cutout: StudioFilterCanvasScrubRect | null;
  readonly draft: StudioFilterDraft;
  readonly disabled: boolean;
  readonly onChange: (draft: StudioFilterDraft, mergeKey: string) => void;
  readonly onClose: () => void;
}

export function useStudioFilterCanvasScrub({ cutout, draft, disabled, onChange, onClose }: StudioFilterCanvasScrubOptions) {
  const bt = useBilingual("studio.filterDialog");
  const gesture = useRef<ScrubGesture | null>(null);
  const swallowClick = useRef(false);
  const gestureCount = useRef(0);
  const [scrubbing, setScrubbing] = useState(false);
  const target = cutout && !disabled ? studioFilterCanvasScrubTarget(draft) : null;

  const end = (event: ReactPointerEvent<HTMLElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    if (!current.active) return;
    swallowClick.current = true;
    setScrubbing(false);
    if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };

  const handlers = {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      swallowClick.current = false;
      if (!target || !cutout || event.button !== 0 || gesture.current) return;
      const { clientX: x, clientY: y } = event;
      if (x < cutout.left || x > cutout.left + cutout.width || y < cutout.top || y > cutout.top + cutout.height) return;
      gestureCount.current += 1;
      gesture.current = { pointerId: event.pointerId, startX: x, startY: y, start: draft, mergeKey: `canvas-scrub:${gestureCount.current}`, active: false };
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const current = gesture.current;
      // 끄는 도중 적용이 시작되면(잠김) 더는 값을 바꾸지 않는다.
      if (!current || current.pointerId !== event.pointerId || !cutout || !target) return;
      const dx = event.clientX - current.startX;
      const dy = event.clientY - current.startY;
      if (!current.active) {
        if (Math.hypot(dx, dy) <= STUDIO_FILTER_CANVAS_SCRUB_THRESHOLD_PX) return;
        current.active = true;
        setScrubbing(true);
        event.currentTarget.setPointerCapture?.(event.pointerId);
      }
      const next = studioFilterCanvasScrubDraft(current.start, dx, dy, cutout.width);
      if (next) onChange(next, current.mergeKey);
    },
    onPointerUp: end,
    onPointerCancel: end,
    onClick: () => {
      if (swallowClick.current) {
        swallowClick.current = false;
        return;
      }
      onClose();
    },
  };
  return { handlers, target, readout: scrubbing ? studioFilterCanvasScrubReadout(draft, bt) : null };
}
