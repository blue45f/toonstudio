/**
 * 얼굴 파츠 추천(G05) — 후보 하나(라디오). 지금 모델 머리에 그 카드만 적용한 실제 렌더 썸네일(G11)을 쓰고, 렌더 전이거나
 * 지원하지 않는 모델이면 카드 도해를 보여 준다.
 */
import { useRef } from "react";

import { useCharacterFaceThumbnail } from "./character-face-thumbnail-source";
import { CharacterSlotPreview } from "./character-shaper-preview";

import type { CharacterSlotEntry } from "./character-shaper-contract";

import { cn } from "@/shared/lib/utils";

export interface CharacterFaceMatchCandidateProps {
  readonly name: string;
  readonly entry: CharacterSlotEntry;
  readonly rank: number;
  readonly similarity: number;
  readonly checked: boolean;
  readonly unavailableReason: string | null;
  readonly onSelect: () => void;
}

export function CharacterFaceMatchCandidate({ name, entry, rank, similarity, checked, unavailableReason, onSelect }: CharacterFaceMatchCandidateProps) {
  const previewRef = useRef<HTMLSpanElement>(null);
  const render = useCharacterFaceThumbnail(entry, previewRef);
  const disabled = unavailableReason !== null;
  return (
    <label
      data-character-face-match-candidate={entry.id}
      title={unavailableReason ?? entry.hint}
      className={cn(
        "relative flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent",
        checked ? "border-accent bg-accent-soft/40 shadow-[0_0_0_1px_var(--color-accent)]" : "border-line bg-card hover:border-line-strong",
        disabled && "cursor-not-allowed opacity-50",
      )}
    >
      <input
        type="radio"
        name={name}
        value={entry.id}
        checked={checked}
        disabled={disabled}
        onChange={onSelect}
        aria-label={`${rank}위 ${entry.label}, 일치 ${similarity}%${disabled ? `, ${unavailableReason}` : ""}`}
        className="sr-only"
      />
      <span ref={previewRef} className="relative block aspect-square w-full overflow-hidden bg-canvas/70">
        {render.url ? (
          <img src={render.url} alt="" draggable={false} data-character-face-render="true" className="h-full w-full object-cover" />
        ) : (
          <CharacterSlotPreview spec={entry.preview} selected={checked} className="h-full w-full" title={entry.label} />
        )}
        <span className="absolute left-1 top-1 rounded-full border border-line/70 bg-panel/85 px-1.5 text-[0.6rem] font-bold text-fg-2">
          {rank}위
        </span>
      </span>
      <span className="px-1.5 py-1">
        <span className="block truncate text-[0.64rem] font-semibold text-fg">{entry.label}</span>
        <span className="block text-[0.6rem] tabular-nums text-fg-3">일치 {similarity}%</span>
      </span>
    </label>
  );
}
