/**
 * 프리셋 적용 팝오버(G12) — 펜선을 담은 프리셋을 적용할 때 잉크 처리를 숨은 수정키 대신 화면의 선택지로 고른다.
 *
 * 「프리셋 펜선 사용(기존 교체)」 · 「내 펜선 유지」 · 「둘 다」. 마지막 선택을 기억해 다음에 미리 고른다.
 * 키보드: 열리면 고른 선택지에 포커스가 가고 화살표로 바꾸며 Enter 로 적용, Esc 로 닫는다(워크벤치 키 레이어가
 * Esc 를 먼저 받으면 `registerEscape` 로 넘긴 처리기로 이 팝오버부터 닫는다).
 */
import { useEffect, useId, useRef, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { presetPartsLabel } from "./character-preset-copy";
import { characterPartPresetHasRecipe, type CharacterPartPreset } from "../presets/character-part-preset";

import { readCharacterPresetInkChoice, rememberCharacterPresetInkChoice } from "./character-preset-ink-choice-memory";

import type { CharacterPresetInkChoice } from "../presets/character-part-preset-ink";

import { cn } from "@/shared/lib/utils";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";

const CHOICES = [
  { id: "replace", ko: "프리셋 펜선 사용(기존 교체)", en: "Use preset ink (replace existing)", hintKo: "{parts} 위의 내 펜선을 지우고 프리셋 펜선을 넣어요.", hintEn: "Replace your ink on {parts} with preset ink." },
  { id: "keep", ko: "내 펜선 유지", en: "Keep my ink", hintKo: "펜선은 그대로 두고 파츠만 바꿔요.", hintEn: "Keep your ink and change only the parts." },
  { id: "both", ko: "둘 다", en: "Keep both", hintKo: "내 펜선을 두고 프리셋 펜선을 더해요.", hintEn: "Keep your ink and add the preset ink." },
] as const;

const BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-line bg-card px-3 text-xs font-semibold text-fg-2",
  "transition-colors hover:bg-raised hover:text-fg disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none",
  STUDIO_FOCUS_RING,
);

export function CharacterPresetApplyPopover({ preset, onApply, onClose, registerEscape }: {
  readonly preset: CharacterPartPreset;
  /** 고른 선택지로 적용한다. 성공하면 true(팝오버를 닫는다). */
  readonly onApply: (choice: CharacterPresetInkChoice) => boolean;
  readonly onClose: () => void;
  /** 워크벤치 키 레이어가 Esc 를 받았을 때 이 팝오버를 먼저 닫게 하는 처리기를 넘긴다(닫히면 null). */
  readonly registerEscape?: (handler: (() => boolean) | null) => void;
}) {
  const bt = useBilingual("CharacterPresetApplyPopover");
  const titleId = useId();
  const descriptionId = useId();
  const groupName = useId();
  const recipe = characterPartPresetHasRecipe(preset);
  const [choice, setChoice] = useState<CharacterPresetInkChoice>(() => {
    const remembered = readCharacterPresetInkChoice();
    return !recipe && remembered === "keep" ? "replace" : remembered;
  });
  const formRef = useRef<HTMLFormElement>(null);
  const strokes = preset.payload.ink?.strokes.length ?? 0;
  const parts = presetPartsLabel(bt, preset.payload.parts ?? []) || bt("프리셋 파츠", "preset parts");

  useEffect(() => {
    formRef.current?.querySelector<HTMLInputElement>("input[type=radio]:checked")?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    registerEscape?.(() => { onClose(); return true; });
    return () => registerEscape?.(null);
  }, [registerEscape, onClose]);

  // 워크벤치 밖(키 레이어가 없는 곳)에서도 Esc 로 닫는다. 키 레이어가 먼저 처리하면 여기까지 오지 않는다.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const submit = () => {
    if (!recipe && choice === "keep") return;
    rememberCharacterPresetInkChoice(choice);
    if (onApply(choice)) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      data-character-preset-apply-popover={preset.presetId}
      className="mt-2 rounded-xl border border-accent/50 bg-panel p-2.5 shadow-lg [word-break:keep-all]"
    >
      <p id={titleId} className="text-xs font-bold text-fg">{formatI18nTemplate(bt("펜선 처리 · {name}", "Ink handling · {name}"), { name: preset.name })}</p>
      <p id={descriptionId} className="mt-0.5 text-xs leading-relaxed text-fg-3">
        {formatI18nTemplate(bt("이 프리셋에는 펜선 {count}획이 있어요. 적용은 실행 취소 한 번으로 되돌릴 수 있어요.", "This preset contains ink strokes ({count}). You can undo the application in one step."), { count: strokes })}
      </p>
      <form ref={formRef} className="mt-2 space-y-2" onSubmit={(event) => { event.preventDefault(); submit(); }}>
        <fieldset className="space-y-1.5">
          <legend className="sr-only">{bt("펜선 처리", "Ink handling")}</legend>
          {CHOICES.map((option) => {
            const disabled = option.id === "keep" && !recipe;
            return (
              <label
                key={option.id}
                className={cn(
                  "flex min-h-11 cursor-pointer items-start gap-2 rounded-lg border px-2.5 py-2 text-xs",
                  choice === option.id ? "border-accent/60 bg-accent-soft/40 text-fg" : "border-line bg-card text-fg-2",
                  disabled && "cursor-not-allowed opacity-50",
                )}
              >
                <input
                  type="radio"
                  name={groupName}
                  value={option.id}
                  checked={choice === option.id}
                  disabled={disabled}
                  onChange={() => setChoice(option.id)}
                  className={cn("mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]", STUDIO_FOCUS_RING)}
                />
                <span className="min-w-0 font-semibold">
                  {bt(option.ko, option.en)}
                  <span className="block text-xs font-normal leading-snug text-fg-3">
                    {disabled ? bt("펜선만 담은 프리셋이라 바꿀 파츠가 없어요.", "This ink-only preset has no parts to change.") : formatI18nTemplate(bt(option.hintKo, option.hintEn), { parts })}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={BUTTON} onClick={onClose}>{bt("취소", "Cancel")}</button>
          <button type="submit" className={cn(BUTTON, "border-accent/60 bg-accent text-on-accent hover:bg-accent-2 hover:text-on-accent")}>
            {bt("적용", "Apply")}
          </button>
        </div>
      </form>
    </div>
  );
}
