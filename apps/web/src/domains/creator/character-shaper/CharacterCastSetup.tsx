import { ArrowLeftRight, Check, Users } from "lucide-react";
import { useState } from "react";

import { STUDIO_FOCUS_RING } from "../studio-panel-ui";
import { resolveBundledVrmDisplayName } from "../vrm/studio-vrm-display-name";
import { listCharacterSlotEntries } from "./character-shaper-catalog";
import {
  applyDuoPosePackToPrimaryHost,
  CHARACTER_SHAPER_DUO_POSE_PACKS,
  createDefaultDuoSceneState,
  DUO_PARTNER_MODEL_OPTIONS,
  getDuoPosePackById,
  resolveDuoSceneActors,
  type CharacterShaperDuoSceneState,
  type DuoActorPlacement,
} from "./character-shaper-duo-scene";
import { InspectorSection } from "./CharacterShaperInspectorParts";

import type { CharacterShaperInspectorProps } from "./character-shaper-ui-contract";

import { useI18n } from "@/shared/lib/i18n";
import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { cn } from "@/shared/lib/utils";

const control = cn(
  "flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl border border-line bg-card px-2 text-xs font-semibold text-fg-2",
  "hover:bg-raised aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent disabled:opacity-50 [word-break:keep-all]",
  STUDIO_FOCUS_RING,
);

function ActorPicker({ label, value, exclude, disabled, onChange }: {
  label: string;
  value: string;
  exclude?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const lang = useI18n((s) => s.lang);
  const model = DUO_PARTNER_MODEL_OPTIONS.find(option => option.id === value);
  return <label className="flex min-w-0 items-center gap-2 text-xs font-semibold text-fg-2">
    {model?.thumbnailUrl && <img src={model.thumbnailUrl} alt="" width={44} height={52}
      className="h-14 w-11 shrink-0 rounded-lg bg-raised object-cover object-top" />}
    <span className="grid min-w-0 flex-1 gap-1">{label}
      <select aria-label={label} disabled={disabled} value={value}
        onChange={event => onChange(event.currentTarget.value)} className={cn(control, "w-full min-w-0 px-1.5")}>
        {DUO_PARTNER_MODEL_OPTIONS.map(option => (
          <option key={option.id} value={option.id} disabled={option.id === exclude}>
            {resolveBundledVrmDisplayName(option.id, option.labelKo, lang)}
          </option>
        ))}
      </select>
    </span>
  </label>;
}

/** 시점은 화면 아래쪽이다. 원고 인물과 배역의 실제 장면 좌표로 방향과 간격을 그린다. */
function CastDiagram({ actors }: { actors: readonly DuoActorPlacement[] }) {
  const extent = Math.max(1.05, ...actors.map(a => Math.abs(a.position[0])));
  return <svg viewBox="0 0 228 84" aria-hidden className="w-full rounded-xl bg-raised text-fg-2">
    <path d="M14 36H214M114 6V65" stroke="currentColor" strokeDasharray="3 4" opacity={0.35} />
    <path d="M102 80L114 72L126 80Z" fill="currentColor" />
    {actors.map(({ id, position, rotationY }, i) => {
      const x = 114 + position[0] * (91 / extent);
      return <g key={id} transform={`translate(${x} ${36 + position[2] * 38})`}>
        <circle r="12" fill="currentColor" className={i === 0 ? "text-accent" : "text-fg-2"} />
        <path d="M-5 14L0 20L5 14Z" transform={`rotate(${-rotationY * 180 / Math.PI})`} fill="currentColor" />
        <text y="4" textAnchor="middle" fontWeight="700" fontSize="12" fill="currentColor" className={i === 0 ? "text-on-accent" : "text-panel"}>{i + 1}</text>
      </g>;
    })}
  </svg>;
}

export function CharacterCastSetup({ h, binding, locked }: Pick<CharacterShaperInspectorProps, "h"> & {
  readonly binding: Pick<CharacterShaperInspectorProps["binding"], "busyReason" | "compareActive" | "previewEntryId" | "commit">;
  readonly locked: boolean;
}) {
  const bt = useBilingual("CharacterCastSetup");
  const [local, setLocal] = useState(createDefaultDuoSceneState);
  const [notice, setNotice] = useState<string | null>(null);
  const setup = h.castSetup;
  const state = setup?.state ?? local;
  const pack = getDuoPosePackById(state.activePackId);
  const actors = resolveDuoSceneActors(state);
  const [primary, partner, support] = actors;
  const blocked = locked || binding.compareActive || Boolean(binding.previewEntryId || binding.busyReason);
  const update = (patch: Partial<CharacterShaperDuoSceneState>) => {
    if (blocked) return;
    setNotice(null);
    (setup?.update ?? setLocal)({ ...state, ...patch });
  };
  const applyPose = () => {
    if (!primary || blocked) return;
    const entry = listCharacterSlotEntries("pose").find(item =>
      item.apply.kind === "pose" && item.apply.presetId === primary.poseId);
    if (!entry) return;
    if (typeof binding.commit === "function") {
      const result = binding.commit(entry);
      if (!result.ok) {
        setNotice(result.reason || bt("자세를 적용할 수 없어요.", "Can't apply this pose."));
        return;
      }
    } else {
      applyDuoPosePackToPrimaryHost(h, state);
    }
    setNotice(bt("주연의 자세를 바꿨어요.", "Lead pose applied."));
  };

  return <InspectorSection title={bt("함께 연기하기", "Stage a scene")}
    hint={setup ? bt("주연의 현재 자세를 살려 새 배경에 함께 배치해요.", "Bring the cast into a new scene with the lead’s current pose.")
      : bt("원고에서 열면 상대역과 함께 배치할 수 있어요.", "Open from a manuscript to place characters together.")}>
    <div className="grid min-w-0 gap-2" data-testid="shaper-duo-scene-panel">
      <button type="button" data-character-cast-toggle="" className={control + " scroll-mt-20"} disabled={blocked} aria-pressed={state.enabled}
        onClick={() => update({ enabled: !state.enabled })}>
        <Users size={15} aria-hidden />
        {state.enabled ? bt("주연만 남기기", "Keep only the lead") : bt("상대역 추가", "Add a partner")}
      </button>
      {state.enabled && <>
        <div className="grid grid-cols-2 gap-1.5">
          {CHARACTER_SHAPER_DUO_POSE_PACKS.map(item => (
            <button key={item.id} type="button" aria-pressed={item.id === pack.id} disabled={blocked}
              onClick={() => update({
                activePackId: item.id, spacingMeters: item.defaultSpacingMeters,
                actorCount: item.actors.length === 3 ? 3 : 2, partnerModelId: item.actors[1]?.modelId ?? state.partnerModelId,
                supportModelId: item.actors[2]?.modelId,
              })} className={control}>
              {item.id === pack.id && <Check size={14} aria-hidden className="shrink-0" />}
              {bt(item.labelKo, item.labelEn)}
            </button>
          ))}
        </div>
        <button type="button" className={control} disabled={blocked} onClick={applyPose}>
          {bt("주연에게도 추천 자세 적용", "Apply suggested pose to lead")}
        </button>
        {notice && <p className="text-xs text-fg-2" role="status">{notice}</p>}
        {setup && partner && <>
          <ActorPicker label={bt("② 상대역", "② Partner")} value={partner.modelId} exclude={support?.modelId}
            disabled={blocked} onChange={partnerModelId => update({ partnerModelId })} />
          {support && <ActorPicker label={bt("③ 조연", "③ Supporting character")} value={support.modelId}
            exclude={partner.modelId} disabled={blocked} onChange={supportModelId => update({ supportModelId })} />}
          <CastDiagram actors={actors} />
          <div className="flex items-center justify-between gap-1.5 text-xs text-fg-2">
            <span>{bt("① 주연 · 위에서 본 배치", "① Lead · Top view")}</span>
            <button type="button" aria-pressed={state.swapped} className={control} disabled={blocked}
              onClick={() => update({ swapped: !state.swapped })}>
              <ArrowLeftRight size={15} className="shrink-0" aria-hidden />
              {bt("자리 바꾸기", "Swap sides")}
            </button>
          </div>
          <label className="flex items-center gap-2 text-xs font-semibold text-fg-2">
            <span>{bt("좌우 간격", "Spacing")}</span>
            <input type="range" aria-label={bt("인물 간격", "Cast spacing")} min={0.35} max={2} step={0.01}
              value={state.spacingMeters} disabled={blocked} aria-valuetext={`${state.spacingMeters.toFixed(2)} m`}
              onChange={event => update({ spacingMeters: event.currentTarget.valueAsNumber })}
              className="h-11 min-w-0 flex-1 accent-accent" />
            <span className="tabular-nums">{state.spacingMeters.toFixed(2)} m</span>
          </label>
          <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
            {bt(`아래 ‘${actors.length}인’ 버튼으로 새 장면을 여세요. 상대역은 배경에서 편집해요.`,
              `Use the ×${actors.length} button below to open a new scene. Edit the other characters there.`)}
          </p>
        </>}
      </>}
    </div>
  </InspectorSection>;
}
