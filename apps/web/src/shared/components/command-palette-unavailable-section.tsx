import { Command } from "cmdk";
import { ArrowRight, BookOpen, Brush } from "lucide-react";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import { ActionIcon } from "./icons/ActionIcon";
import type { UnavailableStudioFeatureMatch } from "./unified-search";

export function CommandPaletteUnavailableStudioSection({
  items,
  query,
  onNavigate,
}: {
  readonly items: readonly UnavailableStudioFeatureMatch[];
  readonly query: string;
  readonly onNavigate: (href: string, searchRecordQuery?: string) => void;
}) {
  const bi = useBilingual("command-palette");
  if (items.length === 0) return null;
  const say = (item: UnavailableStudioFeatureMatch, field: keyof NonNullable<UnavailableStudioFeatureMatch["english"]>) =>
    bi(item[field], item.english?.[field] ?? item[field]);

  const reason = say(items[0]!, "reason");
  const sharedReason = items.every(item => say(item, "reason") === reason);
  const required = say(items[0]!, "requiredMode");
  const sharedMode = items.every(item => say(item, "requiredMode") === required);

  return (
    <Command.Group
      forceMount
      data-unavailable-in-document="true"
      heading={
        <div className="space-y-1 px-2 py-1.5 text-xs leading-relaxed text-fg-2">
          <div className="font-semibold text-fg">
            {formatI18nTemplate(bi("원고 편집기에서 쓰는 기능 ({count})", "In the manuscript editor ({count})"), { count: items.length })}
          </div>
          {sharedReason ? <p data-search-unavailable-reason="true">{reason}</p> : null}
          {sharedMode ? <p data-search-required-mode="true" className="text-fg-3">{required}</p> : null}
        </div>
      }
    >
      {items.map((item) => {
        const label = say(item, "label");
        const primary = say(item, "primaryActionLabel");
        const secondary = say(item, "secondaryActionLabel");
        return (
          <div key={item.id} className="flex items-center gap-1 border-t border-line py-0.5">
            <Command.Item
              forceMount
              value={`unavailable-studio-${item.id}`}
              onSelect={() => onNavigate(item.primaryHref, query)}
              data-search-alternative-action="true"
              title={`${label} · ${primary}`}
              className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors data-[selected=true]:bg-raised"
            >
              <ActionIcon icon={Brush} glyph={item.id.startsWith("vector.") ? "scissors" : "brush"} size={22} className="shrink-0" />
              <span className="min-w-0 flex-1 text-xs leading-snug text-fg-2">
                <span className="block text-sm font-semibold text-fg [overflow-wrap:anywhere]">{label}</span>
                <span className="block truncate" title={say(item, "location")}>{say(item, "location")}</span>
                {!sharedReason ? <span className="block" data-search-unavailable-reason="true">{say(item, "reason")}</span> : null}
                {!sharedMode ? <span className="block" data-search-required-mode="true">{say(item, "requiredMode")}</span> : null}
                <span className="block text-accent">{primary}</span>
              </span>
              <ArrowRight size={15} className="shrink-0 text-accent" aria-hidden />
            </Command.Item>
            <Command.Item
              forceMount
              value={`unavailable-studio-${item.id}-secondary`}
              aria-label={`${label}: ${secondary}`}
              title={secondary}
              data-search-alternative-action="true"
              onSelect={() => onNavigate(item.secondaryHref, query)}
              className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg transition-colors data-[selected=true]:bg-raised"
            >
              <ActionIcon icon={BookOpen} glyph="learn" size={22} />
            </Command.Item>
          </div>
        );
      })}
    </Command.Group>
  );
}
