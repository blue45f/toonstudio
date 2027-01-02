import { ChevronDown } from "lucide-react";
import { Suspense, useCallback, useLayoutEffect, useRef, useState } from "react";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import type { StageRoomTarget } from "./StudioStageRoomLayout";

const LazyRoomLayout = lazyRetry(() => import("./StudioStageRoomLayout"), "StudioStageRoomLayout");

interface Props {
  readonly roomPlacement?: StageRoomTarget;
  readonly busy?: boolean;
  readonly onOpen?: () => void;
  readonly onClose?: () => void;
  readonly onPendingChange?: (pending: boolean) => void;
  readonly onStatusMessage: (message: string) => void;
}

/** 처음 펼칠 때만 목록을 불러온다. 접었다 펴면 같은 목록을 쓰고, 편집 세션이 끝나면 함께 정리한다. */
export function StudioStageRoomDisclosure({ roomPlacement, busy, onOpen, onClose, onPendingChange, onStatusMessage }: Props) {
  const bt = useBilingual("StudioStageRoomDisclosure");
  const [mode, setMode] = useState<"unused" | "open" | "folded">("unused");
  const summary = useRef<HTMLElement>(null);
  const simple = !onClose;
  const expanded = mode === "open";

  const collapse = useCallback((reset: boolean) => {
    const control = summary.current;
    const panel = control?.closest("details");
    if (panel) panel.open = false;
    setMode(reset ? "unused" : "folded");
    control?.focus();
  }, []);

  useLayoutEffect(() => {
    const panel = summary.current?.closest("details");
    if (!panel || !expanded) return;
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing
        || event.target instanceof HTMLSelectElement) return;
      event.stopPropagation();
      // 검색어가 남아 있으면 브라우저가 먼저 지우고, 다음 Esc에서만 목록을 접는다.
      if (event.target instanceof HTMLInputElement && event.target.type === "search" && event.target.value) return;
      event.preventDefault();
      collapse(false);
    }
    panel.addEventListener("keydown", closeOnEscape);
    return () => panel.removeEventListener("keydown", closeOnEscape);
  }, [expanded, collapse]);

  return <details className={"min-w-0 rounded-xl border border-line bg-card" + (!simple && expanded ? " xl:col-span-full" : "")}
    data-testid="stage-room-layout"
    data-studio-shortcut-boundary="true" data-studio-escape-scope={expanded ? "true" : undefined}
    onToggle={event => {
      if (event.target !== event.currentTarget) return;
      const open = event.currentTarget.open;
      if (open) {
        setMode("open");
        onOpen?.();
      } else {
        setMode(previous => previous === "unused" ? "unused" : "folded");
      }
    }}>
    <summary ref={summary} onClick={event => {
      // 닫힘 알림보다 비동기 배치가 먼저 끝날 수 있어, 누른 시점에 바로 중단한다.
      if (!expanded || event.defaultPrevented || !event.currentTarget.closest("details")?.open) return;
      event.preventDefault();
      collapse(false);
    }} className={"flex min-h-11 min-w-11 cursor-pointer flex-wrap items-center justify-between gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-fg [word-break:keep-all] " + STUDIO_FOCUS_RING}>
      <span>{simple ? bt("가구 세트 추가", "Add furniture sets") : bt("장면별 소품 배치", "Arrange props by scene")}</span>
      <span className="flex min-w-0 items-center gap-1 text-fg-2">
        {bt("교실·카페·거실", "Classroom, café, living room")}
        <ChevronDown size={16} className={expanded ? "shrink-0 rotate-180" : "shrink-0"} aria-hidden />
      </span>
    </summary>
    {mode !== "unused" && <div hidden={!expanded} className={"border-t border-line p-2.5" + (simple ? "" : " @container/roomplan")}>
      <Suspense fallback={<p role="status" className="text-xs text-fg-2">{bt("소품 목록을 불러오고 있어요…", "Loading props…")}</p>}>
        <LazyRoomLayout roomPlacement={busy ? undefined : roomPlacement} expanded={expanded}
          onPendingChange={onPendingChange} onStatusMessage={onStatusMessage} onClose={onClose ?? (() => collapse(true))} />
      </Suspense>
    </div>}
  </details>;
}

/** 도구 목록에서 사라진 배치 버튼 대신 새 단계의 완료 안내로 초점을 보낸다. */
export function StudioStageRoomNotice({ message }: { readonly message: string }) {
  const notice = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => { notice.current?.focus({ preventScroll: true }); }, []);
  return <p ref={notice} tabIndex={-1} role="status" className="scene-assistant__notice scene-assistant__notice--success">{message}</p>;
}
