import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isStudioBg3dViewportControlTarget } from "./studio-bg3d-camera-application";

const button = "min-h-11 min-w-11 rounded-lg border border-line bg-card px-3 text-xs font-semibold text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-40";

export function StudioBg3dSmartPlacementButton({ active, disabledReason, viewportRef, begin }: {
  readonly active: boolean; readonly disabledReason: string | null; readonly viewportRef: RefObject<HTMLElement | null>; readonly begin: () => boolean;
}) {
  const bt = useBilingual("StudioBg3dSmartPlacementButton"), [menu, setMenu] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null), actionRef = useRef<HTMLButtonElement>(null), live = useRef({ active, disabledReason, begin });
  live.current = { active, disabledReason, begin };
  useEffect(() => {
    const viewport = viewportRef.current; if (!viewport) return;
    const open = (event: MouseEvent) => {
      if (event.defaultPrevented || live.current.active || live.current.disabledReason || isStudioBg3dViewportControlTarget(event.target)) return;
      const rect = viewport.getBoundingClientRect(); event.preventDefault(); event.stopPropagation();
      setMenu({ x: Math.max(0, Math.min(rect.width - 224, event.clientX - rect.left)), y: Math.max(0, Math.min(rect.height - 64, event.clientY - rect.top)) });
    };
    viewport.addEventListener("contextmenu", open); return () => viewport.removeEventListener("contextmenu", open);
  }, [viewportRef]);
  useEffect(() => {
    if (!menu) return;
    actionRef.current?.focus();
    const close = (event: PointerEvent) => { if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenu(null); };
    window.addEventListener("pointerdown", close, true); return () => window.removeEventListener("pointerdown", close, true);
  }, [menu]);
  const context = menu && !active && !disabledReason && viewportRef.current ? createPortal(
    <div ref={menuRef} role="menu" tabIndex={-1} aria-label={bt("선택 객체 메뉴", "Selected object menu")} data-bg3d-viewport-control="true"
      className="absolute z-30 w-56 max-w-full rounded-lg border border-line bg-panel p-1 shadow-lg" style={{ left: menu.x, top: menu.y }}
      onKeyDown={event => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setMenu(null); viewportRef.current?.focus(); } }}>
      <button ref={actionRef} type="button" role="menuitem" className={`${button} w-full text-left`} onClick={() => { live.current.begin(); setMenu(null); }}>{bt("스마트 조작 · Tab", "Smart placement · Tab")}</button>
    </div>, viewportRef.current,
  ) : null;
  return <>{context}<div data-bg3d-viewport-control="true" className="flex flex-wrap items-center gap-2 [word-break:keep-all]">
    <button type="button" className={button} disabled={active || disabledReason !== null} title={disabledReason ?? undefined} onClick={() => begin()}>{bt("스마트 조작 · Tab", "Smart placement · Tab")}</button>
    <p className="min-w-0 flex-1 text-xs leading-relaxed text-fg-2">{disabledReason ?? bt("선택한 객체를 커서로 표면에 붙여 배치해요. 뷰포트를 클릭한 뒤 Tab, 또는 우클릭 메뉴를 사용하세요.", "Place selected objects on surfaces with the cursor. Focus the viewport and press Tab, or use its context menu.")}</p>
  </div></>;
}
