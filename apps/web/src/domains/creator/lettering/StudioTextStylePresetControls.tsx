import { useSyncExternalStore } from "react";

import {
  deleteStudioTextStylePreset,
  readStudioTextStylePresets,
  saveStudioTextStylePreset,
  setStudioTextStylePresetForNewText,
  STUDIO_TEXT_STYLE_PRESET_LIMIT,
  subscribeStudioTextStylePresets,
} from "./studio-text-style-presets";

import type { TextEl } from "../studio-element-model";

import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

export function StudioTextStylePresetControls({
  text,
  onApply,
}: {
  readonly text: TextEl;
  readonly onApply: (patch: Partial<TextEl>) => void;
}) {
  const bt = useBilingual("studio.textStylePresets");
  const say = (ko: string, en: string, values: Readonly<Record<string, string | number>>) => formatI18nTemplate(bt(ko, en), values);
  const presets = useSyncExternalStore(
    subscribeStudioTextStylePresets,
    readStudioTextStylePresets,
    readStudioTextStylePresets,
  );
  return (
    <div className="mt-1 space-y-1">
      <button
        type="button"
        className="min-h-11 w-full rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg disabled:opacity-50"
        disabled={presets.length >= STUDIO_TEXT_STYLE_PRESET_LIMIT}
        onClick={() => saveStudioTextStylePreset(text)}
      >
        {bt("이 모양 저장", "Save this style")}
      </button>
      {presets.map((preset) => (
        <div key={preset.id} className="grid grid-cols-[1fr_auto_auto] gap-1">
          <button
            type="button"
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-left text-xs font-semibold text-fg"
            onClick={() => onApply(preset.patch)}
          >
            {preset.name}
          </button>
          <button
            type="button"
            aria-pressed={preset.forNewText}
            aria-label={say("{name}을(를) 새 글의 기본으로", "Use {name} for new text", { name: preset.name })}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg"
            onClick={() => setStudioTextStylePresetForNewText(preset.id)}
          >
            {bt("새 글", "New text")}
          </button>
          <button
            type="button"
            aria-label={say("{name} 삭제", "Delete {name}", { name: preset.name })}
            className="min-h-11 rounded-lg border border-line bg-card px-2 text-xs font-semibold text-fg"
            onClick={() => deleteStudioTextStylePreset(preset.id)}
          >
            {bt("삭제", "Delete")}
          </button>
        </div>
      ))}
    </div>
  );
}
