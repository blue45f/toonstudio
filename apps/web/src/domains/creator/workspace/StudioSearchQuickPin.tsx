import { Check, Clock3, LockKeyhole, Pin, RotateCcw } from "lucide-react";
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_ICON_SIZE, STUDIO_ICON_STROKE, studioChromeIconClass } from "./chrome-ui";
import {
  pinStudioSearchCommand,
  studioSearchQuickPinId,
  studioSearchQuickPinState,
  type StudioSearchQuickPinResult,
} from "./studio-search-quick-pin";
import { studioSearchQuickPinOwner, subscribeStudioSearchQuickPin } from "./use-studio-search-quick-pin";

interface Props {
  readonly commandId: string;
  readonly label: string;
  readonly menuDisabled?: boolean;
  readonly onPaletteOpened?: () => void;
}

export function StudioSearchQuickPin({ commandId, label, menuDisabled = false, onPaletteOpened }: Props) {
  const bt = useBilingual("studio.commandSearch.quickPin");
  const owner = useSyncExternalStore(subscribeStudioSearchQuickPin, studioSearchQuickPinOwner, () => null);
  const request = useRef<AbortController | null>(null);
  const token = owner?.token;
  const selection = useMemo(() => ({ token, commandId, menuDisabled }), [token, commandId, menuDisabled]);
  const [feedback, setFeedback] = useState<{
    selection: typeof selection;
    result: StudioSearchQuickPinResult | "pending";
  } | null>(null);
  useLayoutEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, [selection]);

  const id = studioSearchQuickPinId(commandId);
  if (!owner || !id) return null;
  const status = studioSearchQuickPinState(owner, id);
  if (status === "unsupported") return null;
  const state = menuDisabled && status === "ready" ? "locked" : status;
  const response = feedback?.selection === selection ? feedback.result : null;
  const busy = response === "pending" || state === "busy";
  const pinned = state === "pinned";
  const retry = state === "ready" && (response === "retry" || response === "changed");
  const disabled = busy || state !== "ready";
  const caption = busy ? bt("설정 확인 중…", "Checking settings…")
    : pinned && response === "session" ? bt("이번에만 고정됨", "Pinned for this session")
    : pinned ? bt("빠른 액세스에 고정됨", "Pinned to Quick Access")
    : state === "locked" ? bt("지금은 고정할 수 없어요", "Unavailable right now")
    : state === "read-only" ? bt("설정을 저장할 수 없어요", "Can’t save settings")
    : state === "full" ? bt("세트가 가득 찼어요", "Set is full")
    : retry ? bt("다시 고정하기", "Try pinning again")
    : bt("빠른 액세스에 고정", "Pin to Quick Access");
  const Icon = busy ? Clock3 : pinned ? Check : retry ? RotateCcw : disabled ? LockKeyhole : Pin;
  const setName = owner.state && owner.state.sets.length > 1
    ? owner.state.sets.find((set) => set.id === owner.state?.activeSetId)?.name : null;
  const title = [label, caption, setName].filter(Boolean).join(" · ");

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-2 border-t border-line px-3 py-1 text-xs">
      {pinned && onPaletteOpened && !busy ? (
        <button type="button" className="min-h-11 min-w-11 flex-1 rounded-lg bg-accent px-2 font-semibold text-on-accent focus-visible:outline-accent"
          data-studio-open-pinned="true" aria-label={bt("빠른 액세스 열기", "Open Quick Access")}
          onClick={async () => {
            if (owner.token !== studioSearchQuickPinOwner()?.token) return;
            if (await owner.prepare(true, id) && owner.token === studioSearchQuickPinOwner()?.token) onPaletteOpened();
          }}>
          {bt("열기", "Open")}
        </button>
      ) : (
        <span aria-hidden="true" className="min-w-0 flex-1 truncate font-semibold text-fg">{label}</span>
      )}
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-busy={busy}
        aria-disabled={disabled}
        data-studio-search-quick-pin={id}
        className="inline-flex min-h-11 min-w-11 max-w-[72%] items-center justify-center gap-1.5 rounded-lg border border-accent/40 bg-accent-soft px-2 font-semibold text-fg [word-break:keep-all] transition-colors duration-150 hover:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-disabled:cursor-default aria-disabled:border-line aria-disabled:bg-transparent aria-disabled:text-fg-2 motion-reduce:transition-none"
        onClick={() => {
          if (disabled || request.current) return;
          const controller = new AbortController();
          request.current = controller;
          setFeedback({ selection, result: "pending" });
          void pinStudioSearchCommand(commandId, owner, controller.signal).then((result) => {
            if (controller.signal.aborted) return;
            request.current = null;
            setFeedback({ selection, result });
          });
        }}
      >
        <Icon aria-hidden size={STUDIO_ICON_SIZE.tool} strokeWidth={STUDIO_ICON_STROKE}
          className={studioChromeIconClass({ tone: pinned ? "good" : disabled ? "default" : "accent" })} />
        {caption}
      </button>
      <span aria-live="polite" className="sr-only">{response && !busy ? title : ""}</span>
    </div>
  );
}
