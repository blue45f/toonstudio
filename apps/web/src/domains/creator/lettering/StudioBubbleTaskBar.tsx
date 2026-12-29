import { useRef, type KeyboardEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { isImeKeyboardEvent } from "@/shared/lib/palette-ime-guard";

import { StudioToolArtwork } from "../tool-artwork/StudioToolArtwork";

const TABS = [
  { key: "shape", tool: "bubble", ko: "모양", en: "Shapes" },
  { key: "script", tool: "text", ko: "대사", en: "Script" },
  { key: "library", tool: "search", ko: "찾기", en: "Find" },
  { key: "style", tool: "color", ko: "꾸미기", en: "Style" },
] as const;

export type BubbleTask = typeof TABS[number]["key"];

export function StudioBubbleTaskBar({ prefix, task, onChange }: {
  readonly prefix: string;
  readonly task: BubbleTask;
  readonly onChange: (task: BubbleTask) => void;
}) {
  const bt = useBilingual("studio.bubble");
  const list = useRef<HTMLDivElement>(null);
  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (isImeKeyboardEvent(event) || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const index = TABS.findIndex(tab => tab.key === task);
    const direction = event.currentTarget.closest('[dir="rtl"]') ? -1 : 1;
    let offset: number;
    switch (event.key) {
      case "Home": offset = 0; break;
      case "End": offset = TABS.length - 1; break;
      case "ArrowRight": offset = index + direction; break;
      case "ArrowLeft": offset = index - direction; break;
      default: return;
    }
    const next = (offset + TABS.length) % TABS.length;
    event.preventDefault();
    event.stopPropagation();
    onChange(TABS[next]!.key);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  };
  return (
    <div className="bubble-task-bar" role="tablist" aria-label={bt("말풍선 작업", "Bubble tools")} ref={list}>
      {TABS.map(({ key, tool, ko, en }) => (
        <button key={key} type="button" role="tab" id={`${prefix}-tab-${key}`} aria-controls={`${prefix}-panel-${key}`}
          data-bubble-task={key} onKeyDown={move} aria-selected={task === key} tabIndex={task === key ? 0 : -1} onClick={() => onChange(key)}>
          <StudioToolArtwork tool={tool} />
          {bt(ko, en)}
        </button>
      ))}
    </div>
  );
}
