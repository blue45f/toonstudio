import { useRef } from "react";

import { useCharacterFaceThumbnail } from "./character-face-thumbnail-source";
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

/** 추천과 상세 표정도 보이는 동안만 같은 얼굴 사진을 공유한다. */
function ExpressionSample({ entry, size, selected }: {
  readonly entry: CharacterSlotEntry;
  readonly selected: boolean;
  readonly size: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const face = useCharacterFaceThumbnail(entry, ref);
  return (
    <span ref={ref} className="block size-full overflow-hidden">
      {face.url
        ? <img data-character-face-render="true" className="size-full object-cover" src={face.url} alt={entry.label} draggable={false} />
        : <CharacterSlotPreview spec={entry.preview} size={size} selected={selected} title={entry.label} />}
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
  return (
    <span className="grid place-items-center" title={tile.standIn?.detail}>
      <span className="block overflow-hidden" style={{ width: size, height: size }}>
        {tile.style ? (
          <CharacterPerformanceTile id={entry.id} label={tile.standIn ? `${entry.label} · ${tile.standIn.detail}` : entry.label} style={tile.style} />
        ) : entry.slot === "expression" && !tile.pending ? (
          <ExpressionSample entry={entry} size={size} selected={selected} />
        ) : (
          <CharacterSlotPreview hairDiagramOnly={tile.pending} spec={entry.preview} size={size} handSide={handSide} selected={selected} title={entry.label} />
        )}
      </span>
      {tile.standIn && (
        <span aria-hidden className="break-keep px-1 text-xs font-semibold leading-snug text-fg">{tile.standIn.label}</span>
      )}
    </span>
  );
}
