/**
 * 뷰포트 아래 표정·포즈·손 모양 썸네일 스트립(참조 아트의 하단 필름 스트립).
 *
 * 카드는 오른쪽 선반과 같은 카탈로그 항목이고, 누르면 같은 적용 명령으로 한 번에 한 Undo 단계만
 * 쌓인다. 표정은 현재 배우에 맞게 확대하며, 실제로 그릴 수 없는 표정은 도해로 구분한다.
 */
import { Check } from "lucide-react";
import { useContext, useId, useMemo, useRef, useState } from "react";

import { ExpressionActor } from "./character-expression-actor";
import { commitCharacterPresetClick } from "./character-preset-click";
import { CHARACTER_POSE_GROUPS } from "./character-sculpt-catalog";
import { CharacterPerformanceTile } from "./CharacterPerformanceTile";
import { CharacterPoseHandOptions } from "./CharacterPoseHandOptions";
import { PerformanceGalleryModel, useCharacterPerformanceTile } from "./character-performance-gallery";
import { useCharacterFaceThumbnail } from "./character-face-thumbnail-source";
import {
  CHARACTER_PERFORMANCE_TABS,
  POSE_GROUP_EN,
  listCharacterPerformanceEntries,
} from "./character-sculpt-performance";
import { CharacterSlotPreview } from "./character-sculpt-preview";
import { CHARACTER_HAND_SIDE_OPTIONS, isCharacterEntrySelected } from "./character-sculpt-ui-model";

import type { CharacterPerformancePoseFilter, CharacterPerformanceTab } from "./character-sculpt-performance";
import type { CharacterHandSide, CharacterSlotEntry } from "./character-sculpt-contract";
import type { CharacterShaperBinding, CharacterSlotCardProps } from "./character-sculpt-ui-contract";
import type { KeyboardEvent, MouseEvent } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const PREVIEW_SIZE = 50;

function PerformanceStripItem({
  entry,
  handSide,
  selected,
  disabled,
  title,
  onSelect,
}: {
  readonly entry: CharacterSlotEntry;
  readonly handSide: CharacterHandSide;
  readonly selected: boolean;
  readonly disabled: boolean;
  readonly title: string;
  readonly onSelect: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const thumbRef = useRef<HTMLSpanElement>(null);
  const reasonId = useId();
  const tile = useCharacterPerformanceTile(entry, handSide);
  const faceRender = useCharacterFaceThumbnail(entry, thumbRef, !tile.pending && !tile.style);
  const description = tile.standIn?.detail ?? faceRender.fallbackReason;
  return (
    <button
      type="button"
      data-character-performance-entry={entry.id}
      data-character-performance-source={tile.standIn ? "stand-in" : tile.style ? "example" : faceRender.url ? "actor" : "diagram"}
      aria-pressed={selected}
      aria-label={entry.slot === "expression" || tile.standIn ? entry.label : undefined}
      aria-describedby={description ? reasonId : undefined}
      disabled={disabled}
      title={description ? `${title} · ${description}` : title}
      onClick={onSelect}
    >
      <span ref={thumbRef} className="relative block size-[50px] shrink-0 overflow-hidden rounded-lg bg-canvas/70">
        {tile.style ? (
          <CharacterPerformanceTile id={entry.id} label={entry.label} style={tile.style} />
        ) : faceRender.url ? (
          <img
            src={faceRender.url}
            alt=""
            draggable={false}
            data-character-face-render="true"
            className="size-full object-cover"
          />
        ) : (
          <CharacterSlotPreview spec={entry.preview} handSide={handSide} size={PREVIEW_SIZE} selected={selected} title={entry.label} />
        )}
      </span>
      <span className="character-performance-strip__label">{entry.label}</span>
      {tile.standIn && <span className="w-full break-keep text-xs font-semibold leading-tight text-fg [overflow-wrap:anywhere]">{tile.standIn.label}</span>}
      {description && <span className="sr-only" id={reasonId}>{description}</span>}
      {selected ? <Check size={12} aria-hidden className="character-performance-strip__check" /> : null}
    </button>
  );
}

export function CharacterShaperPerformanceStrip({ binding, onCommitEntry }: {
  readonly binding: CharacterShaperBinding;
  readonly onCommitEntry: CharacterSlotCardProps["onCommit"];
}) {
  const bt = useBilingual("CharacterShaperPerformanceStrip");
  const baseId = useId();
  const tabListRef = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<CharacterPerformanceTab>("expression");
  const examples = useContext(PerformanceGalleryModel);
  const actor = useContext(ExpressionActor);
  const [poseFilter, setPoseFilter] = useState<CharacterPerformancePoseFilter>("featured");
  const entries = useMemo(
    () => listCharacterPerformanceEntries(binding.catalog.entries, tab, poseFilter),
    [binding.catalog.entries, poseFilter, tab],
  );
  if (binding.profile.status !== "ready") return null;

  const lockReason = binding.busyReason
    ?? (binding.compareActive ? bt("처음 상태 비교를 마친 뒤에 적용할 수 있어요.", "Finish comparing with the original first.") : null);
  const panelId = `${baseId}-panel`;
  const tabId = (id: CharacterPerformanceTab) => `${baseId}-${id}`;
  const poseFilters: readonly { readonly id: CharacterPerformancePoseFilter; readonly label: string }[] = [
    { id: "featured", label: bt("추천", "Picks") },
    ...CHARACTER_POSE_GROUPS.map((group) => ({ id: group.id, label: bt(group.label, POSE_GROUP_EN[group.id]) })),
  ];

  const selectTab = (next: CharacterPerformanceTab, focus: boolean) => {
    binding.cancelPreview?.();
    setTab(next);
    if (focus) tabListRef.current?.ownerDocument.getElementById(tabId(next))?.focus();
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = CHARACTER_PERFORMANCE_TABS.findIndex((item) => item.id === tab);
    const count = CHARACTER_PERFORMANCE_TABS.length;
    const nextIndex = event.key === "ArrowRight" ? (index + 1) % count
      : event.key === "ArrowLeft" ? (index + count - 1) % count
        : event.key === "Home" ? 0 : event.key === "End" ? count - 1 : null;
    const next = nextIndex === null ? undefined : CHARACTER_PERFORMANCE_TABS[nextIndex];
    if (!next) return;
    event.preventDefault();
    selectTab(next.id, true);
  };

  return (
    <section
      data-character-performance-strip={tab}
      aria-label={bt("표정·포즈 빠른 적용", "Quick expressions and poses")}
      className="character-performance-strip"
    >
      <div className="character-performance-strip__head">
        <div ref={tabListRef} role="tablist" aria-label={bt("연기 종류", "Performance type")} className="character-performance-strip__tabs">
          {CHARACTER_PERFORMANCE_TABS.map((item) => {
            const selected = item.id === tab;
            return (
              <button
                key={item.id}
                id={tabId(item.id)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectTab(item.id, false)}
                onKeyDown={handleTabKeyDown}
              >
                {bt(item.ko, item.en)}
              </button>
            );
          })}
        </div>
        {tab === "pose" ? (
          <div role="group" aria-label={bt("포즈 묶음", "Pose groups")} className="character-performance-strip__filters">
            <CharacterPoseHandOptions binding={binding} inline />
            {poseFilters.map((filter) => (
              <button
                key={filter.id}
                type="button"
                aria-pressed={poseFilter === filter.id}
                onClick={() => {
                  binding.cancelPreview?.();
                  setPoseFilter(filter.id);
                }}
              >
                {filter.label}
              </button>
            ))}
          </div>
        ) : null}
        {tab === "hand-pose" && (
          <div role="group" aria-label={bt("빠른 적용할 손", "Quick hand target")} className="character-performance-strip__filters">
            {CHARACTER_HAND_SIDE_OPTIONS.map(option => (
              <button
                key={option.value}
                type="button"
                className="min-h-11 min-w-11"
                disabled={lockReason !== null}
                aria-pressed={binding.handSide === option.value}
                onClick={() => { binding.cancelPreview?.(); binding.setHandSide(option.value); }}
              >
                {bt(option.label, option.value === "both" ? "Both" : option.value === "left" ? "Left" : "Right")}
              </button>
            ))}
          </div>
        )}
        <p className="character-performance-strip__note">
          {lockReason ?? (tab === "expression" && actor && (!actor.original || !examples)
            ? bt("표정 확대 · 미지원 표정은 도해로 표시", "Close-ups · diagrams for unsupported expressions")
            : examples
              ? bt("기본 모델 예시 · 눌러서 내 캐릭터에 적용", "Base model examples · tap to apply to your character")
              : bt("모양 도해 · 누르면 3D에 바로 적용 · ⌘Z로 되돌리기", "Shape diagrams · tap to apply in 3D · ⌘Z to undo"))}
        </p>
      </div>
      <div
        id={panelId}
        role="tabpanel"
        aria-labelledby={tabId(tab)}
        className="character-performance-strip__items"
      >
        {entries.map((entry) => {
          const availability = binding.evaluate(entry);
          const selected = isCharacterEntrySelected(binding.recipe, entry);
          const disabled = lockReason !== null || availability.status === "unavailable";
          return (
            <PerformanceStripItem
              key={entry.id}
              entry={entry}
              handSide={binding.handSide}
              selected={selected}
              disabled={disabled}
              title={lockReason ?? availability.reason ?? entry.hint}
              onSelect={(event) => {
                if (!disabled) commitCharacterPresetClick(entry, event, onCommitEntry);
              }}
            />
          );
        })}
      </div>
    </section>
  );
}
