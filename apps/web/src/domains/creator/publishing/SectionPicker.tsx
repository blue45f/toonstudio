// 구역이 많은 작업대에서 지금 구역 하나만 크게 보여 주는 단추. 누르면 나머지 구역(SectionTabs)이 펼쳐지고, 고르면 다시 접힌다.
import { ChevronDown } from "lucide-react";
import { useId, useRef, useState } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

import type { SectionTab } from "./section-tabs";
import { SectionTabs } from "./SectionTabs";

export interface SectionPickerProps<TId extends string> {
  /** 탭 줄의 이름. */
  readonly label: string;
  /** 단추가 읽히는 말. 예: "단계 고르기". */
  readonly pickLabel: string;
  readonly tabs: readonly SectionTab<TId>[];
  readonly active: TId;
  readonly onSelect: (id: TId) => void;
  readonly tabId: (id: TId) => string;
  readonly panelId: (id: TId) => string;
  readonly numbered?: boolean;
  readonly countLabel?: string;
  readonly className?: string;
}

export function SectionPicker<TId extends string>({
  label, pickLabel, tabs, active, onSelect, tabId, panelId, numbered, countLabel, className,
}: SectionPickerProps<TId>) {
  const bt = useBilingual("SectionPicker");
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const index = Math.max(0, tabs.findIndex((tab) => tab.id === active));
  const current = tabs[index];
  if (!current) return null;
  const Icon = current.icon;
  const place = `${index + 1}/${tabs.length}`;
  return (
    <div className={cn("mt-5", className)}>
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        aria-label={bt(`${pickLabel}, 지금 ${current.label} ${place}`, `${pickLabel}, now ${current.label} ${place}`)}
        onClick={() => setOpen((value) => !value)}
        className="flex min-h-14 w-full items-center gap-3 rounded-2xl border border-line bg-card px-4 text-left text-base font-bold text-fg transition-colors hover:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent sm:w-80"
      >
        <Icon size={20} strokeWidth={1.5} aria-hidden className="shrink-0 text-accent" />
        <span className="min-w-0 flex-1 truncate">{current.label}</span>{" "}
        <span className="text-sm font-medium tabular-nums text-fg-2">{place}</span>
        <ChevronDown size={18} aria-hidden className={open ? "rotate-180" : undefined} />
      </button>
      <div id={listId} hidden={!open}>
        <SectionTabs
          label={label}
          tabs={tabs}
          active={active}
          onSelect={onSelect}
          onPick={() => {
            setOpen(false);
            trigger.current?.focus({ preventScroll: true });
          }}
          tabId={tabId}
          panelId={panelId}
          numbered={numbered}
          countLabel={countLabel}
          className="mt-2 [&>[role=tablist]]:flex-wrap"
        />
      </div>
    </div>
  );
}
