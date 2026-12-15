import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Maximize2, Minimize2, PanelLeftClose, Pin, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState, type RefObject } from "react";
import type { StudioFloatingSurfaceDock, StudioFloatingSurfaceLayout, StudioFloatingSurfaceRect, StudioFloatingSurfaceSizePreset } from "../inspector/floating-surface";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { cn } from "@/shared/lib/utils";

export interface StudioWorkspaceRegionMenuProps {
  readonly label: string;
  readonly buttonClass: string;
  readonly choices: readonly (readonly [StudioFloatingSurfaceDock, string])[];
  readonly layout: StudioFloatingSurfaceLayout;
  readonly setLayout: (layout: StudioFloatingSurfaceLayout) => void;
  readonly changeDetached: (value: boolean) => void;
  readonly move: (dx: number, dy: number) => void;
  readonly minWidth: number; readonly maxWidth: number;
  readonly minHeight: number; readonly maxHeight: number;
  readonly viewport: { width: number; height: number; insetTop: number };
  readonly insetTop: number;
  readonly rect: StudioFloatingSurfaceRect;
  readonly floating: boolean;
  readonly compact: boolean;
  readonly menuButtonRef: RefObject<HTMLButtonElement | null>;
  readonly onClose: () => void;
  readonly onResize: (width: number, height: number) => void;
  readonly onResizePreset: (preset: StudioFloatingSurfaceSizePreset) => void;
  readonly attach: () => void; readonly reset: () => void;
  readonly authority: string;
}

export function StudioWorkspaceRegionMenu({ label, buttonClass, choices, layout, setLayout, changeDetached, move, minWidth, maxWidth, minHeight, maxHeight, viewport, insetTop, rect, floating, compact, menuButtonRef, onClose, onResize, onResizePreset, attach, reset, authority }: StudioWorkspaceRegionMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [widthInput, setWidthInput] = useState(() => String(Math.round(rect.width)));
  const [heightInput, setHeightInput] = useState(() => String(Math.round(rect.height)));
  useEffect(() => {
    const close = (event: globalThis.PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target) && !menuButtonRef.current?.contains(event.target)) onClose();
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [menuButtonRef, onClose]);
  function applySize() {
    const width = Number(widthInput), height = Number(heightInput);
    if (layout.sizeLocked || !Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return;
    onResize(width, height);
  }
  return (<div ref={menuRef} role="group" aria-label={`${label} 배치 설정 옵션`}
    style={floating ? { position: "fixed", right: "auto", left: Math.max(12, Math.min(rect.x, viewport.width - 276)), top: Math.max(viewport.insetTop, Math.min(rect.y + (compact ? 84 : 44), viewport.height - 440)) } : undefined}
    className="absolute right-0 top-11 z-[70] max-h-[min(26rem,70dvh)] w-64 overflow-y-auto overscroll-contain rounded-lg border border-line-strong bg-panel p-2 text-fg shadow-2xl"
    onKeyDownCapture={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); menuButtonRef.current?.focus(); } }}>
        <p className="px-2 py-1 text-xs font-bold">드래그 없이 배치</p>
        <div className="flex flex-wrap gap-1">{choices.map(([dock, name]) => <button type="button" key={dock} className={buttonClass} disabled={layout.positionLocked}
          onClick={() => { setLayout({ ...layout, dock }); changeDetached(true); }}>{name}</button>)}</div>
        <div className="my-1 flex justify-center gap-1">{([
          [-10, 0, "왼쪽으로 이동", ArrowLeft], [0, -10, "위로 이동", ArrowUp],
          [0, 10, "아래로 이동", ArrowDown], [10, 0, "오른쪽으로 이동", ArrowRight],
        ] as const).map(([dx, dy, name, Icon]) => <button key={name} type="button" className={buttonClass} aria-label={`${label} ${name}`} disabled={layout.positionLocked} onClick={() => move(dx, dy)}><Icon size={15} aria-hidden /></button>)}</div>
        <div role="group" aria-label={`${label} 빠른 크기`} className="my-2 grid grid-cols-3 gap-1 rounded-md border border-line p-1">
          <button type="button" disabled={layout.sizeLocked} className={cn(buttonClass, "min-w-0 flex-col gap-0.5 px-1 py-1 text-xs")} aria-label={`${label} 최소 크기`} onClick={() => onResizePreset("minimum")}><Minimize2 size={14} aria-hidden />최소</button>
          <button type="button" disabled={layout.sizeLocked} className={cn(buttonClass, "min-w-0 flex-col gap-0.5 px-1 py-1 text-xs")} aria-label={`${label} 권장 크기`} onClick={() => onResizePreset("default")}><RotateCcw size={14} aria-hidden />권장</button>
          <button type="button" disabled={layout.sizeLocked} className={cn(buttonClass, "min-w-0 flex-col gap-0.5 px-1 py-1 text-xs")} aria-label={`${label} 최대 크기`} onClick={() => onResizePreset("maximum")}><Maximize2 size={14} aria-hidden />최대</button>
        </div>
        <fieldset disabled={layout.sizeLocked} className="my-2 grid grid-cols-2 gap-2 rounded-md border border-line p-2">
          <legend className="px-1 text-xs font-semibold">크기 직접 입력 · px</legend>
          <label className="text-xs">너비<input aria-label={`${label} 너비`} type="number" min={minWidth} max={Math.min(maxWidth, viewport.width - 24)} value={widthInput} onChange={event => setWidthInput(event.target.value)} className={cn("mt-1 w-full rounded border border-line bg-panel p-1", STUDIO_FOCUS_RING)} /></label>
          <label className="text-xs">높이<input aria-label={`${label} 높이`} type="number" min={minHeight} max={Math.min(maxHeight, viewport.height - insetTop - 12)} value={heightInput} onChange={event => setHeightInput(event.target.value)} className={cn("mt-1 w-full rounded border border-line bg-panel p-1", STUDIO_FOCUS_RING)} /></label>
          <button type="button" className={cn(buttonClass, "col-span-2 bg-raised")} onClick={applySize}>크기 적용</button>
        </fieldset>
        <button type="button" className={cn(buttonClass, "w-full justify-start")} aria-pressed={layout.positionLocked}
          onClick={() => setLayout({ ...layout, positionLocked: !layout.positionLocked })}><Pin size={14} aria-hidden />위치 잠금 {layout.positionLocked ? "켬" : "끔"}</button>
        <button type="button" className={cn(buttonClass, "w-full justify-start")} aria-pressed={layout.sizeLocked}
          onClick={() => setLayout({ ...layout, sizeLocked: !layout.sizeLocked })}>크기 잠금 {layout.sizeLocked ? "켬" : "끔"}</button>
        <button type="button" className={cn(buttonClass, "w-full justify-start")} onClick={attach}><PanelLeftClose size={14} aria-hidden />원래 자리로 붙이기</button>
        <button type="button" className={cn(buttonClass, "w-full justify-start")} onClick={reset}><RotateCcw size={14} aria-hidden />위치·크기·잠금 초기화</button>
        <p className="px-2 py-1 text-xs leading-relaxed text-fg-3">{authority === "sqlite-opfs" ? "위치와 크기는 이 기기에 저장돼요. 분리하거나 접은 상태까지 남기려면 배치 편집에서 ‘기기에 저장’을 누르세요." : "배치는 지금 탭에서만 유지돼요. 기기에 저장됐는지는 배치 편집에서 확인하세요."}</p>
  </div>);
}
