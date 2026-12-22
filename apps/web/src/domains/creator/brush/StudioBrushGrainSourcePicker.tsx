/** 브러시 질감 고르기 — 절차적 노이즈, 종이 여섯 장, 무늬 네 가지. 고른 질감은 이름으로 획에 함께 저장된다. */

import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_GRAIN_SOURCES } from "./studio-brush-grain-source-catalog";
import { studioBrushGrainTextureEnablePatch, studioBrushGrainTextureProceduralSourcePatch } from "./studio-brush-grain-texture-edit";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import type { StudioBrushGrainSettings } from "./studio-brush-material-dynamics";

import { cn } from "@/shared/lib/utils";

function SourceRadio({ label, title, checked, onPick }: {
  label: string;
  title?: string;
  checked: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      title={title}
      onClick={onPick}
      className={cn(
        "min-h-9 rounded-lg border px-2.5 text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
        checked ? "border-accent/50 bg-accent-soft/30 text-fg" : "border-line bg-card/55 text-fg-2",
      )}
    >
      {label}
    </button>
  );
}

export function StudioBrushGrainSourcePicker({ settings, onSettingsChange }: {
  settings: NormalizedStudioBrushDynamicsSettings;
  onSettingsChange: (settings: NormalizedStudioBrushDynamicsSettings) => void;
}) {
  const { grain } = settings;
  const { source, tile } = grain;
  const selected = STUDIO_BRUSH_GRAIN_SOURCES.find((entry) => tile?.kind === "builtin" && entry.id === tile.id) ?? null;
  const update = (patch: Partial<StudioBrushGrainSettings>) => onSettingsChange(updateStudioBrushDynamicsGrain(settings, patch));
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-bold text-fg-2">그레인 소스</p>
      <div role="radiogroup" aria-label="그레인 소스" className="flex flex-wrap gap-1.5">
        <SourceRadio
          label="절차적 노이즈"
          checked={!source && !tile}
          // 꺼진 종이 질감 브러시가 섹션에 숨어 있던 깊이로 켜지지 않게 꺼진 채로 옮긴다.
          onPick={() => update({ source: null, tile: null, ...studioBrushGrainTextureProceduralSourcePatch(grain) })}
        />
        {STUDIO_BRUSH_GRAIN_SOURCES.map((entry) => (
          <SourceRadio
            key={entry.id}
            label={entry.label}
            title={entry.description}
            checked={entry === selected}
            // 질감을 골랐는데 강도 0이라 아무것도 안 보이는 마찰을 막는다.
            onPick={() => update({ source: null, tile: entry.tile, ...studioBrushGrainTextureEnablePatch(grain) })}
          />
        ))}
      </div>
      {selected ? (
        <p className="text-xs text-fg-3">
          적용 중인 종이 결: {selected.label}
        </p>
      ) : null}
    </div>
  );
}
