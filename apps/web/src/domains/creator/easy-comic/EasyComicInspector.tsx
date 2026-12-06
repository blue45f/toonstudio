/**
 * 쉬운 웹툰 제작실 우측 편집 패널 — 핵심 제어(말풍선·배경·캐릭터·자동 감정 연출)는
 * 한눈에 두고, 캐릭터 외형 맞춤·세부 효과·AI 프롬프트 묶음은 접힘 영역으로 정리한다.
 */

import { ChevronDown, Copy, Music2, Palette, SlidersHorizontal, Wand2 } from "lucide-react";
import { useState } from "react";

import { copyText } from "@/shared/lib/copy-text";

import {
  EASY_COMIC_ACCESSORIES,
  EASY_COMIC_BACKGROUNDS,
  EASY_COMIC_BUBBLE_STYLES,
  EASY_COMIC_EFFECTS,
  EASY_COMIC_EXPRESSIONS,
  EASY_COMIC_HAIR_SWATCHES,
  EASY_COMIC_OUTFIT_SWATCHES,
  EASY_COMIC_POSES,
  EASY_COMIC_SFX_STAMPS,
  EASY_COMIC_SHOT_ANGLES,
  type EasyComicAccessoryId,
  type EasyComicBackgroundId,
  type EasyComicBubbleStyleId,
  type EasyComicCharacter,
  type EasyComicEffectId,
  type EasyComicExpressionId,
  type EasyComicFormatId,
  type EasyComicPanel,
  type EasyComicPoseId,
  type EasyComicPromptItem,
  type EasyComicShotAngleId,
  type EasyComicSpeakerSlot,
} from "./easy-comic-catalog";
import {
  EASY_COMIC_VFX_PRESETS,
  getEasyComicVfxPreset,
  type EasyComicVfxId,
} from "./easy-comic-vfx";
import { EasyComicReadabilityDrawer } from "./EasyComicReadabilityDrawer";

export interface EasyComicInspectorProps {
  readonly panel: EasyComicPanel;
  readonly panelIndex: number;
  readonly formatId?: EasyComicFormatId;
  readonly characters: readonly EasyComicCharacter[];
  readonly promptBundle: readonly EasyComicPromptItem[];
  readonly onUpdatePanel: (patch: Partial<EasyComicPanel>) => void;
  readonly onUpdateBubble: (patch: Partial<EasyComicPanel["bubble"]>) => void;
  readonly onReadabilityAutoFixNotice?: (reasonKo: string) => void;
  readonly onUpdateCastMember: (slotIndex: number, patch: Partial<EasyComicPanel["cast"][number]>) => void;
  readonly onSetCastCount: (count: 1 | 2) => void;
  readonly onApplyEmotionDirection: () => void;
  readonly onUpdateCharacter: (
    characterId: string,
    patch: Partial<Pick<EasyComicCharacter, "name" | "hairColor" | "outfitColor" | "accessory">>,
  ) => void;
}

const SPEAKER_SLOTS: readonly { readonly id: EasyComicSpeakerSlot; readonly labelKo: string }[] = [
  { id: "left", labelKo: "왼쪽 인물" },
  { id: "center", labelKo: "가운데" },
  { id: "right", labelKo: "오른쪽 인물" },
];

export function EasyComicInspector({
  panel,
  panelIndex,
  formatId = "four-cut-grid",
  characters,
  promptBundle,
  onUpdatePanel,
  onUpdateBubble,
  onReadabilityAutoFixNotice,
  onUpdateCastMember,
  onSetCastCount,
  onApplyEmotionDirection,
  onUpdateCharacter,
}: EasyComicInspectorProps) {
  const [editingSlotIndex, setEditingSlotIndex] = useState(0);
  const [customizingCharacterId, setCustomizingCharacterId] = useState(
    () => panel.cast[0]?.characterId ?? characters[0]?.id ?? "char-haneul",
  );
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const safeSlotIndex = Math.min(editingSlotIndex, Math.max(0, panel.cast.length - 1));
  const activeCastSlot = panel.cast[safeSlotIndex] ?? panel.cast[0];
  const customizingCharacter = characters.find((item) => item.id === customizingCharacterId)
    ?? characters[0];

  const activeVfxId = panel.vfxId ?? "none";
  const activeVfxIntensity = panel.vfxIntensity ?? 65;
  const activeVfxPreset = getEasyComicVfxPreset(activeVfxId);

  const handleCopyPromptBundle = async () => {
    const serialized = promptBundle
      .map((item) => `[${item.shotSummary}] (${item.consistencyTag})\n${item.positivePrompt}`)
      .join("\n\n");
    const ok = await copyText(serialized);
    setCopiedPrompt(ok);
  };

  return (
    <aside
      aria-label="선택한 컷 편집 도구"
      data-testid="easy-comic-inspector"
      className="flex min-w-0 flex-col gap-3 rounded-2xl border border-line bg-panel p-3 sm:p-4"
    >
      <div className="flex items-center justify-between gap-2 border-b border-line pb-2.5">
        <h2 className="text-base font-bold text-fg [word-break:keep-all]">
          <span className="tabular-nums">{panelIndex + 1}</span>번 컷 다듬기
        </h2>
        <span
          data-testid="easy-comic-bgm-badge"
          className="inline-flex items-center gap-1 rounded-full bg-raised px-2.5 py-1 text-xs font-medium text-fg-2"
        >
          <Music2 size={13} aria-hidden="true" />
          {panel.bgmMood}
        </span>
      </div>

      {/* 1. 대사 & 스마트 말풍선 + 원클릭 감정 자동 연출 */}
      <section className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3" data-ink="panel" aria-labelledby="easy-bubble-heading">
        <div className="flex items-center justify-between gap-2">
          <h3 id="easy-bubble-heading" className="text-sm font-semibold text-fg [word-break:keep-all]">
            대사와 말풍선
          </h3>
          <span className="text-xs text-fg-3 tabular-nums">{panel.bubble.text.length}자</span>
        </div>

        <label htmlFor="easy-comic-dialogue-input" className="sr-only">
          선택한 컷 대사 입력
        </label>
        <textarea
          id="easy-comic-dialogue-input"
          rows={2}
          maxLength={90}
          value={panel.bubble.text}
          onChange={(event) => onUpdateBubble({ text: event.target.value })}
          placeholder="대사를 적어 보세요. 줄바꿈과 말풍선 크기가 자동으로 맞춰져요."
          className="mt-2 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-fg placeholder:text-fg-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        />

        <div className="mt-2.5">
          <p className="text-xs font-medium text-fg-2">말풍선 꼬리가 향할 화자</p>
          <div className="mt-1.5 grid grid-cols-3 gap-1.5" role="group" aria-label="말풍선 화자 위치">
            {SPEAKER_SLOTS.map((slot) => {
              const active = panel.bubble.speakerSlot === slot.id;
              return (
                <button
                  key={slot.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateBubble({ speakerSlot: slot.id })}
                  className={`min-h-11 rounded-lg border px-2 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none ${
                    active
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                  }`}
                >
                  {slot.labelKo}
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-2.5">
          <p className="text-xs font-medium text-fg-2">말풍선 모양 5종</p>
          <div className="fx-swipe-snap-rail mt-1.5 min-w-0 max-w-full gap-1.5 pb-0.5 pr-6" role="group" aria-label="말풍선 모양">
            {EASY_COMIC_BUBBLE_STYLES.map((style) => {
              const active = panel.bubble.style === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onUpdateBubble({ style: style.id as EasyComicBubbleStyleId })}
                  className={`min-h-11 shrink-0 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                    active
                      ? "border-accent bg-accent/15 font-semibold text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                  }`}
                >
                  {style.labelKo}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          data-testid="easy-comic-apply-emotion-btn"
          onClick={onApplyEmotionDirection}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-accent bg-accent px-3.5 py-2 text-sm font-semibold text-on-accent transition-colors duration-150 hover:opacity-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
        >
          <Wand2 size={16} aria-hidden="true" />
          대사 감정 자동 연출 적용
        </button>
      </section>

      {/* 2. 실시간 장면 효과 (VFX) & 분위기 */}
      <section
        className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3"
        data-ink="panel"
        data-testid="easy-comic-vfx-section"
        aria-labelledby="easy-vfx-heading"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id="easy-vfx-heading" className="text-sm font-semibold text-fg [word-break:keep-all]">
            실시간 장면 효과 (VFX)
          </h3>
          <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-medium tabular-nums text-fg-2 [word-break:keep-all]">
            {activeVfxId === "none" ? "기본" : `${activeVfxPreset.labelKo} ${activeVfxIntensity}%`}
          </span>
        </div>

        <div className="mt-2 grid grid-cols-2 gap-1.5" role="group" aria-label="장면 효과 프리셋 6종">
          {EASY_COMIC_VFX_PRESETS.map((preset) => {
            const active = activeVfxId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                data-testid={`easy-comic-vfx-${preset.id}`}
                aria-pressed={active}
                onClick={() => {
                  const nextId = preset.id as EasyComicVfxId;
                  const nextIntensity = nextId === "none"
                    ? (panel.vfxIntensity ?? 65)
                    : (activeVfxId === "none" ? preset.defaultIntensity : activeVfxIntensity);
                  onUpdatePanel({ vfxId: nextId, vfxIntensity: nextIntensity });
                }}
                className={`flex min-h-11 items-center justify-between gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                  active
                    ? "!border-accent bg-accent/15 font-semibold text-accent"
                    : "border-line bg-panel font-medium text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                <span className="truncate">{preset.labelKo}</span>
                <span className="shrink-0 rounded bg-canvas/60 px-1.5 py-0.5 text-xs text-fg-3">
                  {preset.badgeKo}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-2.5 flex flex-col gap-1">
          <div className="flex items-center justify-between gap-2 text-xs text-fg-2">
            <label htmlFor="easy-comic-vfx-intensity" className="font-medium [word-break:keep-all]">
              효과 강도
            </label>
            <strong className="font-mono tabular-nums text-fg">
              {`${activeVfxId === "none" ? 0 : activeVfxIntensity}%`}
            </strong>
          </div>
          <input
            id="easy-comic-vfx-intensity"
            type="range"
            data-testid="easy-comic-vfx-intensity-slider"
            min={5}
            max={100}
            step={5}
            disabled={activeVfxId === "none"}
            value={activeVfxId === "none" ? 0 : activeVfxIntensity}
            onChange={(event) => onUpdatePanel({ vfxIntensity: Number(event.target.value) })}
            className="min-h-11 w-full accent-[var(--color-accent)] disabled:opacity-45"
          />
          <p className="text-xs leading-5 text-fg-3 [word-break:keep-all]">
            {activeVfxPreset.accentHint}
          </p>
        </div>
      </section>

      {/* 3. 배경 8종 */}
      <section className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3" data-ink="panel" aria-labelledby="easy-bg-heading">
        <h3 id="easy-bg-heading" className="text-sm font-semibold text-fg [word-break:keep-all]">
          배경 장소 (8종)
        </h3>
        <div className="mt-2 grid grid-cols-2 gap-1.5" role="group" aria-label="컷 배경 선택">
          {EASY_COMIC_BACKGROUNDS.map((bg) => {
            const active = panel.backgroundId === bg.id;
            return (
              <button
                key={bg.id}
                type="button"
                aria-pressed={active}
                onClick={() => onUpdatePanel({ backgroundId: bg.id as EasyComicBackgroundId })}
                className={`flex min-h-11 items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                  active
                    ? "border-accent bg-accent/12 font-semibold text-fg"
                    : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                }`}
              >
                <span
                  aria-hidden="true"
                  className="size-4 shrink-0 rounded-full border border-line"
                  style={{ background: `linear-gradient(135deg, ${bg.skyTop}, ${bg.floor})` }}
                />
                <span className="truncate">{bg.labelKo}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* 4. 출연 캐릭터 · 표정 · 포즈 · 샷 앵글 */}
      <section className="atelier-surface-card ink-frame rounded-xl border border-line bg-card p-3" data-ink="panel" aria-labelledby="easy-cast-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="easy-cast-heading" className="text-sm font-semibold text-fg [word-break:keep-all]">
            인물 · 표정 · 포즈 · 앵글
          </h3>
          <div className="inline-flex gap-1" role="group" aria-label="출연 인원 수">
            {([1, 2] as const).map((count) => {
              const active = panel.cast.length === count;
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onSetCastCount(count);
                    if (count === 1) setEditingSlotIndex(0);
                  }}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none ${
                    active
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  {count}인 컷
                </button>
              );
            })}
          </div>
        </div>

        {panel.cast.length > 1 ? (
          <div className="mt-2 grid grid-cols-2 gap-1.5" role="group" aria-label="편집할 출연 인물 선택">
            {panel.cast.map((slot, index) => {
              const char = characters.find((item) => item.id === slot.characterId);
              const active = safeSlotIndex === index;
              return (
                <button
                  key={`${slot.slot}-${index}`}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setEditingSlotIndex(index)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-semibold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none ${
                    active
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  {index === 0 ? "왼쪽" : "오른쪽"} · {char?.name ?? "인물"}
                </button>
              );
            })}
          </div>
        ) : null}

        {activeCastSlot ? (
          <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              <span>출연 캐릭터</span>
              <select
                aria-label="출연 캐릭터 선택"
                value={activeCastSlot.characterId}
                onChange={(event) => {
                  onUpdateCastMember(safeSlotIndex, { characterId: event.target.value });
                  setCustomizingCharacterId(event.target.value);
                }}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {characters.map((character) => (
                  <option key={character.id} value={character.id}>
                    {character.name} · {character.roleKo}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              <span>카메라 샷 앵글</span>
              <select
                aria-label="카메라 샷 앵글 선택"
                value={panel.shotAngle}
                onChange={(event) => onUpdatePanel({ shotAngle: event.target.value as EasyComicShotAngleId })}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {EASY_COMIC_SHOT_ANGLES.map((angle) => (
                  <option key={angle.id} value={angle.id}>
                    {angle.labelKo}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              <span>표정 (10종)</span>
              <select
                aria-label="캐릭터 표정 선택"
                value={activeCastSlot.expression}
                onChange={(event) => onUpdateCastMember(safeSlotIndex, { expression: event.target.value as EasyComicExpressionId })}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {EASY_COMIC_EXPRESSIONS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.labelKo}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              <span>포즈 (10종)</span>
              <select
                aria-label="캐릭터 포즈 선택"
                value={activeCastSlot.pose}
                onChange={(event) => onUpdateCastMember(safeSlotIndex, { pose: event.target.value as EasyComicPoseId })}
                className="min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {EASY_COMIC_POSES.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.labelKo}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}
      </section>

      {/* 접힘 0: 컷 가독성 사전 점검 (₩0 로컬 기하 + Gemini 무료 비전) */}
      <EasyComicReadabilityDrawer
        panel={panel}
        panelIndex={panelIndex}
        characters={characters}
        formatId={formatId}
        onUpdateBubble={onUpdateBubble}
        onAutoFixApplied={onReadabilityAutoFixNotice}
      />

      {/* 접힘 1: 캐릭터 외형 일관 맞춤 */}
      <details
        data-testid="easy-comic-character-customizer"
        className="group/cast-look rounded-xl border border-line bg-card"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-2 [word-break:keep-all]">
            <Palette size={15} aria-hidden="true" className="text-accent" />
            캐릭터 외형 맞춤 (전 컷 일관 유지)
          </span>
          <span className="inline-flex items-center gap-1.5 text-fg-3">
            <span>{customizingCharacter?.name}</span>
            <ChevronDown size={15} aria-hidden="true" className="transition-transform duration-150 group-open/cast-look:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        {customizingCharacter ? (
          <div className="space-y-3 border-t border-line p-3">
            <div className="flex flex-wrap gap-1.5">
              {characters.map((character) => (
                <button
                  key={character.id}
                  type="button"
                  aria-pressed={character.id === customizingCharacter.id}
                  onClick={() => setCustomizingCharacterId(character.id)}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none ${
                    character.id === customizingCharacter.id
                      ? "border-accent bg-accent/15 font-semibold text-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  {character.name}
                </button>
              ))}
            </div>

            <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
              <span>캐릭터 이름</span>
              <input
                type="text"
                maxLength={12}
                value={customizingCharacter.name}
                onChange={(event) => onUpdateCharacter(customizingCharacter.id, { name: event.target.value })}
                className="min-h-11 rounded-lg border border-line bg-canvas px-3 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              />
            </label>

            <div>
              <p className="text-xs font-medium text-fg-2">머리색</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {EASY_COMIC_HAIR_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`머리색 ${swatch.labelKo}`}
                    aria-pressed={customizingCharacter.hairColor === swatch.hex}
                    onClick={() => onUpdateCharacter(customizingCharacter.id, { hairColor: swatch.hex })}
                    className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border p-1 transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      customizingCharacter.hairColor === swatch.hex ? "border-accent ring-2 ring-accent/35" : "border-line"
                    }`}
                  >
                    <span className="size-6 rounded-md border border-line" style={{ backgroundColor: swatch.hex }} />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-fg-2">의상색</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {EASY_COMIC_OUTFIT_SWATCHES.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`의상색 ${swatch.labelKo}`}
                    aria-pressed={customizingCharacter.outfitColor === swatch.hex}
                    onClick={() => onUpdateCharacter(customizingCharacter.id, { outfitColor: swatch.hex })}
                    className={`inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg border p-1 transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      customizingCharacter.outfitColor === swatch.hex ? "border-accent ring-2 ring-accent/35" : "border-line"
                    }`}
                  >
                    <span className="size-6 rounded-md border border-line" style={{ backgroundColor: swatch.hex }} />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <p className="text-xs font-medium text-fg-2">액세서리</p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {EASY_COMIC_ACCESSORIES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={customizingCharacter.accessory === item.id}
                    onClick={() => onUpdateCharacter(customizingCharacter.id, { accessory: item.id as EasyComicAccessoryId })}
                    className={`min-h-11 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                      customizingCharacter.accessory === item.id
                        ? "border-accent bg-accent/15 font-semibold text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg"
                    }`}
                  >
                    {item.labelKo}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </details>

      {/* 접힘 2: 효과선 · 한국어 효과음 · 장면 제목 */}
      <details
        data-testid="easy-comic-effects-disclosure"
        className="group/effects rounded-xl border border-line bg-card"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-2 [word-break:keep-all]">
            <SlidersHorizontal size={15} aria-hidden="true" className="text-accent" />
            효과선 · 한국어 효과음 · 컷 제목
          </span>
          <span className="inline-flex items-center gap-1.5 text-fg-3">
            <span>{panel.sfxText || "기본"}</span>
            <ChevronDown size={15} aria-hidden="true" className="transition-transform duration-150 group-open/effects:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        <div className="space-y-3 border-t border-line p-3">
          <label className="flex flex-col gap-1 text-xs font-medium text-fg-2">
            <span>컷 하단 장면 메모</span>
            <input
              type="text"
              maxLength={24}
              value={panel.caption}
              onChange={(event) => onUpdatePanel({ caption: event.target.value })}
              className="min-h-11 rounded-lg border border-line bg-canvas px-3 text-xs text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            />
          </label>

          <div>
            <p className="text-xs font-medium text-fg-2">감정 효과선</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {EASY_COMIC_EFFECTS.map((effect) => (
                <button
                  key={effect.id}
                  type="button"
                  aria-pressed={panel.effect === effect.id}
                  onClick={() => onUpdatePanel({ effect: effect.id as EasyComicEffectId })}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    panel.effect === effect.id
                      ? "border-accent bg-accent/15 font-semibold text-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  {effect.labelKo}
                </button>
              ))}
            </div>
          </div>

          <div>
            <p className="text-xs font-medium text-fg-2">한국어 효과음 스탬프</p>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {EASY_COMIC_SFX_STAMPS.map((stamp) => (
                <button
                  key={stamp || "none"}
                  type="button"
                  aria-pressed={panel.sfxText === stamp}
                  onClick={() => onUpdatePanel({ sfxText: stamp })}
                  className={`min-h-11 rounded-lg border px-3 text-xs font-bold transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${
                    panel.sfxText === stamp
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-panel text-fg-2 hover:text-fg"
                  }`}
                >
                  {stamp || "없음"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </details>

      {/* 접힘 3: AI 보강 프롬프트 묶음 (유료 API 호출 없이 준비) */}
      <details
        data-testid="easy-comic-prompt-bundle"
        className="group/prompts rounded-xl border border-line bg-card"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          <span className="[word-break:keep-all]">AI 작화 보강용 프롬프트 묶음</span>
          <span className="inline-flex items-center gap-1.5 tabular-nums text-fg-3">
            <span>{promptBundle.length}컷</span>
            <ChevronDown size={15} aria-hidden="true" className="transition-transform duration-150 group-open/prompts:rotate-180 motion-reduce:transition-none" />
          </span>
        </summary>
        <div className="space-y-2 border-t border-line p-3">
          <p className="text-xs leading-5 text-fg-2 [word-break:keep-all]">
            무료 로컬·공용 AI 작화 연결 시 캐릭터 일관성 태그와 샷 구성을 그대로 넘길 수 있어요.
          </p>
          <ol className="space-y-1.5 text-xs text-fg-2">
            {promptBundle.map((item) => (
              <li key={item.panelIndex} className="rounded-lg border border-line bg-canvas p-2">
                <strong className="block font-semibold text-fg">{item.shotSummary}</strong>
                <span className="mt-0.5 block break-words text-fg-3">{item.positivePrompt}</span>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={() => void handleCopyPromptBundle()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-panel px-3 text-xs font-semibold text-fg transition-colors duration-150 hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Copy size={14} aria-hidden="true" />
            {copiedPrompt ? "프롬프트 묶음 복사됨" : "프롬프트 묶음 복사"}
          </button>
        </div>
      </details>
    </aside>
  );
}
