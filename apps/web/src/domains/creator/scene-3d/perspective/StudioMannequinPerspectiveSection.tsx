import { useId } from "react";

import { normalizeStudioMannequinPerspective, type StudioMannequinPerspectiveSettings } from "./studio-mannequin-perspective-settings";

import { useI18n } from "@/shared/lib/i18n";

const COPY = {
  ko: {
    title: "원근 과장", profile: "원근 과장 방식", simple: "간편", comic: "만화", strength: "원근 과장 강도",
    reset: "과장 끄기", help: "카메라에 가까운 신체 부위를 강조해요. 포즈 원본은 유지하며 0%에서 원래 비례로 돌아와요.",
  },
  en: {
    title: "Perspective exaggeration", profile: "Exaggeration profile", simple: "Simple", comic: "Comic",
    strength: "Exaggeration strength", reset: "Turn exaggeration off",
    help: "Emphasize body parts closer to the camera. The source pose is preserved; 0% restores the original proportions.",
  },
} as const;

export function StudioMannequinPerspectiveSection(props: {
  readonly value: StudioMannequinPerspectiveSettings;
  readonly onChange: (value: StudioMannequinPerspectiveSettings) => void;
  readonly disabled?: boolean;
}) {
  const lang = useI18n(state => state.lang);
  const copy = COPY[lang === "ko" ? "ko" : "en"];
  const id = useId();
  const value = normalizeStudioMannequinPerspective(props.value);
  return (
    <fieldset disabled={props.disabled} className="mt-3 min-w-0 space-y-2 rounded-xl border border-line p-3"
      data-studio-mannequin-perspective="true" data-strength={value.strength} data-profile={value.profile}>
      <legend className="px-1 text-sm font-semibold text-fg">{copy.title}</legend>
      <label className="flex min-w-0 flex-wrap items-center justify-between gap-2 text-xs text-fg-2">
        <span>{copy.profile}</span>
        <select aria-label={copy.profile} className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-sm text-fg"
          value={value.profile} onChange={event => props.onChange({ ...value, profile: event.currentTarget.value === "comic" ? "comic" : "simple" })}>
          <option value="simple">{copy.simple}</option>
          <option value="comic">{copy.comic}</option>
        </select>
      </label>
      <div>
        <label htmlFor={id} className="flex justify-between gap-2 text-xs text-fg-2">
          <span>{copy.strength}</span><output htmlFor={id}>{value.strength}%</output>
        </label>
        <input id={id} type="range" min={0} max={200} step={1} value={value.strength}
          className="h-11 w-full accent-[var(--color-accent)]" aria-valuetext={value.strength + "%"}
          onChange={event => props.onChange(normalizeStudioMannequinPerspective({ ...value, strength: Number(event.currentTarget.value) }))} />
      </div>
      <button type="button" className="min-h-11 min-w-11 rounded-lg border border-line bg-panel px-3 text-xs text-fg"
        onClick={() => props.onChange({ ...value, strength: 0 })}>{copy.reset}</button>
      <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">{copy.help}</p>
    </fieldset>
  );
}
