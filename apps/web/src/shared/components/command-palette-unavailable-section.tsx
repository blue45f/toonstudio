import { Command } from "cmdk";
import { ArrowRight, Brush } from "lucide-react";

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
  if (items.length === 0) return null;

  return (
    <Command.Group
      forceMount
      data-unavailable-in-document="true"
      heading={
        <div className="px-2 py-1 text-xs font-medium text-accent">
          현 문서에서 바로 사용 불가 · 원고 편집기 기능 안내 ({items.length})
        </div>
      }
    >
      {items.map((item) => (
        <div key={`unavailable-studio-${item.id}`} className="mb-1 overflow-hidden rounded-xl border border-accent/25 bg-accent-soft/30">
          <Command.Item
            forceMount
            value={`unavailable-studio-${item.id}`}
            onSelect={() => onNavigate(item.primaryHref, query)}
            data-search-alternative-action="true"
            className="flex min-h-11 cursor-pointer flex-col items-stretch gap-1.5 px-3 py-2.5 text-left text-xs transition-colors data-[selected=true]:bg-accent-soft/55"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-accent/30 bg-card text-accent">
                  <Brush size={13} aria-hidden />
                </span>
                <span className="truncate text-sm font-semibold text-fg">
                  {item.label}
                </span>
              </div>
              <span className="shrink-0 rounded-full border border-line bg-card px-2 py-0.5 text-xs font-semibold text-fg-3">
                현 문서 불가
              </span>
            </div>
            <p className="truncate text-xs text-fg-3">{item.location}</p>
            <p
              data-search-unavailable-reason="true"
              className="text-xs leading-relaxed text-fg-2"
            >
              이유: {item.reason}
            </p>
            <p
              data-search-required-mode="true"
              className="text-xs font-semibold text-accent"
            >
              {item.requiredMode}
            </p>
            <span className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-accent">
              {item.primaryActionLabel}<ArrowRight size={12} aria-hidden />
            </span>
          </Command.Item>
          <Command.Item
            forceMount
            value={`unavailable-studio-${item.id}-secondary`}
            aria-label={`${item.label}: ${item.secondaryActionLabel}`}
            data-search-alternative-action="true"
            onSelect={() => onNavigate(item.secondaryHref, query)}
            className="flex min-h-11 cursor-pointer items-center gap-1.5 border-t border-line px-3 py-2 text-xs font-semibold text-fg-2 transition-colors data-[selected=true]:bg-raised data-[selected=true]:text-fg"
          >
            {item.secondaryActionLabel}<ArrowRight size={12} aria-hidden />
          </Command.Item>
        </div>
      ))}
    </Command.Group>
  );
}
