import { Grip } from "lucide-react";
import { Suspense, useCallback, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

const loadPanel = () => import("./WorkspaceAllPanel").then((module) => ({ default: module.WorkspaceAllPanel }));
const WorkspaceAllPanel = lazyRetry(loadPanel, "WorkspaceAllPanel");
const warmPanel = () => { void loadPanel().catch(() => undefined); };

/** 레일 아래 '전체' 단추. 단추는 처음부터 있고, 그림 칸이 든 판은 가리키거나 누를 때 받는다. */
export function WorkspaceAllEntry({ current = false }: { readonly current?: boolean }) {
  const bt = useBilingual("WorkspaceAllPanel");
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="workspace-support-link"
        data-workspace-all="true"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-current={current ? "page" : undefined}
        onPointerEnter={warmPanel}
        onClick={() => setOpen(true)}
      >
        <Grip size={17} strokeWidth={1.6} aria-hidden="true" />
        <span>{bt("전체", "All")}</span>
      </button>
      {open ? (
        <Suspense fallback={null}>
          <WorkspaceAllPanel onClose={close} onReturnFocus={() => trigger.current?.focus()} />
        </Suspense>
      ) : null}
    </>
  );
}
