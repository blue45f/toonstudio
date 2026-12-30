import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import {
  hexToHsv,
  hsvToHex,
  type HsvColor,
} from "../studio-color-harmony-engine";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import "./studio-color-disc.css";

export interface StudioColorQuickPickerProps {
  readonly value: string;
  readonly onPreview: (hex: string) => void;
  readonly onCommit?: (hex: string) => void;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

export function StudioColorQuickPicker({
  value,
  onPreview,
  onCommit,
}: StudioColorQuickPickerProps) {
  const [hsv, setHsv] = useState<HsvColor>(() => hexToHsv(value));
  const svRef = useRef<HTMLButtonElement>(null);
  const hsvRef = useRef(hsv);
  type Drag = { pointerId: number; hsv: HsvColor; hex: string };
  const svDragRef = useRef<Drag | null>(null);
  const hueDragRef = useRef<Drag | null>(null);
  const pendingHueRef = useRef(false);
  const latestHexRef = useRef(value);

  useEffect(() => {
    const next = hexToHsv(value);
    latestHexRef.current = value;
    const current = hsvRef.current;
    const resolved = next.v === 0
      ? { ...next, h: current.h, s: current.s }
      : next.s === 0 ? { ...next, h: current.h } : next;
    hsvRef.current = resolved;
    setHsv(resolved);
  }, [value]);

  const publish = useCallback(
    (next: HsvColor, commit = false) => {
      const normalized = {
        h: ((Math.round(next.h) % 360) + 360) % 360,
        s: clampPercent(next.s),
        v: clampPercent(next.v),
      };
      const hex = hsvToHex(normalized.h, normalized.s, normalized.v);
      latestHexRef.current = hex;
      hsvRef.current = normalized;
      setHsv(normalized);
      onPreview(hex);
      if (commit) onCommit?.(hex);
    },
    [onCommit, onPreview],
  );

  const updateSvFromPointer = useCallback(
    (clientX: number, clientY: number) => {
      const rect = svRef.current?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const x = Math.max(0, Math.min(rect.width, clientX - rect.left));
      const y = Math.max(0, Math.min(rect.height, clientY - rect.top));
      publish({
        ...hsvRef.current,
        s: (x / rect.width) * 100,
        v: (1 - y / rect.height) * 100,
      });
    },
    [publish],
  );

  function restoreDrag(drag: Drag): void {
    hsvRef.current = drag.hsv;
    latestHexRef.current = drag.hex;
    setHsv(drag.hsv);
    onPreview(drag.hex);
  }

  function capturePointer(event: PointerEvent<HTMLElement>): void {
    try { event.currentTarget.setPointerCapture?.(event.pointerId); }
    catch { /* A detached element or WebView may not support capture. */ }
  }

  function releasePointer(event: PointerEvent<HTMLElement>): void {
    try { event.currentTarget.releasePointerCapture?.(event.pointerId); }
    catch { /* Capture may already have been released by the browser. */ }
  }

  const finishSv = (event: PointerEvent<HTMLButtonElement>, cancelled = false) => {
    const drag = svDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    // Clear before release: lostpointercapture is not a second cancellation.
    svDragRef.current = null;
    if (cancelled) restoreDrag(drag);
    else {
      updateSvFromPointer(event.clientX, event.clientY);
      onCommit?.(latestHexRef.current);
    }
    releasePointer(event);
  };

  function commitHue(): void {
    if (!pendingHueRef.current) return;
    pendingHueRef.current = false;
    onCommit?.(latestHexRef.current);
  }

  function finishHue(event: PointerEvent<HTMLInputElement>, cancelled = false): void {
    const drag = hueDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    hueDragRef.current = null;
    if (cancelled) {
      pendingHueRef.current = false;
      restoreDrag(drag);
    } else commitHue();
    releasePointer(event);
  }

  const handleSvKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    const step = event.shiftKey ? 10 : 2;
    let saturation = hsv.s;
    let brightness = hsv.v;
    if (event.key === "ArrowLeft") saturation -= step;
    else if (event.key === "ArrowRight") saturation += step;
    else if (event.key === "ArrowDown") brightness -= step;
    else if (event.key === "ArrowUp") brightness += step;
    else return;
    event.preventDefault();
    event.stopPropagation();
    publish({ ...hsv, s: saturation, v: brightness }, true);
  };

  const bt = useBilingual("studio.colorPicker");
  const pureHue = `hsl(${hsv.h} 100% 50%)`;

  return (
    <div className="space-y-2 px-2 pt-2" data-studio-quick-color-picker="true" data-studio-shortcut-boundary="true">
      <button
        ref={svRef}
        type="button"
        role="slider"
        aria-label={bt("채도와 명도", "Saturation and brightness")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(hsv.v)}
        aria-valuetext={formatI18nTemplate(bt("채도 {s}%, 명도 {v}%", "Saturation {s}%, brightness {v}%"), { s: Math.round(hsv.s), v: Math.round(hsv.v) })}
        onPointerDown={(event) => {
          if (event.button !== 0 || svDragRef.current || hueDragRef.current) return;
          svDragRef.current = { pointerId: event.pointerId, hsv: { ...hsvRef.current }, hex: latestHexRef.current };
          capturePointer(event);
          updateSvFromPointer(event.clientX, event.clientY);
        }}
        onPointerMove={(event) => {
          if (svDragRef.current?.pointerId === event.pointerId) updateSvFromPointer(event.clientX, event.clientY);
        }}
        onPointerUp={(event) => finishSv(event)}
        onPointerCancel={(event) => finishSv(event, true)}
        onLostPointerCapture={(event) => finishSv(event, true)}
        onKeyDown={handleSvKeyDown}
        className="studio-color-sv relative h-36 w-full touch-none"
        style={{ color: pureHue }}
      >
        <span aria-hidden="true" className="studio-color-marker"
          style={{ left: `${hsv.s}%`, top: `${100 - hsv.v}%`, backgroundColor: value }} />
      </button>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-xs font-medium text-fg-3">
          <span>{bt("색조", "Hue")}</span>
          <span className="font-mono tabular-nums">H {Math.round(hsv.h)}° · S {Math.round(hsv.s)} · V {Math.round(hsv.v)}</span>
        </div>
        <input
          type="range"
          min={0}
          max={359}
          step={1}
          value={Math.round(hsv.h)}
          aria-label={bt("빠른 색조", "Hue")}
          onPointerDown={(event) => {
            if (event.button !== 0 || svDragRef.current || hueDragRef.current) return;
            hueDragRef.current = { pointerId: event.pointerId, hsv: { ...hsvRef.current }, hex: latestHexRef.current };
            capturePointer(event);
          }}
          onChange={(event) => {
            pendingHueRef.current = true;
            publish({ ...hsvRef.current, h: Number(event.currentTarget.value) });
          }}
          onPointerUp={(event) => finishHue(event)}
          onPointerCancel={(event) => finishHue(event, true)}
          onLostPointerCapture={(event) => finishHue(event, true)}
          onKeyDown={(event) => {
            if (event.key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown"].includes(event.key)) event.stopPropagation();
          }}
          onKeyUp={(event) => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown"].includes(event.key)) {
              event.stopPropagation();
              commitHue();
            }
          }}
          onBlur={() => { if (!hueDragRef.current) commitHue(); }}
          className="studio-color-hue-range h-11 w-full touch-none cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />
      </div>
    </div>
  );
}
