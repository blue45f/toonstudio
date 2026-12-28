import { Check, Pin, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import { normalizeHexColor } from "../color/color-utils";
import { useStudioColorWorkspace } from "../color/StudioColorWorkspaceContext";
import {
  MAX_WORK_PINNED_SWATCHES,
  useWorkPinnedSwatches,
} from "./studio-work-palette-pins";

interface StudioWorkPinnedSwatchesProps {
  readonly workId?: string | null;
  readonly activeColor?: string | null;
  readonly onPickColor: (hex: string) => void;
  readonly disabled?: boolean;
  readonly divider?: "top" | "bottom" | "none";
  readonly className?: string;
}

/**
 * 작품 ID별로 최대 6색 잉크를 고정해 팔레트 패널·색상 창·라이브러리에서 함께 쓰는 공용 스와치 바.
 */
export function StudioWorkPinnedSwatches({
  workId,
  activeColor,
  onPickColor,
  disabled = false,
  divider = "top",
  className,
}: StudioWorkPinnedSwatchesProps) {
  const bt = useBilingual("studio.workPinnedSwatches");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) =>
    formatI18nTemplate(bt(ko, en), values);
  const workspace = useStudioColorWorkspace();
  const resolvedWorkId = workId ?? workspace?.workId ?? workspace?.ownerKey ?? null;
  const { workId: paletteWorkId, colors, sessionOnly, loading, confirmedColors, pendingColors, pin, unpin, retry } = useWorkPinnedSwatches(resolvedWorkId);
  const [removeMode, setRemoveMode] = useState(false);
  const [feedback, setFeedback] = useState<{
    readonly workId: string;
    readonly text?: string;
    readonly edit?: { readonly color: string; readonly pinned: boolean };
  } | null>(null);
  const showFeedback = (text: string) => setFeedback({ workId: paletteWorkId, text });

  const normalizedActive = activeColor ? normalizeHexColor(activeColor) : null;
  const isActivePinned = normalizedActive ? colors.includes(normalizedActive) : false;
  const isFull = colors.length >= MAX_WORK_PINNED_SWATCHES;
  const emptyCount = Math.max(0, MAX_WORK_PINNED_SWATCHES - colors.length);

  useEffect(() => {
    if (colors.length === 0 && removeMode) setRemoveMode(false);
  }, [colors.length, removeMode]);

  useEffect(() => {
    if (sessionOnly) setFeedback(previous => previous?.edit ? previous : null);
  }, [sessionOnly]);

  const handlePinCurrent = () => {
    if (!normalizedActive || disabled || loading) return;
    const result = pin(normalizedActive);
    if (result.status === "loading") {
      showFeedback(bt("저장된 고정 색을 불러온 뒤 추가할 수 있어요.", "Wait for pinned inks to finish loading."));
      return;
    }
    if (result.status === "full") {
      showFeedback(bt("6색이 모두 고정되어 있어요. 하나를 빼고 추가해 주세요.", "All 6 slots are pinned. Remove one first."));
      return;
    }
    if (result.status === "added") {
      setFeedback({ workId: paletteWorkId, edit: { color: normalizedActive, pinned: true } });
      return;
    }
    if (!sessionOnly && result.status === "exists") {
      showFeedback(bt("이미 고정된 색이에요.", "That ink is already pinned."));
    }
  };

  const handleSwatchClick = (hex: string) => {
    if (disabled || loading) return;
    if (removeMode) {
      unpin(hex);
      setFeedback({ workId: paletteWorkId, edit: { color: hex, pinned: false } });
      return;
    }
    setFeedback(null);
    onPickColor(hex);
  };

  const currentFeedback = feedback?.workId === paletteWorkId ? feedback : null;
  const requested = currentFeedback?.edit;
  let editStatus: string | null = null;
  if (requested && !sessionOnly) {
    const present = colors.includes(requested.color);
    const confirmed = confirmedColors.includes(requested.color);
    if (present === requested.pinned && pendingColors.includes(requested.color)) {
      editStatus = bt("고정 색 변경을 확인하고 있어요…", "Confirming pinned ink changes…");
    } else if (present === requested.pinned && confirmed === requested.pinned) {
      editStatus = requested.pinned
        ? say("{hex} 색을 작품 팔레트에 고정했어요.", "Pinned {hex} to this work.", { hex: requested.color.toUpperCase() })
        : say("{hex} 고정을 뺐어요.", "Unpinned {hex}.", { hex: requested.color.toUpperCase() });
    } else {
      editStatus = requested.pinned && confirmedColors.length >= MAX_WORK_PINNED_SWATCHES
        ? bt("6색이 모두 고정되어 있어요. 하나를 빼고 추가해 주세요.", "All 6 slots are pinned. Remove one first.")
        : bt("고정 색 변경을 확인하지 못했어요.", "Could not confirm the pinned ink change.");
    }
  }
  const statusLine = loading
    ? bt("저장된 고정 색을 불러오고 있어요.", "Loading pinned inks...")
    : (sessionOnly ? null : editStatus ?? currentFeedback?.text)
      ?? (isFull && !isActivePinned && normalizedActive
        ? bt("6색 가득 참 · 해제 후 추가", "6/6 full · remove one to add")
        : null);

  return (
    <section
      aria-label={bt("이 작품 고정 6색", "Pinned 6 inks for this work")}
      aria-busy={loading || undefined}
      data-studio-work-pinned-swatches="true"
      className={cn(
        "flex flex-col gap-2",
        divider === "top" && "border-t border-line pt-2.5",
        divider === "bottom" && "border-b border-line pb-2.5",
        className,
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
          <Pin size={13} className="shrink-0 text-accent" aria-hidden="true" />
          <span>{bt("작품 고정 색", "Pinned inks")}</span>
          <span className="font-mono text-xs text-fg-3 tabular-nums">
            {loading ? bt("불러오는 중", "Loading") : `${colors.length}/${MAX_WORK_PINNED_SWATCHES}`}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {colors.length > 0 ? (
            <button
              type="button"
              aria-pressed={removeMode}
              disabled={disabled || loading}
              onClick={() => {
                setRemoveMode((prev) => !prev);
                setFeedback(null);
              }}
              className={cn(
                "inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-medium",
                "transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all]",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
                "disabled:cursor-not-allowed disabled:opacity-45",
                removeMode ? "bg-bad/15 text-bad" : "bg-raised text-fg-2 hover:text-fg",
              )}
            >
              <Trash2 size={13} aria-hidden="true" />
              <span>{removeMode ? bt("완료", "Done") : bt("해제", "Remove")}</span>
            </button>
          ) : null}

          <button
            type="button"
            disabled={disabled || loading || !normalizedActive || isActivePinned || isFull}
            onClick={handlePinCurrent}
            aria-label={
              normalizedActive
                ? say("{hex} 현재 색 고정", "Pin {hex} to this work", { hex: normalizedActive.toUpperCase() })
                : bt("현재 색 고정", "Pin current color")
            }
            className={cn(
              "inline-flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold",
              "transition-colors duration-150 motion-reduce:transition-none [word-break:keep-all]",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
              "disabled:cursor-not-allowed disabled:opacity-45",
              isActivePinned
                ? "bg-accent-soft text-accent"
                : "bg-accent text-on-accent hover:bg-accent-2",
            )}
          >
            <Pin size={13} aria-hidden="true" />
            <span>{isActivePinned ? bt("고정됨", "Pinned") : bt("고정", "Pin")}</span>
          </button>
        </div>
      </div>

      <div
        role="group"
        aria-label={bt("고정된 잉크 6색", "Six pinned ink wells")}
        className="flex flex-wrap gap-1.5"
      >
        {colors.map((hex) => {
          const isCurrent = normalizedActive === hex;
          return (
            <button
              key={hex}
              type="button"
              disabled={disabled}
              aria-pressed={!removeMode && isCurrent}
              aria-label={
                removeMode
                  ? say("고정 색 {hex} 해제", "Unpin {hex}", { hex: hex.toUpperCase() })
                  : say("고정 색 {hex} 선택", "Use pinned color {hex}", { hex: hex.toUpperCase() })
              }
              onClick={() => handleSwatchClick(hex)}
              style={{ backgroundColor: hex }}
              className={cn(
                "grid size-11 shrink-0 place-items-center rounded-xl",
                "outline outline-1 -outline-offset-1 outline-on-scrim/25",
                "transition-transform duration-150 motion-reduce:transition-none active:scale-95",
                "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                "disabled:cursor-not-allowed disabled:opacity-50",
              )}
            >
              {removeMode ? (
                <X
                  size={16}
                  aria-hidden="true"
                  className="text-on-scrim [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.9))]"
                />
              ) : isCurrent ? (
                <Check
                  size={16}
                  aria-hidden="true"
                  className="text-on-scrim [filter:drop-shadow(0_1px_2px_rgba(0,0,0,0.9))]"
                />
              ) : null}
            </button>
          );
        })}

        {Array.from({ length: emptyCount }, (_, index) => (
          <span
            key={`empty-${index}`}
            aria-hidden="true"
            className="size-11 shrink-0 rounded-xl bg-raised/60 outline outline-1 outline-dashed -outline-offset-1 outline-line/80"
          />
        ))}
      </div>

      {statusLine ? (
        <p role={currentFeedback && !loading && !sessionOnly ? "status" : undefined} aria-live="polite" className="text-xs leading-snug text-fg-3 [word-break:keep-all]">
          {statusLine}
        </p>
      ) : null}

      {sessionOnly ? (
        <div
          aria-live="polite"
          data-studio-pinned-swatches-session-only="true"
          className="flex flex-wrap items-center justify-between gap-2 text-xs leading-snug text-bad [word-break:keep-all]"
        >
          <span>
            {bt(
              "저장에 실패해 이 창에만 남아 있어요. 새로고침하면 지워질 수 있어요.",
              "Could not save, so changes are kept in this session only and may clear on reload.",
            )}
          </span>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setFeedback(previous => previous?.edit ? previous : null);
              retry();
            }}
            className="inline-flex min-h-11 shrink-0 items-center rounded-lg border border-line bg-card px-2.5 text-xs font-semibold text-fg transition-colors duration-150 motion-reduce:transition-none hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent"
          >
            {bt("다시 저장", "Retry save")}
          </button>
        </div>
      ) : null}
    </section>
  );
}
