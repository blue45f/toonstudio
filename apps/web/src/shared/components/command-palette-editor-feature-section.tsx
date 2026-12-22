import { Command } from "cmdk";
import { Brush, CornerDownLeft } from "lucide-react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

import type { UnavailableStudioFeatureMatch } from "./unified-search";

export type PaletteEditorFeature = Pick<UnavailableStudioFeatureMatch, "id" | "label" | "location" | "english">;

/** 원고 편집기를 다 불러온 화면에서, 고르면 바로 실행하거나 편집기 검색으로 이어 가는 편집기 기능. */
export function CommandPaletteEditorFeatureSection({
  features,
  onRun,
}: {
  readonly features: readonly PaletteEditorFeature[];
  readonly onRun: (feature: PaletteEditorFeature) => void;
}) {
  const bi = useBilingual("command-palette");
  if (features.length === 0) return null;
  return (
    <Command.Group
      forceMount
      heading={
        <div className="px-2 py-1 text-xs font-medium text-fg-3 break-keep">
          {bi("원고 편집기 기능", "Manuscript editor features")}
        </div>
      }
    >
      {features.map((feature) => (
        <Command.Item
          forceMount
          key={feature.id}
          value={`editor-feature-${feature.id}`}
          onSelect={() => onRun(feature)}
          className="group flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-fg transition-colors data-[selected=true]:bg-raised"
        >
          <span className="flex size-6 shrink-0 items-center justify-center rounded-md border border-line bg-card text-accent">
            <Brush size={13} aria-hidden />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium text-fg break-keep">{bi(feature.label, feature.english?.label ?? feature.label)}</span>{" "}
            <span className="block truncate text-xs text-fg-3">{bi(feature.location, feature.english?.location ?? feature.location)}</span>
          </span>
          <CornerDownLeft size={13} aria-hidden className="shrink-0 text-fg-3 opacity-0 group-data-[selected=true]:opacity-100" />
        </Command.Item>
      ))}
    </Command.Group>
  );
}
