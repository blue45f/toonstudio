/**
 * 브러시 질감 고르기 — 절차적 노이즈, 종이 여섯 장, 무늬 네 가지, 내 그림. 고른 질감은 이름이나 작은 타일로 획에 함께
 * 저장된다.
 */

import { useState } from "react";

import { updateStudioBrushDynamicsGrain } from "./studio-brush-dynamics-editor";
import { STUDIO_BRUSH_GRAIN_SOURCES } from "./studio-brush-grain-source-catalog";
import {
  studioBrushGrainTexturePictureSourcePatch,
  studioBrushGrainTextureProceduralSourcePatch,
  studioBrushGrainTextureStrength,
} from "./studio-brush-grain-texture-edit";
import { STUDIO_BRUSH_GRAIN_TEXTURE_I18N_KO as KO } from "./studio-brush-grain-texture-i18n";
import { StudioBrushGrainImageControl } from "./StudioBrushGrainImageControl";

import type { NormalizedStudioBrushDynamicsSettings } from "./studio-brush-dynamics";
import type { StudioBrushGrainTile } from "./studio-brush-grain-tile";

import { useT } from "@/shared/lib/i18n";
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
  const t = useT();
  const { grain } = settings;
  const { source, tile } = grain;
  // 다른 질감과 견줘 보고 돌아올 수 있게, 떠난 내 그림과 노이즈의 진하기를 이 화면이 기억한다. 진하기는 그때 고른
  // 그림을 쓰는 동안만 맞다. 그림이 다르면 그사이 브러시가 바뀐 것이다.
  const [leftOwnTile, setLeftOwnTile] = useState<StudioBrushGrainTile | null>(null);
  const [leftNoise, setLeftNoise] = useState<{ strength: number; tile: string } | null>(null);
  const ownActive = tile?.kind === "picture", ownTile = ownActive ? tile : leftOwnTile;
  const ownLabel = t("studio.brushGrainTexture.ownImage", KO["studio.brushGrainTexture.ownImage"]);
  const selected = STUDIO_BRUSH_GRAIN_SOURCES.find((entry) => tile?.kind === "builtin" && entry.id === tile.id) ?? null;
  const activeLabel = ownActive ? ownLabel : selected?.label;
  const procedural = !source && !tile;
  const noiseStrength = leftNoise && leftNoise.tile === JSON.stringify(tile) ? leftNoise.strength : null;
  /** 고른 그림으로 바꾸고, 실제로 적힌 타일을 돌려준다. 획에 다 담기지 않는 타일은 줄어든다. */
  const pickTile = (picked: StudioBrushGrainTile) => {
    const next = updateStudioBrushDynamicsGrain(settings, { source: null, tile: picked, ...studioBrushGrainTexturePictureSourcePatch(grain) });
    const strength = procedural ? studioBrushGrainTextureStrength(grain) : noiseStrength;
    setLeftOwnTile(ownTile);
    setLeftNoise(strength === null ? null : { strength, tile: JSON.stringify(next.grain.tile) });
    onSettingsChange(next);
    return next.grain.tile;
  };
  const pickNoise = () => {
    setLeftOwnTile(ownTile);
    onSettingsChange(updateStudioBrushDynamicsGrain(settings, {
      source: null, tile: null, ...studioBrushGrainTextureProceduralSourcePatch(grain, noiseStrength),
    }));
  };
  return (
    <div className="space-y-1.5">
      <p className="text-xs font-bold text-fg-2">그레인 소스</p>
      <div role="radiogroup" aria-label="그레인 소스" className="flex flex-wrap gap-1.5">
        <SourceRadio
          label="절차적 노이즈"
          checked={procedural}
          onPick={pickNoise}
        />
        {STUDIO_BRUSH_GRAIN_SOURCES.map((entry) => (
          <SourceRadio
            key={entry.id}
            label={entry.label}
            title={entry.description}
            checked={entry === selected}
            onPick={() => pickTile(entry.tile)}
          />
        ))}
        {ownTile ? <SourceRadio label={ownLabel} checked={ownActive} onPick={() => pickTile(ownTile)} /> : null}
      </div>
      {activeLabel ? (
        <p className="text-xs text-fg-3">
          적용 중인 종이 결: {activeLabel}
        </p>
      ) : null}
      <StudioBrushGrainImageControl grain={grain} onTile={pickTile} />
    </div>
  );
}
