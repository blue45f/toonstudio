import { Focus } from "lucide-react";
import {
  Suspense,
  useCallback,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";
import { cn } from "@/shared/lib/utils";

import {
  getStudioCommandExecutionBindings,
  subscribeStudioCommandExecutionBindings,
} from "../hardware/command-execution-registry";
import {
  getStudioReliabilityStatusSnapshot,
  subscribeStudioReliabilityStatus,
  type StudioReliabilitySignal,
  type StudioReliabilityStatusSnapshot,
} from "../studio-reliability-status-store";
import {
  STUDIO_MENUBAR_STATUS_SLOT_REFS,
  useStudioMenubarPopoverPosition,
  type StudioMenubarStatusSlotId,
} from "./studio-menubar-status-slot";
import { useStudioCanvasFocusMode } from "./studio-canvas-focus-mode";

const DEFAULT_SLOT_IDS: readonly StudioMenubarStatusSlotId[] = ["sync", "save", "endurance"];

const LazyStudioLocalSaveRescueCard = lazyRetry(
  () =>
    import("../save-first/StudioLocalSaveRescueCard").then((module) => ({
      default: module.StudioLocalSaveRescueCard,
    })),
  "StudioLocalSaveRescueCard",
);

const LIVE_SAVE_BUTTON_LABELS = new Set([
  "초안 저장",
  "공동 저장",
  "저장 상태 확인",
  "Save draft",
  "Save together",
  "Check save status",
]);

function resolveActiveRescueSignal(
  snapshot: StudioReliabilityStatusSnapshot,
  dismissedKeys: ReadonlySet<string>,
): { readonly channel: "save" | "storage"; readonly level: "degraded" | "failed"; readonly key: string } | null {
  const candidates: Array<{ channel: "save" | "storage"; signal: StudioReliabilitySignal | null }> = [
    { channel: "storage", signal: snapshot.storage },
    { channel: "save", signal: snapshot.save },
  ];
  for (const level of ["failed", "degraded"] as const) {
    for (const candidate of candidates) {
      if (candidate.signal?.level === level) {
        const key = `${candidate.channel}:${level}:${candidate.signal.at}`;
        if (!dismissedKeys.has(key)) {
          return { channel: candidate.channel, level, key };
        }
      }
    }
  }
  return null;
}

function findLiveMenubarSaveButton(slotElement: HTMLElement | null): HTMLButtonElement | null {
  const container = slotElement?.closest('[data-studio-menubar-primary="true"], header');
  if (!container) return null;
  const buttons = container.querySelectorAll<HTMLButtonElement>("button:not([disabled])");
  for (const button of buttons) {
    const label = button.getAttribute("aria-label")?.trim();
    if (label && LIVE_SAVE_BUTTON_LABELS.has(label)) return button;
  }
  return null;
}

/** 상태 칩이 메뉴바의 정상 흐름에 참여하도록 등록하는 자리. 전체 도구 모드에서는 집중 캔버스 복귀 단추도 함께 제공한다. */
export function StudioMenubarStatusSlots({
  ids = DEFAULT_SLOT_IDS,
  onExportBackup,
  onRetrySave,
}: {
  readonly ids?: readonly StudioMenubarStatusSlotId[];
  readonly onExportBackup?: () => void;
  readonly onRetrySave?: () => void;
}) {
  const bt = useBilingual("studio.canvasFocus");
  const { mode, setMode } = useStudioCanvasFocusMode();
  const focusLabel = bt("집중 캔버스", "Focus canvas");
  const includesSaveSlot = ids.includes("save");
  const saveSlotRef = useRef<HTMLElement | null>(null);
  const [dismissedRescueKeys, setDismissedRescueKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [feedback, setFeedback] = useState<{ readonly key: string; readonly message: string } | null>(null);

  const reliability = useSyncExternalStore(
    subscribeStudioReliabilityStatus,
    getStudioReliabilityStatusSnapshot,
    getStudioReliabilityStatusSnapshot,
  );
  const bindings = useSyncExternalStore(
    subscribeStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
    getStudioCommandExecutionBindings,
  );

  const activeRescue = includesSaveSlot
    ? resolveActiveRescueSignal(reliability, dismissedRescueKeys)
    : null;
  const showRescue = activeRescue !== null;
  const rawPosition = useStudioMenubarPopoverPosition(saveSlotRef, showRescue);
  const rescuePosition =
    showRescue && saveSlotRef.current && saveSlotRef.current.getBoundingClientRect().width > 0
      ? rawPosition
      : null;

  const setSaveSlotRef = useCallback((element: HTMLElement | null): (() => void) | undefined => {
    saveSlotRef.current = element;
    const cleanup = STUDIO_MENUBAR_STATUS_SLOT_REFS.save(element);
    return () => {
      if (saveSlotRef.current === element) saveSlotRef.current = null;
      cleanup?.();
    };
  }, []);

  const backupBinding = bindings.get("file.export-backup");
  const saveBinding = bindings.get("file.save-draft");
  const liveSaveButton = showRescue && !onRetrySave && (!saveBinding || saveBinding.disabled)
    ? findLiveMenubarSaveButton(saveSlotRef.current)
    : null;

  const canExportBackup = Boolean(onExportBackup || (backupBinding && !backupBinding.disabled));
  const canRetrySave = Boolean(onRetrySave || (saveBinding && !saveBinding.disabled) || liveSaveButton);

  const handleExportBackup = useCallback(() => {
    if (!activeRescue) return;
    if (onExportBackup) {
      onExportBackup();
      setFeedback({ key: activeRescue.key, message: bt("JSON 백업 내려받기를 시작했어요.", "Started downloading JSON backup.") });
      return;
    }
    if (backupBinding && !backupBinding.disabled) {
      backupBinding.execute();
      setFeedback({ key: activeRescue.key, message: bt("JSON 백업 내려받기를 시작했어요.", "Started downloading JSON backup.") });
    }
  }, [activeRescue, backupBinding, bt, onExportBackup]);

  const handleRetrySave = useCallback(() => {
    if (!activeRescue) return;
    if (onRetrySave) {
      onRetrySave();
      setFeedback({ key: activeRescue.key, message: bt("다시 저장을 요청했어요.", "Requested a save retry.") });
      return;
    }
    if (saveBinding && !saveBinding.disabled) {
      saveBinding.execute();
      setFeedback({ key: activeRescue.key, message: bt("다시 저장을 요청했어요.", "Requested a save retry.") });
      return;
    }
    const targetButton = findLiveMenubarSaveButton(saveSlotRef.current);
    if (targetButton) {
      targetButton.click();
      setFeedback({ key: activeRescue.key, message: bt("다시 저장을 요청했어요.", "Requested a save retry.") });
    }
  }, [activeRescue, bt, onRetrySave, saveBinding]);

  const handleDismissRescue = useCallback(() => {
    if (!activeRescue) return;
    const keyToDismiss = activeRescue.key;
    setDismissedRescueKeys((prev) => {
      if (prev.has(keyToDismiss)) return prev;
      const next = new Set(prev);
      next.add(keyToDismiss);
      return next;
    });
  }, [activeRescue]);

  const exportUnavailableReason = !canExportBackup
    ? (backupBinding?.unavailableReason ?? bt("원고가 열린 화면에서 백업을 내려받을 수 있어요.", "Open a manuscript to download a JSON backup."))
    : undefined;
  const retryUnavailableReason = !canRetrySave
    ? (saveBinding?.unavailableReason ?? bt("현재 화면에서는 바로 다시 저장할 수 없어요.", "Direct save retry is unavailable in this view."))
    : undefined;
  const feedbackMessage = activeRescue && feedback?.key === activeRescue.key ? feedback.message : null;

  return (
    <>
      {ids.map((id) => (
        <div
          key={id}
          ref={id === "save" ? setSaveSlotRef : STUDIO_MENUBAR_STATUS_SLOT_REFS[id]}
          data-studio-menubar-status-slot={id}
          className="flex shrink-0 items-center empty:hidden"
        />
      ))}
      {mode === "full-tools" ? (
        <button
          type="button"
          data-studio-canvas-focus-toggle="enter-focus"
          aria-label={focusLabel}
          onClick={() => {
            setMode("focus");
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("toonstudio:sync-ui-density", { detail: { mode: "focus" } }));
            }
          }}
          className={cn(
            "inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-lg",
            "border border-line bg-card px-2.5 text-xs font-semibold text-fg whitespace-nowrap [word-break:keep-all]",
            "transition-colors duration-150 motion-reduce:transition-none",
            "hover:border-line-strong hover:bg-raised",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
          )}
        >
          <Focus size={15} aria-hidden="true" />
          <span className="hidden xl:inline">{focusLabel}</span>
        </button>
      ) : null}
      {showRescue && typeof document !== "undefined"
        ? createPortal(
          <Suspense fallback={null}>
            <LazyStudioLocalSaveRescueCard
              channel={activeRescue.channel}
              level={activeRescue.level}
              position={rescuePosition}
              canExportBackup={canExportBackup}
              canRetrySave={canRetrySave}
              exportUnavailableReason={exportUnavailableReason}
              retryUnavailableReason={retryUnavailableReason}
              feedbackMessage={feedbackMessage}
              onExportBackup={handleExportBackup}
              onRetrySave={handleRetrySave}
              onDismiss={handleDismissRescue}
            />
          </Suspense>,
          document.body,
        )
        : null}
    </>
  );
}
