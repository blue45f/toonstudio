import { useId, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioBg3dInsertTask } from "./studio-bg3d-insert-task";
import { STUDIO_BG3D_CONTROL_BUTTON, studioBg3dClassNames } from "./studio-bg3d-editor-ui";

/** 촬영 중에는 본문이 inert다. 카메라 크기를 바꾸지 않고 헤더에서 진행과 중단을 제공한다. */
export function StudioBg3dInsertProgress({ task }: { readonly task: StudioBg3dInsertTask }) {
  const bt = useBilingual("StudioBg3dInsertProgress");
  const statusId = useId();
  const cancel = useRef<HTMLButtonElement>(null);
  const progress = useSyncExternalStore(task.subscribe, task.read, task.read);
  const locked = progress === "applying" || progress === "cancelling";
  useLayoutEffect(() => {
    const button = cancel.current;
    const dialog = button?.closest<HTMLElement>('[role="dialog"]');
    button?.focus({ preventScroll: true });
    return () => {
      if (!dialog || !task.cancelledByUser) return;
      queueMicrotask(() => {
        const doc = dialog.ownerDocument;
        if (!dialog.isConnected || (doc.activeElement !== doc.body && doc.activeElement !== dialog)) return;
        const target = dialog.querySelector<HTMLElement>(".scene-assistant__primary:enabled")
          ?? dialog.querySelector<HTMLElement>("[data-bg3d-initial-focus]:enabled");
        target?.focus({ preventScroll: true });
      });
    };
  }, [task]);
  const label = typeof progress === "object" ? bt("촬영", "Capture") + " " + progress.completed + " / " + progress.total
    : progress === "preparing" ? bt("촬영 준비 중", "Preparing")
    : progress === "capturing" ? bt("장면 촬영 중", "Capturing")
    : progress === "processing" ? bt("레이어 변환 중", "Rendering layers")
    : progress === "applying" ? bt("원고에 적용 중", "Applying")
    : bt("취소 중", "Cancelling");
  return <>
    <span id={statusId} role="status" aria-atomic="true" data-testid="bg3d-insert-progress"
      className="grid w-28 grid-cols-1 gap-1 text-center text-xs font-semibold whitespace-nowrap text-fg tabular-nums">
      {label}
      {typeof progress === "object" && <progress aria-hidden="true" max={progress.total} value={progress.completed}
        className="h-1 w-full min-w-0 overflow-hidden rounded-full accent-accent" />}
    </span>
    <button ref={cancel} type="button" data-bg3d-initial-focus="true" data-testid="bg3d-insert-cancel"
      className={studioBg3dClassNames(STUDIO_BG3D_CONTROL_BUTTON, "border-line bg-card text-fg hover:bg-raised aria-disabled:cursor-wait aria-disabled:text-fg-2")}
      aria-label={bt("원고 넣기 취소", "Cancel insertion")} aria-describedby={statusId} aria-disabled={locked}
      onKeyDown={event => { if (event.repeat && event.key === "Enter") event.preventDefault(); }}
      onClick={locked ? undefined : task.cancel}>
      {bt("취소", "Cancel")}
    </button>
  </>;
}
