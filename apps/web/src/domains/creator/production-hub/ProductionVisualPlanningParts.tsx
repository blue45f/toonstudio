/**
 * 시각 기획 워크스페이스의 작은 표시 요소.
 */
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { Film, MessageSquareText } from "lucide-react";
import type { CutPlan } from "@toonstudio/contracts/production";

import { EDITABLE_CLASS } from "./production-visual-planning-model";

import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";
import { hubText } from "./production-hub-text";

export function MiniPill({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return (
    <span className={cn(
      "inline-flex min-h-6 items-center rounded-full border border-line bg-raised px-2 py-0.5 text-xs font-semibold text-fg-2",
      className,
    )}>
      {children}
    </span>
  );
}

export function InlineText({
  label,
  value,
  onCommit,
  disabled,
  multiline = false,
  allowEmpty = false,
  className,
}: {
  readonly label: string;
  readonly value: string;
  readonly onCommit: (value: string) => void;
  readonly disabled: boolean;
  readonly multiline?: boolean;
  readonly allowEmpty?: boolean;
  readonly className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);

  const commit = () => {
    const next = draft.trim();
    if ((!next && !allowEmpty) || next === value) {
      setDraft(value);
      return;
    }
    onCommit(next);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      setDraft(value);
      event.currentTarget.blur();
      return;
    }
    if (!multiline && event.key === "Enter") {
      event.preventDefault();
      event.currentTarget.blur();
    }
  };

  if (multiline) {
    return (
      <textarea
        aria-label={label}
        value={draft}
        rows={2}
        disabled={disabled}
        className={cn(EDITABLE_CLASS, "resize-y text-xs leading-5", className)}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
    );
  }

  return (
    <input
      aria-label={label}
      value={draft}
      disabled={disabled}
      className={cn(EDITABLE_CLASS, "text-sm", className)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
    />
  );
}

export function CutArtwork({
  cut,
  selected,
  onSelect,
  compact = false,
}: {
  readonly cut: CutPlan;
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly compact?: boolean;
}) {
  const heightClass = compact
    ? "min-h-28"
    : cut.complexity >= 4
      ? "min-h-52"
      : cut.complexity >= 3
        ? "min-h-44"
        : "min-h-36";
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={formatI18nTemplate(hubText("{v0} 선택"), { v0: cut.cutId })}
      onClick={onSelect}
      className={cn(
        "group relative w-full overflow-hidden rounded-xl border text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent",
        "bg-gradient-to-br from-raised via-panel to-accent-soft",
        heightClass,
        selected
          ? "border-accent shadow-[0_0_0_2px_rgb(var(--accent)/0.14)]"
          : "border-line hover:border-accent/45",
      )}
    >
      <div className="absolute inset-x-4 top-4 h-px bg-line-strong/50" />
      <div className="absolute left-[12%] top-[22%] h-1/3 w-1/3 rounded-[50%_45%_40%_55%] border border-line-strong/50 bg-card/50" />
      <div className="absolute bottom-[18%] right-[9%] h-[38%] w-[42%] rounded-t-full border border-line-strong/40 bg-raised/80" />
      <div className="absolute inset-x-3 bottom-3 rounded-lg border border-line/70 bg-card/88 p-2 backdrop-blur-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-accent">{cut.cutId}</span>
          <span className="text-xs text-fg-3">{formatI18nTemplate(hubText("난도 {v0}"), { v0: cut.complexity })}</span>
        </div>
        <p className="mt-1 line-clamp-2 text-xs font-semibold leading-4 text-fg">{cut.framing}</p>
        <p className="mt-1 line-clamp-1 text-xs text-fg-3">{cut.camera}</p>
      </div>
      {cut.dialogueRefs.length > 0 ? (
        <div className="absolute right-3 top-3 flex size-7 items-center justify-center rounded-full border border-line bg-card text-fg-2 shadow-sm">
          <MessageSquareText className="size-3.5" aria-hidden="true" />
        </div>
      ) : null}
    </button>
  );
}

export function EmptyCanvas({
  icon: Icon,
  title,
  description,
  action,
}: {
  readonly icon: typeof Film;
  readonly title: string;
  readonly description: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="flex min-h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-panel/40 p-8 text-center">
      <Icon className="size-8 text-fg-3" aria-hidden="true" />
      <p className="mt-3 text-sm font-bold text-fg">{title}</p>
      <p className="mt-1 max-w-md text-xs leading-5 text-fg-2">{description}</p>
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  );
}

