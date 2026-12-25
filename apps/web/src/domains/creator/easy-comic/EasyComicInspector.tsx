/**
 * 쉬운 웹툰 제작실 우측 편집 패널 — 핵심 제어(말풍선·배경·캐릭터·자동 감정 연출)는
 * 한눈에 두고, 캐릭터 외형 맞춤·세부 효과·AI 프롬프트 묶음은 접힘 영역으로 정리한다.
 */

import { ChevronDown, Copy, Image as ImageIcon, ListChecks, MessageCircle, Music2, Palette, SlidersHorizontal, Smile, SunMedium, Wand2, X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { AudioSpectrumMeter } from "@/shared/components/AudioSpectrumMeter";
import { playSfx } from "@/shared/fx";
import { copyText } from "@/shared/lib/copy-text";

import { EASY_COMIC_ACCESSORIES, EASY_COMIC_BACKGROUNDS, EASY_COMIC_BUBBLE_STYLES, EASY_COMIC_EFFECTS, EASY_COMIC_HAIR_SWATCHES, EASY_COMIC_OUTFIT_SWATCHES, EASY_COMIC_SFX_STAMPS, type EasyComicAccessoryId, type EasyComicBackgroundId, type EasyComicBubbleStyleId, type EasyComicCharacter, type EasyComicEffectId, type EasyComicFormatId, type EasyComicPanel, type EasyComicPromptItem, type EasyComicSpeakerSlot } from "./easy-comic-catalog";
import { DEFAULT_INSTANT_IMAGE_FILTERS, INSTANT_IMAGE_FILTER_SPECS, buildInstantCssFilterString, normalizeInstantImageFilterValues } from "../filter/studio-instant-image-filters";
import { WEBTOON_SFX_10_CATEGORIES, webtoonSfxByCategory10, type WebtoonSfx10CategoryId } from "../studio-sfx-presets";
import { EASY_COMIC_VFX_PRESETS, getEasyComicVfxPreset, type EasyComicVfxId } from "./easy-comic-vfx";
import { EasyComicReadabilityDrawer } from "./EasyComicReadabilityDrawer";
import type { EasyComicQaCanvasOverlay } from "./easy-comic-readability-qa";
import { EasyComicCastQuickDials } from "./EasyComicCastQuickDials";
import { EasyComicBubbleStyleGlyph } from "./EasyComicVisualGlyphs";

export interface EasyComicInspectorProps {
  readonly panel: EasyComicPanel;
  readonly panelIndex: number;
  readonly formatId?: EasyComicFormatId;
  readonly characters: readonly EasyComicCharacter[];
  readonly promptBundle: readonly EasyComicPromptItem[];
  readonly onUpdatePanel: (patch: Partial<EasyComicPanel>) => void;
  readonly onUpdateBubble: (patch: Partial<EasyComicPanel["bubble"]>) => void;
  readonly onReadabilityAutoFixNotice?: (reasonKo: string) => void;
  readonly activeQaPinId?: string | null;
  readonly onQaOverlayChange?: (overlay: EasyComicQaCanvasOverlay) => void;
  readonly onUpdateCastMember: (slotIndex: number, patch: Partial<EasyComicPanel["cast"][number]>) => void;
  readonly onSetCastCount: (count: 1 | 2) => void;
  readonly onApplyEmotionDirection: () => void;
  readonly onUpdateCharacter: (
    characterId: string,
    patch: Partial<Pick<EasyComicCharacter, "name" | "hairColor" | "outfitColor" | "accessory">>,
  ) => void;
  /** 대사 칸 아래에 붙는 도구(번역). 모든 컷을 다루므로 페이지가 원고와 이어 넣는다. */
  readonly dialogueTools?: ReactNode;
  readonly onSaveCastCanon?: () => void;
  readonly onLoadCastCanon?: () => void;
  readonly onClose?: () => void;
}

const TOOL_TABS = [
  { id: "talk", labelKo: "대사", icon: MessageCircle },
  { id: "cast", labelKo: "인물", icon: Smile },
  { id: "place", labelKo: "배경", icon: ImageIcon },
  { id: "effect", labelKo: "효과", icon: SunMedium },
  { id: "check", labelKo: "점검", icon: ListChecks },
] as const;
type ToolTabId = (typeof TOOL_TABS)[number]["id"];

const SPEAKER_SLOTS: readonly { readonly id: EasyComicSpeakerSlot; readonly labelKo: string }[] = [
  { id: "left", labelKo: "왼쪽 인물" },
  { id: "center", labelKo: "가운데" },
  { id: "right", labelKo: "오른쪽 인물" },
];

export function EasyComicInspector({
  panel, panelIndex, formatId = "four-cut-grid", characters, promptBundle,
  onUpdatePanel, onUpdateBubble, onReadabilityAutoFixNotice, activeQaPinId, onQaOverlayChange,
  onUpdateCastMember, onSetCastCount, onApplyEmotionDirection, onUpdateCharacter,
  dialogueTools, onSaveCastCanon, onLoadCastCanon, onClose,
}: EasyComicInspectorProps) {
  const [tab, setTab] = useState<ToolTabId>(activeQaPinId ? "check" : "talk");
  // 컷 위의 점검 핀을 누르면 그 설명이 있는 갈래로 넘어간다.
  const [seenPinId, setSeenPinId] = useState(activeQaPinId);
  if (activeQaPinId !== seenPinId) {
    setSeenPinId(activeQaPinId);
    if (activeQaPinId) setTab("check");
  }
  const [editingSlotIndex, setEditingSlotIndex] = useState(0);
  const [bgmPulse, setBgmPulse] = useState(0);
  const [customizingCharacterId, setCustomizingCharacterId] = useState(
    () => panel.cast[0]?.characterId ?? characters[0]?.id ?? "char-haneul",
  );
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [sfxCategory10, setSfxCategory10] = useState<WebtoonSfx10CategoryId>("love");
  const activeSfx10Items = webtoonSfxByCategory10(sfxCategory10);
  const activeInstantFilters = panel.filterValues ?? DEFAULT_INSTANT_IMAGE_FILTERS;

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
      className="flex min-w-0 flex-col gap-3 border-line bg-panel p-3 [word-break:keep-all] max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-[170] max-lg:max-h-[calc(52dvh+4rem)] max-lg:pb-[calc(5.5rem+env(safe-area-inset-bottom))] max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:rounded-t-2xl max-lg:border-t lg:sticky lg:top-24 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:rounded-2xl lg:border lg:p-4"
    >
      <div className="flex items-center gap-2">
        <h2 className="mr-auto text-base font-bold text-fg">
          <span className="tabular-nums">{panelIndex + 1}</span>번 컷
        </h2>
        <button
          type="button"
          data-testid="easy-comic-bgm-badge"
          title="컷 배경음 분위기 청음"
          onClick={() => {
            setBgmPulse((prev) => prev + 1);
            playSfx("confirm", 0.32);
          }}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-xs font-medium text-fg-2 transition-colors hover:border-accent/50 hover:text-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
        >
          <Music2 size={13} aria-hidden="true" className="text-accent" />
          <span>{panel.bgmMood}</span>
          <AudioSpectrumMeter mode="ost" size="compact" bars={4} pulseKey={bgmPulse} />
        </button>
        {onClose ? (
          <button type="button" aria-label="컷 편집 닫기" onClick={onClose}
            className="grid size-11 shrink-0 place-items-center rounded-full text-fg-2 hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
            <X size={20} aria-hidden="true" />
          </button>
        ) : null}
      </div>
      <div role="group" aria-label="고칠 것" className="grid grid-cols-5 gap-1">
        {TOOL_TABS.map(({ id, labelKo, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={tab === id} onClick={() => setTab(id)}
            className={`flex min-h-13 flex-col items-center justify-center gap-1 rounded-xl text-xs font-semibold focus-visible:outline-2 focus-visible:outline-accent ${tab === id ? "bg-raised text-fg" : "text-fg-2 hover:text-fg"}`}>
            <Icon size={20} aria-hidden="true" className={tab === id ? "text-accent" : undefined} />{labelKo}
          </button>
        ))}
      </div>

      <div hidden={tab !== "talk"}>
      {/* 1. 대사 & 스마트 말풍선 + 원클릭 감정 자동 연출 */}
      <section className="min-w-0" aria-labelledby="easy-bubble-heading">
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
                  className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all] ${
                    active
                      ? "border-accent bg-accent/15 font-semibold text-accent"
                      : "border-line bg-panel text-fg-2 hover:border-line-strong hover:text-fg"
                  }`}
                >
                  <EasyComicBubbleStyleGlyph styleId={style.id} />
                  <span>{style.labelKo}</span>
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          data-testid="easy-comic-apply-emotion-btn"
          onClick={onApplyEmotionDirection}
          className="mt-3 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-fg transition-colors duration-150 hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transition-none [word-break:keep-all]"
        >
          <Wand2 size={16} aria-hidden="true" />
          대사에 맞춰 연출
        </button>

        {dialogueTools}
      </section>
      </div>

      <div hidden={tab !== "effect"}>
      {/* 2. 실시간 장면 효과 (VFX) & 분위기 */}
      <section
        className="min-w-0"
        data-testid="easy-comic-vfx-section"
        aria-labelledby="easy-vfx-heading"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id="easy-vfx-heading" className="text-sm font-semibold text-fg [word-break:keep-all]">
            장면 분위기·빛 효과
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
      </div>

      <div hidden={tab !== "place"}>
      {/* 3. 배경 8종 */}
      <section className="min-w-0" aria-labelledby="easy-bg-heading">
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
      </div>

      <div hidden={tab !== "cast"}>
      {/* 4. 출연 캐릭터 · 표정 · 포즈 · 샷 앵글 */}
      <section className="min-w-0" aria-labelledby="easy-cast-heading">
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
          <EasyComicCastQuickDials
            panel={panel}
            activeCastSlot={activeCastSlot}
            safeSlotIndex={safeSlotIndex}
            characters={characters}
            onUpdatePanel={onUpdatePanel}
            onUpdateCastMember={onUpdateCastMember}
            onSelectCustomizingCharacter={setCustomizingCharacterId}
          />
        ) : null}
      </section>
      </div>

      <div hidden={tab !== "check"}>
      {/* 접힘 0: 컷 가독성 사전 점검 (₩0 로컬 기하 + Gemini 무료 비전) */}
      <EasyComicReadabilityDrawer
        panel={panel}
        panelIndex={panelIndex}
        characters={characters}
        formatId={formatId}
        onUpdateBubble={onUpdateBubble}
        onAutoFixApplied={onReadabilityAutoFixNotice}
        activePinId={activeQaPinId}
        onQaOverlayChange={onQaOverlayChange}
      />
      </div>

      <div hidden={tab !== "cast"}>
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
            {onSaveCastCanon || onLoadCastCanon ? (
              <div className="flex flex-wrap gap-1.5 rounded-lg border border-line bg-panel p-2">
                {onSaveCastCanon ? (
                  <button
                    type="button"
                    data-testid="easy-comic-save-cast-canon-btn"
                    onClick={onSaveCastCanon}
                    className="min-h-11 flex-1 rounded-lg border border-accent/40 bg-accent-soft px-2.5 text-xs font-semibold text-accent"
                  >
                    전 회차·AI 디렉터용 출연진 고정 저장
                  </button>
                ) : null}
                {onLoadCastCanon ? (
                  <button
                    type="button"
                    data-testid="easy-comic-load-cast-canon-btn"
                    onClick={onLoadCastCanon}
                    className="min-h-11 rounded-lg border border-line bg-card px-2.5 text-xs font-medium text-fg-2 hover:text-fg"
                  >
                    저장본 불러오기
                  </button>
                ) : null}
              </div>
            ) : null}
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
      </div>

      <div hidden={tab !== "effect"}>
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
                  onClick={() => {
                    if (stamp) playSfx("pop", 0.28);
                    onUpdatePanel({ sfxText: stamp });
                  }}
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

          <div className="space-y-2 border-t border-line pt-2.5">
            <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">
              감정·상황별 효과음 10종 카테고리
            </p>
            <div className="flex flex-wrap gap-1" role="group" aria-label="효과음 10종 카테고리">
              {WEBTOON_SFX_10_CATEGORIES.map((cat) => {
                const active = sfxCategory10 === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setSfxCategory10(cat.id)}
                    className={`min-h-11 rounded-lg border px-2 text-xs font-semibold transition-colors duration-150 ${
                      active
                        ? "border-accent bg-accent-soft text-accent"
                        : "border-line bg-panel text-fg-2 hover:text-fg"
                    }`}
                  >
                    {cat.labelKo}
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {activeSfx10Items.map((sfx) => (
                <button
                  key={sfx.id}
                  type="button"
                  aria-pressed={panel.sfxText === sfx.text}
                  onClick={() => {
                    playSfx("pop", 0.28);
                    onUpdatePanel({ sfxText: sfx.text });
                  }}
                  className={`min-h-11 rounded-lg border px-2.5 text-xs font-bold transition-colors duration-150 ${
                    panel.sfxText === sfx.text
                      ? "border-accent bg-accent text-on-accent"
                      : "border-line bg-canvas text-fg-2 hover:text-fg"
                  }`}
                >
                  {sfx.labelKo}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 border-t border-line pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-fg-2 [word-break:keep-all]">
                즉시 컷 필터 5종 (흐림·밝기·대비·채도·색조)
              </p>
              <button
                type="button"
                onClick={() =>
                  onUpdatePanel({
                    filterValues: DEFAULT_INSTANT_IMAGE_FILTERS,
                    cssFilter: undefined,
                  })
                }
                className="min-h-11 rounded-lg border border-line bg-panel px-2.5 text-xs font-semibold text-fg-2 hover:text-fg"
              >
                초기화
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {INSTANT_IMAGE_FILTER_SPECS.map((spec) => {
                const inputId = `easy-comic-filter-${spec.key}`;
                return (
                  <div key={spec.key} className="flex flex-col gap-0.5 text-xs">
                    <label
                      htmlFor={inputId}
                      className="flex items-center justify-between text-fg-2 [word-break:keep-all]"
                    >
                      <span>{spec.labelKo}</span>
                      <span className="font-mono tabular-nums text-fg">
                        {activeInstantFilters[spec.key]}
                        {spec.unit}
                      </span>
                    </label>
                    <input
                      id={inputId}
                      type="range"
                      min={spec.min}
                      max={spec.max}
                      step={spec.step}
                      value={activeInstantFilters[spec.key]}
                      aria-label={spec.labelKo}
                      onChange={(e) => {
                        const next = normalizeInstantImageFilterValues({
                          ...activeInstantFilters,
                          [spec.key]: Number(e.target.value),
                        });
                        const css = buildInstantCssFilterString(next);
                        onUpdatePanel({
                          filterValues: next,
                          cssFilter: css === "none" ? undefined : css,
                        });
                      }}
                      className="min-h-11 accent-[var(--color-accent)]"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </details>
      </div>

      <div hidden={tab !== "check"}>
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
      </div>
    </aside>
  );
}
