/** 색상환에서 색조를, 안쪽 사각형에서 채도와 명도를 조절한다. */
import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { hexToHsv, hsvToHex, type HsvColor } from "../studio-color-harmony-engine";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./studio-color-disc.css";

export interface StudioColorDiscPickerProps {
  readonly value: string;
  readonly onChange: (hex: string) => void;
  readonly size?: number;
  readonly className?: string;
}

const percent = (value: number) => Math.max(0, Math.min(100, Math.round(value * 10) / 10));

export function StudioColorDiscPicker({
  value,
  onChange,
  size = 210,
  className,
}: StudioColorDiscPickerProps) {
  const bt = useBilingual("studio.colorPicker");
  const [hsv, setHsv] = useState<HsvColor>(() => hexToHsv(value));
  const drag = useRef<{ pointerId: number; target: HTMLButtonElement; hsv: HsvColor; color: string } | null>(null);
  const keys = useId();

  useEffect(() => {
    const next = hexToHsv(value);
    setHsv((prev) => {
      // 직접 고른 HSV를 HEX 반올림 오차로 덮지 않는다. 검정에서 밝기를 되돌릴 때도 색조와 채도를 유지한다.
      if (hsvToHex(prev.h, prev.s, prev.v) === value.toLowerCase()) return prev;
      if (next.v === 0) return { ...next, h: prev.h, s: prev.s };
      return next.s === 0 ? { ...next, h: prev.h } : next;
    });
  }, [value]);

  const publish = (next: HsvColor) => {
    setHsv(next);
    onChange(hsvToHex(next.h, next.s, next.v));
  };

  function updateFromPointer(event: PointerEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = (event.clientX - rect.left) / rect.width;
    const y = (event.clientY - rect.top) / rect.height;
    if (event.currentTarget.dataset.svBox) {
      publish({ ...hsv, s: percent(Math.round(x * 100)), v: percent(Math.round((1 - y) * 100)) });
    } else {
      const angle = Math.atan2(y - 0.5, x - 0.5) * 180 / Math.PI;
      publish({ ...hsv, h: (Math.round(angle) + 360) % 360 });
    }
  }

  function finishPointer(event: PointerEvent<HTMLButtonElement>) {
    const start = drag.current;
    if (!start || start.pointerId !== event.pointerId) return;
    drag.current = null;
    if (start.target.hasPointerCapture?.(event.pointerId)) start.target.releasePointerCapture(event.pointerId);
    if (event.type !== "pointerup") {
      setHsv(start.hsv);
      onChange(start.color);
    }
  }

  const pointerEvents = {
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button !== 0 || drag.current) return;
      drag.current = { pointerId: event.pointerId, target: event.currentTarget, hsv, color: value };
      try { event.currentTarget.setPointerCapture?.(event.pointerId); }
      catch { /* 포인터 캡처가 없는 웹뷰에서도 영역 안에서 선택할 수 있다. */ }
      updateFromPointer(event);
    },
    onPointerMove(event: PointerEvent<HTMLButtonElement>) {
      const start = drag.current;
      if (start && start.pointerId === event.pointerId && start.target === event.currentTarget) updateFromPointer(event);
    },
    // 정상 종료 후 따라오는 캡처 해제 이벤트는 이미 비운 drag를 다시 취소하지 않는다.
    onPointerUp: finishPointer,
    onPointerCancel: finishPointer,
    onLostPointerCapture: finishPointer,
  };

  function handleKeys(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return;
    const { key, shiftKey } = event;
    const isBox = Boolean(event.currentTarget.dataset.svBox);
    const step = shiftKey ? (isBox ? 10 : 15) : 2;
    const horizontal = key === "ArrowRight" ? step : key === "ArrowLeft" ? -step : 0;
    const vertical = key === "ArrowUp" ? step : key === "ArrowDown" ? -step : 0;
    if (!horizontal && !vertical && key !== "Home" && key !== "End") return;
    event.preventDefault();
    event.stopPropagation();
    if (isBox) {
      const v = key === "Home" ? 0 : key === "End" ? 100 : percent(hsv.v + vertical);
      publish({ ...hsv, s: percent(hsv.s + horizontal), v });
    } else {
      const h = key === "Home" ? 0 : key === "End" ? 360 : Math.round((hsv.h + horizontal + vertical + 360) * 10) % 3600 / 10;
      publish({ ...hsv, h });
    }
  }

  const angle = hsv.h * Math.PI / 180;
  const pureHue = `hsl(${hsv.h} 100% 50%)`;
  const color = hsvToHex(hsv.h, hsv.s, hsv.v);

  return (
    <div className="flex min-w-0 flex-col items-center gap-2">
      <div data-studio-color-disc="true" className={`relative mx-auto aspect-square w-full ${className ?? ""}`}
        style={{ maxWidth: size }}>
        <button type="button" role="slider" className="studio-color-hue"
          aria-label={bt("색상환 색조 각도", "Hue on the wheel")}
          aria-valuemin={0} aria-valuemax={360} aria-valuenow={hsv.h}
          aria-valuetext={formatI18nTemplate(bt("{angle}도", "{angle} degrees"), { angle: hsv.h })}
          onKeyDown={handleKeys} {...pointerEvents}>
          <span aria-hidden="true" className="studio-color-marker"
            style={{ left: `${50 + Math.cos(angle) * 44.25}%`, top: `${50 + Math.sin(angle) * 44.25}%`, backgroundColor: pureHue }} />
        </button>
        <button type="button" role="slider" data-sv-box="true" className="studio-color-sv"
          style={{ color: pureHue }}
          aria-label={bt("명도 및 채도 선택기", "Brightness and saturation")} aria-describedby={keys}
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={hsv.v}
          aria-valuetext={formatI18nTemplate(bt("채도 {s}%, 명도 {v}%", "Saturation {s}%, brightness {v}%"), { s: hsv.s, v: hsv.v })}
          onKeyDown={handleKeys} {...pointerEvents}>
          <span aria-hidden="true" className="studio-color-marker"
            style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%`, backgroundColor: color }} />
        </button>
      </div>
      <span id={keys} className="sr-only">
        {bt("좌우 방향키로 채도, 위아래 방향키로 명도를 바꿔요. Shift를 누르면 크게 바뀌어요.",
          "Left and right adjust saturation. Up and down adjust brightness. Hold Shift for larger steps.")}
      </span>
      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs tabular-nums text-fg-2">
        <span className="studio-color-sample size-4 rounded-full border border-line-strong" aria-hidden="true" style={{ backgroundColor: color }} />
        <span>H {hsv.h}°</span><span>S {hsv.s}%</span><span>V {hsv.v}%</span>
      </div>
    </div>
  );
}
