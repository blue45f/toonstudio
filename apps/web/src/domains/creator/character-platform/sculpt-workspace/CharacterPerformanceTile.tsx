import { useCharacterPerformanceTile } from "./character-performance-gallery";
import { CharacterSlotPreview } from "./character-sculpt-preview";

import type { CharacterHandSide, CharacterSlotEntry } from "./character-sculpt-contract";
import type { CSSProperties } from "react";

export function CharacterPerformanceTile({ id, label, style }: {
  readonly id: string;
  readonly label: string;
  readonly style: CSSProperties;
}) {
  return (
    <span className="grid size-full place-items-center overflow-hidden bg-canvas">
      <span
        role="img"
        aria-label={label}
        data-character-performance-render={id}
        className="block aspect-[4/5] h-full max-w-full bg-no-repeat"
        style={style}
      />
    </span>
  );
}

/** 추천 줄과 상세 보기도 같은 손·같은 프리셋을 보여 준다. */
export function CharacterPresetSample({ entry, selected, size, handSide }: {
  readonly entry: CharacterSlotEntry;
  readonly selected: boolean;
  readonly size: number;
  readonly handSide?: CharacterHandSide;
}) {
  const tile = useCharacterPerformanceTile(entry, handSide, selected);
  return tile.style
    ? <CharacterPerformanceTile id={entry.id} label={entry.label} style={tile.style} />
    : <CharacterSlotPreview hairDiagramOnly={tile.pending} spec={entry.preview} size={size} handSide={handSide} selected={selected} title={entry.label} />;
}
