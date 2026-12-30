import { Shapes } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

import { localizeText } from "./studio-canvas-viewport-primitives";

import type { StudioDrawingShortcutNoticeStore } from "../brush/studio-drawing-shortcut-notice-store";
import type { DrawMode, Tool } from "../workspace/editor-tool-model";

import { useT } from "@/shared/lib/i18n";

export function StudioDrawingShortcutNoticeLayer({
  canvasOnlyMode,
  drawMode,
  hasAutosave,
  noticeStore,
  quickShapeActive,
  tool,
}: {
  readonly canvasOnlyMode: boolean;
  readonly drawMode: DrawMode;
  readonly hasAutosave: boolean;
  readonly noticeStore: StudioDrawingShortcutNoticeStore;
  readonly quickShapeActive: boolean;
  readonly tool: Tool;
}) {
  const t = useT();
  const snapshot = useSyncExternalStore(
    noticeStore.subscribe,
    noticeStore.getSnapshot,
    noticeStore.getSnapshot,
  );
  const notice = hasAutosave ? null : snapshot;
  // 단축키 안내는 누른 순간 그대로 뜬다(등장 0ms). 사라질 때만 150ms 동안 옅어진다.
  const [previous, setPrevious] = useState(notice);
  const [leaving, setLeaving] = useState<typeof notice>(null);
  if (notice !== previous) {
    setPrevious(notice);
    setLeaving(notice ? null : previous);
  }
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), 150);
    return () => window.clearTimeout(timer);
  }, [leaving]);

  return (
    <div
      className="studio-shortcut-notice pointer-events-none absolute bottom-16 left-1/2 z-40 w-max max-w-full -translate-x-1/2"
      style={
        tool === "draw" && !canvasOnlyMode
          ? { bottom: "calc(var(--studio-draw-options-height, 3.75rem) + 0.75rem)" }
          : undefined
      }
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {notice ? (
        <span
          key={notice.id}
          data-studio-shortcut-notice="shown"
          className="mx-3 block max-w-[min(28rem,calc(100vw-1.5rem))] whitespace-normal rounded-lg border border-line bg-panel px-3 py-1.5 text-center text-xs font-semibold leading-relaxed text-fg shadow-[var(--elevation-2)]"
        >
          {notice.message}
        </span>
      ) : leaving ? (
        <span
          key={leaving.id}
          aria-hidden="true"
          data-studio-shortcut-notice="leaving"
          className="studio-shortcut-notice-leaving mx-3 block max-w-[min(28rem,calc(100vw-1.5rem))] whitespace-normal rounded-lg border border-line bg-panel px-3 py-1.5 text-center text-xs font-semibold leading-relaxed text-fg shadow-[var(--elevation-2)] motion-reduce:hidden"
        >
          {leaving.message}
        </span>
      ) : null}
      {quickShapeActive && tool === "draw" && drawMode === "pen" && !notice && !leaving ? (
        <span className="mx-3 inline-flex items-center gap-1.5 rounded-lg border border-line bg-panel px-3 py-1 text-center text-xs font-semibold text-fg shadow-[var(--elevation-2)]">
          <Shapes size={12} className="text-accent" aria-hidden />
          {localizeText(t, "스마트 도형: 선, 원, 네모 등을 그리고 손을 떼면 다듬어요. 잠시 멈추면 미리보기가 떠요.", "studio.quickShape.notice")}
        </span>
      ) : null}
    </div>
  );
}
