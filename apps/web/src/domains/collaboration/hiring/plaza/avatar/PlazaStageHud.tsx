/**
 * 광장 무대 하단 가상 스튜디오 컨트롤 바 & 즉석 말풍선 입력·1클릭 프리셋 도크.
 * - `h1~h3` 태그와 `data-plaza-primary="true"`를 쓰지 않아 상위 셸 불변 조건을 지킨다.
 * - 모든 문구·라벨은 `usePlazaCopy().pc(...)`만 거쳐 영어 모드에서 한글이 남지 않는다.
 */

import { Megaphone, MessageCircle, Sparkles, Tag, Volume2, VolumeX } from "lucide-react";
import { useId, useState } from "react";

import { usePlazaCopy } from "../plaza-copy";
import type {
  PlazaAvatarArchetypeId,
  PlazaEmoteId,
  PlazaStageThemeId,
  PlazaVisualMode,
} from "../plaza-types";

import {
  PLAZA_AVATAR_ARCHETYPES,
  PLAZA_EMOTE_SPECS,
  PLAZA_STAGE_THEMES,
} from "./plaza-avatar-catalog";

export interface PlazaStageHudProps {
  readonly visualMode: PlazaVisualMode;
  readonly themeId: PlazaStageThemeId;
  readonly archetypeId: PlazaAvatarArchetypeId;
  readonly headline: string;
  readonly soundEnabled: boolean;
  readonly peerCount: number;
  readonly fountainBuffSecLeft: number;
  readonly stageToast: string | null;
  readonly onChangeVisualMode: (mode: PlazaVisualMode) => void;
  readonly onChangeTheme: (themeId: PlazaStageThemeId) => void;
  readonly onChangeArchetype: (id: PlazaAvatarArchetypeId) => void;
  readonly onApplyHeadline: (headline: string) => void;
  readonly onToggleSound: () => void;
  readonly onTriggerEmote: (emoteId: PlazaEmoteId) => void;
  readonly onSendQuickBubble: (text: string) => void;
}

const SHOUTOUT_PRESETS = [
  { id: "ink", chipKey: "shout.chip1", textKey: "shout.preset1" },
  { id: "color", chipKey: "shout.chip2", textKey: "shout.preset2" },
  { id: "bg3d", chipKey: "shout.chip3", textKey: "shout.preset3" },
  { id: "ready", chipKey: "shout.chip4", textKey: "shout.preset4" },
] as const;

const FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus-ring)]";
const CHIP_BTN = `inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg-2 transition-colors duration-150 hover:border-line-strong hover:text-fg motion-reduce:transition-none ${FOCUS}`;

export function PlazaStageHud(props: PlazaStageHudProps) {
  const { pc } = usePlazaCopy();
  const baseId = useId();
  const [bubbleInput, setBubbleInput] = useState("");
  const [signOpen, setSignOpen] = useState(false);
  const [signDraft, setSignDraft] = useState(props.headline);

  const submitBubble = () => {
    const clean = bubbleInput.trim();
    if (clean.length < 2) return;
    props.onSendQuickBubble(clean);
    setBubbleInput("");
  };

  const applySign = () => {
    props.onApplyHeadline(signDraft);
    setSignOpen(false);
  };

  return (
    <div
      data-testid="plaza-stage-hud"
      className="mt-2 flex flex-col gap-2 rounded-xl border border-line bg-panel p-2.5 text-xs text-fg [word-break:keep-all]"
    >
      {/* 1단: 가상 스튜디오 무대/도면 전환 · 배경 테마 · 내 아바타 캐릭터 · 효과음 · 버프/피어 배지 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="plaza-visual-mode-toggle"
            aria-pressed={props.visualMode === "studio"}
            onClick={() => props.onChangeVisualMode(props.visualMode === "studio" ? "blueprint" : "studio")}
            className={`${CHIP_BTN} ${props.visualMode === "studio" ? "border-accent bg-accent-soft text-accent" : ""}`}
          >
            <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{pc(props.visualMode === "studio" ? "stage.modeStudio" : "stage.modeBlueprint")}</span>
          </button>

          {props.visualMode === "studio" ? (
            <select
              id={`${baseId}-theme`}
              data-testid="plaza-theme-select"
              aria-label={pc("theme.pick")}
              value={props.themeId}
              onChange={(event) => props.onChangeTheme(event.target.value as PlazaStageThemeId)}
              className={`min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg ${FOCUS}`}
            >
              {PLAZA_STAGE_THEMES.map((theme) => (
                <option key={theme.id} value={theme.id}>
                  {pc(theme.copyKey)}
                </option>
              ))}
            </select>
          ) : null}

          <select
            id={`${baseId}-avatar`}
            data-testid="plaza-avatar-select"
            aria-label={pc("avatar.pick")}
            value={props.archetypeId}
            onChange={(event) => props.onChangeArchetype(event.target.value as PlazaAvatarArchetypeId)}
            className={`min-h-11 rounded-lg border border-line bg-canvas px-2.5 text-xs font-medium text-fg ${FOCUS}`}
          >
            {PLAZA_AVATAR_ARCHETYPES.map((item) => (
              <option key={item.id} value={item.id}>
                {pc(item.copyKey)}
              </option>
            ))}
          </select>

          <button
            type="button"
            data-testid="plaza-signboard-toggle"
            aria-expanded={signOpen}
            onClick={() => {
              setSignDraft(props.headline);
              setSignOpen((open) => !open);
            }}
            className={`${CHIP_BTN} ${props.headline ? "border-line-strong text-fg" : ""}`}
          >
            <Tag className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{pc("hud.signboard")}</span>
          </button>

          <button
            type="button"
            aria-pressed={props.soundEnabled}
            onClick={props.onToggleSound}
            className={CHIP_BTN}
          >
            {props.soundEnabled ? (
              <Volume2 className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            ) : (
              <VolumeX className="size-3.5 shrink-0" aria-hidden="true" />
            )}
            <span>{pc(props.soundEnabled ? "hud.soundOn" : "hud.soundOff")}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {props.fountainBuffSecLeft > 0 ? (
            <span
              data-testid="plaza-fountain-buff-pill"
              className="inline-flex min-h-8 items-center rounded-full border border-accent bg-accent-soft px-2.5 text-[11px] font-semibold tabular-nums text-accent"
            >
              {pc("hud.buffActive", { s: props.fountainBuffSecLeft })}
            </span>
          ) : null}
          {props.peerCount > 0 ? (
            <span className="inline-flex min-h-8 items-center rounded-full border border-line bg-canvas px-2.5 text-[11px] tabular-nums text-fg-2">
              {pc("hud.peers", { n: props.peerCount })}
            </span>
          ) : null}
        </div>
      </div>

      {/* 머리 위 한줄 간판 편집 줄 */}
      {signOpen ? (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-canvas p-2" data-testid="plaza-signboard-editor">
          <label htmlFor={`${baseId}-sign`} className="sr-only">
            {pc("hud.signboard")}
          </label>
          <input
            id={`${baseId}-sign`}
            type="text"
            maxLength={48}
            value={signDraft}
            placeholder={pc("hud.signboardPh")}
            onChange={(event) => setSignDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                event.preventDefault();
                applySign();
              } else if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                setSignOpen(false);
              }
            }}
            className={`min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-panel px-3 text-xs text-fg placeholder:text-fg-3 ${FOCUS}`}
          />
          <button type="button" onClick={applySign} className={`${CHIP_BTN} border-line-strong text-fg`}>
            {pc("hud.signboardApply")}
          </button>
          {props.headline ? (
            <button
              type="button"
              onClick={() => {
                setSignDraft("");
                props.onApplyHeadline("");
                setSignOpen(false);
              }}
              className={CHIP_BTN}
            >
              {pc("hud.signboardClear")}
            </button>
          ) : null}
        </div>
      ) : null}

      {/* 2단: 6종 감정 표현 발동 + 즉석 머리 위 말풍선 대화 */}
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div
          role="group"
          aria-label={pc("emote.label")}
          className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain pb-0.5 [scrollbar-width:none]"
        >
          {PLAZA_EMOTE_SPECS.map((emote) => (
            <button
              key={emote.id}
              type="button"
              data-testid={`plaza-emote-btn-${emote.id}`}
              onClick={() => props.onTriggerEmote(emote.id)}
              className={`${CHIP_BTN} shrink-0`}
            >
              <span className="font-mono text-[11px] text-fg-3">⇧{emote.shortcut}</span>
              <span>{pc(emote.copyKey)}</span>
            </button>
          ))}
        </div>

        <div className="flex min-w-0 items-center gap-1.5 lg:w-80 xl:w-96">
          <label htmlFor={`${baseId}-shout`} className="sr-only">
            {pc("hud.shoutLabel")}
          </label>
          <input
            id={`${baseId}-shout`}
            data-testid="plaza-quick-bubble-input"
            type="text"
            maxLength={140}
            value={bubbleInput}
            placeholder={pc("hud.shoutPh")}
            onChange={(event) => setBubbleInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing && event.nativeEvent.keyCode !== 229) {
                event.preventDefault();
                submitBubble();
              }
            }}
            className={`min-h-11 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-3 text-xs text-fg placeholder:text-fg-3 ${FOCUS}`}
          />
          <button
            type="button"
            data-testid="plaza-quick-bubble-send"
            disabled={bubbleInput.trim().length < 2}
            onClick={submitBubble}
            className={`${CHIP_BTN} shrink-0 border-line-strong text-fg disabled:cursor-not-allowed disabled:opacity-45`}
          >
            <MessageCircle className="size-3.5 shrink-0 text-accent" aria-hidden="true" />
            <span>{pc("hud.shoutSend")}</span>
          </button>
        </div>
      </div>

      {/* 3단: 1클릭 구인·구직 빠른 말풍선 외침 칩 */}
      <div
        role="group"
        aria-label={pc("shout.presetsLabel")}
        data-testid="plaza-shout-presets"
        className="flex items-center gap-1.5 overflow-x-auto overscroll-x-contain pt-0.5 [scrollbar-width:none]"
      >
        <Megaphone className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
        {SHOUTOUT_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            data-testid={`plaza-shout-preset-${preset.id}`}
            onClick={() => props.onSendQuickBubble(pc(preset.textKey))}
            className={`${CHIP_BTN} shrink-0`}
          >
            <span>{pc(preset.chipKey)}</span>
          </button>
        ))}
      </div>

      {props.stageToast ? (
        <p role="status" data-testid="plaza-stage-toast" className="text-xs text-fg-2">
          {props.stageToast}
        </p>
      ) : null}
    </div>
  );
}
