import { r3c07StatusText } from "./status-i18n/studio-panel-extended-status-i18n-core";
import { LayoutGrid } from "lucide-react";
import { useEffect, useRef, useState, type ComponentType } from "react";

import { STUDIO_FOCUS_RING } from "./studio-panel-ui";
import { captureStudioWorkspaceArrangement, setStudioWorkspaceArranging } from "./project/workspace-arrangement";
import type { StudioWorkspaceArrangementControlsProps } from "./StudioWorkspaceArrangementControls";

/** Optional layout controls load on intent without remounting the canvas or any panel. */
export function StudioWorkspaceArrangementToolbar({ disabled = false }: { readonly disabled?: boolean }) {
  const [controls, setControls] = useState<{ Component: ComponentType<StudioWorkspaceArrangementControlsProps>; snapshot: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const alive = useRef(false);
  const available = useRef(false);
  const pending = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const restoreLauncherFocus = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => { available.current = !disabled; return () => { available.current = false; }; }, [disabled]);
  useEffect(() => {
    if (controls) {
      root.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
      return;
    }
    if (restoreLauncherFocus.current) {
      restoreLauncherFocus.current = false;
      launcher.current?.focus({ preventScroll: true });
    }
  }, [controls]);
  async function open() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const { StudioWorkspaceArrangementControls } = await import("./StudioWorkspaceArrangementControls");
      if (!alive.current || !available.current) return;
      setControls({ Component: StudioWorkspaceArrangementControls, snapshot: captureStudioWorkspaceArrangement() });
      setStudioWorkspaceArranging(true);
    } catch { if (alive.current) setFailed(true); }
    finally { pending.current = false; if (alive.current) setBusy(false); }
  }
  if (controls) return (
    <div ref={root} className="contents">
      <controls.Component
        disabled={disabled}
        initialSnapshot={controls.snapshot}
        onClose={() => {
          setStudioWorkspaceArranging(false);
          restoreLauncherFocus.current = true;
          setControls(null);
        }}
      />
    </div>
  );
  if (disabled) return null;
  return (
    <div
      data-studio-workspace-arrangement="true"
      data-studio-shell-floating-target="workspace-arrangement"
      // 배치 관리자가 left 를 오른쪽 끝 가까이 지정해도 줄바꿈으로 줄어들지 않도록 내용 폭(w-max)을 유지한다.
      className="pointer-events-auto fixed bottom-3 right-3 z-[69] hidden w-max max-w-[calc(100vw-1.5rem)] flex-col gap-1 rounded-xl border border-line-strong bg-panel/95 p-1.5 text-fg shadow-xl lg:flex"
    >
      <button ref={launcher} type="button" disabled={busy} aria-busy={busy} aria-pressed={false} className={`inline-flex min-h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-xs font-semibold text-fg-2 hover:bg-raised hover:text-fg disabled:cursor-wait disabled:opacity-40 ${STUDIO_FOCUS_RING}`} onClick={() => void open()}>
        <LayoutGrid size={15} aria-hidden />{busy ? r3c07StatusText("studio.panelStatus.r3c07.workspaceArrangementToolbar.opening", "배치 도구 여는 중…") : "배치 편집"}
      </button>
      {failed && <p role="status" className="px-2 text-xs">{r3c07StatusText("studio.panelStatus.r3c07.workspaceArrangementToolbar.loadFailed", "배치 도구를 불러오지 못했어요. 현재 원고와 배치는 유지돼요. 다시 눌러 주세요.")}</p>}
    </div>
  );
}
