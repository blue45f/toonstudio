import { FileText, MessageCircle, Replace, ScanText, Type } from "lucide-react";

import { ActionIcon } from "@/shared/components/icons/ActionIcon";
import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const actions = [
  { id: "edit", icon: MessageCircle, glyph: "bubble", ko: "대사", en: "Lines" },
  { id: "replace", icon: Replace, glyph: "explore", ko: "바꾸기", en: "Replace" },
  { id: "format", icon: Type, glyph: "text", ko: "서식", en: "Format" },
  { id: "review", icon: ScanText, glyph: "review", ko: "검토", en: "Check" },
  { id: "file", icon: FileText, glyph: "document", ko: "파일", en: "Files" },
] as const;

export type DialoguePanelMode = typeof actions[number]["id"];

interface MenuProps {
  readonly current: DialoguePanelMode;
  readonly canFormat: boolean;
  readonly contentId: string;
  readonly onChange: (mode: DialoguePanelMode) => void;
}

export function StudioDialoguePanelMenu({ current, canFormat, contentId, onChange }: MenuProps) {
  const bt = useBilingual("StudioDialoguePanelMenu");
  return (
    <div role="group" aria-label={bt("대사 도구", "Dialogue tools")} className="flex shrink-0 border-b border-line bg-panel px-1">
      {actions.map(({ id, icon, glyph, ko, en }) => {
        if (id === "format" && !canFormat) return null;
        const active = id === current;
        const name = bt(ko, en);
        return (
          <button
            key={id} type="button" aria-pressed={active} aria-controls={contentId}
            aria-label={id === "file" ? bt("번역·대본 파일", "Files for translation and scripts") : name}
            onClick={() => onChange(active ? "edit" : id)}
            className={cx(
              "flex min-h-12 min-w-11 flex-1 flex-col items-center justify-center gap-0.5 border-b-2 pb-1 pt-1.5 text-xs transition-colors hover:bg-raised focus-visible:outline focus-visible:-outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none",
              active ? "border-accent bg-accent-soft font-semibold text-fg" : "border-transparent text-fg-2",
            )}
          >
            <ActionIcon icon={icon} glyph={glyph} size={22} />
            {name}
          </button>
        );
      })}
    </div>
  );
}
