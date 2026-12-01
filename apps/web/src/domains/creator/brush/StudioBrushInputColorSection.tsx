import { ChevronDown, PenLine } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";

import { updateStudioBrushDynamicsColorDynamics } from "./studio-brush-dynamics-editor";
import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics-types";
import type { StudioBrushInputColorChannels, StudioBrushInputColorSource } from "./studio-brush-input-color-dynamics";
import { STUDIO_BRUSH_INPUT_COLOR_I18N_KO as KO } from "./studio-brush-input-color-i18n";

import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

type InputColorKey = keyof typeof KO;

const SOURCES: readonly (readonly [StudioBrushInputColorSource, InputColorKey])[] = [
  ["pressure", "studio.brushInputColor.pressure"],
  ["tilt", "studio.brushInputColor.tilt"],
  ["twist", "studio.brushInputColor.twist"],
];

const CHANNELS: readonly (readonly [keyof StudioBrushInputColorChannels, InputColorKey])[] = [
  ["hue", "studio.brushInputColor.hue"],
  ["saturation", "studio.brushInputColor.saturation"],
  ["lightness", "studio.brushInputColor.lightness"],
  ["secondary", "studio.brushInputColor.secondary"],
];

/**
 * Procreate Brush Studio 의 Color Pressure·Color Tilt·Color barrel roll 에 해당하는 슬라이더 12개.
 * 값은 `colorDynamics.inputColor` 에 들어가고 0 이 되면 정규화가 키를 지워 예전 브러시 JSON 과 같아진다.
 */
export function StudioBrushInputColorSection({
  settings,
  onSettingsChange,
}: {
  readonly settings: NormalizedStudioBrushDynamicsSettings;
  readonly onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}) {
  const t = useT();
  const label = (key: InputColorKey) => t(key, KO[key]);
  const inputColor = settings.colorDynamics.inputColor ?? {};
  const activeCount = Object.values(inputColor).reduce((sum, channels) => sum + Object.keys(channels ?? {}).length, 0);
  const setAmount = (source: StudioBrushInputColorSource, channel: keyof StudioBrushInputColorChannels, amount: number) =>
    onSettingsChange(updateStudioBrushDynamicsColorDynamics(settings, {
      inputColor: { ...inputColor, [source]: { ...inputColor[source], [channel]: amount } },
    }));

  return (
    <details className="group rounded-xl border border-line bg-panel/70" data-testid="studio-brush-input-color-section">
      <summary
        className={cn(
          "flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-fg select-none [word-break:keep-all] [&::-webkit-details-marker]:hidden",
          STUDIO_FOCUS_RING,
        )}
      >
        <span className="flex items-center gap-1.5">
          <PenLine className="size-3.5 text-accent" aria-hidden="true" />
          <span>{label("studio.brushInputColor.title")}</span>
        </span>
        <span className="flex items-center gap-1.5">
          {activeCount > 0 && (
            <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-bold tabular-nums text-accent">{activeCount}</span>
          )}
          <ChevronDown
            className="size-3.5 text-fg-3 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </span>
      </summary>
      <div className="grid gap-2 border-t border-line/70 p-2">
        <p className="text-[0.65rem] leading-relaxed text-fg-3 [word-break:keep-all]">{label("studio.brushInputColor.hint")}</p>
        {SOURCES.map(([source, sourceKey]) => (
          <fieldset key={source} className="grid gap-1.5 sm:grid-cols-2">
            <legend className="mb-1 text-[0.68rem] font-bold text-fg-2">{label(sourceKey)}</legend>
            {CHANNELS.map(([channel, channelKey]) => {
              const amount = inputColor[source]?.[channel] ?? 0;
              const name = `${label(sourceKey)} → ${label(channelKey)}`;
              return (
                <label key={channel} className="block rounded-lg border border-line bg-card/55 px-2.5 py-2">
                  <span className="flex items-center justify-between gap-2 text-[0.68rem] font-semibold text-fg-2">
                    <span>{label(channelKey)}</span>
                    <span className="tabular-nums text-fg">{Math.round(amount * 100)}%</span>
                  </span>
                  <input
                    type="range"
                    aria-label={name}
                    min={channel === "secondary" ? 0 : -1}
                    max={1}
                    step={0.01}
                    value={amount}
                    onChange={(event) => setAmount(source, channel, Number(event.currentTarget.value))}
                    className="mt-1 h-8 w-full cursor-pointer accent-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
                  />
                </label>
              );
            })}
          </fieldset>
        ))}
      </div>
    </details>
  );
}
