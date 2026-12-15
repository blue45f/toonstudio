import { Check, RotateCcw } from "lucide-react";
import { useId, useState } from "react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { resolveBundledVrmDisplayName } from "../../vrm/studio-vrm-display-name";
import { CharacterCastLabel } from "./CharacterCastLabel";
import {
  castForPosePack,
  changeCastSize,
  DUO_PARTNER_MODEL_OPTIONS,
  getDuoPosePackById,
  resolveDuoSceneActors,
  type CharacterShaperDuoSceneState,
} from "./character-sculpt-duo-scene";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

type Option = (typeof DUO_PARTNER_MODEL_OPTIONS)[number];
type Role = "partner" | "support";

function nameOf(entry: Option, lang: string) {
  return resolveBundledVrmDisplayName(entry.id, entry.labelKo, lang);
}

function shortName(name: string) {
  return name.replace(/[（(].*$/u, "").trim();
}

function Portrait({ option, className }: { option: Option; className: string }) {
  const [failed, setFailed] = useState(false);
  const lang = useI18n(s => s.lang);
  return failed || !option.thumbnailUrl
    ? <span className={cn("grid place-items-center bg-raised text-base font-semibold", className)} aria-hidden>
      {nameOf(option, lang).slice(0, 1)}
    </span>
    : <img src={option.thumbnailUrl} alt="" width={68} height={80} onError={() => setFailed(true)}
      className={cn("bg-raised object-cover object-top", className)} />;
}

export function CharacterCastRoster({ state, onChange, disabled }: {
  state: CharacterShaperDuoSceneState;
  onChange: (next: CharacterShaperDuoSceneState) => void;
  disabled: boolean;
}) {
  const bt = useBilingual("CharacterCastRoster");
  const lang = useI18n(s => s.lang);
  const heading = useId();
  const [, partner, support] = resolveDuoSceneActors(state);
  const [target, setTarget] = useState<Role>("partner");
  const role = support ? target : "partner";
  if (!partner) return null;
  const others = support ? [partner, support] : [partner];
  const value = role === "partner" ? partner.modelId : support?.modelId;
  const exclude = role === "partner" ? support?.modelId : partner.modelId;
  const name = (slot: Role) => slot === "partner" ? bt("상대역", "Partner") : bt("조연", "Support");
  const slotNumber = role === "partner" ? 2 : 3;
  const title = name(role) + bt(" 고르기", " · Choose");
  const choose = (slot: Role, id: string) => {
    const other = slot === "partner" ? support?.modelId : partner.modelId;
    if (disabled || id === other || !DUO_PARTNER_MODEL_OPTIONS.some(item => item.id === id)) return;
    setTarget(slot);
    onChange({ ...state, keepCast: true, ...(slot === "partner" ? { partnerModelId: id } : { supportModelId: id }) });
  };
  const restore = () => {
    const next = castForPosePack({ ...state, keepCast: false }, getDuoPosePackById(state.activePackId));
    onChange({ ...next, spacingMeters: state.spacingMeters });
  };

  return <section className="grid min-w-0 content-start gap-2 sm:gap-3" data-character-cast-roster="">
    <div className="grid grid-cols-2 gap-1 rounded-xl bg-raised p-1" role="group" aria-label={bt("출연 인원", "Cast size")}>
      {([2, 3] as const).map(count => (
        <button key={count} type="button" aria-pressed={state.actorCount === count} disabled={disabled}
          onClick={() => { setTarget(count === 3 ? "support" : "partner"); onChange(changeCastSize(state, count)); }}
          className={cn("min-h-11 rounded-lg text-sm font-bold text-fg-2 hover:bg-panel aria-pressed:bg-card aria-pressed:text-accent", STUDIO_FOCUS_RING)}>
          {count === 2 ? bt("두 사람", "Two people") : bt("세 사람", "Three people")}
        </button>
      ))}
    </div>
    <div className="grid min-w-0 gap-1.5">
      {others.map((actor, index) => {
        const slot: Role = index === 0 ? "partner" : "support";
        const option = DUO_PARTNER_MODEL_OPTIONS.find(item => item.id === actor.modelId);
        const label = (index + 2) + ". " + name(slot);
        const selected = option ? nameOf(option, lang) : "";
        const character = selected.match(/[（(](.+)[）)]$/u)?.[1];
        return <div className="flex min-w-0 items-center gap-2" key={slot}>
          <button type="button" aria-label={label + bt(" 얼굴로 고르기", " · Browse portraits")}
            aria-pressed={slot === role} disabled={disabled} onClick={() => setTarget(slot)}
            className={cn("size-14 shrink-0 overflow-hidden rounded-xl border-2 border-line bg-panel aria-pressed:border-accent", STUDIO_FOCUS_RING)}>
            {option ? <Portrait key={option.id} option={option} className="size-full" /> : label}
          </button>
          <label className="grid min-w-0 flex-1 gap-0.5 text-xs font-bold text-fg-2">
            <span className="flex flex-wrap items-center gap-x-1.5">
              <CharacterCastLabel number={index + 2}>{name(slot)}</CharacterCastLabel>
              {character && <span className="font-medium">{character}</span>}
            </span>
            <select value={actor.modelId} disabled={disabled} aria-label={label} title={selected} onFocus={() => setTarget(slot)}
              onChange={event => choose(slot, event.currentTarget.value)}
              className={cn("min-h-11 w-full min-w-0 rounded-lg border border-line bg-panel px-2 text-sm font-semibold text-fg", STUDIO_FOCUS_RING)}>
              {DUO_PARTNER_MODEL_OPTIONS.map(entry => (
                <option key={entry.id} value={entry.id} disabled={others.some(a => a !== actor && a.modelId === entry.id)}>
                  {shortName(nameOf(entry, lang))}
                </option>
              ))}
            </select>
          </label>
        </div>;
      })}
    </div>
    <div role="group" aria-labelledby={heading} className="grid min-w-0 gap-1.5">
      <h4 id={heading} aria-label={slotNumber + ". " + title} className="flex text-xs font-bold text-fg">
        <CharacterCastLabel number={slotNumber}>{title}</CharacterCastLabel>
      </h4>
      <div className="grid min-w-0 grid-cols-4 gap-1.5">
        {DUO_PARTNER_MODEL_OPTIONS.map(option => {
          const label = nameOf(option, lang);
          const current = option.id === value;
          const taken = option.id === exclude;
          const occupied = role === "partner" ? bt("조연", "Support") : bt("상대역", "Partner");
          return <button type="button" key={option.id} aria-label={label + (taken ? " · " + occupied : "")}
            aria-pressed={current} disabled={disabled || taken} title={label} onClick={() => choose(role, option.id)}
            className={cn("relative grid min-h-11 min-w-0 overflow-hidden rounded-xl border-2 border-line bg-panel text-fg-2",
              "enabled:hover:border-fg-2 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent", STUDIO_FOCUS_RING)}>
            <Portrait option={option} className={cn("aspect-square max-h-20 w-full", taken && "grayscale")} />
            {current && <span className="absolute right-0.5 top-0.5 rounded-full bg-accent p-0.5 text-on-accent"><Check size={14} aria-hidden /></span>}
            <span className="min-w-0 py-1 text-xs font-semibold tracking-[-0.04em]">{taken ? occupied : shortName(label)}</span>
          </button>;
        })}
      </div>
    </div>
    <div className="flex min-h-11 items-center justify-between gap-1.5 text-xs font-medium text-fg-2">
      <span>{state.keepCast ? bt("배치를 바꿔도 배역을 유지해요.", "Keep cast across layouts.")
        : bt("얼굴을 고르면 배역이 고정돼요.", "Choose a face to keep the cast.")}</span>
      {state.keepCast && <button type="button" disabled={disabled} onClick={restore}
        className={cn("inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 font-bold text-fg hover:bg-raised", STUDIO_FOCUS_RING)}>
        <RotateCcw size={14} aria-hidden />{bt("추천 배역", "Suggested cast")}
      </button>}
    </div>
  </section>;
}
