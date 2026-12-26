import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import type { GroomLockShape } from "../groom/character-groom-lock-shape";
import { useT } from "@/shared/lib/i18n";
import { cn } from "@/shared/lib/utils";

import "../character-platform-i18n";

const TEMPLE = "M20 13Q8 12 6 23C4 31 8 36 13 39C9 31 14 18 20 13Z";

function StrandSketch({ shape }: { readonly shape: GroomLockShape }) {
  return <svg viewBox="0 0 44 44" className="size-10 max-w-full" aria-hidden="true">
    <path className="fill-fg-3/20 stroke-fg-2" strokeWidth={1.4} strokeLinejoin="round"
      d="M9 31Q5 11 22 11Q39 11 35 31L31 31Q28 37 22 38Q16 37 13 31Z" />
    {shape !== "back" ? <>
      <path className="stroke-fg-2" strokeWidth={2.1} strokeLinecap="round" d="M17 26V27M27 26V27" />
      <path className="stroke-fg-2" strokeWidth={1.35} fill="none" d="M8 25Q16 26 20 17Q27 24 36 24" />
    </> : null}
    <path className="fill-accent stroke-accent" strokeWidth={0.9} strokeLinejoin="round"
      transform={shape === "right" ? "translate(44 0) scale(-1 1)" : undefined}
      d={shape === "fringe" ? "M13 18Q16 8 27 12Q25 20 19 24Q19 21 18 17Z"
        : shape === "crown" ? "M20 12C22 -1 34 1 35 10C31 5 26 5 23 12Z"
        : shape === "back" ? "M22 11C10 12 15 27 10 37Q23 43 35 37C29 35 37 12 22 11Z"
        : TEMPLE} />
  </svg>;
}

export function CharacterGroomLockPicker({ disabled, selected, onShape }: {
  readonly disabled: boolean;
  readonly selected?: GroomLockShape;
  readonly onShape: (shape: GroomLockShape) => void;
}) {
  const t = useT();
  const shapes = [
    ["fringe", t("studio.character.groom.lockFringe", "앞머리")],
    ["left", t("studio.character.groom.lockLeft", "왼쪽")],
    ["right", t("studio.character.groom.lockRight", "오른쪽")],
    ["crown", t("studio.character.groom.lockCrown", "정수리")],
    ["back", t("studio.character.groom.lockBack", "뒷머리")],
  ] as const;
  return <fieldset disabled={disabled} className="min-w-0 space-y-1.5 [word-break:keep-all]">
    <legend className="text-sm font-semibold text-fg">{t("studio.character.groom.lockGroup", "가닥 모양")}</legend>
    <p className="text-xs leading-relaxed text-fg-2">{t("studio.character.groom.lockHint", "정면에서 보이는 방향이에요. 모양을 누르면 고른 가닥만 바꿔서 미리 봐요.")}</p>
    <div className="grid grid-cols-5 gap-1.5">
      {shapes.map(([shape, label]) => <button key={shape} type="button"
        aria-pressed={shape === selected} onClick={() => onShape(shape)}
        className={cn("flex min-h-11 min-w-11 flex-col items-center justify-center gap-1 rounded-lg border px-0.5 pb-2 pt-1 text-xs font-semibold [overflow-wrap:anywhere] disabled:opacity-50",
          selected === shape ? "border-accent bg-accent-soft text-fg" : "border-line bg-card text-fg-2 hover:bg-raised", STUDIO_FOCUS_RING)}>
        <StrandSketch shape={shape} />
        <span>{label}</span>
      </button>)}
    </div>
    {selected === "back" ? <p role="status" className="text-xs text-fg-2">
      {t("studio.character.groom.lockRearHint", "캐릭터를 옆이나 뒤로 돌려 뒷머리를 확인해 보세요.")}
    </p> : null}
  </fieldset>;
}
