import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { hairClipSide, type HairClipSide } from "./studio-vrm-prop-anchors";

import type { PropInstance } from "./studio-vrm-props";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 정면 촬영 구도와 같은 순서로 배치하고, 이름은 카메라를 돌려도 인물 기준으로 읽는다. */
export function StudioVrmHairClipSide({ item, label, disabled, onSelect }: {
  readonly item: PropInstance;
  readonly label: string;
  readonly disabled: boolean;
  readonly onSelect: (side: HairClipSide, action: string) => void;
}) {
  const bt = useBilingual("StudioVrmHairClipSide");
  const active = hairClipSide(item);
  if (!active) return null;
  const title = bt("핀 위치 · 인물 기준", "Clip placement · character’s side");
  const options = [
    { side: "right", text: bt("오른쪽", "Right"), action: bt("오른쪽 관자놀이", "Right temple"), x: 5 },
    { side: "left", text: bt("왼쪽", "Left"), action: bt("왼쪽 관자놀이", "Left temple"), x: 19 },
  ] as const;
  return (
    <div role="group" aria-label={`${label} ${title}`} className="my-2 space-y-1.5 text-xs font-semibold text-fg-2 [word-break:keep-all]">
      <p>{title}</p>
      <div className="grid grid-cols-2 gap-1.5">
        {options.map(({ side, text, action, x }) => (
          <button key={side} type="button" disabled={disabled} aria-pressed={active === side}
            aria-label={`${label} ${action}`} title={action} onClick={() => { if (side !== active) onSelect(side, action); }}
            className={cn(
              "inline-flex min-h-11 min-w-11 flex-wrap items-center justify-center gap-1 rounded-lg border px-1 font-semibold disabled:cursor-not-allowed disabled:opacity-45",
              active === side ? "border-accent bg-accent-soft text-fg ring-1 ring-inset ring-accent" : "border-line bg-card hover:bg-raised",
              STUDIO_FOCUS_RING,
            )}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
              <path d="M4 11a8 8 0 0 1 16 0c0 6-4.5 10-8 10S4 17 4 11Z" />
              <path strokeLinecap="round" d="M9 12v1m6-1v1m-5 3q2 2 4 0" />
              <path transform={`translate(${x} 6)`} className={active === side ? "fill-current" : "fill-card"}
                d="M0-2Q4-5 3 0Q5 4 0 3Q-4 5-3 0Q-5-4 0-2Z" />
            </svg>
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}
