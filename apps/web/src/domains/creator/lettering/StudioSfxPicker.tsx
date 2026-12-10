import { useState } from "react";
import type { SfxPreset } from "../studio-sfx-presets";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

interface Props {
  readonly items: readonly SfxPreset[];
  readonly onInsert: (item: SfxPreset) => Promise<void>;
  readonly filters: boolean;
}

export function StudioSfxPicker({ items, onInsert, filters }: Props) {
  const bt = useBilingual("StudioSfxPicker");
  const [choice, setChoice] = useState("");
  const moods = [...new Set(items.flatMap(item => item.mood ? [item.mood] : []))];
  const active = filters && moods.includes(choice) ? choice : "";
  const visible = active ? items.filter(item => item.mood === active) : items;
  return (
    <section aria-label={bt("효과음 글자", "Sound lettering")} className="mb-2 space-y-2">
      {filters && moods.length > 0 ? (
        <label className="flex min-w-0 items-center gap-2 text-xs text-fg">
          {bt("분위기", "Mood")}
          <select className="min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-card px-2 text-fg"
            value={active} onChange={e => setChoice(e.currentTarget.value)}>
            <option value="">{bt("전체 효과음", "All lettering")} ({items.length})</option>
            {moods.map(mood => <option key={mood} value={mood}>{mood}</option>)}
          </select>
        </label>
      ) : <p className="text-xs font-medium text-fg-3">{bt("효과음", "Lettering")}</p>}
      <div className="grid grid-cols-3 gap-1">
        {visible.map(item => (
          <button key={item.id} type="button" onClick={() => { void onInsert(item); }}
            title={[item.label, item.mood].filter(Boolean).join(" · ")}
            className="min-h-11 min-w-0 break-words rounded-md border border-line bg-card px-1 text-sm font-bold text-fg hover:bg-raised">
            <span style={{ fontFamily: item.style.font }}>{item.text}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
