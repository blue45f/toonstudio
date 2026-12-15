import { useId, useState } from "react";
import { useT } from "@/shared/lib/i18n";
import type { StoryColorResult } from "./story-color-model";
import { storyColorLayerViews, type StoryColorLayerView } from "./story-color-output";
import { STORY_COLOR_BUTTON, STORY_COLOR_FIELD } from "./story-color-control-styles";

export function StoryColorLayerControls({ result, disabled, onApply, onDownload }: {
  readonly result: StoryColorResult; readonly disabled: boolean;
  readonly onApply: (layers: readonly StoryColorLayerView[]) => void;
  readonly onDownload: (role: StoryColorLayerView["role"]) => void;
}) {
  const t = useT(), id = useId();
  const saved = storyColorLayerViews(result), [draft, setDraft] = useState(saved);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const names = { base: t("studio.imageAdjustments.storyColor.base"), shadow: t("studio.imageAdjustments.storyColor.shadow"), highlight: t("studio.imageAdjustments.storyColor.highlight"), "ai-color": t("studio.imageAdjustments.storyColor.completed") };
  return <fieldset className="min-w-0 space-y-3 rounded-lg border border-line p-3" disabled={disabled}>
    <legend className="px-1 text-xs font-semibold">{t("studio.imageAdjustments.storyColor.editableTitle")}</legend>
    <p className="text-xs leading-5 text-fg-2">{t("studio.imageAdjustments.storyColor.editableHint")}</p>
    {draft.map((view, index) => <div key={view.role} className="min-w-0 space-y-2 rounded-lg border border-line bg-panel p-2">
      <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-semibold"><input type="checkbox" className="h-5 w-5 shrink-0 accent-accent" checked={view.visible} onChange={event => { const visible = event.target.checked; setDraft(previous => previous.map(value => value.role === view.role ? { ...value, visible } : value)); }} />{t("studio.imageAdjustments.storyColor.visible", { layer: names[view.role] })}</label>
      <label htmlFor={`${id}-${index}`} className="block text-xs">{t("studio.imageAdjustments.storyColor.opacity", { layer: names[view.role], percent: Math.round(view.opacity * 100) })}
        <input id={`${id}-${index}`} type="range" min={0} max={100} step={1} className={STORY_COLOR_FIELD + " h-11 accent-accent"} value={Math.round(view.opacity * 100)} onChange={event => { const opacity = event.currentTarget.valueAsNumber / 100; setDraft(previous => previous.map(value => value.role === view.role ? { ...value, opacity } : value)); }} />
      </label>
      <button type="button" className={STORY_COLOR_BUTTON} onClick={() => onDownload(view.role)}>{t("studio.imageAdjustments.storyColor.downloadLayer", { layer: names[view.role] })}</button>
    </div>)}
    <div className="flex flex-wrap gap-2"><button type="button" className={STORY_COLOR_BUTTON} disabled={disabled || !dirty} onClick={() => onApply(draft)}>{t("studio.imageAdjustments.storyColor.apply")}</button><button type="button" className={STORY_COLOR_BUTTON} disabled={disabled} onClick={() => setDraft(storyColorLayerViews({ layers: result.layers }))}>{t("studio.imageAdjustments.storyColor.reset")}</button></div>
  </fieldset>;
}
