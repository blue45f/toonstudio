/**
 * Character Shaper — one visual preset card (4:5 preview, name, one-line intent, badge).
 *
 * States follow the design brief §3: default / hover / focus-visible / selected (accent ring +
 * check) / partial (warn badge + reason) / unavailable (dimmed + reason, still focusable,
 * `aria-disabled`). A deliberate hover or keyboard focus may enter a reversible runtime audition;
 * only a click promotes that candidate into document history.
 */
import { Ban, Check, Eye, Image, PencilRuler, TriangleAlert } from "lucide-react";
import { useId, useRef } from "react";

import { useCharacterRuntimeThumbnail } from "../thumbnail/character-runtime-thumbnail-store";
import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";

import { CharacterPerformanceTile } from "./CharacterPerformanceTile";
import { useCharacterPerformanceTile } from "./character-performance-gallery";
import { useCharacterFaceThumbnail } from "./character-face-thumbnail-source";
import { useCharacterHairThumbnail } from "./character-hair-thumbnail-source";
import { CharacterSlotPreview } from "./character-sculpt-preview";
import { characterGridDirectionForKey, describeAvailabilityBadge } from "./character-sculpt-ui-model";
import { useCharacterPresetInteraction } from "./useCharacterPresetInteraction";

import type { CharacterSlotCardProps } from "./character-sculpt-ui-contract";
import type { KeyboardEvent } from "react";

import { cn } from "@/shared/lib/utils";

/** 카드 미리보기 종류 배지(이름 · 설명). 렌더는 실제 3D, 도해는 모양 설명이다. */
const KIND_BADGE = {
  runtime: { label: "현재 조합 · 실제 3D", title: "현재 선택한 전체 캐릭터 조합의 실제 이미지예요." },
  "hair-render": { label: "헤어 렌더 · 실제 3D", title: "실제 헤어 생성기로 지금 모델 두상에 씌워 그린 이미지예요(지금 헤어 색 기준)." },
  "face-render": {
    label: "얼굴 렌더 · 실제 3D",
    title: "지금 모델 머리에 이 카드만 바꿔 적용해 따로 그린 실제 3D 이미지예요(다른 얼굴 슬롯은 지금 선택 그대로).",
  },
  "hair-example": {
    label: "기본 헤어 예시",
    title: "이 모델의 기본 얼굴과 옷에 선택할 헤어를 입힌 모습이에요. 편집한 모습은 3D 화면에서 확인하세요.",
  },
  example: {
    label: "기본 모델 예시",
    title: "이 모델의 기본 헤어와 의상으로 본 예시예요. 편집한 모습은 3D 화면에서 확인하세요.",
  },
  diagram: { label: "모양 도해", title: "모양을 설명하는 도해예요. 실제 적용 결과는 3D 화면에서 확인하세요." },
} as const;

const BADGE_TONE_CLASS = {
  good: "border-good/40 bg-good/10 text-good",
  warn: "border-warn/45 bg-warn/15 text-warn",
  bad: "border-bad/55 bg-panel/95 text-bad",
} as const;

export function CharacterSlotCard({
  entry,
  display = entry,
  availability,
  selected,
  temporarilyLocked = false,
  previewed = false,
  handSide,
  compact = false,
  tabIndex,
  onCommit,
  onHover,
  onFocus,
  onPreviewStart,
  onPreviewEnd,
  onKeyNavigate,
}: CharacterSlotCardProps) {
  const detailId = useId();
  const exampleId = useId();
  const previewRef = useRef<HTMLSpanElement>(null);
  const capturedThumbnail = useCharacterRuntimeThumbnail(entry.id);
  const tile = useCharacterPerformanceTile(entry, handSide, selected);
  // 기본 외형은 같은 인물의 사진을 함께 읽는다. 모양이나 염색이 달라졌거나 사진이 없을 때만 따로 렌더한다.
  const customHair = !tile.pending && !tile.style && entry.preview.kind === "hair" ? entry.preview : null;
  const hairRender = useCharacterHairThumbnail(customHair, selected, previewRef);
  const faceRender = useCharacterFaceThumbnail(entry, previewRef, !tile.pending && !tile.style);
  // 전신 사진으로는 손끝과 표정을 구별하기 어렵다. 선택 후에도 같은 부위·같은 배율로 비교한다.
  const closeUp = entry.preview.kind === "hand-pose" || entry.preview.kind === "expression" || entry.slot === "hair";
  const runtimeThumbnail = selected && !closeUp && !faceRender.url ? capturedThumbnail : null;
  const kind = runtimeThumbnail ? "runtime" : hairRender ? "hair-render" : tile.style
    ? entry.slot === "hair" ? "hair-example" : "example" : faceRender.url ? "face-render" : "diagram";
  const standIn = kind === "example" ? tile.standIn : null;
  const kindLabel = KIND_BADGE[kind].label;
  const kindTitle = kind === "diagram" && faceRender.fallbackReason
    ? `${KIND_BADGE.diagram.title} ${faceRender.fallbackReason}` : KIND_BADGE[kind].title;
  const badge = describeAvailabilityBadge(availability);
  const unavailable = temporarilyLocked || availability.status === "unavailable";
  const showBadge = availability.status !== "available";
  const title = badge.detail ? `${display.label} · ${badge.label} — ${badge.detail}` : `${display.label} · ${display.hint}`;
  const describedBy = [badge.detail && detailId, standIn && exampleId].filter(Boolean).join(" ");

  const interaction = useCharacterPresetInteraction({
    entry, unavailable, onCommit, onHover, onFocus, onPreviewStart, onPreviewEnd,
  });

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    interaction.onKeyDown(event);
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const direction = characterGridDirectionForKey(event.key);
    if (!direction) return;
    event.preventDefault();
    event.stopPropagation();
    onKeyNavigate(direction);
  };

  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-disabled={unavailable || undefined}
      aria-label={standIn ? display.label : undefined}
      aria-describedby={describedBy || undefined}
      tabIndex={tabIndex}
      title={standIn ? `${title} · ${standIn.detail}` : title}
      data-character-slot-card={entry.id}
      data-character-slot-card-compact={compact || undefined}
      data-character-slot-card-availability={availability.status}
      data-character-slot-card-selected={selected ? "true" : undefined}
      data-character-slot-card-previewed={previewed ? "true" : undefined}
      data-character-slot-card-runtime-thumbnail={runtimeThumbnail ? "true" : undefined}
      className={cn(
        "group relative flex min-h-11 w-full min-w-0 flex-col overflow-hidden rounded-2xl border text-left shadow-[inset_0_1px_0_var(--atelier-specular-top,transparent)]",
        "transition-[border-color,box-shadow,background-color] duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none",
        STUDIO_FOCUS_RING,
        previewed
          ? "border-accent bg-accent-soft/55 shadow-[0_0_0_2px_var(--color-accent)]"
          : selected
            ? "border-accent bg-accent-soft/40 shadow-[0_0_0_1px_var(--color-accent)]"
            : "border-line bg-card hover:border-line-strong hover:bg-raised/70",
        unavailable && "cursor-not-allowed",
      )}
      {...interaction}
      onKeyDown={handleKeyDown}
    >
      <span
        ref={previewRef}
        className={cn(
          "relative block w-full overflow-hidden bg-canvas/70",
          compact ? "aspect-[4/3] max-h-28" : "aspect-[4/5]",
          unavailable && "opacity-45 grayscale-[0.4]",
        )}
      >
        {runtimeThumbnail ? (
          <img
            src={runtimeThumbnail}
            alt=""
            draggable={false}
            className="h-full w-full object-contain"
          />
        ) : tile.style ? (
          <CharacterPerformanceTile id={entry.id} label={display.label} style={tile.style} />
        ) : hairRender ? (
          <img src={hairRender} alt={display.label} draggable={false} data-character-hair-render="true"
            className="h-full w-full object-contain" />
        ) : faceRender.url ? (
          // 대체 텍스트는 도해의 접근 이름과 같은 카드 이름이라 렌더 전후로 카드 낭독이 바뀌지 않는다.
          <img
            src={faceRender.url}
            alt={display.label}
            draggable={false}
            data-character-face-render="true"
            className={cn("block h-full object-cover", entry.slot === "expression" ? "mx-auto aspect-square max-w-full" : "w-full")}
          />
        ) : (
          <CharacterSlotPreview handSide={handSide} hairDiagramOnly spec={entry.preview} selected={selected} className="h-full w-full" title={display.label} />
        )}
        {!standIn && <span data-character-slot-card-kind={kind}
          title={kindTitle}
          className="absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full border border-line/70 bg-panel/85 px-1.5 py-0.5 text-xs font-semibold text-fg-2 opacity-85 transition-opacity group-hover:opacity-100">
          {kind === "diagram" ? <PencilRuler size={9} aria-hidden /> : <Image size={9} aria-hidden />}
          <span data-character-slot-card-kind-label="true">{kindLabel}</span>
        </span>}
        {previewed ? (
          <span className="absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full border border-accent/60 bg-panel/90 px-1.5 py-0.5 text-xs font-bold text-accent">
            <Eye size={10} aria-hidden />
            3D 미리보기
          </span>
        ) : showBadge ? (
          <span
            className={cn(
              "absolute left-1.5 top-1.5 inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-xs font-semibold",
              BADGE_TONE_CLASS[badge.tone],
            )}
          >
            {unavailable ? <Ban size={10} aria-hidden /> : <TriangleAlert size={10} aria-hidden />}
            {badge.label}
          </span>
        ) : null}
        {previewed ? (
          <span className="absolute bottom-1.5 right-1.5 rounded-full border border-accent/50 bg-panel/90 px-2 py-0.5 text-xs font-bold text-accent">
            클릭해 확정
          </span>
        ) : null}
        {selected ? (
          <span aria-hidden className="absolute bottom-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-accent text-on-accent shadow-sm">
            <Check size={14} />
          </span>
        ) : null}
      </span>
      <span className={cn("flex min-w-0 flex-col gap-0.5 px-2.5 py-1.5", unavailable && "opacity-70")}>
        <span className="break-words text-[0.8rem] font-semibold leading-tight text-fg">{display.label}</span>
        {standIn ? (
          <span className="flex flex-wrap items-baseline gap-x-1 break-keep text-xs leading-snug text-fg-2 [overflow-wrap:anywhere]">
            <span data-character-slot-card-kind="stand-in" className="font-semibold text-fg">{standIn.label}</span>
            <span>{standIn.target}</span>
            <span className="sr-only" id={exampleId}>{standIn.detail}</span>
          </span>
        ) : (
          <span data-character-slot-card-hint="true" className="line-clamp-1 text-xs leading-snug text-fg-3">{display.hint}</span>
        )}
        {badge.detail ? (
          <span
            id={detailId}
            className={cn(
              "mt-1 block break-words leading-snug",
              compact ? "text-xs" : "text-xs",
              badge.tone === "bad" ? "text-bad" : "text-warn",
            )}
          >
            {badge.detail}
          </span>
        ) : null}
      </span>
    </button>
  );
}
