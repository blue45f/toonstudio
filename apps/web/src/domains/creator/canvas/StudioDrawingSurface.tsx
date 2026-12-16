import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";

import { mountInkPreview, type InkPreview } from "./studio-ink-preview";

/** Stage의 scene/hit 캔버스와 분리된 표시 전용 형제 레이어. */
export function StudioDrawingSurface({ children, preview }: {
  children: ReactNode;
  preview: RefObject<InkPreview | null>;
}) {
  const area = useRef<HTMLDivElement>(null);
  const overlay = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (!area.current || !overlay.current) return;
    const owner = mountInkPreview(area.current, overlay.current);
    preview.current = owner;
    return () => {
      preview.current = null;
      owner.dispose();
    };
  }, [preview]);
  return (
    <div ref={area} className="relative isolate h-full w-full overflow-hidden">
      {children}
      <canvas ref={overlay} aria-hidden="true" className="pointer-events-none absolute inset-0 z-20 h-full w-full select-none" />
    </div>
  );
}
