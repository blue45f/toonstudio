import { ArrowLeftRight } from "lucide-react";

import { STUDIO_FOCUS_RING } from "../../studio-panel-ui";
import { actorMarkerColor } from "./character-cast-presentation";
import { CharacterCastLabel } from "./CharacterCastLabel";
import {
  CHARACTER_SHAPER_DUO_POSE_PACKS,
  castForPosePack,
  getDuoPosePackById,
  resolveDuoSceneActors,
  type CharacterShaperDuoSceneState,
  type DuoActorPlacement,
} from "./character-sculpt-duo-scene";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

/** 화면 아래가 카메라다. 좌우와 깊이에 같은 배율을 써서 간격이 좁거나 조연이 뒤에 있어도 방향이 맞는다. */
export function CastDiagram({ actors, tile = false, focusLead = false }: {
  actors: readonly DuoActorPlacement[];
  tile?: boolean;
  focusLead?: boolean;
}) {
  const across = actors.map(actor => actor.position[0]);
  const depth = actors.map(actor => actor.position[2]);
  const left = Math.min(...across), back = Math.min(...depth);
  const width = Math.max(...across) - left, height = Math.max(...depth) - back;
  const scale = Math.min(172 / Math.max(1.45, width), 60 / Math.max(0.5, height));
  const markers = actors.map(({ id, position, rotationY }) => ({
    id, rotationY,
    x: 108 + (position[0] - left - width / 2) * scale,
    y: 49 + (position[2] - back - height / 2) * scale,
  }));
  const [lead] = markers;
  return <svg viewBox={tile ? "0 -10 216 122" : "0 0 216 112"} aria-hidden
    className={tile ? "h-7 w-11 shrink-0" : "h-24 w-full rounded-xl sm:h-28 bg-panel text-fg-2"}>
    {!tile && <>
      <path d="M12 49H204M108 6V91" stroke="currentColor" strokeDasharray="3 4" opacity={0.35} />
      <path d="M96 109L108 101L120 109Z" fill="currentColor" />
    </>}
    {focusLead && lead && markers.slice(1).map(({ x, y, id }) =>
      <line key={id} x1={x} y1={y} x2={lead.x} y2={lead.y} stroke="currentColor"
        strokeWidth={tile ? 5 : 2} strokeDasharray={tile ? "10 6" : "4 3"} />)}
    {markers.map(({ id, x, y, rotationY }, index) => {
      const rotate = "rotate(" + (-rotationY * 180 / Math.PI) + ")";
      return <g key={id} transform={"translate(" + x + " " + y + ")"} fill="currentColor"
        className={actorMarkerColor(index + 1)}>
        <circle r={tile ? 17 : 11} />
        <path d={tile ? "M-12 20L0 33L12 20Z" : "M-5 13L0 18L5 13Z"} transform={rotate} />
        {!tile && <text y="4" textAnchor="middle" fontWeight="700" fontSize="12"
          className={index === 0 ? "text-on-accent" : "text-panel"}>{index + 1}</text>}
      </g>;
    })}
  </svg>;
}

const action = cn(
  "flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-line bg-panel px-1.5 text-xs font-bold text-fg-2",
  "enabled:hover:border-fg-2 aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent [word-break:keep-all]",
  STUDIO_FOCUS_RING,
);

type Props = {
  state: CharacterShaperDuoSceneState;
  onChange: (state: CharacterShaperDuoSceneState) => void;
  disabled: boolean;
  withPlacement: boolean;
};

export function CharacterCastArrangement({ state, onChange, disabled, withPlacement }: Props) {
  const bt = useBilingual("CharacterCastArrangement");
  const pack = getDuoPosePackById(state.activePackId);
  const actors = resolveDuoSceneActors(state);
  const roles = [bt("주연", "Lead"), bt("상대역", "Partner"), bt("조연", "Support")];
  const order = actors.map((actor, index) => ({ x: actor.position[0], name: roles[index] }))
    .sort((a, b) => a.x - b.x).map(actor => actor.name).join(", ");
  return <section className="grid min-w-0 content-start gap-2" data-character-cast-arrangement="">
    <div role="group" aria-label={bt("배치 고르기", "Choose positions")} className="grid grid-cols-2 gap-1.5">
      {CHARACTER_SHAPER_DUO_POSE_PACKS.map(item => {
        const focus = item.guestFocus === "lead";
        if (focus && (!withPlacement || state.actorCount !== 3)) return null;
        const group = item.actors.length === 3;
        // 같은 삼각 자리에서 시선만 전환할 때 고른 인물과 간격을 유지한다.
        const next = focus || (group && pack.guestFocus)
          ? { ...state, activePackId: item.id }
          : castForPosePack(state, item, withPlacement ? undefined : group ? 3 : 2);
        return <button key={item.id} type="button" aria-pressed={item.id === pack.id} disabled={disabled}
          onClick={() => onChange(next)} className={cn(action, focus && "col-span-2")}>
          <CastDiagram actors={withPlacement ? resolveDuoSceneActors(next) : item.actors} tile focusLead={focus} />
          {group && withPlacement && !focus ? bt("3인 삼각", "Trio") : bt(item.labelKo, item.labelEn)}
        </button>;
      })}
    </div>
    {withPlacement && <>
      <div className="flex items-center justify-between gap-1.5 text-xs font-semibold text-fg-2">
        <CharacterCastLabel number={1}>{bt("주연 · 위에서 본 배치", "Lead · Top view")}</CharacterCastLabel>
        <button type="button" aria-pressed={state.swapped} className={action} disabled={disabled}
          onClick={() => onChange({ ...state, swapped: !state.swapped })}>
          <ArrowLeftRight size={15} className="shrink-0" aria-hidden />
          {bt("자리 바꾸기", "Swap sides")}
        </button>
      </div>
      <div role="img" aria-label={bt("왼쪽부터 ", "Left to right, ") + order
        + (pack.guestFocus ? bt(". 상대역과 조연이 주연을 바라봅니다.", ". Both guests face the lead.") : "")}>
        <CastDiagram actors={actors} focusLead={pack.guestFocus === "lead"} />
      </div>
      <label className="flex items-center gap-2 text-xs font-semibold text-fg-2">
        <span>{bt("좌우 간격", "Spacing")}</span>
        <input type="range" aria-label={bt("인물 간격", "Cast spacing")} min={0.35} max={2} step={0.01}
          value={state.spacingMeters} disabled={disabled} aria-valuetext={state.spacingMeters.toFixed(2) + " m"}
          onChange={event => onChange({ ...state, spacingMeters: event.currentTarget.valueAsNumber })}
          className="h-11 min-w-0 flex-1 accent-accent" />
        <span className="tabular-nums">{state.spacingMeters.toFixed(2)} m</span>
      </label>
      {pack.guestFocus && state.spacingMeters < 0.5 &&
        <p role="status" className="text-xs leading-snug text-fg-2 [word-break:keep-all]">
          {bt("정면에서 얼굴이 가려질 수 있어요. 좌우 간격을 넓혀 보세요.",
            "Faces may be hidden in the front view. Try increasing the spacing.")}
        </p>}
    </>}
  </section>;
}
