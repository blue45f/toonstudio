import { Loader2, Paintbrush } from "lucide-react";
import { cx } from "@/shared/lib/cx";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { studioAutoColorApplyModeCopy, studioAutoColorPairCopy } from "./studio-auto-color-layer-pair-copy";
import { STUDIO_AUTO_COLOR_APPLY_TARGET_MODES, type StudioAutoColorApplyTargetMode } from "../studio-auto-color-hints-advanced-fill";

export function StudioAutoColorApplyControls(props: {
  mode: StudioAutoColorApplyTargetMode;
  onChange: (mode: StudioAutoColorApplyTargetMode) => void;
  available: Record<StudioAutoColorApplyTargetMode, boolean>;
  layerPairUnavailableReason?: string | null;
  canApply: boolean;
  busy: boolean;
  applying: boolean;
  onApply: () => void;
}) {
  const bt = useBilingual("studio.autoColorLayerPair");
  const modes = STUDIO_AUTO_COLOR_APPLY_TARGET_MODES.map(mode => ({ id: mode.id, ...studioAutoColorApplyModeCopy(mode.id, bt) }));
  return (
    <div data-studio-auto-color-apply-target="true" className="space-y-2 rounded-lg border border-line bg-panel/30 p-2">
      <p className="text-xs font-semibold text-fg-2">{studioAutoColorPairCopy("target", bt)}</p>
      <div role="radiogroup" aria-label={studioAutoColorPairCopy("targetGroup", bt)} className="grid grid-cols-1 gap-1.5">
        {modes.map(mode => (
          <button key={mode.id} type="button" role="radio" aria-checked={props.mode === mode.id}
            disabled={!props.available[mode.id]}
            title={mode.id === "line-base-layers" && props.layerPairUnavailableReason ? props.layerPairUnavailableReason : mode.description}
            onClick={() => props.onChange(mode.id)}
            className={cx("min-h-11 rounded-md border px-2 py-1.5 text-left text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              props.mode === mode.id ? "border-accent/50 bg-accent-soft/40 text-accent" : "border-line bg-card text-fg-2 hover:bg-raised")}>
            <span className="block">{mode.label}</span>
            <span className="mt-0.5 block font-normal leading-snug text-fg-3">{mode.description}</span>
          </button>
        ))}
      </div>
      {props.layerPairUnavailableReason ? <p role="status" className="text-xs text-fg-3">{props.layerPairUnavailableReason}</p> : null}
      <button type="button" data-studio-auto-color-apply="true" disabled={!props.canApply || props.busy || props.applying}
        onClick={props.onApply}
        className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border border-good/50 bg-good/15 px-3 text-xs font-bold text-good transition-colors hover:bg-good/25 disabled:cursor-not-allowed disabled:border-line disabled:bg-raised disabled:text-fg-3 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        {props.applying ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : <Paintbrush size={16} aria-hidden="true" />}
        {props.applying ? studioAutoColorPairCopy("applying", bt) : studioAutoColorApplyModeCopy(props.mode, bt).apply}
      </button>
    </div>
  );
}
